/** Taille maximale d'un fichier : 2 Go (largement plus d'une heure d'audio). */
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

export const LANGUAGES: { code: string; label: string }[] = [
  { code: "auto", label: "Détection automatique" },
  { code: "fr", label: "Français" },
  { code: "en", label: "Anglais" },
  { code: "es", label: "Espagnol" },
  { code: "de", label: "Allemand" },
  { code: "it", label: "Italien" },
  { code: "pt", label: "Portugais" },
  { code: "nl", label: "Néerlandais" },
  { code: "ar", label: "Arabe" },
  { code: "tr", label: "Turc" },
  { code: "pl", label: "Polonais" },
  { code: "ru", label: "Russe" },
  { code: "uk", label: "Ukrainien" },
  { code: "ja", label: "Japonais" },
  { code: "zh", label: "Chinois" },
  { code: "ko", label: "Coréen" },
  { code: "hi", label: "Hindi" },
];

export function languageLabel(code?: string): string | undefined {
  if (!code) return undefined;
  const base = code.toLowerCase().split(/[-_]/)[0];
  return LANGUAGES.find((l) => l.code === base)?.label ?? code.toUpperCase();
}

/** Types MIME déduits de l'extension quand le navigateur n'en fournit pas. */
export const MIME_BY_EXTENSION: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  wma: "audio/x-ms-wma",
  amr: "audio/amr",
  aiff: "audio/aiff",
  aif: "audio/aiff",
  caf: "audio/x-caf",
  "3gp": "audio/3gpp",
  weba: "audio/webm",
  webm: "video/webm",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  mkv: "video/x-matroska",
  avi: "video/x-msvideo",
};

export const ACCEPTED_EXTENSIONS = Object.keys(MIME_BY_EXTENSION);
