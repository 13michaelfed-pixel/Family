import { createHash } from "node:crypto";
import type { Express, Request, Response } from "express";
import webpush from "web-push";
import { ENV } from "./_core/env";
import * as db from "./db";

/**
 * Бесплатные уведомления о звонках и сообщениях через Web Push (стандарт W3C, без SMS и платных сервисов).
 * Каждый запрос проверяется по сессии Supabase: пользоваться может только участник семейного чата.
 * В уведомление попадают только имя отправителя и тип события, текст сообщений не передаётся.
 */

type Lang = "uk" | "ru";
type Member = { id: string; name: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = {
  uk: {
    callTitle: "Сімейний дзвінок",
    voice: (name: string) => `${name} дзвонить вам`,
    video: (name: string) => `${name} кличе на відеодзвінок`,
    messageTitle: "Нове повідомлення",
    message: (name: string) => `${name} написав(ла) у сімейний чат`,
  },
  ru: {
    callTitle: "Семейный звонок",
    voice: (name: string) => `${name} звонит вам`,
    video: (name: string) => `${name} зовёт на видеозвонок`,
    messageTitle: "Новое сообщение",
    message: (name: string) => `${name} написал(а) в семейный чат`,
  },
} as const;

const cleanName = (value: unknown) =>
  typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 40) : "";

const hashEndpoint = (endpoint: string) => createHash("sha256").update(endpoint).digest("hex");

// ── Проверка участника ───────────────────────────────────────────────────────
async function verifyMember(req: Request): Promise<Member | null> {
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token || !ENV.supabaseUrl || !ENV.supabaseAnonKey) return null;
  const headers = { apikey: ENV.supabaseAnonKey, authorization: `Bearer ${token}` };
  try {
    const whoResponse = await fetch(`${ENV.supabaseUrl}/auth/v1/user`, { headers, signal: AbortSignal.timeout(5000) });
    if (!whoResponse.ok) return null;
    const user = (await whoResponse.json()) as { id?: string };
    if (!user.id || !UUID.test(user.id)) return null;
    // Профиль виден только участникам (RLS), поэтому это же подтверждает членство.
    const profileResponse = await fetch(`${ENV.supabaseUrl}/rest/v1/profiles?id=eq.${user.id}&select=display_name`, { headers, signal: AbortSignal.timeout(5000) });
    if (!profileResponse.ok) return null;
    const rows = (await profileResponse.json()) as Array<{ display_name?: string }>;
    const name = cleanName(rows[0]?.display_name);
    return name ? { id: user.id, name } : null;
  } catch {
    return null;
  }
}

// ── Ограничение частоты (в памяти процесса) ──────────────────────────────────
const lastSent = new Map<string, number>();
function allow(key: string, everyMs: number) {
  const now = Date.now();
  if (lastSent.size > 500) for (const [k, t] of lastSent) if (now - t > 10 * 60_000) lastSent.delete(k);
  if (now - (lastSent.get(key) ?? 0) < everyMs) return false;
  lastSent.set(key, now);
  return true;
}

// ── Отправка ─────────────────────────────────────────────────────────────────
let vapidReady = false;
function ensureVapid() {
  if (vapidReady) return true;
  if (!ENV.vapidPublicKey || !ENV.vapidPrivateKey || !ENV.vapidSubject) return false;
  webpush.setVapidDetails(ENV.vapidSubject, ENV.vapidPublicKey, ENV.vapidPrivateKey);
  vapidReady = true;
  return true;
}

async function fanOut(senderId: string, build: (lang: Lang) => Record<string, unknown>, options: { ttl: number; urgency: "high" | "normal" }) {
  if (!ensureVapid()) return 0;
  const subscriptions = await db.listPushSubscriptionsExcept(senderId);
  let delivered = 0;
  await Promise.all(
    subscriptions.map(async subscription => {
      try {
        await webpush.sendNotification(
          { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
          JSON.stringify(build(subscription.lang === "ru" ? "ru" : "uk")),
          { TTL: options.ttl, urgency: options.urgency },
        );
        delivered += 1;
      } catch (error) {
        const status = (error as { statusCode?: number }).statusCode;
        // 404/410: устройство отписалось. Удаляем адрес, чтобы не хранить лишнего.
        if (status === 404 || status === 410) await db.removePushSubscription(subscription.endpointHash).catch(() => undefined);
        else console.warn("[Push] delivery failed:", status ?? String(error));
      }
    }),
  );
  return delivered;
}

// ── Маршруты ─────────────────────────────────────────────────────────────────
export function registerPushRoutes(app: Express) {
  app.get("/api/push/key", (_req: Request, res: Response) => {
    if (!ENV.vapidPublicKey) return void res.status(503).json({ ok: false, message: "push-not-configured" });
    res.set("Cache-Control", "no-store").json({ publicKey: ENV.vapidPublicKey });
  });

  app.post("/api/push/subscribe", async (req: Request, res: Response) => {
    const member = await verifyMember(req);
    if (!member) return void res.status(401).json({ ok: false });
    const subscription = req.body?.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
    const endpoint = subscription?.endpoint;
    const p256dh = subscription?.keys?.p256dh;
    const auth = subscription?.keys?.auth;
    if (typeof endpoint !== "string" || !/^https:\/\//.test(endpoint) || endpoint.length > 1000 || typeof p256dh !== "string" || p256dh.length > 255 || typeof auth !== "string" || auth.length > 64) {
      return void res.status(400).json({ ok: false });
    }
    const lang: Lang = req.body?.lang === "ru" ? "ru" : "uk";
    await db.upsertPushSubscription({ userId: member.id, endpointHash: hashEndpoint(endpoint), endpoint, p256dh, auth, lang });
    res.json({ ok: true });
  });

  app.post("/api/push/unsubscribe", async (req: Request, res: Response) => {
    const member = await verifyMember(req);
    if (!member) return void res.status(401).json({ ok: false });
    const endpoint = req.body?.endpoint;
    if (typeof endpoint !== "string" || endpoint.length > 1000) return void res.status(400).json({ ok: false });
    await db.removePushSubscription(hashEndpoint(endpoint), member.id);
    res.json({ ok: true });
  });

  app.post("/api/push/call", async (req: Request, res: Response) => {
    const member = await verifyMember(req);
    if (!member) return void res.status(401).json({ ok: false });
    const callId = String(req.body?.callId ?? "");
    const mode = req.body?.mode === "video" ? "video" : "voice";
    if (!UUID.test(callId)) return void res.status(400).json({ ok: false });
    if (!allow(`call:${member.id}`, 20_000)) return void res.status(429).json({ ok: false, message: "too-soon" });
    const delivered = await fanOut(
      member.id,
      lang => ({
        type: "call",
        callId,
        mode,
        title: text[lang].callTitle,
        body: mode === "video" ? text[lang].video(member.name) : text[lang].voice(member.name),
      }),
      { ttl: 45, urgency: "high" }, // звонок через минуту уже не нужен
    );
    res.json({ ok: true, delivered });
  });

  app.post("/api/push/message", async (req: Request, res: Response) => {
    const member = await verifyMember(req);
    if (!member) return void res.status(401).json({ ok: false });
    // Не чаще одного уведомления в минуту от одного человека, чтобы переписка не превращалась в спам.
    if (!allow(`message:${member.id}`, 60_000)) return void res.json({ ok: true, skipped: true });
    const delivered = await fanOut(
      member.id,
      lang => ({ type: "message", title: text[lang].messageTitle, body: text[lang].message(member.name) }),
      { ttl: 3600, urgency: "normal" },
    );
    res.json({ ok: true, delivered });
  });
}
