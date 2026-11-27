import type { Segment, Speaker } from "./types";

export const PALETTE_SIZE = 10;

/** Crée la liste des intervenants dans l'ordre de leur première prise de parole. */
export function speakersFromSegments(segments: Segment[]): Speaker[] {
  const speakers: Speaker[] = [];
  for (const segment of segments) {
    if (speakers.some((speaker) => speaker.id === segment.speaker)) continue;
    speakers.push({
      id: segment.speaker,
      name: `Intervenant ${speakers.length + 1}`,
      color: speakers.length % PALETTE_SIZE,
    });
  }
  return speakers;
}

export function newSpeaker(existing: Speaker[]): Speaker {
  let index = existing.length + 1;
  const ids = new Set(existing.map((speaker) => speaker.id));
  const names = new Set(existing.map((speaker) => speaker.name));
  while (names.has(`Intervenant ${index}`)) index += 1;
  let id = `N${index}`;
  while (ids.has(id)) id += "_";
  const used = new Set(existing.map((speaker) => speaker.color));
  let color = 0;
  while (used.has(color) && color < PALETTE_SIZE - 1) color += 1;
  return { id, name: `Intervenant ${index}`, color };
}

export type SpeakerStats = { ms: number; share: number; segments: number; sampleStart: number; sampleEnd: number };

/** Temps de parole par intervenant, et son plus long passage (pour l'écouter). */
export function speakerStats(segments: Segment[]): Map<string, SpeakerStats> {
  const stats = new Map<string, SpeakerStats>();
  let total = 0;
  const longest = new Map<string, number>();
  for (const segment of segments) {
    const length = Math.max(0, segment.end - segment.start);
    total += length;
    const entry = stats.get(segment.speaker) ?? { ms: 0, share: 0, segments: 0, sampleStart: 0, sampleEnd: 0 };
    entry.ms += length;
    entry.segments += 1;
    if (length > (longest.get(segment.speaker) ?? -1)) {
      longest.set(segment.speaker, length);
      entry.sampleStart = segment.start;
      entry.sampleEnd = segment.end;
    }
    stats.set(segment.speaker, entry);
  }
  for (const entry of stats.values()) entry.share = total > 0 ? entry.ms / total : 0;
  return stats;
}

/** Retire les intervenants qui n'ont plus aucun passage. */
export function pruneSpeakers(speakers: Speaker[], segments: Segment[]): Speaker[] {
  const used = new Set(segments.map((segment) => segment.speaker));
  return speakers.filter((speaker) => used.has(speaker.id));
}
