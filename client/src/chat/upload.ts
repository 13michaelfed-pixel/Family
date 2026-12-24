import * as tus from "tus-js-client";
import { MEDIA_BUCKET, SUPABASE_URL, supabase } from "./supabase";
import type { MessageKind } from "./types";

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  avif: "image/avif", heic: "image/heic", heif: "image/heif",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm",
  m4a: "audio/mp4",
};
const EXT_BY_MIME: Record<string, string> = {
  "audio/mp4": "m4a", "audio/webm": "webm", "video/mp4": "mp4", "video/webm": "webm",
  "video/quicktime": "mov", "image/jpeg": "jpg", "image/png": "png", "image/heic": "heic",
  "image/heif": "heif", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif",
};

/** Определяет тип вложения по MIME или расширению. Файл при этом не читается и не меняется. */
export function describeFile(file: File): { kind: Extract<MessageKind, "image" | "video">; mime: string } | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mime = file.type || MIME_BY_EXT[ext] || "";
  if (mime.startsWith("image/")) return { kind: "image", mime };
  if (mime.startsWith("video/")) return { kind: "video", mime };
  return null;
}

const SIX_MB = 6 * 1024 * 1024;

/**
 * Загружает исходные байты файла в приватный бакет: без canvas, без перекодирования.
 * До 6 МБ — обычная загрузка, больше — возобновляемая (TUS), чтобы большие видео
 * переживали обрывы связи.
 */
export async function uploadMedia(
  file: Blob,
  opts: { userId: string; originalName: string; mime: string; onProgress?: (fraction: number) => void },
): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const session = data.session;
  if (!session) throw new Error("Not signed in");

  const nameExt = opts.originalName.split(".").pop()?.toLowerCase();
  const ext = EXT_BY_MIME[opts.mime.split(";")[0]] ?? (nameExt && nameExt.length <= 5 ? nameExt : "bin");
  const path = `${opts.userId}/${crypto.randomUUID()}.${ext}`;

  if (file.size <= SIX_MB) {
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, {
      contentType: opts.mime,
      cacheControl: "31536000",
      upsert: false,
    });
    if (error) throw error;
    opts.onProgress?.(1);
    return path;
  }

  return new Promise<string>((resolve, reject) => {
    const upload = new tus.Upload(file, {
      endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${session.access_token}`, "x-upsert": "false" },
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      chunkSize: SIX_MB, // значение фиксировано требованиями Supabase
      metadata: {
        bucketName: MEDIA_BUCKET,
        objectName: path,
        contentType: opts.mime,
        cacheControl: "31536000",
      },
      onError: reject,
      onProgress: (sent, total) => opts.onProgress?.(total ? sent / total : 0),
      onSuccess: () => resolve(path),
    });
    upload.start();
  });
}
