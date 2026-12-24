export type MessageKind = "text" | "voice" | "video_note" | "image" | "video";

export type ChatMessage = {
  id: string;
  seq: number;
  sender_id: string;
  kind: MessageKind;
  body: string | null;
  media_path: string | null;
  media_mime: string | null;
  media_bytes: number | null;
  media_duration_ms: number | null;
  media_name: string | null;
  created_at: string;
  edited_at: string | null;
};

export type Profile = { id: string; display_name: string };
export type ReadState = { user_id: string; last_read_seq: number };
export type Recorded = { blob: Blob; mime: string; durationMs: number };
