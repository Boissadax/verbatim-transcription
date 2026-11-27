import { submitTranscript, UpstreamError } from "@/lib/server/assemblyai";
import { rejectUnauthorized } from "@/lib/server/auth";
import { parseBlobUrl, readableUrl } from "@/lib/server/storage";
import type { JobOptions } from "@/lib/types";

function parseOptions(input: any): JobOptions | null {
  const language = typeof input?.language === "string" ? input.language : "auto";
  if (language !== "auto" && !/^[a-z]{2,3}([_-][a-z]{2,4})?$/i.test(language)) return null;
  const speakers = Number(input?.speakers ?? 0);
  if (!Number.isInteger(speakers) || speakers < 0 || speakers > 30) return null;
  return { language, speakers, disfluencies: input?.disfluencies === true };
}

/** Lance la transcription d'un fichier déjà déposé dans Vercel Blob. */
export async function POST(request: Request) {
  const denied = rejectUnauthorized(request);
  if (denied) return denied;

  const body = await request.json().catch(() => null);
  const blobUrl = parseBlobUrl(body?.blobUrl);
  const options = parseOptions(body?.options);
  if (!blobUrl || !options) return Response.json({ error: "Requête invalide." }, { status: 400 });

  try {
    const audioUrl = await readableUrl(blobUrl);
    const id = await submitTranscript(audioUrl, options);
    return Response.json({ id });
  } catch (error) {
    if (error instanceof UpstreamError) {
      const message =
        error.status === 401
          ? "Clé API AssemblyAI refusée : vérifiez ASSEMBLYAI_API_KEY."
          : `Le service de transcription a refusé la demande : ${error.message}`;
      return Response.json({ error: message }, { status: 502 });
    }
    const message = error instanceof Error ? error.message : "Erreur inconnue.";
    return Response.json({ error: `Impossible de préparer le fichier : ${message}` }, { status: 502 });
  }
}
