"use client";

import { upload } from "@vercel/blob/client";
import { useSyncExternalStore } from "react";
import { api, ApiError, getPassword } from "./api";
import { MIME_BY_EXTENSION } from "./constants";
import { loadAudio, loadRecords, removeAudio, removeRecord, saveAudio, saveRecord } from "./db";
import { speakersFromSegments } from "./speakers";
import type { AppConfig, JobOptions, RemoteTranscript, TranscriptRecord } from "./types";

type LibraryState = {
  /** L'historique local a été chargé. */
  ready: boolean;
  records: TranscriptRecord[];
  config: AppConfig | null;
};

const INITIAL: LibraryState = { ready: false, records: [], config: null };

let state = INITIAL;
const listeners = new Set<() => void>();

function setState(patch: Partial<LibraryState>) {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLibrary(): LibraryState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => INITIAL,
  );
}

const findRecord = (id: string) => state.records.find((record) => record.id === id);

// --- Persistance -----------------------------------------------------------

const pendingSaves = new Map<string, ReturnType<typeof setTimeout>>();

function persist(id: string, immediate = false) {
  clearTimeout(pendingSaves.get(id));
  const write = () => {
    pendingSaves.delete(id);
    const record = findRecord(id);
    if (record) saveRecord(record).catch(() => {});
  };
  if (immediate) write();
  else pendingSaves.set(id, setTimeout(write, 300));
}

function flushPendingSaves() {
  for (const id of [...pendingSaves.keys()]) persist(id, true);
}

type Patch = Partial<TranscriptRecord> | ((record: TranscriptRecord) => Partial<TranscriptRecord>);

export function updateRecord(id: string, patch: Patch, options: { save?: boolean } = {}) {
  const current = findRecord(id);
  if (!current) return;
  const changes = typeof patch === "function" ? patch(current) : patch;
  const next = { ...current, ...changes };
  setState({ records: state.records.map((record) => (record.id === id ? next : record)) });
  if (options.save !== false) persist(id);
}

// --- Démarrage -------------------------------------------------------------

let started = false;

export async function initLibrary() {
  if (started) return;
  started = true;
  window.addEventListener("pagehide", flushPendingSaves);

  refreshConfig();

  let records: TranscriptRecord[] = [];
  try {
    records = await loadRecords();
  } catch {
    // IndexedDB indisponible : l'application reste utilisable sans historique.
  }
  records.sort((a, b) => b.createdAt - a.createdAt);

  // Un envoi ne survit pas à la fermeture de l'onglet : on le signale.
  records = records.map((record) =>
    record.status === "uploading" || record.status === "submitting"
      ? { ...record, status: "error", error: "L'envoi a été interrompu avant la fin." }
      : record,
  );
  setState({ ready: true, records });
  for (const record of records) {
    if (record.status === "error") persist(record.id);
  }
  resumePolling();
}

export async function refreshConfig() {
  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    if (response.ok) setState({ config: (await response.json()) as AppConfig });
  } catch {
    // Hors ligne : l'historique local reste consultable.
  }
}

/** Reprend le suivi des transcriptions en cours (après rechargement ou déverrouillage). */
export function resumePolling() {
  for (const record of state.records) {
    if (record.status === "processing" && record.remoteId) startPolling(record.id);
  }
}

// --- Audio local -----------------------------------------------------------

const sessionFiles = new Map<string, Blob>();

export async function getAudio(id: string): Promise<Blob | undefined> {
  const inMemory = sessionFiles.get(id);
  if (inMemory) return inMemory;
  try {
    return await loadAudio(id);
  } catch {
    return undefined;
  }
}

// --- Envoi et transcription ------------------------------------------------

const uploads = new Map<string, AbortController>();
const pollers = new Map<string, ReturnType<typeof setTimeout>>();

const ACCESS_KEY = "verbatim.blobAccess";
type Access = "private" | "public";

export function contentTypeOf(file: { name: string; type: string }): string | undefined {
  if (/^(audio|video)\//.test(file.type) || file.type === "application/ogg") return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension];
}

function accessOrder(): Access[] {
  const configured = state.config?.blobAccess ?? "auto";
  if (configured !== "auto") return [configured];
  let remembered: string | null = null;
  try {
    remembered = localStorage.getItem(ACCESS_KEY);
  } catch {
    remembered = null;
  }
  return remembered === "public" ? ["public", "private"] : ["private", "public"];
}

/** Envoie le fichier directement du navigateur vers Vercel Blob, par morceaux. */
async function uploadAudio(id: string, file: Blob, fileName: string, contentType: string, signal: AbortSignal) {
  const cleanName = fileName.replace(/[^\w.\-]+/g, "_").slice(-80) || "audio";
  const pathname = `audio/${id}/${cleanName}`;
  const order = accessOrder();
  let firstError: unknown;

  for (const access of order) {
    let sent = 0;
    let lastPercent = -1;
    try {
      const blob = await upload(pathname, file, {
        access,
        handleUploadUrl: "/api/upload",
        multipart: true,
        contentType,
        clientPayload: JSON.stringify({ password: getPassword() }),
        abortSignal: signal,
        onUploadProgress: ({ loaded, percentage }) => {
          sent = loaded;
          const percent = Math.floor(percentage);
          if (percent === lastPercent) return;
          lastPercent = percent;
          updateRecord(id, { progress: percent }, { save: false });
        },
      });
      try {
        localStorage.setItem(ACCESS_KEY, access);
      } catch {
        // Sans importance : la détection sera refaite au prochain envoi.
      }
      return blob.url;
    } catch (error) {
      firstError ??= error;
      // Le store n'est peut-être pas du type essayé (privé / public) : si rien
      // n'est parti, on tente l'autre avant d'abandonner.
      if (signal.aborted || sent > 0) break;
    }
  }
  throw firstError;
}

function describe(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message.replace(/^Vercel Blob: /, "");
  return fallback;
}

async function runJob(id: string, file: Blob) {
  const record = findRecord(id);
  if (!record) return;
  const controller = new AbortController();
  uploads.set(id, controller);

  let blobUrl: string | undefined;
  try {
    const contentType = contentTypeOf({ name: record.fileName, type: file.type }) ?? "audio/mpeg";
    blobUrl = await uploadAudio(id, file, record.fileName, contentType, controller.signal);
    if (controller.signal.aborted) return;
    updateRecord(id, { status: "submitting", progress: 100, blobUrl });
    persist(id, true);

    const created = await api<{ id: string }>("/api/transcripts", {
      method: "POST",
      body: JSON.stringify({ blobUrl, options: record.options }),
      signal: controller.signal,
    });
    updateRecord(id, { status: "processing", remoteId: created.id });
    persist(id, true);
    startPolling(id);
  } catch (error) {
    if (controller.signal.aborted) return;
    updateRecord(id, {
      status: "error",
      error: describe(error, "L'envoi du fichier a échoué."),
      blobUrl: undefined,
    });
    if (blobUrl) deleteRemoteAudio(blobUrl);
  } finally {
    uploads.delete(id);
  }
}

function deleteRemoteAudio(url: string) {
  api("/api/audio", { method: "DELETE", body: JSON.stringify({ url }) }).catch(() => {});
}

function startPolling(id: string) {
  if (pollers.has(id)) return;
  let attempts = 0;

  const tick = async () => {
    const record = findRecord(id);
    if (!record || record.status !== "processing" || !record.remoteId) {
      pollers.delete(id);
      return;
    }
    try {
      const remote = await api<RemoteTranscript>(`/api/transcripts/${record.remoteId}`);
      if (remote.status === "completed") {
        pollers.delete(id);
        updateRecord(id, {
          status: "done",
          segments: remote.segments,
          speakers: speakersFromSegments(remote.segments),
          duration: remote.duration,
          language: remote.language,
          blobUrl: undefined,
          error: undefined,
        });
        persist(id, true);
        if (record.blobUrl) deleteRemoteAudio(record.blobUrl);
        return;
      }
      if (remote.status === "error") {
        pollers.delete(id);
        updateRecord(id, { status: "error", error: remote.error, blobUrl: undefined });
        if (record.blobUrl) deleteRemoteAudio(record.blobUrl);
        return;
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        // Verrouillé : le suivi reprendra après saisie du code d'accès.
        pollers.delete(id);
        return;
      }
      if (error instanceof ApiError && error.status === 404) {
        pollers.delete(id);
        updateRecord(id, { status: "error", error: "Transcription introuvable sur le serveur." });
        return;
      }
      // Coupure réseau passagère : on réessaie au prochain tour.
    }
    attempts += 1;
    pollers.set(id, setTimeout(tick, attempts < 20 ? 3000 : 6000));
  };

  pollers.set(id, setTimeout(tick, 1500));
}

export function createJob(file: File, options: JobOptions): string {
  const id = crypto.randomUUID();
  const record: TranscriptRecord = {
    id,
    title: file.name.replace(/\.[^.]+$/, "") || "Sans titre",
    fileName: file.name,
    fileSize: file.size,
    createdAt: Date.now(),
    status: "uploading",
    progress: 0,
    options,
    speakers: [],
    segments: [],
    hasAudio: false,
  };
  sessionFiles.set(id, file);
  setState({ records: [record, ...state.records] });
  persist(id, true);

  // Copie locale pour la réécoute ; sans gravité si le navigateur manque de place.
  saveAudio(id, file)
    .then(() => updateRecord(id, { hasAudio: true }))
    .catch(() => {});

  runJob(id, file);
  return id;
}

export async function retryJob(id: string) {
  const record = findRecord(id);
  if (!record || record.status !== "error") return;
  const file = await getAudio(id);
  if (!file) {
    updateRecord(id, { error: "Le fichier d'origine n'est plus disponible : importez-le à nouveau." });
    return;
  }
  updateRecord(id, { status: "uploading", progress: 0, error: undefined, remoteId: undefined, blobUrl: undefined });
  runJob(id, file);
}

export async function deleteRecord(id: string) {
  const record = findRecord(id);
  if (!record) return;

  uploads.get(id)?.abort();
  uploads.delete(id);
  clearTimeout(pollers.get(id));
  pollers.delete(id);
  clearTimeout(pendingSaves.get(id));
  pendingSaves.delete(id);
  sessionFiles.delete(id);

  setState({ records: state.records.filter((item) => item.id !== id) });
  await Promise.allSettled([removeRecord(id), removeAudio(id)]);

  if (record.blobUrl) deleteRemoteAudio(record.blobUrl);
  if (record.remoteId) api(`/api/transcripts/${record.remoteId}`, { method: "DELETE" }).catch(() => {});
}
