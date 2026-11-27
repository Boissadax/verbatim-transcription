import { formatDate, formatDuration, formatTime } from "./format";
import type { Segment, TranscriptRecord, Word } from "./types";

export type Turn = { speaker: string; start: number; segments: Segment[] };

/** Regroupe les paragraphes consécutifs d'un même intervenant. */
export function groupTurns(segments: Segment[]): Turn[] {
  const turns: Turn[] = [];
  for (const segment of segments) {
    const last = turns[turns.length - 1];
    if (last && last.speaker === segment.speaker) last.segments.push(segment);
    else turns.push({ speaker: segment.speaker, start: segment.start, segments: [segment] });
  }
  return turns;
}

function nameResolver(record: TranscriptRecord) {
  const names = new Map(record.speakers.map((speaker) => [speaker.id, speaker.name.trim() || "Intervenant"]));
  return (id: string) => names.get(id) ?? "Intervenant";
}

function header(record: TranscriptRecord): string[] {
  const details = [formatDate(record.createdAt)];
  if (record.duration) details.push(formatDuration(record.duration));
  return [record.title, details.join(" · ")];
}

export function toText(record: TranscriptRecord, timestamps = true): string {
  const name = nameResolver(record);
  const long = (record.duration ?? 0) >= 3600;
  const lines = [...header(record), ""];
  for (const turn of groupTurns(record.segments)) {
    const stamp = timestamps ? `[${formatTime(turn.start, long)}] ` : "";
    lines.push(`${stamp}${name(turn.speaker)} :`);
    for (const segment of turn.segments) lines.push(segment.text);
    lines.push("");
  }
  return lines.join("\n").trimEnd() + "\n";
}

export function toMarkdown(record: TranscriptRecord): string {
  const name = nameResolver(record);
  const long = (record.duration ?? 0) >= 3600;
  const [title, details] = header(record);
  const lines = [`# ${title}`, "", `*${details}*`, ""];
  for (const turn of groupTurns(record.segments)) {
    lines.push(`**${name(turn.speaker)}** · ${formatTime(turn.start, long)}`, "");
    for (const segment of turn.segments) lines.push(segment.text, "");
  }
  return lines.join("\n").trimEnd() + "\n";
}

type Cue = { start: number; end: number; speaker: string; text: string };

const CUE_MAX_WORDS = 14;
const CUE_MAX_MS = 6000;

/** Découpe la transcription en sous-titres courts à partir des mots horodatés. */
function buildCues(segments: Segment[]): Cue[] {
  const cues: Cue[] = [];
  for (const segment of segments) {
    if (!segment.words || segment.words.length === 0) {
      cues.push({ start: segment.start, end: segment.end, speaker: segment.speaker, text: segment.text });
      continue;
    }
    let current: Word[] = [];
    const flush = () => {
      if (current.length === 0) return;
      cues.push({
        start: current[0].s,
        end: current[current.length - 1].e,
        speaker: segment.speaker,
        text: current.map((word) => word.t).join(" "),
      });
      current = [];
    };
    for (const word of segment.words) {
      current.push(word);
      const tooLong = current.length >= CUE_MAX_WORDS || word.e - current[0].s >= CUE_MAX_MS;
      const sentenceEnd = /[.!?…]$/.test(word.t) && current.length >= 4;
      if (tooLong || sentenceEnd) flush();
    }
    flush();
  }
  return cues;
}

function clock(ms: number, separator: string): string {
  const value = Math.max(0, Math.round(ms));
  const pad = (number: number, size = 2) => String(number).padStart(size, "0");
  const hours = Math.floor(value / 3_600_000);
  const minutes = Math.floor((value % 3_600_000) / 60_000);
  const seconds = Math.floor((value % 60_000) / 1000);
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}${separator}${pad(value % 1000, 3)}`;
}

export function toSrt(record: TranscriptRecord): string {
  const name = nameResolver(record);
  let previous = "";
  return buildCues(record.segments)
    .map((cue, index) => {
      const prefix = cue.speaker !== previous ? `${name(cue.speaker)} : ` : "";
      previous = cue.speaker;
      return `${index + 1}\n${clock(cue.start, ",")} --> ${clock(cue.end, ",")}\n${prefix}${cue.text}\n`;
    })
    .join("\n");
}

export function toVtt(record: TranscriptRecord): string {
  const name = nameResolver(record);
  const cues = buildCues(record.segments).map(
    (cue) =>
      `${clock(cue.start, ".")} --> ${clock(cue.end, ".")}\n<v ${name(cue.speaker).replace(/[<>]/g, "")}>${cue.text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")}\n`,
  );
  return `WEBVTT\n\n${cues.join("\n")}`;
}

export function toJson(record: TranscriptRecord): string {
  const name = nameResolver(record);
  return JSON.stringify(
    {
      title: record.title,
      createdAt: new Date(record.createdAt).toISOString(),
      durationSeconds: record.duration,
      language: record.language,
      speakers: record.speakers.map((speaker) => ({ id: speaker.id, name: speaker.name })),
      segments: record.segments.map((segment) => ({
        speaker: name(segment.speaker),
        startMs: segment.start,
        endMs: segment.end,
        text: segment.text,
      })),
    },
    null,
    2,
  );
}

export function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function safeFileName(title: string): string {
  return (
    title
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^\w\- ]+/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 80) || "transcription"
  );
}
