import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Cake, Download, Heart, ImagePlus, LoaderCircle, MessageCircle, Send, Upload, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { copy, localeFor, type Language } from "@/i18n";
import { supabase } from "@/chat/supabase";
import "./photos.css";

const BUCKET = "family-photos";
const MAX_BYTES = 20 * 1024 * 1024;
type Copy = (typeof copy)[Language];
type Photo = { id: string; storage_path: string; mime_type: string; created_at: string; url: string; likes: number; liked: boolean; comments: Comment[] };
type Comment = { id: string; body: string; created_at: string };
type PhotoRow = { id: string; storage_path: string; mime_type: string; created_at: string };
type LikeRow = { photo_id: string; user_id: string };
type CommentRow = { id: string; photo_id: string; body: string; created_at: string };

type Props = { language: Language; tr: Copy };

async function getMemberSession() {
  const current = await supabase.auth.getSession();
  if (current.data.session) return current.data.session;
  const inviteCode = window.localStorage.getItem("birthdays-family-invite-code") ?? "";
  const joined = await supabase.auth.signInAnonymously({ options: { data: { display_name: "Фото", invite_code: inviteCode } } });
  if (joined.error || !joined.data.session) throw joined.error ?? new Error("photo-session");
  return joined.data.session;
}

async function signedUrl(path: string) {
  const result = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  if (result.error || !result.data?.signedUrl) throw result.error ?? new Error("photo-url");
  return result.data.signedUrl;
}

export default function PhotoTab({ language, tr }: Props) {
  const [mode, setMode] = useState<"view" | "upload">("view");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [selected, setSelected] = useState<Photo | null>(null);
  const [comment, setComment] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const tapRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setSetupNeeded(false);
    try {
      const session = await getMemberSession();
      const [{ data: rows, error }, { data: likes }, { data: comments }] = await Promise.all([
        supabase.from("family_photos").select("id,storage_path,mime_type,created_at").order("created_at", { ascending: false }).limit(80),
        supabase.from("family_photo_likes").select("photo_id,user_id"),
        supabase.from("family_photo_comments").select("id,photo_id,body,created_at").order("created_at", { ascending: true }),
      ]);
      if (error) throw error;
      const likeRows = (likes ?? []) as LikeRow[];
      const commentRows = (comments ?? []) as CommentRow[];
      const built = await Promise.all(((rows ?? []) as PhotoRow[]).map(async row => ({
        ...row,
        url: await signedUrl(row.storage_path),
        likes: likeRows.filter(item => item.photo_id === row.id).length,
        liked: likeRows.some(item => item.photo_id === row.id && item.user_id === session.user.id),
        comments: commentRows.filter(item => item.photo_id === row.id).map(item => ({ id: item.id, body: item.body, created_at: item.created_at })),
      })));
      setPhotos(built);
    } catch (error) {
      if (/invite|family|profile|auth|row-level|permission/i.test(String(error))) setSetupNeeded(true);
      else toast.error(tr.photoUploadError);
    } finally {
      setLoading(false);
    }
  }, [tr.photoUploadError]);

  useEffect(() => { void load(); }, [load]);

  const dateFormatter = useMemo(() => new Intl.DateTimeFormat(localeFor(language), { day: "numeric", month: "short" }), [language]);

  const publish = async (file: File) => {
    if (!file.type.startsWith("image/")) return toast.error(tr.photoOnly);
    if (file.size > MAX_BYTES) return toast.error(tr.photoTooLarge);
    setUploading(true);
    try {
      const session = await getMemberSession();
      const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
      const path = `${session.user.id}/${crypto.randomUUID()}.${ext}`;
      const upload = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
      if (upload.error) throw upload.error;
      const inserted = await supabase.from("family_photos").insert({ uploader_id: session.user.id, storage_path: path, mime_type: file.type }).select("id").single();
      if (inserted.error) {
        await supabase.storage.from(BUCKET).remove([path]);
        throw inserted.error;
      }
      toast.success(tr.uploadPhoto);
      setMode("view");
      await load();
    } catch (error) {
      if (/invite|family|profile|auth|row-level|permission/i.test(String(error))) setSetupNeeded(true);
      else toast.error(tr.photoUploadError);
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const toggleLike = async (photo: Photo) => {
    try {
      const session = await getMemberSession();
      if (photo.liked) {
        const { error } = await supabase.from("family_photo_likes").delete().match({ photo_id: photo.id, user_id: session.user.id });
        if (error) throw error;
      } else {
        const { error } = await supabase.from("family_photo_likes").insert({ photo_id: photo.id, user_id: session.user.id });
        if (error) throw error;
      }
      setPhotos(items => items.map(item => item.id === photo.id ? { ...item, liked: !item.liked, likes: item.likes + (item.liked ? -1 : 1) } : item));
      setSelected(item => item?.id === photo.id ? { ...item, liked: !item.liked, likes: item.likes + (item.liked ? -1 : 1) } : item);
    } catch { toast.error(tr.photoUploadError); }
  };

  const addComment = async (photo: Photo) => {
    const body = comment.trim().slice(0, 500);
    if (!body) return;
    try {
      const session = await getMemberSession();
      const { data, error } = await supabase.from("family_photo_comments").insert({ photo_id: photo.id, user_id: session.user.id, body }).select("id,body,created_at").single();
      if (error) throw error;
      const next = { id: data.id, body: data.body, created_at: data.created_at };
      setPhotos(items => items.map(item => item.id === photo.id ? { ...item, comments: [...item.comments, next] } : item));
      setSelected(item => item?.id === photo.id ? { ...item, comments: [...item.comments, next] } : item);
      setComment("");
    } catch { toast.error(tr.photoUploadError); }
  };

  const download = async (photo: Photo) => {
    try {
      const response = await fetch(photo.url);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = `family-photo-${photo.id}.jpg`; link.click();
      URL.revokeObjectURL(url);
    } catch { window.open(photo.url, "_blank", "noopener,noreferrer"); }
  };

  return <section className="photos-panel" aria-label={tr.photosTab}>
    <div className="photos-heading"><div><span className="eyebrow"><ImagePlus size={15} /> {tr.photosTitle}</span><h2>{tr.photosTitle}</h2><p>{tr.photosHint}</p></div><button className="photos-upload-quick" onClick={() => setMode("upload")} aria-label={tr.photosUpload}><Upload size={18} /></button></div>
    <div className="photos-switch" role="tablist"><button className={mode === "view" ? "active" : ""} onClick={() => setMode("view")} role="tab"><ImagePlus size={15} /> {tr.photosView}</button><button className={mode === "upload" ? "active" : ""} onClick={() => setMode("upload")} role="tab"><Upload size={15} /> {tr.photosUpload}</button></div>
    {mode === "upload" ? <div className="photo-upload-card"><div className="photo-upload-icon"><ImagePlus size={30} /></div><strong>{tr.photosUpload}</strong><span>{tr.photosHint}</span><input ref={inputRef} type="file" accept="image/*" onChange={event => { const file = event.target.files?.[0]; if (file) void publish(file); }} hidden /><button className="button photo-picker" onClick={() => inputRef.current?.click()} disabled={uploading}>{uploading ? <><LoaderCircle className="spin" size={17} /> {tr.uploadingPhoto}</> : <><Upload size={17} /> {tr.choosePhoto}</>}</button>{setupNeeded && <p className="hint photo-setup-hint">{tr.photoSetupHint}</p>}</div> : <>{setupNeeded ? <div className="empty-state photo-empty"><ImagePlus size={32} /><strong>{tr.photoSetupHint}</strong></div> : loading ? <div className="empty-state loading-state"><LoaderCircle className="spin" size={23} /> {tr.loading}</div> : photos.length === 0 ? <div className="empty-state photo-empty"><ImagePlus size={34} /><strong>{tr.noPhotos}</strong><span>{tr.noPhotosHint}</span></div> : <div className="photo-feed" aria-label={tr.photosView}>{photos.map(photo => <article className="photo-reel" key={photo.id}><div className="photo-image-button" role="button" tabIndex={0} aria-label={tr.photosView} onTouchStart={e => { const t = e.touches[0]; tapRef.current = { x: t.clientX, y: t.clientY, moved: false }; }} onTouchMove={e => { if (!tapRef.current) return; const t = e.touches[0]; if (Math.abs(t.clientY - tapRef.current.y) > 10 || Math.abs(t.clientX - tapRef.current.x) > 10) tapRef.current.moved = true; }} onTouchEnd={() => { const didMove = tapRef.current?.moved; tapRef.current = null; if (!didMove) setSelected(photo); }} onClick={e => { if (e.detail === 0 || window.matchMedia("(pointer: fine)").matches) setSelected(photo); }} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(photo); } }}><img src={photo.url} alt="" loading="lazy" draggable={false} /></div><div className="photo-reel-shade" /><div className="photo-reel-bottom"><div className="photo-author"><span className="photo-avatar" aria-hidden="true"><UserRound size={19} /></span><strong>Семья</strong><span className="photo-author-badge"><Cake size={12} /></span></div><time>{dateFormatter.format(new Date(photo.created_at))}</time><p>{tr.photosHint}</p></div><div className="photo-reel-actions"><button className={photo.liked ? "liked" : ""} onClick={() => void toggleLike(photo)} aria-label={photo.liked ? tr.unlike : tr.like}><span className="photo-action-bubble"><Heart size={27} fill={photo.liked ? "currentColor" : "none"} /></span><span>{photo.likes}</span></button><button onClick={() => setSelected(photo)} aria-label={tr.comments}><span className="photo-action-bubble"><MessageCircle size={27} /></span><span>{photo.comments.length}</span></button><button onClick={() => void download(photo)} aria-label={tr.downloadPhoto}><span className="photo-action-bubble"><Download size={24} /></span><span>{tr.downloadPhoto}</span></button></div></article>)}</div>}</>}
    {selected && <div className="photo-lightbox" role="dialog" aria-modal="true" onMouseDown={event => { if (event.target === event.currentTarget) setSelected(null); }}><div className="photo-lightbox-card"><div className="photo-lightbox-toolbar"><button onClick={() => setSelected(null)} aria-label={tr.closePhoto}><X size={21} /></button><button onClick={() => void download(selected)} aria-label={tr.downloadPhoto}><Download size={19} /></button></div><img src={selected.url} alt="" /><div className="photo-comments"><div className="photo-actions"><button className={selected.liked ? "liked" : ""} onClick={() => void toggleLike(selected)}><Heart size={19} fill={selected.liked ? "currentColor" : "none"} /> {selected.likes}</button><span><MessageCircle size={18} /> {selected.comments.length} {tr.comments}</span></div><div className="comment-list">{selected.comments.map(item => <p key={item.id}>{item.body}</p>)}</div><form onSubmit={event => { event.preventDefault(); void addComment(selected); }}><input value={comment} onChange={event => setComment(event.target.value)} maxLength={500} placeholder={tr.writeComment} aria-label={tr.writeComment} /><button type="submit" aria-label={tr.sendComment}><Send size={18} /></button></form></div></div></div>}
  </section>;
}
