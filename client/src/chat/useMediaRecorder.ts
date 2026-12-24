import { useCallback, useEffect, useRef, useState } from "react";
import type { Recorded } from "./types";

type Kind = "audio" | "video_note";

function pickMime(kind: Kind) {
  // mp4 первым: его проигрывают и iPhone, и Android
  const candidates =
    kind === "audio"
      ? ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"]
      : ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  if (typeof MediaRecorder === "undefined") return undefined;
  return candidates.find(t => MediaRecorder.isTypeSupported(t));
}

/**
 * Запись голоса или видеокружка.
 * prepare() запрашивает доступ, start(stream) начинает запись,
 * finish() останавливает и вызывает onComplete, cancel() выбрасывает запись.
 */
export function useMediaRecorder(kind: Kind, maxMs: number, onComplete: (r: Recorded) => void) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const startedAt = useRef(0);
  const timer = useRef<number | null>(null);
  const discard = useRef(false);
  const completeRef = useRef(onComplete);
  useEffect(() => {
    completeRef.current = onComplete;
  });

  const release = useCallback(() => {
    if (timer.current !== null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    recorderRef.current = null;
    setStream(null);
    setRecording(false);
    setElapsed(0);
  }, []);

  const prepare = useCallback(async () => {
    release();
    const media = await navigator.mediaDevices.getUserMedia(
      kind === "audio"
        ? { audio: { echoCancellation: true, noiseSuppression: true } }
        : { audio: true, video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 640 }, aspectRatio: { ideal: 1 } } },
    );
    streamRef.current = media;
    setStream(media);
    return media;
  }, [kind, release]);

  const start = useCallback(
    (media: MediaStream) => {
      const mime = pickMime(kind);
      const recorder = new MediaRecorder(media, mime ? { mimeType: mime } : undefined);
      chunks.current = [];
      discard.current = false;
      recorder.ondataavailable = e => {
        if (e.data.size > 0) chunks.current.push(e.data);
      };
      recorder.onstop = () => {
        const durationMs = Date.now() - startedAt.current;
        const type = recorder.mimeType || mime || (kind === "audio" ? "audio/webm" : "video/webm");
        const parts = chunks.current;
        const dropped = discard.current || parts.length === 0;
        release();
        if (!dropped) completeRef.current({ blob: new Blob(parts, { type }), mime: type.split(";")[0], durationMs });
      };
      recorderRef.current = recorder;
      startedAt.current = Date.now();
      recorder.start(250);
      setRecording(true);
      timer.current = window.setInterval(() => {
        const t = Date.now() - startedAt.current;
        setElapsed(t);
        if (t >= maxMs && recorder.state === "recording") recorder.stop();
      }, 200);
    },
    [kind, maxMs, release],
  );

  const finish = useCallback(() => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
  }, []);

  const cancel = useCallback(() => {
    discard.current = true;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    else release();
  }, [release]);

  useEffect(
    () => () => {
      discard.current = true;
      if (recorderRef.current?.state === "recording") recorderRef.current.stop();
      else release();
    },
    [release],
  );

  return { stream, recording, elapsed, prepare, start, finish, cancel };
}
