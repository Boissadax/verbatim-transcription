"use client";

import { formatBytes, formatDate, formatDuration } from "@/lib/format";
import { deleteRecord, retryJob } from "@/lib/store";
import type { TranscriptRecord } from "@/lib/types";
import { TrashIcon } from "./Icons";

function remove(record: TranscriptRecord) {
  const running = record.status !== "done" && record.status !== "error";
  const question = running
    ? `Annuler la transcription de « ${record.title} » ?`
    : `Supprimer définitivement « ${record.title} » ?`;
  if (window.confirm(question)) deleteRecord(record.id);
}

function Job({ record }: { record: TranscriptRecord }) {
  const done = record.status === "done";
  const meta = [formatDate(record.createdAt)];
  if (record.duration) meta.push(formatDuration(record.duration));
  else meta.push(formatBytes(record.fileSize));
  if (done && record.speakers.length > 0) {
    meta.push(`${record.speakers.length} intervenant${record.speakers.length > 1 ? "s" : ""}`);
  }
  const preview = done
    ? record.segments
        .slice(0, 3)
        .map((segment) => segment.text)
        .join(" ")
        .slice(0, 260)
    : "";

  return (
    <li className={`card job${done ? " clickable" : ""}`}>
      {done ? (
        <a className="job-title" href={`#/t/${record.id}`}>
          {record.title}
        </a>
      ) : (
        <span className="job-title" style={{ pointerEvents: "none" }}>
          {record.title}
        </span>
      )}
      <div className="job-actions">
        {record.status === "error" && (
          <button className="btn small" type="button" onClick={() => retryJob(record.id)}>
            Réessayer
          </button>
        )}
        <button
          className="icon-btn"
          type="button"
          title={done || record.status === "error" ? "Supprimer" : "Annuler"}
          aria-label={`${done || record.status === "error" ? "Supprimer" : "Annuler"} ${record.title}`}
          onClick={() => remove(record)}
        >
          <TrashIcon size={17} />
        </button>
      </div>
      <div className="job-meta">{meta.join(" · ")}</div>

      {record.status === "uploading" && (
        <div className="job-status" role="status">
          Envoi du fichier… {record.progress} % — gardez cette page ouverte
          <div className="bar">
            <i style={{ width: `${record.progress}%` }} />
          </div>
        </div>
      )}
      {record.status === "submitting" && (
        <div className="job-status" role="status">
          Préparation de la transcription…
          <div className="bar indeterminate">
            <i />
          </div>
        </div>
      )}
      {record.status === "processing" && (
        <div className="job-status" role="status">
          Transcription en cours… Vous pouvez fermer cette page : elle reprendra à votre retour.
          <div className="bar indeterminate">
            <i />
          </div>
        </div>
      )}
      {record.status === "error" && (
        <div className="job-status error" role="alert">
          {record.error || "Une erreur est survenue."}
        </div>
      )}
      {done && (
        <div className="job-preview">{preview || "Aucune parole détectée dans cet enregistrement."}</div>
      )}
    </li>
  );
}

export function HistoryList({ records, ready }: { records: TranscriptRecord[]; ready: boolean }) {
  if (!ready) return null;
  return (
    <section>
      <h2 className="section-title">Vos transcriptions</h2>
      {records.length === 0 ? (
        <p className="empty">
          Rien pour l'instant. Vos transcriptions seront conservées ici, dans ce navigateur uniquement.
        </p>
      ) : (
        <ul className="history">
          {records.map((record) => (
            <Job key={record.id} record={record} />
          ))}
        </ul>
      )}
    </section>
  );
}
