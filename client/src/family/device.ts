const DEVICE_KEY = "birthdays-family-device-id";
const DEVICE_LABEL_KEY = "birthdays-family-device-label";

function makeId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `device-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function detectLabel() {
  if (typeof navigator === "undefined") return "Устройство семьи";
  const ua = navigator.userAgent;
  if (/iPad|iPhone|iPod/i.test(ua)) return "iPhone или iPad";
  if (/Android/i.test(ua)) return "Телефон Android";
  if (/Windows/i.test(ua)) return "Компьютер Windows";
  if (/Macintosh|Mac OS/i.test(ua)) return "Компьютер Mac";
  return "Устройство семьи";
}

export function getFamilyDevice() {
  if (typeof window === "undefined") return { deviceId: "server-device", deviceLabel: "Устройство семьи" };
  let deviceId = window.localStorage.getItem(DEVICE_KEY);
  if (!deviceId) {
    deviceId = makeId();
    window.localStorage.setItem(DEVICE_KEY, deviceId);
  }
  let deviceLabel = window.localStorage.getItem(DEVICE_LABEL_KEY);
  if (!deviceLabel) {
    deviceLabel = detectLabel();
    window.localStorage.setItem(DEVICE_LABEL_KEY, deviceLabel);
  }
  return { deviceId, deviceLabel };
}
