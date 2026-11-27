import type { JobOptions, RemoteTranscript, Segment, Word } from "@/lib/types";

const DEFAULT_MODELS = ["assemblyai-stt-3-7", "universal-2"];

/** Au-delà de ce nombre de mots, une longue tirade est coupée à la fin de la phrase. */
const PARAGRAPH_SOFT_LIMIT = 70;
const PARAGRAPH_HARD_LIMIT = 160;

export class UpstreamError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function transcriptionReady(): boolean {
  return Boolean(process.env.ASSEMBLYAI_API_KEY);
}

function baseUrl(): string {
  return (process.env.ASSEMBLYAI_BASE_URL || "https://api.assemblyai.com").replace(/\/+$/, "");
}

function speechModels(): string[] {
  const configured = (process.env.ASSEMBLYAI_SPEECH_MODELS || "")
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  return configured.length > 0 ? configured : DEFAULT_MODELS;
}

async function call(path: string, init: RequestInit = {}): Promise<any> {
  const key = process.env.ASSEMBLYAI_API_KEY;
  if (!key) {
    throw new UpstreamError(500, "La variable ASSEMBLYAI_API_KEY n'est pas configurée sur le serveur.");
  }
  const response = await fetch(baseUrl() + path, {
    ...init,
    headers: { authorization: key, "content-type": "application/json" },
    cache: "no-store",
  });
  const raw = await response.text();
  let json: any;
  try {
    json = JSON.parse(raw);
  } catch {
    json = undefined;
  }
  if (!response.ok) {
    const detail = typeof json?.error === "string" ? json.error : raw.slice(0, 300) || response.statusText;
    throw new UpstreamError(response.status, detail);
  }
  return json;
}

/** Lance une transcription et renvoie son identifiant. */
export async function submitTranscript(audioUrl: string, options: JobOptions): Promise<string> {
  const body: Record<string, unknown> = {
    audio_url: audioUrl,
    // Avec un seul intervenant annoncé, la diarisation est inutile.
    speaker_labels: options.speakers !== 1,
    disfluencies: options.disfluencies,
  };
  if (options.language === "auto") body.language_detection = true;
  else body.language_code = options.language;
  if (options.speakers > 1) body.speakers_expected = options.speakers;

  const post = (payload: Record<string, unknown>) =>
    call("/v2/transcript", { method: "POST", body: JSON.stringify(payload) });

  let created: any;
  try {
    created = await post({ ...body, speech_models: speechModels() });
  } catch (error) {
    // Si la liste de modèles est refusée (nom retiré, compte non éligible…),
    // on laisse AssemblyAI choisir son meilleur modèle par défaut.
    const modelRejected =
      error instanceof UpstreamError && error.status === 400 && /speech_model/i.test(error.message);
    if (!modelRejected) throw error;
    created = await post(body);
  }
  if (typeof created?.id !== "string") {
    throw new UpstreamError(502, "Réponse inattendue du service de transcription.");
  }
  return created.id;
}

export async function fetchTranscript(id: string): Promise<RemoteTranscript> {
  const data = await call(`/v2/transcript/${encodeURIComponent(id)}`);
  if (data.status === "error") {
    return { status: "error", error: String(data.error || "La transcription a échoué.") };
  }
  if (data.status !== "completed") {
    return { status: data.status === "queued" ? "queued" : "processing" };
  }
  return {
    status: "completed",
    segments: buildSegments(data),
    duration: Number(data.audio_duration) || 0,
    language: typeof data.language_code === "string" ? data.language_code : undefined,
  };
}

export async function deleteTranscript(id: string): Promise<void> {
  await call(`/v2/transcript/${encodeURIComponent(id)}`, { method: "DELETE" });
}

type RawWord = { text: string; start: number; end: number; speaker?: string | null };
type RawUtterance = { speaker?: string | null; start: number; end: number; text: string; words?: RawWord[] };

const endsSentence = (text: string) => /[.!?…。？！]["'»”)\]]?$/.test(text);

/**
 * Convertit la réponse AssemblyAI en paragraphes : un par prise de parole, les
 * longues tirades étant découpées en fin de phrase pour rester lisibles.
 */
export function buildSegments(data: any): Segment[] {
  let utterances: RawUtterance[] = Array.isArray(data.utterances) ? data.utterances : [];

  if (utterances.length === 0) {
    const words: RawWord[] = Array.isArray(data.words) ? data.words : [];
    if (words.length > 0) {
      // Pas de diarisation : on regroupe les mots par intervenant consécutif.
      utterances = [];
      for (const word of words) {
        const speaker = word.speaker || "A";
        const last = utterances[utterances.length - 1];
        if (last && last.speaker === speaker) {
          last.words!.push(word);
          last.end = word.end;
        } else {
          utterances.push({ speaker, start: word.start, end: word.end, text: "", words: [word] });
        }
      }
    } else if (typeof data.text === "string" && data.text.trim()) {
      const durationMs = Math.round((Number(data.audio_duration) || 0) * 1000);
      utterances = [{ speaker: "A", start: 0, end: durationMs, text: data.text.trim() }];
    }
  }

  const segments: Segment[] = [];
  const push = (speaker: string, start: number, end: number, text: string, words?: Word[]) => {
    if (!text.trim()) return;
    segments.push({ id: `s${segments.length}`, speaker, start, end, text: text.trim(), words });
  };

  for (const utterance of utterances) {
    const speaker = utterance.speaker || "A";
    const words = utterance.words ?? [];
    if (words.length === 0) {
      push(speaker, utterance.start, utterance.end, utterance.text);
      continue;
    }

    const chunks: RawWord[][] = [];
    let current: RawWord[] = [];
    for (const word of words) {
      current.push(word);
      const longEnough = current.length >= PARAGRAPH_SOFT_LIMIT && endsSentence(word.text);
      if (longEnough || current.length >= PARAGRAPH_HARD_LIMIT) {
        chunks.push(current);
        current = [];
      }
    }
    if (current.length > 0) {
      // Évite un dernier paragraphe de quelques mots seulement.
      if (chunks.length > 0 && current.length < 12) chunks[chunks.length - 1].push(...current);
      else chunks.push(current);
    }

    for (const chunk of chunks) {
      const compact: Word[] = chunk.map((word) => ({ t: word.text, s: word.start, e: word.end }));
      const text =
        chunks.length === 1 && utterance.text ? utterance.text : chunk.map((word) => word.text).join(" ");
      push(speaker, chunk[0].start, chunk[chunk.length - 1].end, text, compact);
    }
  }
  return segments;
}
