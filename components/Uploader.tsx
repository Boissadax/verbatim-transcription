"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";
import { ACCEPTED_EXTENSIONS, LANGUAGES } from "@/lib/constants";
import { formatBytes } from "@/lib/format";
import { contentTypeOf, createJob } from "@/lib/store";
import type { AppConfig, JobOptions } from "@/lib/types";
import { UploadIcon } from "./Icons";

const OPTIONS_KEY = "verbatim.options";
const DEFAULT_OPTIONS: JobOptions = { language: "auto", speakers: 0, disfluencies: false };
const ACCEPT = ["audio/*", "video/*", ...ACCEPTED_EXTENSIONS.map((extension) => `.${extension}`)].join(",");

type Props = {
  config: AppConfig | null;
  onCreated: (ids: string[]) => void;
};

export function Uploader({ config, onCreated }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [options, setOptions] = useState<JobOptions>(DEFAULT_OPTIONS);
  const [over, setOver] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) || "null");
      if (saved) setOptions({ ...DEFAULT_OPTIONS, ...saved });
    } catch {
      // Préférences illisibles : on garde les valeurs par défaut.
    }
  }, []);

  function change(patch: Partial<JobOptions>) {
    const next = { ...options, ...patch };
    setOptions(next);
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(next));
    } catch {
      // Sans importance.
    }
  }

  const missing: string[] = [];
  if (config && !config.transcriptionReady) missing.push("ASSEMBLYAI_API_KEY");
  if (config && !config.storageReady) missing.push("BLOB_READ_WRITE_TOKEN");
  const disabled = !config || missing.length > 0;
  const maxBytes = config?.maxFileBytes ?? Infinity;

  function accept(files: File[]) {
    const problems: string[] = [];
    const created: string[] = [];
    for (const file of files) {
      if (!contentTypeOf(file)) {
        problems.push(`« ${file.name} » n'est pas un fichier audio ou vidéo reconnu.`);
      } else if (file.size === 0) {
        problems.push(`« ${file.name} » est vide.`);
      } else if (file.size > maxBytes) {
        problems.push(`« ${file.name} » dépasse la taille maximale (${formatBytes(maxBytes)}).`);
      } else {
        created.push(createJob(file, options));
      }
    }
    setErrors(problems);
    if (created.length > 0) onCreated(created);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    if (!disabled) accept([...event.dataTransfer.files]);
  }

  return (
    <section className="card uploader" aria-label="Nouvelle transcription">
      <div className="options">
        <label className="field">
          Langue
          <select value={options.language} onChange={(event) => change({ language: event.target.value })}>
            {LANGUAGES.map((language) => (
              <option key={language.code} value={language.code}>
                {language.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Nombre d'intervenants
          <select value={options.speakers} onChange={(event) => change({ speakers: Number(event.target.value) })}>
            <option value={0}>Détection automatique</option>
            {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={options.disfluencies}
            onChange={(event) => change({ disfluencies: event.target.checked })}
          />
          Garder les hésitations (« euh », « hum »)
        </label>
      </div>

      <button
        type="button"
        className={`dropzone${over ? " over" : ""}`}
        disabled={disabled}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span className="dropzone-icon">
          <UploadIcon size={22} />
        </span>
        <strong>Déposez un enregistrement ou cliquez pour le choisir</strong>
        <span>MP3, M4A, WAV, OGG, Opus, MP4… une heure ou plus, jusqu'à {formatBytes(maxBytes === Infinity ? 2 * 1024 ** 3 : maxBytes)}</span>
      </button>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        onChange={(event) => {
          accept([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />

      {missing.length > 0 && (
        <div className="notice" role="status">
          <strong>Configuration à terminer.</strong> Ajoutez dans Vercel (Settings → Environment Variables), puis
          redéployez :
          <ul>
            {missing.map((name) => (
              <li key={name}>
                <code>{name}</code>
                {name === "BLOB_READ_WRITE_TOKEN" && " — créé automatiquement en connectant un store Blob (onglet Storage)"}
              </li>
            ))}
          </ul>
        </div>
      )}
      {errors.length > 0 && (
        <div className="notice error" role="alert">
          {errors.map((message) => (
            <div key={message}>{message}</div>
          ))}
        </div>
      )}
    </section>
  );
}
