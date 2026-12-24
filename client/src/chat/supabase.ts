import { createClient } from "@supabase/supabase-js";

// Supabase publishable keys are intended for browser use and are protected by RLS.
// Environment variables can still override these defaults for another deployment.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "https://vjhmbbrruplwqlyspinx.supabase.co";
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? "sb_publishable_WNdeRp78hzo3JnEk-MHv-w_X2qD7vxn";

export const chatConfigured = Boolean(url && anonKey);
export const MEDIA_BUCKET = "chat-media";
export const SUPABASE_URL = url ?? "";

// Если переменные не заданы, клиент создаётся с заглушкой, а интерфейс показывает подсказку.
export const supabase = createClient(url || "http://localhost:54321", anonKey || "missing-key", {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: "birthdays-chat-device-session" },
  realtime: { params: { eventsPerSecond: 10 } },
});
