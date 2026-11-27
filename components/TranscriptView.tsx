"use client";

import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from "react";
import { languageLabel } from "@/lib/constants";
import {
  downloadFile,
  groupTurns,
  safeFileName,
  toJson,
  toMarkdown,
  toSrt,
  toText,
  toVtt,
} from "@/lib/export";
import { formatDate, formatDuration, formatTime } from "@/lib/format";
import { newSpeaker, pruneSpeakers, speakerStats, type SpeakerStats } from "@/lib/speakers";
import { deleteRecord, getAudio, updateRecord } from "@/lib/store";
import type { Segment, Speaker, TranscriptRecord } from "@/lib/types";
import {
  BackIcon,
  FollowIcon,
  ForwardIcon,
  PauseIcon,
  PencilIcon,
  PlayIcon,
  RewindIcon,
  TrashIcon,
  UserIcon,
} from "./Icons";

const NEW_SPEAKER = "__new__";
const NO_SPEAKERS: Speaker[] = [];
const RATES = [1, 1.25, 1.5, 2, 0.75];

// --- Un paragraphe ---------------------------------------------------------

type SegmentProps = {
  segment: Segment;
  active: boolean;
  /** Position de lecture, ou -1 si ce paragraphe n'est pas en cours de lecture. */
  currentMs: number;
  playable: boolean;
  menuOpen: boolean;
  /** Intervenants proposés dans le menu (vide tant que le menu est fermé). */
  menuSpeakers: Speaker[];
  onSeek: (ms: number) => void;
  onToggleMenu: (segmentId: string) => void;
  onReassign: (segmentId: string, speakerId: string) => void;
  onSaveText: (segmentId: string, text: string) => void;
};

const SegmentView = memo(function SegmentView({
  segment,
  active,
  currentMs,
  playable,
  menuOpen,
  menuSpeakers,
  onSeek,
  onToggleMenu,
  onReassign,
  onSaveText,
}: SegmentProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  function startEditing() {
    setDraft(segment.text);
    setEditing(true);
  }

  function save() {
    if (draft.trim() !== segment.text) onSaveText(segment.id, draft);
    setEditing(false);
  }

  function onEditorKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") setEditing(false);
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save();
  }

  function onTextClick(event: MouseEvent<HTMLElement>) {
    if (!playable || window.getSelection()?.toString()) return;
    const target = (event.target as HTMLElement).closest<HTMLElement>("[data-s]");
    if (target) onSeek(Number(target.dataset.s));
  }

  if (editing) {
    return (
      <div className="seg" id={`seg-${segment.id}`} style={{ paddingRight: 12 }}>
        <textarea
          className="edit-area"
          autoFocus
          value={draft}
          aria-label="Texte du passage"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onEditorKey}
        />
        <div className="edit-actions">
          <button className="btn small primary" type="button" onClick={save}>
            Enregistrer
          </button>
          <button className="btn small ghost" type="button" onClick={() => setEditing(false)}>
            Annuler
          </button>
        </div>
      </div>
    );
  }

  let now = -1;
  if (active && segment.words) {
    for (let index = 0; index < segment.words.length; index += 1) {
      if (segment.words[index].s <= currentMs) now = index;
      else break;
    }
  }

  const className = ["seg", active && "active", playable && "playable", menuOpen && "menu-open"]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={className} id={`seg-${segment.id}`}>
      <p onClick={onTextClick}>
        {segment.words ? (
          segment.words.map((word, index) => (
            <Fragment key={index}>
              <span className={index === now ? "w now" : "w"} data-s={word.s}>
                {word.t}
              </span>{" "}
            </Fragment>
          ))
        ) : (
          <span className="plain" data-s={segment.start}>
            {segment.text}
          </span>
        )}
      </p>

      <div className="seg-tools">
        <button
          className="icon-btn"
          type="button"
          data-menu-button
          title="Attribuer ce passage à un autre intervenant"
          aria-label="Attribuer ce passage à un autre intervenant"
          aria-expanded={menuOpen}
          onClick={() => onToggleMenu(segment.id)}
        >
          <UserIcon size={16} />
        </button>
        <button
          className="icon-btn"
          type="button"
          title="Corriger le texte"
          aria-label="Corriger le texte de ce passage"
          onClick={startEditing}
        >
          <PencilIcon size={16} />
        </button>
      </div>

      {menuOpen && (
        <div className="menu" role="menu">
          <div className="menu-label">Attribuer ce passage à</div>
          {menuSpeakers.map((speaker) => (
            <button
              key={speaker.id}
              type="button"
              role="menuitem"
              className={`sp-${speaker.color}`}
              onClick={() => onReassign(segment.id, speaker.id)}
            >
              <span className="dot" />
              {speaker.name.trim() || "Intervenant"}
            </button>
          ))}
          <button type="button" role="menuitem" onClick={() => onReassign(segment.id, NEW_SPEAKER)}>
            + Nouvel intervenant
          </button>
        </div>
      )}
    </div>
  );
});

// --- En-tête d'une prise de parole -----------------------------------------

type TurnHeadProps = {
  speaker: Speaker;
  stamp: string;
  start: number;
  playable: boolean;
  onRename: (speakerId: string, name: string) => void;
  onSeek: (ms: number) => void;
};

const TurnHead = memo(function TurnHead({ speaker, stamp, start, playable, onRename, onSeek }: TurnHeadProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const cancelled = useRef(false);

  function commit() {
    if (!cancelled.current && draft.trim() && draft.trim() !== speaker.name) onRename(speaker.id, draft.trim());
    setEditing(false);
  }

  return (
    <div className="turn-head">
      {editing ? (
        <input
          className="chip-input"
          autoFocus
          value={draft}
          aria-label="Nom de l'intervenant"
          onFocus={(event) => event.target.select()}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") {
              cancelled.current = true;
              event.currentTarget.blur();
            }
          }}
        />
      ) : (
        <button
          className="speaker-chip"
          type="button"
          title="Renommer cet intervenant (appliqué partout)"
          onClick={() => {
            cancelled.current = false;
            setDraft(speaker.name);
            setEditing(true);
          }}
        >
          <span className="dot" />
          {speaker.name.trim() || "Intervenant"}
        </button>
      )}
      <button
        className="stamp"
        type="button"
        disabled={!playable}
        title={playable ? "Écouter à partir d'ici" : undefined}
        onClick={() => onSeek(start)}
      >
        {stamp}
      </button>
    </div>
  );
});

// --- Panneau des intervenants ----------------------------------------------

type SpeakerPanelProps = {
  speakers: Speaker[];
  stats: Map<string, SpeakerStats>;
  playable: boolean;
  onRename: (speakerId: string, name: string) => void;
  onMerge: (fromId: string, intoId: string) => void;
  onSample: (start: number, end: number) => void;
};

function SpeakerPanel({ speakers, stats, playable, onRename, onMerge, onSample }: SpeakerPanelProps) {
  function merge(from: Speaker, intoId: string) {
    const into = speakers.find((speaker) => speaker.id === intoId);
    if (!into) return;
    const question = `Fusionner « ${from.name} » avec « ${into.name} » ? Tous ses passages lui seront attribués.`;
    if (window.confirm(question)) onMerge(from.id, into.id);
  }

  return (
    <section className="card panel panel-speakers">
      <h2>Intervenants</h2>
      <p className="panel-hint">
        {playable
          ? "Écoutez un extrait pour reconnaître la voix, puis saisissez le nom : il est appliqué partout."
          : "Saisissez un nom : il est appliqué à toute la transcription."}
      </p>
      <ul className="speaker-list">
        {speakers.map((speaker) => {
          const stat = stats.get(speaker.id);
          return (
            <li key={speaker.id} className={`speaker-row sp-${speaker.color}`}>
              <button
                className="sample-btn"
                type="button"
                disabled={!playable || !stat}
                title="Écouter un extrait de cette voix"
                aria-label={`Écouter un extrait de ${speaker.name}`}
                onClick={() => stat && onSample(stat.sampleStart, stat.sampleEnd)}
              >
                {playable ? <PlayIcon size={14} /> : <span className="dot" />}
              </button>
              <input
                className="speaker-name"
                value={speaker.name}
                placeholder="Nom de l'intervenant"
                aria-label={`Nom de ${speaker.name || "l'intervenant"}`}
                onFocus={(event) => event.target.select()}
                onChange={(event) => onRename(speaker.id, event.target.value)}
              />
              <div className="speaker-sub">
                <span className="share">
                  <i style={{ width: `${Math.round((stat?.share ?? 0) * 100)}%` }} />
                </span>
                <span>
                  {Math.round((stat?.share ?? 0) * 100)} % · {formatDuration((stat?.ms ?? 0) / 1000)}
                </span>
                {speakers.length > 1 && (
                  <select
                    className="merge-select"
                    value=""
                    aria-label={`Fusionner ${speaker.name} avec un autre intervenant`}
                    onChange={(event) => merge(speaker, event.target.value)}
                  >
                    <option value="" disabled>
                      Fusionner…
                    </option>
                    {speakers
                      .filter((other) => other.id !== speaker.id)
                      .map((other) => (
                        <option key={other.id} value={other.id}>
                          avec {other.name.trim() || "Intervenant"}
                        </option>
                      ))}
                  </select>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// --- Vue complète ----------------------------------------------------------

export function TranscriptView({ record }: { record: TranscriptRecord }) {
  const id = record.id;
  const audio = useRef<HTMLAudioElement>(null);
  const stopAt = useRef<number | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [mediaMs, setMediaMs] = useState(0);
  const [rate, setRate] = useState(1);
  const [follow, setFollow] = useState(true);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [timestamps, setTimestamps] = useState(true);
  const [toast, setToast] = useState("");

  // Audio conservé dans le navigateur.
  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    getAudio(id).then((blob) => {
      if (cancelled || !blob) return;
      url = URL.createObjectURL(blob);
      setAudioUrl(url);
    });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
      setAudioUrl(null);
    };
  }, [id]);

  const playable = audioUrl !== null;
  const totalMs = mediaMs || (record.duration ?? 0) * 1000;
  const long = totalMs >= 3_600_000;

  // Suivi fluide de la position pendant la lecture.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = -1000;
    const loop = () => {
      const element = audio.current;
      if (element) {
        const ms = element.currentTime * 1000;
        if (stopAt.current !== null && ms >= stopAt.current) {
          stopAt.current = null;
          element.pause();
        }
        if (Math.abs(ms - last) >= 90) {
          last = ms;
          setCurrentMs(ms);
        }
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const seek = useCallback((ms: number) => {
    const element = audio.current;
    if (!element) return;
    stopAt.current = null;
    element.currentTime = ms / 1000;
    setCurrentMs(ms);
    element.play().catch(() => {});
  }, []);

  const playSample = useCallback(
    (start: number, end: number) => {
      seek(start);
      stopAt.current = Math.min(end, start + 12_000);
    },
    [seek],
  );

  const toggle = useCallback(() => {
    const element = audio.current;
    if (!element) return;
    stopAt.current = null;
    if (element.paused) element.play().catch(() => {});
    else element.pause();
  }, []);

  function skip(deltaMs: number) {
    const element = audio.current;
    if (!element) return;
    const target = Math.max(0, Math.min(totalMs || Infinity, element.currentTime * 1000 + deltaMs));
    element.currentTime = target / 1000;
    setCurrentMs(target);
  }

  function nextRate() {
    const next = RATES[(RATES.indexOf(rate) + 1) % RATES.length];
    setRate(next);
    if (audio.current) audio.current.playbackRate = next;
  }

  // Barre d'espace : lecture / pause.
  useEffect(() => {
    if (!playable) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.code !== "Space" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, button, a, [contenteditable]")) return;
      event.preventDefault();
      toggle();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [playable, toggle]);

  // Fermeture du menu d'attribution.
  useEffect(() => {
    if (!menuFor) return;
    const onDown = (event: globalThis.MouseEvent) => {
      if (!(event.target as Element).closest(".menu, [data-menu-button]")) setMenuFor(null);
    };
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setMenuFor(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuFor]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 2200);
    return () => clearTimeout(timer);
  }, [toast]);

  // Paragraphe en cours de lecture.
  const segments = record.segments;
  const activeId = useMemo(() => {
    if (!playable || (currentMs === 0 && !playing)) return null;
    let low = 0;
    let high = segments.length - 1;
    let found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (segments[middle].start <= currentMs) {
        found = middle;
        low = middle + 1;
      } else {
        high = middle - 1;
      }
    }
    return found >= 0 ? segments[found].id : null;
  }, [segments, currentMs, playable, playing]);

  useEffect(() => {
    if (!follow || !playing || !activeId) return;
    const element = document.getElementById(`seg-${activeId}`);
    if (!element) return;
    const box = element.getBoundingClientRect();
    if (box.top >= 70 && box.bottom <= window.innerHeight - 150) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    element.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
  }, [activeId, follow, playing]);

  // --- Modifications -------------------------------------------------------

  const rename = useCallback(
    (speakerId: string, name: string) =>
      updateRecord(id, (current) => ({
        speakers: current.speakers.map((speaker) => (speaker.id === speakerId ? { ...speaker, name } : speaker)),
      })),
    [id],
  );

  const reassign = useCallback(
    (segmentId: string, target: string) => {
      updateRecord(id, (current) => {
        let speakers = current.speakers;
        let speakerId = target;
        if (target === NEW_SPEAKER) {
          const created = newSpeaker(speakers);
          speakers = [...speakers, created];
          speakerId = created.id;
        }
        const next = current.segments.map((segment) =>
          segment.id === segmentId ? { ...segment, speaker: speakerId } : segment,
        );
        return { segments: next, speakers: pruneSpeakers(speakers, next) };
      });
      setMenuFor(null);
    },
    [id],
  );

  const merge = useCallback(
    (fromId: string, intoId: string) =>
      updateRecord(id, (current) => {
        const next = current.segments.map((segment) =>
          segment.speaker === fromId ? { ...segment, speaker: intoId } : segment,
        );
        return { segments: next, speakers: pruneSpeakers(current.speakers, next) };
      }),
    [id],
  );

  const saveText = useCallback(
    (segmentId: string, text: string) =>
      updateRecord(id, (current) => {
        const clean = text.trim();
        const next = clean
          ? current.segments.map((segment) =>
              segment.id === segmentId ? { ...segment, text: clean, words: undefined } : segment,
            )
          : current.segments.filter((segment) => segment.id !== segmentId);
        return { segments: next, speakers: pruneSpeakers(current.speakers, next) };
      }),
    [id],
  );

  const toggleMenu = useCallback(
    (segmentId: string) => setMenuFor((open) => (open === segmentId ? null : segmentId)),
    [],
  );

  // --- Affichage -----------------------------------------------------------

  const turns = useMemo(() => groupTurns(segments), [segments]);
  const stats = useMemo(() => speakerStats(segments), [segments]);
  const speakerById = useMemo(
    () => new Map(record.speakers.map((speaker) => [speaker.id, speaker])),
    [record.speakers],
  );
  const menuSegment = menuFor ? segments.find((segment) => segment.id === menuFor) : undefined;
  const menuSpeakers = useMemo(
    () => (menuSegment ? record.speakers.filter((speaker) => speaker.id !== menuSegment.speaker) : NO_SPEAKERS),
    [menuSegment, record.speakers],
  );

  const fileBase = safeFileName(record.title);

  async function copy() {
    try {
      await navigator.clipboard.writeText(toText(record, timestamps));
      setToast("Transcription copiée");
    } catch {
      setToast("Copie impossible dans ce navigateur");
    }
  }

  function remove() {
    if (!window.confirm(`Supprimer définitivement « ${record.title} » ?`)) return;
    window.location.hash = "";
    deleteRecord(id);
  }

  const meta = [formatDate(record.createdAt)];
  if (record.duration) meta.push(formatDuration(record.duration));
  const language = languageLabel(record.language);
  if (language) meta.push(language);

  return (
    <main className="page">
      <div className="doc-head">
        <a className="btn ghost small" href="#/" style={{ marginTop: 4 }}>
          <BackIcon size={16} />
          Toutes les transcriptions
        </a>
      </div>
      <div className="doc-head">
        <div className="doc-head-main">
          <textarea
            className="title-input"
            rows={1}
            value={record.title}
            aria-label="Titre de la transcription"
            onChange={(event) => updateRecord(id, { title: event.target.value.replace(/\n/g, " ") })}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
          <div className="doc-meta">{meta.join(" · ")}</div>
        </div>
        <button className="btn ghost danger small" type="button" onClick={remove}>
          <TrashIcon size={16} />
          Supprimer
        </button>
      </div>

      <div className="layout">
        <div>
          <article className="card transcript">
            {turns.length === 0 && <p className="empty">Aucune parole détectée dans cet enregistrement.</p>}
            {turns.map((turn) => {
              const speaker = speakerById.get(turn.speaker) ?? { id: turn.speaker, name: "Intervenant", color: 9 };
              return (
                <section key={turn.segments[0].id} className={`turn sp-${speaker.color}`}>
                  <TurnHead
                    speaker={speaker}
                    stamp={formatTime(turn.start, long)}
                    start={turn.start}
                    playable={playable}
                    onRename={rename}
                    onSeek={seek}
                  />
                  {turn.segments.map((segment) => {
                    const active = segment.id === activeId;
                    const menuOpen = segment.id === menuFor;
                    return (
                      <SegmentView
                        key={segment.id}
                        segment={segment}
                        active={active}
                        currentMs={active ? currentMs : -1}
                        playable={playable}
                        menuOpen={menuOpen}
                        menuSpeakers={menuOpen ? menuSpeakers : NO_SPEAKERS}
                        onSeek={seek}
                        onToggleMenu={toggleMenu}
                        onReassign={reassign}
                        onSaveText={saveText}
                      />
                    );
                  })}
                </section>
              );
            })}
          </article>

          {playable ? (
            <div className="card player">
              <audio
                ref={audio}
                src={audioUrl ?? undefined}
                preload="metadata"
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onEnded={() => setPlaying(false)}
                onTimeUpdate={(event) => {
                  if (event.currentTarget.paused) setCurrentMs(event.currentTarget.currentTime * 1000);
                }}
                onDurationChange={(event) => {
                  const seconds = event.currentTarget.duration;
                  if (Number.isFinite(seconds)) setMediaMs(seconds * 1000);
                }}
              />
              <button
                className="play-btn"
                type="button"
                onClick={toggle}
                aria-label={playing ? "Pause" : "Lecture"}
                title="Lecture / pause (barre d'espace)"
              >
                {playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <button
                className="icon-btn hide-mobile"
                type="button"
                onClick={() => skip(-10_000)}
                aria-label="Reculer de 10 secondes"
                title="Reculer de 10 s"
              >
                <RewindIcon size={17} />
              </button>
              <button
                className="icon-btn hide-mobile"
                type="button"
                onClick={() => skip(10_000)}
                aria-label="Avancer de 10 secondes"
                title="Avancer de 10 s"
              >
                <ForwardIcon size={17} />
              </button>
              <span className="player-time">{formatTime(currentMs, long)}</span>
              <input
                className="seek"
                type="range"
                min={0}
                max={Math.max(1, Math.round(totalMs))}
                step={500}
                value={Math.min(Math.round(currentMs), Math.max(1, Math.round(totalMs)))}
                aria-label="Position dans l'enregistrement"
                aria-valuetext={formatTime(currentMs, long)}
                onChange={(event) => {
                  const ms = Number(event.target.value);
                  if (audio.current) audio.current.currentTime = ms / 1000;
                  setCurrentMs(ms);
                }}
              />
              <span className="player-time">{formatTime(totalMs, long)}</span>
              <button
                className="rate-btn"
                type="button"
                onClick={nextRate}
                aria-label={`Vitesse de lecture : ${rate}×`}
                title="Vitesse de lecture"
              >
                {String(rate).replace(".", ",")}×
              </button>
              <button
                className={`icon-btn${follow ? " toggle-on" : ""}`}
                type="button"
                aria-pressed={follow}
                onClick={() => setFollow(!follow)}
                aria-label="Faire défiler le texte pendant la lecture"
                title="Faire défiler le texte pendant la lecture"
              >
                <FollowIcon size={17} />
              </button>
            </div>
          ) : (
            <p className="no-audio">
              L'audio n'est pas disponible dans ce navigateur : la réécoute est désactivée.
            </p>
          )}
        </div>

        <aside className="side">
          {record.speakers.length > 0 && (
            <SpeakerPanel
              speakers={record.speakers}
              stats={stats}
              playable={playable}
              onRename={rename}
              onMerge={merge}
              onSample={playSample}
            />
          )}
          <section className="card panel">
            <h2>Exporter</h2>
            <label className="check" style={{ marginTop: 4 }}>
              <input
                type="checkbox"
                checked={timestamps}
                onChange={(event) => setTimestamps(event.target.checked)}
              />
              Inclure les horodatages (copie et .txt)
            </label>
            <div className="export-grid">
              <button className="btn primary wide" type="button" onClick={copy}>
                Copier la transcription
              </button>
              <button
                className="btn small"
                type="button"
                title="Texte brut"
                onClick={() => downloadFile(`${fileBase}.txt`, toText(record, timestamps), "text/plain")}
              >
                .txt
              </button>
              <button
                className="btn small"
                type="button"
                title="Markdown"
                onClick={() => downloadFile(`${fileBase}.md`, toMarkdown(record), "text/markdown")}
              >
                .md
              </button>
              <button
                className="btn small"
                type="button"
                title="Sous-titres SubRip"
                onClick={() => downloadFile(`${fileBase}.srt`, toSrt(record), "application/x-subrip")}
              >
                .srt
              </button>
              <button
                className="btn small"
                type="button"
                title="Sous-titres WebVTT"
                onClick={() => downloadFile(`${fileBase}.vtt`, toVtt(record), "text/vtt")}
              >
                .vtt
              </button>
              <button
                className="btn small"
                type="button"
                title="Données structurées"
                onClick={() => downloadFile(`${fileBase}.json`, toJson(record), "application/json")}
              >
                .json
              </button>
            </div>
          </section>
        </aside>
      </div>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}
