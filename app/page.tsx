"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { HistoryList } from "@/components/HistoryList";
import { WaveIcon } from "@/components/Icons";
import { LockScreen } from "@/components/LockScreen";
import { TranscriptView } from "@/components/TranscriptView";
import { Uploader } from "@/components/Uploader";
import { getPassword, LOCKED_EVENT, setPassword } from "@/lib/api";
import { initLibrary, resumePolling, useLibrary } from "@/lib/store";

function openIdFromHash(): string | null {
  return /^#\/t\/([\w-]+)$/.exec(window.location.hash)?.[1] ?? null;
}

export default function App() {
  const { ready, records, config } = useLibrary();
  const [openId, setOpenId] = useState<string | null>(null);
  const [locked, setLocked] = useState(false);
  /** Transcriptions lancées ici, à ouvrir dès qu'elles sont prêtes. */
  const awaited = useRef(new Set<string>());

  useEffect(() => {
    initLibrary();
    const readHash = () => setOpenId(openIdFromHash());
    const lock = () => {
      setPassword("");
      setLocked(true);
    };
    readHash();
    window.addEventListener("hashchange", readHash);
    window.addEventListener(LOCKED_EVENT, lock);
    return () => {
      window.removeEventListener("hashchange", readHash);
      window.removeEventListener(LOCKED_EVENT, lock);
    };
  }, []);

  useEffect(() => {
    if (config?.passwordRequired && !getPassword()) setLocked(true);
  }, [config]);

  // Empêche de fermer l'onglet par mégarde pendant l'envoi d'un fichier.
  const sending = records.some((record) => record.status === "uploading" || record.status === "submitting");
  useEffect(() => {
    if (!sending) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [sending]);

  // Ouvre automatiquement la transcription qu'on vient de lancer.
  useEffect(() => {
    for (const id of awaited.current) {
      const record = records.find((item) => item.id === id);
      if (!record || record.status === "error") awaited.current.delete(id);
      else if (record.status === "done") {
        awaited.current.delete(id);
        if (!openId) window.location.hash = `#/t/${id}`;
      }
    }
  }, [records, openId]);

  const opened = records.find((record) => record.id === openId && record.status === "done");

  useEffect(() => {
    if (opened) window.scrollTo(0, 0);
  }, [opened?.id]);

  // Lien vers une transcription supprimée ou inconnue : retour à l'accueil.
  useEffect(() => {
    if (ready && openId && !records.some((record) => record.id === openId)) window.location.hash = "";
  }, [ready, openId, records]);

  const onCreated = useCallback((ids: string[]) => {
    if (ids.length === 1) awaited.current.add(ids[0]);
  }, []);

  return (
    <>
      <header className="topbar">
        <a className="brand" href="#/">
          <span className="brand-mark">
            <WaveIcon size={17} />
          </span>
          Verbatim
        </a>
      </header>

      {locked ? (
        <LockScreen
          onUnlock={() => {
            setLocked(false);
            resumePolling();
          }}
        />
      ) : opened ? (
        <TranscriptView key={opened.id} record={opened} />
      ) : (
        <main className="page narrow">
          <div className="hero">
            <h1>Vos enregistrements, transcrits et attribués à chaque voix</h1>
            <p>
              Déposez un vocal, une réunion ou un entretien — même de plus d'une heure. Le texte arrive découpé par
              intervenant ; il ne reste qu'à donner un nom à chaque voix.
            </p>
          </div>
          <Uploader config={config} onCreated={onCreated} />
          <HistoryList records={records} ready={ready} />
        </main>
      )}
    </>
  );
}
