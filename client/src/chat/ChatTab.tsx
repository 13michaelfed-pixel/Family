import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { LogOut } from "lucide-react";
import { toast } from "sonner";
import { localeFor, type Language } from "@/i18n";
import { Bubble } from "./Bubble";
import { Composer } from "./Composer";
import { FamilyCall } from "./FamilyCall";
import { chatCopy, type ChatCopy } from "./copy";
import { chatConfigured, supabase } from "./supabase";
import { describeFile } from "./upload";
import { useChat } from "./useChat";
import type { ChatMessage } from "./types";
import "./chat.css";

function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

/** Вход по имени через анонимную Supabase-сессию: почта и ссылки из писем не нужны. */
function Login({ tr }: { tr: ChatCopy }) {
  const [name, setName] = useState(() => window.localStorage.getItem("birthdays-chat-display-name") ?? "");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function signIn(e: FormEvent) {
    e.preventDefault();
    const displayName = name.trim().replace(/\s+/g, " ");
    if (displayName.length < 1 || displayName.length > 40) return;
    setBusy(true);
    setErr("");
    const { error } = await supabase.auth.signInAnonymously({
      options: { data: { display_name: displayName, invite_code: code.trim() } },
    });
    setBusy(false);
    // Сервер отклоняет регистрацию с неверным кодом семьи (см. supabase/migrations/0003_*.sql).
    if (error) setErr(/database error|invite|28000/i.test(error.message) ? tr.badInvite : tr.notInvited);
    else {
      window.localStorage.setItem("birthdays-chat-display-name", displayName);
      window.localStorage.setItem("birthdays-family-invite-code", code.trim());
    }
  }

  return (
    <form className="chat-login" onSubmit={signIn}>
      <h2>{tr.loginTitle}</h2>
      <p>{tr.loginHint2}</p>
      <input value={name} onChange={e => setName(e.target.value)} maxLength={40} autoComplete="nickname" placeholder={tr.email} aria-label={tr.email} required />
      <input value={code} onChange={e => setCode(e.target.value)} maxLength={80} type="password" autoComplete="off" placeholder={tr.inviteCode} aria-label={tr.inviteCode} required />
      <button type="submit" disabled={busy || !name.trim() || !code.trim()}>{tr.sendCode}</button>
      {err && <p className="chat-error" role="alert">{err}</p>}
    </form>
  );
}

function Room({ tr, userId, locale }: { tr: ChatCopy; userId: string; locale: string }) {
  const chat = useChat(userId);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  // ── Счётчик прочтений: сообщение читается, когда ≥60% его видно, вкладка активна и окно на переднем плане ──
  const visible = useRef(new Map<Element, number>());
  const { markRead } = chat;
  const flush = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    let max = 0;
    visible.current.forEach(seq => {
      if (seq > max) max = seq;
    });
    if (max) void markRead(max);
  }, [markRead]);

  const observer = useMemo(
    () =>
      new IntersectionObserver(
        entries => {
          for (const entry of entries) {
            const seq = Number((entry.target as HTMLElement).dataset.seq);
            if (entry.isIntersecting) visible.current.set(entry.target, seq);
            else visible.current.delete(entry.target);
          }
          flush();
        },
        { threshold: 0.6 },
      ),
    [flush],
  );

  const observe = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return;
      observer.observe(el);
      return () => {
        observer.unobserve(el);
        visible.current.delete(el);
      };
    },
    [observer],
  );

  useEffect(() => {
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("focus", flush);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("focus", flush);
    };
  }, [flush]);

  // ── Прокрутка: остаёмся внизу, только если пользователь и так внизу ──
  const scrollDown = useCallback(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, []);
  useLayoutEffect(scrollDown, [chat.messages.length, scrollDown]);

  async function loadOlder() {
    const el = list.current;
    const before = el?.scrollHeight ?? 0;
    try {
      await chat.loadOlder();
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - before;
      });
    } catch {
      toast.error(tr.sendError);
    }
  }

  async function deleteMessage(message: ChatMessage) {
    if (!window.confirm(tr.deleteConfirm)) return;
    try {
      await chat.deleteMessage(message);
    } catch {
      toast.error(tr.deleteError);
    }
  }

  const sendFile = async (file: File) => {
    const info = describeFile(file);
    if (!info) throw new Error("unsupported");
    stick.current = true;
    await chat.sendMedia({ kind: info.kind, blob: file, name: file.name, mime: info.mime });
  };

  const sendRecorded = async (kind: "voice" | "video_note", rec: { blob: Blob; mime: string; durationMs: number }) => {
    stick.current = true;
    await chat.sendMedia({ kind, blob: rec.blob, name: kind === "voice" ? "voice" : "video-note", mime: rec.mime, durationMs: rec.durationMs });
  };

  return (
    <section className="chat">
      <div className="chat-bar">
        <span>{chat.profiles[userId]?.display_name}</span>
        <div className="chat-bar-actions">
          <FamilyCall userId={userId} userName={chat.profiles[userId]?.display_name ?? tr.relative} tr={tr} />
          <button type="button" onClick={() => void supabase.auth.signOut()} aria-label={tr.signOut}><LogOut size={16} /> {tr.signOut}</button>
        </div>
      </div>

      <div
        className="chat-list"
        ref={list}
        onScroll={e => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
        }}
      >
        {chat.hasMore && <button type="button" className="chat-older" onClick={loadOlder}>{tr.older}</button>}
        {chat.loading && <p className="chat-note">{tr.loading}</p>}
        {!chat.loading && chat.messages.length === 0 && <p className="chat-note">{tr.empty}</p>}
        {chat.messages.map(m => (
          <Bubble
            key={m.id}
            m={m}
            mine={m.sender_id === userId}
            authorName={chat.profiles[m.sender_id]?.display_name ?? "?"}
            readers={chat.readersOf(m)}
            tr={tr}
            locale={locale}
            observe={observe}
            onEdit={setEditing}
            onDelete={deleteMessage}
            onLayout={scrollDown}
          />
        ))}
      </div>

      <Composer
        tr={tr}
        editing={editing}
        upload={chat.upload}
        onCancelEdit={() => setEditing(null)}
        onSendText={async text => {
          stick.current = true;
          await chat.sendText(text);
              }}
        onSaveEdit={(m, text) => chat.editMessage(m.id, m.kind === "text" ? text : text || null)}
        onSendFile={sendFile}
        onSendRecorded={sendRecorded}
      />
    </section>
  );
}

export default function ChatTab({ language }: { language: Language }) {
  const tr = chatCopy[language];
  const session = useSession();
  if (!chatConfigured) return <p className="chat-note">{tr.notConfigured}</p>;
  if (session === undefined) return <p className="chat-note">{tr.loading}</p>;
  if (!session) return <Login tr={tr} />;
  return <Room tr={tr} userId={session.user.id} locale={localeFor(language)} />;
}
