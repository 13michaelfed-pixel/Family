import { useEffect, useRef, useState } from "react";
import { Eye, Pause, Pencil, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { MEDIA_BUCKET, supabase } from "./supabase";
import type { ChatCopy } from "./copy";
import type { ChatMessage } from "./types";

// ── Подписанные ссылки на приватные файлы (кэш на 50 минут) ──
const urlCache = new Map<string, { url: string; exp: number }>();

function useSignedUrl(path: string | null) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!path) return;
    const hit = urlCache.get(path);
    if (hit && hit.exp > Date.now()) {
      setUrl(hit.url);
      return;
    }
    let off = false;
    supabase.storage.from(MEDIA_BUCKET).createSignedUrl(path, 3600).then(({ data }) => {
      if (off || !data) return;
      urlCache.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
      setUrl(data.signedUrl);
    });
    return () => {
      off = true;
    };
  }, [path]);
  return url;
}

const clock = (sec: number) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function formatBytes(n: number | null) {
  if (!n) return "";
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function VoicePlayer({ url, durationMs, tr }: { url: string; durationMs: number | null; tr: ChatCopy }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState((durationMs ?? 0) / 1000);
  return (
    <div className="voice">
      <button
        type="button"
        className="voice-btn"
        aria-label={playing ? tr.pause : tr.play}
        onClick={() => (playing ? audio.current?.pause() : void audio.current?.play())}
      >
        {playing ? <Pause size={18} /> : <Play size={18} />}
      </button>
      <input
        type="range"
        min={0}
        max={dur || 1}
        step={0.1}
        value={Math.min(pos, dur || 1)}
        onChange={e => {
          if (audio.current) audio.current.currentTime = Number(e.target.value);
        }}
      />
      <span className="voice-time">{clock(playing || pos > 0 ? pos : dur)}</span>
      <audio
        ref={audio}
        src={url}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setPos(0);
        }}
        onTimeUpdate={e => setPos(e.currentTarget.currentTime)}
        onLoadedMetadata={e => {
          if (Number.isFinite(e.currentTarget.duration)) setDur(e.currentTarget.duration);
        }}
      />
    </div>
  );
}

function VideoNote({ url }: { url: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) {
      v.muted = false;
      void v.play();
    } else v.pause();
  };
  return (
    <div className="vnote" role="button" tabIndex={0} onClick={toggle} onKeyDown={e => e.key === "Enter" && toggle()}>
      <video
        ref={video}
        src={`${url}#t=0.1`}
        playsInline
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      {!playing && (
        <span className="vnote-play">
          <Play size={26} />
        </span>
      )}
    </div>
  );
}

function Media({ m, url, tr, onLayout }: { m: ChatMessage; url: string | null; tr: ChatCopy; onLayout: () => void }) {
  const [broken, setBroken] = useState(false);
  if (!m.media_path) return null;
  if (!url) return <div className="media-skeleton" />;
  switch (m.kind) {
    case "voice":
      return <VoicePlayer url={url} durationMs={m.media_duration_ms} tr={tr} />;
    case "video_note":
      return <VideoNote url={url} />;
    case "image":
      return (
        <div className="media-box">
          {broken ? (
            // например HEIC в браузере без поддержки: оригинал всё равно доступен
            <a className="media-link" href={url} target="_blank" rel="noreferrer">{tr.openOriginal}</a>
          ) : (
            <a href={url} target="_blank" rel="noreferrer">
              <img className="media-img" src={url} alt={m.media_name ?? ""} loading="lazy" onLoad={onLayout} onError={() => setBroken(true)} />
            </a>
          )}
          <span className="media-size">{tr.original} · {formatBytes(m.media_bytes)}</span>
        </div>
      );
    case "video":
      return (
        <div className="media-box">
          <video className="media-video" src={`${url}#t=0.1`} controls playsInline preload="metadata" onLoadedMetadata={onLayout} />
          <span className="media-size">{tr.original} · {formatBytes(m.media_bytes)}</span>
        </div>
      );
    default:
      return null;
  }
}

type BubbleProps = {
  m: ChatMessage;
  mine: boolean;
  authorName: string;
  readers: string[];
  tr: ChatCopy;
  locale: string;
  observe: (el: HTMLElement | null) => void | (() => void);
  onEdit: (m: ChatMessage) => void;
  onDelete: (m: ChatMessage) => void;
  onLayout: () => void;
};

export function Bubble({ m, mine, authorName, readers, tr, locale, observe, onEdit, onDelete, onLayout }: BubbleProps) {
  const url = useSignedUrl(m.media_path);
  const time = new Date(m.created_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const canEdit = mine && m.kind === "text";
  const showReaders = () => toast(readers.length ? `${tr.readBy}: ${readers.join(", ")}` : tr.nobodyRead);

  return (
    <div className={`msg ${mine ? "mine" : "theirs"}`}>
      {/* data-seq + observe: сообщение считается прочитанным, когда оно видно на экране */}
      <div className="bubble" ref={observe} data-seq={m.seq}>
        {!mine && <div className="msg-author">{authorName}</div>}
        <Media m={m} url={url} tr={tr} onLayout={onLayout} />
        {m.body && <p className="msg-text">{m.body}</p>}
        <div className="msg-meta">
          {canEdit && (
            <button type="button" className="msg-edit" aria-label={tr.edit} onClick={() => onEdit(m)}>
              <Pencil size={13} />
            </button>
          )}
          {mine && (
            <button type="button" className="msg-delete" aria-label={tr.delete} onClick={() => onDelete(m)}>
              <Trash2 size={13} />
            </button>
          )}
          {m.edited_at && <span>{tr.edited}</span>}
          <span>{time}</span>
          {mine && (
            <button type="button" className="msg-reads" aria-label={tr.readBy} onClick={showReaders}>
              <Eye size={14} />
              <span>{readers.length}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
