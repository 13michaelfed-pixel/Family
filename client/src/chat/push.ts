import { supabase } from "./supabase";

/**
 * Бесплатные push-уведомления (Web Push, стандарт W3C): без SMS, без платных сервисов.
 * Адрес устройства сохраняется только после явного согласия и удаляется при выключении или выходе из чата.
 */

export type PushLang = "uk" | "ru";
export type PushStatus = "unsupported" | "needs-install" | "denied" | "off" | "on";

const isIos = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function urlBase64ToBytes(base64: string) {
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, ch => ch.charCodeAt(0));
}

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { "content-type": "application/json", authorization: `Bearer ${token}` } : { "content-type": "application/json" };
}

async function post(path: string, body: unknown) {
  const response = await fetch(path, { method: "POST", headers: await authHeaders(), body: JSON.stringify(body) });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response;
}

export async function pushStatus(): Promise<PushStatus> {
  if (isIos() && !isStandalone()) return "needs-install";
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    return subscription && Notification.permission === "granted" ? "on" : "off";
  } catch {
    return "off";
  }
}

/** Вызывать прямо из обработчика нажатия: браузеры требуют жест пользователя для запроса разрешения. */
export async function enablePush(lang: PushLang): Promise<PushStatus> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  const keyResponse = await fetch("/api/push/key");
  if (!keyResponse.ok) throw new Error("push-not-configured");
  const { publicKey } = (await keyResponse.json()) as { publicKey: string };
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(publicKey) }));
  await post("/api/push/subscribe", { subscription: subscription.toJSON(), lang });
  return "on";
}

export async function disablePush(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    await post("/api/push/unsubscribe", { endpoint: subscription.endpoint }).catch(() => undefined);
    await subscription.unsubscribe();
  } catch {
    /* устройство уже без подписки */
  }
}

/** Сигнал остальным: «звонок». Ошибки не мешают самому звонку. */
export function notifyCall(callId: string, mode: "voice" | "video") {
  return post("/api/push/call", { callId, mode }).catch(() => undefined);
}

/** Сигнал остальным: «новое сообщение» (без текста). Сервер сам ограничивает частоту. */
export function notifyMessage() {
  return post("/api/push/message", {}).catch(() => undefined);
}

/** Убирает уже ненужные уведомления, когда человек открыл приложение или ответил на звонок. */
async function closeByTag(match: (tag: string) => boolean) {
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const list = (await registration?.getNotifications()) ?? [];
    list.filter(item => match(item.tag)).forEach(item => item.close());
  } catch {
    /* не критично */
  }
}
export const clearCallNotifications = () => closeByTag(tag => tag.startsWith("call-"));
export const clearAllNotifications = () => closeByTag(() => true);
