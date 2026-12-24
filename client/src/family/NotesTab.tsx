import { useMemo, useState } from "react";
import { Edit3, NotebookPen, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFamilyNote, deleteFamilyNote, listFamilyNotes, updateFamilyNote, type FamilyNote as Note } from "./db";
import { getFamilyDevice } from "./device";
import type { Language } from "@/i18n";
import type { copy } from "@/i18n";

type Copy = (typeof copy)[Language];

type Props = { language: Language; tr: Copy };

export default function NotesTab({ tr }: Props) {
  const device = useMemo(() => getFamilyDevice(), []);
  const [editing, setEditing] = useState<number | null>(null);
  const [personName, setPersonName] = useState("");
  const [body, setBody] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const notesQuery = useQuery({ queryKey: ["family-notes"], queryFn: listFamilyNotes, refetchInterval: 5000 });
  const create = useMutation({ mutationFn: createFamilyNote, onSuccess: () => notesQuery.refetch() });
  const update = useMutation({ mutationFn: updateFamilyNote, onSuccess: () => notesQuery.refetch() });
  const remove = useMutation({ mutationFn: (input: { id: number; deviceId: string }) => deleteFamilyNote(input.id, input.deviceId), onSuccess: () => notesQuery.refetch() });
  const notes = (notesQuery.data ?? []) as Note[];

  const reset = () => { setEditing(null); setPersonName(""); setBody(""); setFormOpen(false); };
  const openEdit = (note: Note) => { setEditing(note.id); setPersonName(note.personName); setBody(note.body); setFormOpen(true); };
  const save = async () => {
    if (!personName.trim() || !body.trim()) return;
    try {
      if (editing) await update.mutateAsync({ id: editing, ...device, personName: personName.trim(), body: body.trim() });
      else await create.mutateAsync({ ...device, personName: personName.trim(), body: body.trim() });
      toast.success(editing ? tr.noteSaved : tr.noteAdded);
      reset();
    } catch { toast.error(tr.notesError); }
  };
  const removeNote = async (note: Note) => {
    if (note.deviceId !== device.deviceId || !window.confirm(tr.noteDeleteConfirm)) return;
    try { await remove.mutateAsync({ id: note.id, ...device }); toast.success(tr.noteDeleted); } catch { toast.error(tr.notesError); }
  };

  return <section className="family-panel" aria-label={tr.notesTab}>
    <div className="family-heading"><div><span className="eyebrow"><NotebookPen size={15} /> {tr.notesEyebrow}</span><h2>{tr.notesTitle}</h2><p>{tr.notesHint}</p></div><button className="family-add-button" onClick={() => setFormOpen(true)} aria-label={tr.noteAdd}><Plus size={20} /></button></div>
    {formOpen && <div className="family-form-card"><div className="family-form-top"><strong>{editing ? tr.noteEdit : tr.noteNew}</strong><button className="close-inline" onClick={reset} aria-label={tr.close}><X size={18} /></button></div><label>{tr.notePerson}<input className="form-input" value={personName} onChange={event => setPersonName(event.target.value)} placeholder={tr.notePersonPlaceholder} maxLength={80} /></label><label>{tr.noteText}<textarea className="form-input family-textarea" value={body} onChange={event => setBody(event.target.value)} placeholder={tr.noteTextPlaceholder} maxLength={5000} /></label><p className="family-device">{tr.noteDevice}: {device.deviceLabel}</p><div className="family-form-actions"><Button className="button" variant="outline" onClick={reset}>{tr.cancel}</Button><Button className="button" onClick={() => void save()} disabled={create.isPending || update.isPending || !personName.trim() || !body.trim()}><Save size={16} /> {tr.save}</Button></div></div>}
    {notesQuery.isLoading ? <div className="empty-state loading-state">{tr.loading}</div> : notes.length === 0 ? <div className="empty-state family-empty"><NotebookPen size={34} /><strong>{tr.notesEmpty}</strong><span>{tr.notesEmptyHint}</span></div> : <div className="notes-list">{notes.map(note => <article className="note-card" key={note.id}><div className="note-card-top"><div><strong>{note.personName}</strong><span>{note.deviceLabel}</span></div>{note.deviceId === device.deviceId && <div className="note-actions"><button onClick={() => openEdit(note)} aria-label={tr.noteEdit}><Edit3 size={16} /></button><button onClick={() => void removeNote(note)} aria-label={tr.delete}><Trash2 size={16} /></button></div>}</div><p>{note.body}</p><time>{new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(note.updatedAt))}</time></article>)}</div>}
  </section>;
}
