/** Un mot horodaté. Temps en millisecondes. */
export type Word = { t: string; s: number; e: number };

/** Un paragraphe prononcé par un seul intervenant. Temps en millisecondes. */
export type Segment = {
  id: string;
  speaker: string;
  start: number;
  end: number;
  text: string;
  /** Absent quand le texte a été corrigé à la main. */
  words?: Word[];
};

export type Speaker = {
  id: string;
  name: string;
  /** Index dans la palette de couleurs. */
  color: number;
};

export type JobOptions = {
  /** "auto" ou un code langue ("fr", "en"…). */
  language: string;
  /** 0 = détection automatique. */
  speakers: number;
  /** Conserver les hésitations (« euh », « hum »). */
  disfluencies: boolean;
};

export type JobStatus = "uploading" | "submitting" | "processing" | "done" | "error";

export type TranscriptRecord = {
  id: string;
  title: string;
  fileName: string;
  fileSize: number;
  createdAt: number;
  status: JobStatus;
  /** Progression de l'envoi, de 0 à 100. */
  progress: number;
  error?: string;
  /** Identifiant de la transcription chez AssemblyAI. */
  remoteId?: string;
  /** URL du fichier temporaire dans Vercel Blob (supprimé une fois transcrit). */
  blobUrl?: string;
  options: JobOptions;
  speakers: Speaker[];
  segments: Segment[];
  /** Durée de l'audio, en secondes. */
  duration?: number;
  language?: string;
  /** L'audio est-il conservé dans ce navigateur pour la réécoute ? */
  hasAudio: boolean;
};

/** Résultat normalisé renvoyé par /api/transcripts/[id]. */
export type RemoteTranscript =
  | { status: "queued" | "processing" }
  | { status: "error"; error: string }
  | {
      status: "completed";
      segments: Segment[];
      duration: number;
      language?: string;
    };

export type AppConfig = {
  passwordRequired: boolean;
  transcriptionReady: boolean;
  storageReady: boolean;
  blobAccess: "private" | "public" | "auto";
  maxFileBytes: number;
};
