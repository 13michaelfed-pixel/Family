import { useCallback, useEffect, useRef, useState } from "react";
import { MEDIA_BUCKET, supabase } from "./supabase";
import { uploadMedia } from "./upload";
import type { ChatMessage, MessageKind, Profile, ReadState } from "./types";

const PAGE = 40;

function merge(prev: ChatMessage[], incoming: ChatMessage[]) {
  const map = new Map(prev.map(m => [m.id, m]));
  for (const m of incoming) map.set(m.id, m);
  return [...map.values()].sort((a, b) => a.seq - b.seq);
}

export type OutgoingMedia = {
  kind: Exclude<MessageKind, "text">;
  blob: Blob;
  name: string;
  mime: string;
  durationMs?: number;
  caption?: string;
};

export function useChat(userId: string) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [profiles, setProfiles] = useState<Record<string, Profile>>({});
  const [reads, setReads] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [upload, setUpload] = useState<{ name: string; progress: number } | null>(null);

  const markedSeq = useRef(0);
  const loadedOnce = useRef(false);

  const load = useCallback(async () => {
    try {
      const [m, p, r] = await Promise.all([
        supabase.from("messages").select("*").order("seq", { ascending: false }).limit(PAGE),
        supabase.from("profiles").select("id, display_name"),
        supabase.from("read_state").select("user_id, last_read_seq"),
      ]);
      if (m.error) throw m.error;
      if (p.error) throw p.error;
      if (r.error) throw r.error;

      const rows = (m.data ?? []) as ChatMessage[];
      setMessages(prev => merge(prev, rows));
      if (!loadedOnce.current) setHasMore(rows.length === PAGE);
      loadedOnce.current = true;
      setProfiles(Object.fromEntries((p.data ?? []).map(x => [x.id, x as Profile])));
      const readMap = Object.fromEntries((r.data ?? []).map(x => [x.user_id, Number(x.last_read_seq)]));
      setReads(readMap);
      markedSeq.current = Math.max(markedSeq.current, readMap[userId] ?? 0);
      setError(null);
    } catch (e) {
      console.error("[chat] load failed", e);
      setError("load");
    } finally {
      setLoading(false);
    }
  }, [userId]);

  // Realtime: новые и изменённые сообщения, указатели прочтения, новые участники.
  // При каждом (пере)подключении догружаем пропущенное.
  useEffect(() => {
    const onRead = (row: ReadState) => setReads(prev => ({ ...prev, [row.user_id]: Number(row.last_read_seq) }));
    const channel = supabase
      .channel("family-chat")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, p =>
        setMessages(prev => merge(prev, [p.new as ChatMessage])))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages" }, p =>
        setMessages(prev => merge(prev, [p.new as ChatMessage])))
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "read_state" }, p => onRead(p.new as ReadState))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "read_state" }, p => onRead(p.new as ReadState))
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, p => {
        const row = p.new as Profile;
        if (row?.id) setProfiles(prev => ({ ...prev, [row.id]: row }));
      })
      .subscribe(status => {
        if (status === "SUBSCRIBED") void load();
      });
    void load();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [load]);

  const loadOlder = useCallback(async () => {
    const oldest = messages[0]?.seq;
    if (!oldest) return;
    const { data, error: err } = await supabase
      .from("messages").select("*").lt("seq", oldest).order("seq", { ascending: false }).limit(PAGE);
    if (err) throw err;
    const rows = (data ?? []) as ChatMessage[];
    setMessages(prev => merge(prev, rows));
    setHasMore(rows.length === PAGE);
  }, [messages]);

  /** Отметить прочитанным всё до seq включительно. Указатель только растёт. */
  const markRead = useCallback(async (seq: number) => {
    if (seq <= markedSeq.current) return;
    const previous = markedSeq.current;
    markedSeq.current = seq;
    const { error: err } = await supabase.rpc("mark_read", { p_seq: seq });
    if (err) {
      markedSeq.current = previous; // повторим при следующем показе
      console.error("[chat] mark_read failed", err);
    }
  }, []);

  const sendText = useCallback(
    async (body: string) => {
      const { data, error: err } = await supabase
        .from("messages").insert({ sender_id: userId, kind: "text", body }).select().single();
      if (err) throw err;
      setMessages(prev => merge(prev, [data as ChatMessage]));
    },
    [userId],
  );

  const sendMedia = useCallback(
    async (m: OutgoingMedia) => {
      setUpload({ name: m.name, progress: 0 });
      let path: string | null = null;
      try {
        path = await uploadMedia(m.blob, {
          userId,
          originalName: m.name,
          mime: m.mime,
          onProgress: progress => setUpload({ name: m.name, progress }),
        });
        const { data, error: err } = await supabase
          .from("messages")
          .insert({
            sender_id: userId,
            kind: m.kind,
            body: m.caption?.trim() || null,
            media_path: path,
            media_mime: m.mime,
            media_bytes: m.blob.size,
            media_duration_ms: m.durationMs ?? null,
            media_name: m.name,
          })
          .select()
          .single();
        if (err) throw err;
        setMessages(prev => merge(prev, [data as ChatMessage]));
      } catch (e) {
        if (path) void supabase.storage.from(MEDIA_BUCKET).remove([path]);
        throw e;
      } finally {
        setUpload(null);
      }
    },
    [userId],
  );

  const editMessage = useCallback(async (id: string, body: string | null) => {
    const { data, error: err } = await supabase.from("messages").update({ body }).eq("id", id).select().single();
    if (err) throw err;
    setMessages(prev => merge(prev, [data as ChatMessage]));
  }, []);

  const deleteMessage = useCallback(async (message: ChatMessage) => {
    const { error: err } = await supabase.from("messages").delete().eq("id", message.id);
    if (err) throw err;
    if (message.media_path) {
      const { error: storageError } = await supabase.storage.from(MEDIA_BUCKET).remove([message.media_path]);
      if (storageError) console.warn("[chat] media cleanup failed", storageError);
    }
    setMessages(prev => prev.filter(item => item.id !== message.id));
  }, []);

  /** Кто (кроме автора) прочитал сообщение. Длина массива и есть счётчик. */
  const readersOf = useCallback(
    (m: ChatMessage) =>
      Object.entries(reads)
        .filter(([uid, seq]) => uid !== m.sender_id && seq >= m.seq)
        .map(([uid]) => profiles[uid]?.display_name ?? "?"),
    [reads, profiles],
  );

  return { messages, profiles, loading, error, hasMore, upload, loadOlder, markRead, sendText, sendMedia, editMessage, deleteMessage, readersOf };
}
