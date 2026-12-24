import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import { Check, Image, Mic, Pencil, Send, Square, Video, X } from "lucide-react";
import { toast } from "sonner";
import { useMediaRecorder } from "./useMediaRecorder";
import type { ChatCopy } from "./copy";
import type { ChatMessage, Recorded } from "./types";

type Props = {
  tr: ChatCopy;
  editing: ChatMessage | null;
  upload: { name: string; progress: number } | null;
  onCancelEdit: () => void;
  onSendText: (text: string) => Promise<void>;
  onSaveEdit: (m: ChatMessage, text: string) => Promise<void>;
  onSendFile: (file: File) => Promise<void>;
  onSendRecorded: (kind: "voice" | "video_note", rec: Recorded) => Promise<void>;
};

const clock = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

async function guarded(tr: ChatCopy, fn: () => Promise<void>) {
  try {
    await fn();
    return true;
  } catch (e) {
    console.error("[chat] send failed", e);
    toast.error(e instanceof Error && e.message === "unsupported" ? tr.unsupported : tr.sendError);
    return false;
  }
}

export function Composer(p: Props) {
  const { tr, editing } = p;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [deviceHelp, setDeviceHelp] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const preview = useRef<HTMLVideoElement>(null);

  const audio = useMediaRecorder("audio", 5 * 60_000, rec => void guarded(tr, () => p.onSendRecorded("voice", rec)));
  const vnote = useMediaRecorder("video_note", 60_000, rec => {
    setVideoOpen(false);
    void guarded(tr, () => p.onSendRecorded("video_note", rec));
  });

  // вход в режим редактирования подставляет текст сообщения
  useEffect(() => {
    if (editing) {
      setText(editing.body ?? "");
      textarea.current?.focus();
    } else setText("");
  }, [editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // авто-высота поля ввода
  useEffect(() => {
    const el = textarea.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  // живое превью камеры в кружке
  useEffect(() => {
    if (preview.current) preview.current.srcObject = vnote.stream;
  }, [vnote.stream, videoOpen]);

  async function submit() {
    const value = text.trim();
    if (busy) return;
    if (editing ? editing.kind === "text" && !value : !value) return;
    setBusy(true);
    const ok = await guarded(tr, () => (editing ? p.onSaveEdit(editing, value) : p.onSendText(value)));
    setBusy(false);
    if (ok) {
      setText("");
      if (editing) p.onCancelEdit();
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    // на компьютере Enter отправляет, на телефоне — перенос строки
    const desktop = window.matchMedia("(pointer: fine)").matches;
    if (desktop && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  }

  async function onFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    for (const file of files) await guarded(tr, () => p.onSendFile(file));
  }

  async function startVoice() {
    try {
      setDeviceHelp(null);
      audio.start(await audio.prepare());
    } catch {
      setDeviceHelp(tr.micHelp);
      toast.error(tr.micDenied);
    }
  }

  async function openVideoNote() {
    setVideoOpen(true);
    try {
      setDeviceHelp(null);
      await vnote.prepare();
    } catch {
      setVideoOpen(false);
      setDeviceHelp(tr.camHelp);
      toast.error(tr.camDenied);
    }
  }

  function closeVideoNote() {
    vnote.cancel();
    setVideoOpen(false);
  }

  return (
    <div className="composer-wrap">
      {editing && (
        <div className="chat-banner">
          <Pencil size={14} />
          <span className="chat-banner-text"><b>{tr.editing}</b> {editing.body}</span>
          <button type="button" className="chat-banner-x" aria-label={tr.cancel} onClick={p.onCancelEdit}><X size={16} /></button>
        </div>
      )}
      {p.upload && (
        <div className="chat-banner">
          <span className="chat-banner-text">{tr.uploading}: {p.upload.name}</span>
          <progress value={p.upload.progress} max={1} />
        </div>
      )}

      {deviceHelp && (
        <div className="device-help" role="status">
          <span>{deviceHelp}</span>
          <button type="button" onClick={() => setDeviceHelp(null)}>{tr.dismiss}</button>
        </div>
      )}

      {audio.recording ? (
        <div className="composer recording">
          <button type="button" className="round ghost" aria-label={tr.cancel} onClick={audio.cancel}><X size={20} /></button>
          <span className="rec-dot" aria-hidden />
          <span className="rec-time">{tr.recording} · {clock(audio.elapsed)}</span>
          <button type="button" className="round solid" aria-label={tr.stopAndSend} onClick={audio.finish}><Send size={20} /></button>
        </div>
      ) : (
        <div className="composer">
          <button type="button" className="round ghost" aria-label={tr.attach} disabled={Boolean(editing)} onClick={() => fileInput.current?.click()}>
            <Image size={20} />
          </button>
          {/* без capture и без обработки: браузер отдаёт исходный файл как есть */}
          <input ref={fileInput} type="file" accept="image/*,video/*,.heic,.heif" multiple hidden onChange={onFiles} />
          <textarea
            ref={textarea}
            rows={1}
            value={text}
            placeholder={tr.placeholder}
            enterKeyHint="send"
            onChange={e => setText(e.target.value)}
            onKeyDown={onKeyDown}
          />
          {editing || text.trim() ? (
            <button type="button" className="round solid" aria-label={editing ? tr.save : tr.send} disabled={busy} onClick={submit}>
              {editing ? <Check size={20} /> : <Send size={20} />}
            </button>
          ) : (
            <>
              <button type="button" className="round ghost" aria-label={tr.videoNote} onClick={openVideoNote}><Video size={20} /></button>
              <button type="button" className="round solid" aria-label={tr.voice} onClick={startVoice}><Mic size={20} /></button>
            </>
          )}
        </div>
      )}

      {videoOpen && (
        <div className="vnote-modal" role="dialog" aria-modal="true" aria-label={tr.videoNote}>
          <div className="vnote-preview"><video ref={preview} autoPlay muted playsInline /></div>
          <div className="vnote-time">{vnote.recording ? clock(vnote.elapsed) : tr.videoNote}</div>
          <div className="vnote-actions">
            <button type="button" className="round ghost big" aria-label={tr.cancel} onClick={closeVideoNote}><X size={24} /></button>
            {vnote.recording ? (
              <button type="button" className="round rec big" aria-label={tr.stopAndSend} onClick={vnote.finish}><Square size={22} /></button>
            ) : (
              <button type="button" className="round rec big" aria-label={tr.record} disabled={!vnote.stream} onClick={() => vnote.stream && vnote.start(vnote.stream)}>
                <span className="rec-circle" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
