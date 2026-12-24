import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Camera, CameraOff, Mic, MicOff, Phone, PhoneCall, PhoneOff, Users, Video, Volume2, VolumeX } from "lucide-react";
import type { ChatCopy } from "./copy";
import { supabase } from "./supabase";
import { clearCallNotifications, notifyCall } from "./push";
import "./call.css";

type Mode = "voice" | "video";
type Phase = "idle" | "active";
type Incoming = { callId: string; mode: Mode; from: string; fromName: string };
type Remote = { name: string; stream: MediaStream; video: boolean };
type Signal =
  | { type: "invite"; callId: string; mode: Mode; from: string; fromName: string }
  | { type: "join"; callId: string; from: string; fromName: string }
  | { type: "offer"; callId: string; from: string; fromName: string; to: string; description: RTCSessionDescriptionInit }
  | { type: "answer"; callId: string; from: string; fromName: string; to: string; description: RTCSessionDescriptionInit }
  | { type: "ice"; callId: string; from: string; to: string; candidate: RTCIceCandidateInit }
  | { type: "leave"; callId: string; from: string };

type Props = { userId: string; userName: string; tr: ChatCopy };

const channelName = "family-call-room-v1";
const RING_TIMEOUT_MS = 45_000;
const REINVITE_EVERY_MS = 3_000;
const REINVITE_FOR_MS = 60_000;

/**
 * STUN по умолчанию — публичный сервер Google (передаёт IP-адрес участника этому серверу).
 * Для своего сервера или TURN задайте VITE_ICE_SERVERS, например:
 * [{"urls":"stun:stun.example.eu:3478"},{"urls":"turn:turn.example.eu:3478","username":"u","credential":"p"}]
 */
function readIceServers(): RTCIceServer[] {
  const raw = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as RTCIceServer[];
    } catch {
      /* используем значение по умолчанию */
    }
  }
  return [{ urls: "stun:stun.l.google.com:19302" }];
}
const iceServers = readIceServers();

// ── Внешний вид: цвет аватара по имени и первая буква ─────────────────────────────
const tones = ["#d9644f", "#3f7f9b", "#7a63b0", "#a8721a", "#2f8a69", "#b4567a"];
function toneFor(name: string) {
  let sum = 0;
  for (const ch of name) sum += ch.codePointAt(0) ?? 0;
  return tones[sum % tones.length];
}
const initialOf = (name: string) => (Array.from(name.trim())[0] ?? "?").toLocaleUpperCase();

function Avatar({ name, size }: { name: string; size?: number }) {
  const style = { "--tone": toneFor(name), ...(size ? { "--size": `${size}px` } : {}) } as CSSProperties;
  return <span className="fc-avatar" style={style} aria-hidden="true">{initialOf(name)}</span>;
}

// ── Звук и анимации ─────────────────────────────────────────────────────────────
type AudioCtor = typeof AudioContext;
const getAudioCtor = (): AudioCtor | undefined =>
  window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;

/** Рингтон без звуковых файлов; если браузер не разрешил звук, остаются вибрация и экран. */
function useRingtone(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const Ctor = getAudioCtor();
    if (!Ctor) return;
    let ctx: AudioContext;
    try { ctx = new Ctor(); } catch { return; }
    const tone = (freq: number, at: number, length: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const start = ctx.currentTime + at;
      osc.type = "sine";
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.03);
      gain.gain.linearRampToValueAtTime(0, start + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + length + 0.05);
    };
    const play = () => {
      if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
      tone(523, 0, 0.18);
      tone(659, 0.2, 0.18);
      tone(784, 0.4, 0.34);
    };
    play();
    const timer = window.setInterval(play, 2600);
    return () => { window.clearInterval(timer); void ctx.close().catch(() => undefined); };
  }, [active]);
}

/** Определяет, говорит ли человек сейчас: вокруг аватара загорается «свечное» кольцо. */
function useSpeaking(stream: MediaStream | null, enabled: boolean) {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    setSpeaking(false);
    if (!stream || !enabled || stream.getAudioTracks().length === 0) return;
    const Ctor = getAudioCtor();
    if (!Ctor) return;
    let ctx: AudioContext | null = null;
    let frame = 0;
    try {
      ctx = new Ctor();
      const source = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser); // к динамикам не подключаем: звук играет отдельный <audio>/<video>
      const data = new Uint8Array(analyser.fftSize);
      let lastLoud = 0;
      const tick = (time: number) => {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (const value of data) { const d = (value - 128) / 128; sum += d * d; }
        if (Math.sqrt(sum / data.length) > 0.045) lastLoud = time;
        setSpeaking(time - lastLoud < 400);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    } catch {
      /* без индикатора звонок работает так же */
    }
    return () => { cancelAnimationFrame(frame); void ctx?.close().catch(() => undefined); };
  }, [stream, enabled]);
  return speaking;
}

function useElapsed(since: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (since == null) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [since]);
  if (since == null) return "";
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  const minutes = Math.floor(seconds / 60);
  const mm = String(minutes % 60).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${mm}:${ss}` : `${mm}:${ss}`;
}

// ── Воспроизведение потока ──────────────────────────────────────────────────────
function MediaSink({ stream, video, muted }: { stream: MediaStream; video: boolean; muted: boolean }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.srcObject = stream;
  }, [stream]);
  return video
    ? <video ref={ref as RefObject<HTMLVideoElement>} autoPlay playsInline muted={muted} />
    : <audio ref={ref as RefObject<HTMLAudioElement>} autoPlay muted={muted} />;
}

type Person = { id: string; name: string; stream: MediaStream | null; self: boolean };

/** Участник голосового звонка: аватар, имя и кольцо, когда говорит. */
function VoicePerson({ person, soundOff, micOff, label }: { person: Person; soundOff: boolean; micOff: boolean; label: string }) {
  const speaking = useSpeaking(person.stream, !person.self || !micOff);
  return (
    <li className={`fc-person ${speaking ? "speaking" : ""}`}>
      <Avatar name={person.name} />
      <span className="fc-person-name">{person.self ? label : person.name}</span>
      {person.stream && !person.self && <MediaSink stream={person.stream} video={false} muted={soundOff} />}
    </li>
  );
}

/** Плитка видеозвонка. Своё видео всегда без звука, иначе слышно эхо. */
function VideoTile({ person, soundOff, micOff, cameraOff, label, pip }: { person: Person; soundOff: boolean; micOff: boolean; cameraOff: boolean; label: string; pip?: boolean }) {
  const speaking = useSpeaking(person.stream, !person.self || !micOff);
  const hasLiveVideo = person.stream ? person.stream.getVideoTracks().some(t => t.enabled && t.readyState === "live") : false;
  const hidden = person.self ? cameraOff || !hasLiveVideo : !hasLiveVideo;
  return (
    <li className={`fc-tile ${person.self ? "self" : ""} ${pip ? "pip" : ""} ${speaking ? "speaking" : ""}`}>
      {person.stream && !hidden && <MediaSink stream={person.stream} video muted={person.self || soundOff} />}
      {(hidden || !person.stream) && <Avatar name={person.name} size={pip ? 56 : 96} />}
      <span className="fc-tile-name">{person.self ? label : person.name}</span>
    </li>
  );
}

// ── Главный компонент ───────────────────────────────────────────────────────────
export function FamilyCall({ userId, userName, tr }: Props) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [mode, setMode] = useState<Mode>("voice");
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<Record<string, Remote>>({});
  const [connectedAt, setConnectedAt] = useState<number | null>(null);
  const [micOff, setMicOff] = useState(false);
  const [cameraOff, setCameraOff] = useState(true);
  const [soundOff, setSoundOff] = useState(false);

  const channel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const channelReady = useRef<Promise<void>>(Promise.resolve());
  const channelOk = useRef(false);
  const peers = useRef(new Map<string, RTCPeerConnection>());
  const pendingIce = useRef(new Map<string, RTCIceCandidateInit[]>());
  const call = useRef({ phase: "idle" as Phase, callId: "", mode: "voice" as Mode, caller: false });
  const localRef = useRef<MediaStream | null>(null);
  const incomingRef = useRef<Incoming | null>(null);
  const handled = useRef(new Set<string>()); // звонки, которые уже приняты, отклонены или завершены
  const nameRef = useRef(userName);
  const trRef = useRef(tr);

  useEffect(() => { nameRef.current = userName; }, [userName]);
  useEffect(() => { trRef.current = tr; }, [tr]);

  const send = useCallback(async (payload: Signal) => {
    await Promise.race([channelReady.current, new Promise<void>(resolve => window.setTimeout(resolve, 2500))]);
    if (!channel.current || !channelOk.current) return false;
    const status = await channel.current.send({ type: "broadcast", event: "call", payload });
    return status === "ok";
  }, []);

  const closePeer = useCallback((peerId: string) => {
    peers.current.get(peerId)?.close();
    peers.current.delete(peerId);
    pendingIce.current.delete(peerId);
    setRemote(previous => {
      const next = { ...previous };
      delete next[peerId];
      return next;
    });
  }, []);

  const closeAll = useCallback(() => {
    peers.current.forEach(peer => peer.close());
    peers.current.clear();
    pendingIce.current.clear();
    localRef.current?.getTracks().forEach(track => track.stop());
    localRef.current = null;
    call.current = { phase: "idle", callId: "", mode: "voice", caller: false };
    setLocalStream(null);
    setRemote({});
    setConnectedAt(null);
    setPhase("idle");
    setMicOff(false);
    setCameraOff(true);
    setSoundOff(false);
  }, []);

  const dismissIncoming = useCallback((callId?: string) => {
    if (callId) handled.current.add(callId);
    incomingRef.current = null;
    setIncoming(null);
    void clearCallNotifications();
  }, []);

  const flushIce = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIce.current.get(peerId) ?? [];
    pendingIce.current.delete(peerId);
    for (const candidate of queued) {
      try { await pc.addIceCandidate(candidate); } catch { /* устаревший кандидат */ }
    }
  }, []);

  const createPeer = useCallback(async (peerId: string, peerName: string, initiator: boolean) => {
    const known = peers.current.get(peerId);
    if (known) return known;
    const pc = new RTCPeerConnection({ iceServers });
    peers.current.set(peerId, pc);
    const local = localRef.current;
    local?.getTracks().forEach(track => pc.addTrack(track, local));
    pc.onicecandidate = event => {
      if (event.candidate && call.current.callId) {
        void send({ type: "ice", callId: call.current.callId, from: userId, to: peerId, candidate: event.candidate.toJSON() });
      }
    };
    pc.ontrack = event => {
      const stream = event.streams[0];
      if (!stream) return;
      const updateRemote = () => {
        const hasVideo = stream.getVideoTracks().some(t => t.readyState === "live" && !t.muted);
        setRemote(previous => ({ ...previous, [peerId]: { name: peerName, stream, video: hasVideo } }));
      };
      event.track.onmute = updateRemote;
      event.track.onunmute = updateRemote;
      event.track.onended = updateRemote;
      updateRemote();
      setConnectedAt(previous => previous ?? Date.now());
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") closePeer(peerId);
    };
    if (initiator) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await send({ type: "offer", callId: call.current.callId, from: userId, fromName: nameRef.current, to: peerId, description: offer });
    }
    return pc;
  }, [closePeer, send, userId]);

  // ── Сигналы через закрытый Realtime-канал (только участники семьи) ──
  useEffect(() => {
    // Совместимый режим: пока миграция 0003 не применена, публичный Realtime
    // канал позволяет звонкам работать сразу. Само аудио/видео всё равно идёт
    // напрямую между устройствами через WebRTC и не проходит через Supabase.
    const room = supabase.channel(channelName, { config: { private: false, broadcast: { self: false } } });
    channel.current = room;
    room.on("broadcast", { event: "call" }, async ({ payload }: { payload: Signal }) => {
      try {
        if (!payload || payload.from === userId) return;
        const current = call.current;

        if (payload.type === "invite") {
          if (current.phase !== "idle" || handled.current.has(payload.callId)) return;
          if (incomingRef.current) return; // уже звонит этот или другой звонок
          const next: Incoming = { callId: payload.callId, mode: payload.mode, from: payload.from, fromName: payload.fromName };
          incomingRef.current = next;
          setIncoming(next);
          if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
          return;
        }

        if (payload.type === "leave") {
          const ringing = incomingRef.current;
          if (ringing && ringing.callId === payload.callId && ringing.from === payload.from) dismissIncoming(payload.callId); // звонящий отменил
          if (payload.callId === current.callId) closePeer(payload.from);
          return;
        }

        if (current.phase !== "active" || payload.callId !== current.callId) return;

        if (payload.type === "join") {
          // Тот, кто уже в звонке, первым предлагает соединение новичку.
          await createPeer(payload.from, payload.fromName, true);
          return;
        }

        if (payload.type === "offer" && payload.to === userId) {
          const existing = peers.current.get(payload.from);
          // Встречные предложения: человек с большим id уступает не соглашаясь, с меньшим — принимает.
          if (existing && existing.signalingState === "have-local-offer" && userId > payload.from) return;
          const pc = existing ?? (await createPeer(payload.from, payload.fromName, false));
          await pc.setRemoteDescription(payload.description);
          await flushIce(payload.from, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await send({ type: "answer", callId: payload.callId, from: userId, fromName: nameRef.current, to: payload.from, description: answer });
          return;
        }

        if (payload.type === "answer" && payload.to === userId) {
          const pc = peers.current.get(payload.from);
          if (pc) {
            await pc.setRemoteDescription(payload.description);
            await flushIce(payload.from, pc);
          }
          return;
        }

        if (payload.type === "ice" && payload.to === userId) {
          const pc = peers.current.get(payload.from);
          if (pc && pc.remoteDescription) {
            try { await pc.addIceCandidate(payload.candidate); } catch { /* устаревший кандидат */ }
          } else {
            const queue = pendingIce.current.get(payload.from) ?? [];
            queue.push(payload.candidate);
            pendingIce.current.set(payload.from, queue);
          }
        }
      } catch (error) {
        console.warn("[call] signal failed", error);
      }
    });
    channelReady.current = new Promise<void>(resolve => {
      room.subscribe(status => {
        if (status === "SUBSCRIBED") { channelOk.current = true; resolve(); }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") { channelOk.current = false; resolve(); }
      });
    });
    return () => {
      void supabase.removeChannel(room);
      closeAll();
    };
  }, [closeAll, closePeer, createPeer, dismissIncoming, flushIce, send, userId]);

  // ── Звонок поступает: рингтон, таймаут, повторные приглашения ──
  const ringing = Boolean(incoming) && phase === "idle";
  useRingtone(ringing);

  useEffect(() => {
    if (!incoming) return;
    const timer = window.setTimeout(() => dismissIncoming(incoming.callId), RING_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [incoming, dismissIncoming]);

  // Приглашение живёт только пока приложение открыто. Чтобы тот, кто открыл приложение по уведомлению,
  // тоже услышал звонок, звонящий повторяет приглашение каждые несколько секунд, пока никто не ответил.
  const remoteCount = Object.keys(remote).length;
  useEffect(() => {
    if (phase !== "active" || !call.current.caller || remoteCount > 0) return;
    const { callId, mode: callMode } = call.current;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      if (Date.now() - startedAt > REINVITE_FOR_MS) return window.clearInterval(timer);
      void send({ type: "invite", callId, mode: callMode, from: userId, fromName: nameRef.current });
    }, REINVITE_EVERY_MS);
    return () => window.clearInterval(timer);
  }, [phase, remoteCount, send, userId]);

  const getMedia = useCallback(async (nextMode: Mode) => {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("media-unsupported");
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      video: nextMode === "video" ? { facingMode: "user" } : false,
    });
    localRef.current = stream;
    setLocalStream(stream);
    return stream;
  }, []);

  const mediaDenied = useCallback((nextMode: Mode) => {
    const copy = trRef.current;
    window.alert(`${nextMode === "video" ? copy.camDenied : copy.micDenied}\n\n${nextMode === "video" ? copy.camHelp : copy.micHelp}`);
  }, []);

  const start = useCallback(async (nextMode: Mode) => {
    if (call.current.phase !== "idle") return;
    await Promise.race([channelReady.current, new Promise<void>(resolve => window.setTimeout(resolve, 2500))]);
    if (!channelOk.current) { window.alert(trRef.current.callUnavailable); return; }
    const callId = crypto.randomUUID();
    call.current = { phase: "active", callId, mode: nextMode, caller: true };
    handled.current.add(callId);
    setMode("voice");
    setCameraOff(true);
    setConnectedAt(null);
    setPhase("active");
    try {
      await getMedia("voice"); // сначала разрешения, потом звоним: камеру можно включить прямо в звонке
    } catch {
      closeAll();
      mediaDenied(nextMode);
      return;
    }
    if (!await send({ type: "invite", callId, mode: nextMode, from: userId, fromName: nameRef.current })) {
      closeAll();
      window.alert(trRef.current.callUnavailable);
      return;
    }
    void notifyCall(callId, nextMode);
  }, [closeAll, getMedia, mediaDenied, send, userId]);

  const accept = useCallback(async () => {
    const ringingCall = incomingRef.current;
    if (!ringingCall) return;
    dismissIncoming(ringingCall.callId);
    call.current = { phase: "active", callId: ringingCall.callId, mode: ringingCall.mode, caller: false };
    setMode("voice");
    setCameraOff(true);
    setConnectedAt(null);
    setPhase("active");
    try {
      await getMedia("voice");
    } catch {
      closeAll();
      mediaDenied(ringingCall.mode);
      return;
    }
    if (!await send({ type: "join", callId: ringingCall.callId, from: userId, fromName: nameRef.current })) {
      closeAll();
      window.alert(trRef.current.callUnavailable);
    }
  }, [closeAll, dismissIncoming, getMedia, mediaDenied, send, userId]);

  const decline = useCallback(() => dismissIncoming(incomingRef.current?.callId), [dismissIncoming]);

  const hangup = useCallback(() => {
    const callId = call.current.callId;
    if (callId) {
      handled.current.add(callId);
      void send({ type: "leave", callId, from: userId });
    }
    closeAll();
    void clearCallNotifications();
  }, [closeAll, send, userId]);

  const toggleMic = () => {
    const next = !micOff;
    localRef.current?.getAudioTracks().forEach(track => { track.enabled = !next; });
    setMicOff(next);
  };
  const toggleCamera = useCallback(async () => {
    const turningOn = cameraOff;
    if (!turningOn) {
      localRef.current?.getVideoTracks().forEach(track => { track.enabled = false; });
      setCameraOff(true);
      setMode("voice");
      return;
    }
    const existing = localRef.current?.getVideoTracks().find(track => track.readyState === "live");
    if (existing) {
      existing.enabled = true;
      setCameraOff(false);
      setMode("video");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      mediaDenied("video");
      return;
    }
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" } });
      const videoTrack = camStream.getVideoTracks()[0];
      if (!videoTrack) return;
      const base = localRef.current ?? new MediaStream();
      base.getVideoTracks().forEach(old => { old.stop(); base.removeTrack(old); });
      base.addTrack(videoTrack);
      localRef.current = base;
      setLocalStream(new MediaStream(base.getTracks()));
      setCameraOff(false);
      setMode("video");
      // Отправляем видео всем участникам звонка и обновляем соединение
      const callId = call.current.callId;
      for (const [peerId, pc] of peers.current.entries()) {
        const sender = pc.getSenders().find(s => s.track?.kind === "video");
        if (sender) {
          await sender.replaceTrack(videoTrack);
        } else {
          pc.addTrack(videoTrack, base);
        }
        if (callId) {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          await send({ type: "offer", callId, from: userId, fromName: nameRef.current, to: peerId, description: offer });
        }
      }
    } catch {
      mediaDenied("video");
    }
  }, [cameraOff, mediaDenied, send, userId]);

  const people = useMemo<Person[]>(
    () => [
      { id: userId, name: userName, stream: localStream, self: true },
      ...Object.entries(remote).map(([id, item]) => ({ id, name: item.name || tr.relative, stream: item.stream, self: false })),
    ],
    [localStream, remote, tr.relative, userId, userName],
  );
  const elapsed = useElapsed(connectedAt);
  const statusText = remoteCount > 0 ? elapsed : call.current.caller ? tr.ringing : tr.connecting;
  const kindText = (value: Mode) => (value === "video" ? tr.kindVideo : tr.kindVoice);
  const others = people.filter(person => !person.self);
  const hasAnyVideo = !cameraOff || Object.values(remote).some(item => item.video);
  const pipLayout = hasAnyVideo && remoteCount === 1;

  return (
    <>
      <div className="call-actions">
        <button type="button" className="call-icon" onClick={() => void start("voice")} aria-label={tr.call} title={tr.call} disabled={phase !== "idle"}><PhoneCall size={16} /></button>
      </div>

      {incoming && phase === "idle" && createPortal((
        <div className="fc-screen fc-incoming" role="alertdialog" aria-modal="true" aria-label={`${incoming.fromName}. ${kindText(incoming.mode)}`}>
          <div className="fc-chip">{tr.familyCall}</div>
          <div className="fc-ring-zone">
            <div className="fc-pulse"><Avatar name={incoming.fromName} size={120} /></div>
            <h2 className="fc-name">{incoming.fromName}</h2>
            <p className="fc-sub">{kindText(incoming.mode)}</p>
          </div>
          <div className="fc-answer-row">
            <button type="button" className="fc-big decline" onClick={decline}><PhoneOff size={28} aria-hidden="true" /><span>{tr.decline}</span></button>
            <button type="button" className="fc-big accept" onClick={() => void accept()} autoFocus>
              {incoming.mode === "video" ? <Video size={28} aria-hidden="true" /> : <Phone size={28} aria-hidden="true" />}<span>{tr.answer}</span>
            </button>
          </div>
        </div>
      ), document.body)}

      {phase === "active" && createPortal((
        <div className={`fc-screen fc-active ${hasAnyVideo ? "fc-video" : "fc-voice"}`} role="dialog" aria-modal="true" aria-label={kindText(mode)}>
          <div className="fc-top">
            <span className="fc-status" role="status">
              <i className={`fc-dot ${remoteCount > 0 ? "" : "wait"}`} aria-hidden="true" />
              {statusText}
            </span>
            <span className="fc-count" aria-label={`${tr.participants}: ${people.length}`}><Users size={15} aria-hidden="true" />{people.length}</span>
          </div>

          {!hasAnyVideo ? (
            <>
              <ul className="fc-stage" data-count={people.length}>
                {people.map(person => <VoicePerson key={person.id} person={person} soundOff={soundOff} micOff={micOff} label={tr.you} />)}
              </ul>
              {remoteCount === 0 && <p className="fc-hint">{tr.waitingForFamily}</p>}
            </>
          ) : (
            <>
              <ul className={`fc-stage ${pipLayout ? "pip-layout" : ""}`} data-count={people.length}>
                {remoteCount === 0 && <VideoTile person={people[0]} soundOff={soundOff} micOff={micOff} cameraOff={cameraOff} label={tr.you} />}
                {pipLayout && <VideoTile person={others[0]} soundOff={soundOff} micOff={micOff} cameraOff={cameraOff} label={tr.you} />}
                {pipLayout && <VideoTile person={people[0]} soundOff={soundOff} micOff={micOff} cameraOff={cameraOff} label={tr.you} pip />}
                {remoteCount > 1 && people.map(person => <VideoTile key={person.id} person={person} soundOff={soundOff} micOff={micOff} cameraOff={cameraOff} label={tr.you} />)}
              </ul>
              {remoteCount === 0 && <p className="fc-hint over">{tr.waitingForFamily}</p>}
            </>
          )}

          <div className="fc-dock">
            <button type="button" className={`fc-ctl ${micOff ? "off" : ""}`} onClick={toggleMic} aria-label={micOff ? tr.unmute : tr.mute} aria-pressed={micOff}>
              <span className="disc">{micOff ? <MicOff size={24} /> : <Mic size={24} />}</span>{tr.lblMic}
            </button>
            <button type="button" className={`fc-ctl ${cameraOff ? "off" : ""}`} onClick={() => void toggleCamera()} aria-label={cameraOff ? tr.cameraOn : tr.cameraOff} aria-pressed={!cameraOff}>
              <span className="disc">{cameraOff ? <CameraOff size={24} /> : <Camera size={24} />}</span>{tr.lblCamera}
            </button>
            <button type="button" className={`fc-ctl ${soundOff ? "off" : ""}`} onClick={() => setSoundOff(value => !value)} aria-label={soundOff ? tr.soundOn : tr.soundOff} aria-pressed={soundOff}>
              <span className="disc">{soundOff ? <VolumeX size={24} /> : <Volume2 size={24} />}</span>{tr.lblSound}
            </button>
            <button type="button" className="fc-ctl end" onClick={hangup} aria-label={tr.hangup}>
              <span className="disc"><PhoneOff size={26} /></span>{tr.lblEnd}
            </button>
          </div>
        </div>
      ), document.body)}
    </>
  );
}
