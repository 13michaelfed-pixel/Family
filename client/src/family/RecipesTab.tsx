import { useMemo, useRef, useState } from "react";
import { BookOpen, ChefHat, Edit3, ImagePlus, Plus, Save, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { createFamilyRecipe, deleteFamilyRecipe, listFamilyRecipes, updateFamilyRecipe, type FamilyRecipe as Recipe } from "./db";
import { getFamilyDevice } from "./device";
import type { Language } from "@/i18n";
import type { copy } from "@/i18n";

type Copy = (typeof copy)[Language];
type Props = { language: Language; tr: Copy };

function resizeImage(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("photo"));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("photo"));
      image.onload = () => {
        const max = 1280;
        const ratio = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(image.naturalWidth * ratio);
        canvas.height = Math.round(image.naturalHeight * ratio);
        canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export default function RecipesTab({ tr }: Props) {
  const device = useMemo(() => getFamilyDevice(), []);
  const inputRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<Recipe | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [fromName, setFromName] = useState("");
  const [ingredients, setIngredients] = useState("");
  const [instructions, setInstructions] = useState("");
  const [photoData, setPhotoData] = useState<string | null>(null);
  const recipesQuery = useQuery({ queryKey: ["family-recipes"], queryFn: listFamilyRecipes, refetchInterval: 10000 });
  const create = useMutation({ mutationFn: createFamilyRecipe, onSuccess: () => recipesQuery.refetch() });
  const update = useMutation({ mutationFn: updateFamilyRecipe, onSuccess: () => recipesQuery.refetch() });
  const remove = useMutation({ mutationFn: (input: { id: number; deviceId: string }) => deleteFamilyRecipe(input.id, input.deviceId), onSuccess: () => recipesQuery.refetch() });
  const recipes = (recipesQuery.data ?? []) as Recipe[];

  const reset = () => { setFormOpen(false); setEditing(null); setTitle(""); setFromName(""); setIngredients(""); setInstructions(""); setPhotoData(null); if (inputRef.current) inputRef.current.value = ""; };
  const openEdit = (recipe: Recipe) => { setEditing(recipe.id); setTitle(recipe.title); setFromName(recipe.fromName); setIngredients(recipe.ingredients); setInstructions(recipe.instructions); setPhotoData(recipe.photoData); setFormOpen(true); };
  const save = async () => {
    if (!title.trim() || !fromName.trim() || !ingredients.trim() || !instructions.trim()) return;
    try {
      const input = { ...device, title: title.trim(), fromName: fromName.trim(), ingredients: ingredients.trim(), instructions: instructions.trim(), photoData };
      if (editing) await update.mutateAsync({ id: editing, ...input }); else await create.mutateAsync(input);
      toast.success(tr.recipeSaved); reset();
    } catch { toast.error(tr.recipesError); }
  };
  const removeRecipe = async (recipe: Recipe) => {
    if (recipe.deviceId !== device.deviceId || !window.confirm(tr.recipeDeleteConfirm)) return;
    try { await remove.mutateAsync({ id: recipe.id, ...device }); toast.success(tr.recipeDeleted); if (selected?.id === recipe.id) setSelected(null); } catch { toast.error(tr.recipesError); }
  };
  const choosePhoto = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error(tr.recipePhotoOnly);
    if (file.size > 12 * 1024 * 1024) return toast.error(tr.recipePhotoLarge);
    try { setPhotoData(await resizeImage(file)); } catch { toast.error(tr.recipesError); }
  };

  return <section className="family-panel recipes-panel" aria-label={tr.recipesTab}>
    <div className="family-heading"><div><span className="eyebrow"><ChefHat size={15} /> {tr.recipesEyebrow}</span><h2>{tr.recipesTitle}</h2><p>{tr.recipesHint}</p></div><button className="family-add-button" onClick={() => setFormOpen(true)} aria-label={tr.recipeAdd}><Plus size={20} /></button></div>
    {formOpen && <div className="family-form-card recipe-form"><div className="family-form-top"><strong>{editing ? tr.recipeEdit : tr.recipeNew}</strong><button className="close-inline" onClick={reset} aria-label={tr.close}><X size={18} /></button></div><label>{tr.recipeName}<input className="form-input" value={title} onChange={event => setTitle(event.target.value)} placeholder={tr.recipeNamePlaceholder} maxLength={120} /></label><label>{tr.recipeFrom}<input className="form-input" value={fromName} onChange={event => setFromName(event.target.value)} placeholder={tr.recipeFromPlaceholder} maxLength={80} /></label><label>{tr.recipeIngredients}<textarea className="form-input family-textarea" value={ingredients} onChange={event => setIngredients(event.target.value)} placeholder={tr.recipeIngredientsPlaceholder} maxLength={10000} /></label><label>{tr.recipeInstructions}<textarea className="form-input family-textarea" value={instructions} onChange={event => setInstructions(event.target.value)} placeholder={tr.recipeInstructionsPlaceholder} maxLength={15000} /></label><input ref={inputRef} hidden type="file" accept="image/*" onChange={event => void choosePhoto(event.target.files?.[0])} /><div className="recipe-photo-picker">{photoData ? <img src={photoData} alt="" /> : <ImagePlus size={28} />}<div><strong>{tr.recipePhoto}</strong><span>{tr.recipePhotoHint}</span></div><button type="button" onClick={() => inputRef.current?.click()}>{tr.choosePhoto}</button></div><p className="family-device">{tr.noteDevice}: {device.deviceLabel}</p><div className="family-form-actions"><Button className="button" variant="outline" onClick={reset}>{tr.cancel}</Button><Button className="button" onClick={() => void save()} disabled={create.isPending || update.isPending || !title.trim() || !fromName.trim() || !ingredients.trim() || !instructions.trim()}><Save size={16} /> {tr.save}</Button></div></div>}
    {recipesQuery.isLoading ? <div className="empty-state loading-state">{tr.loading}</div> : recipes.length === 0 ? <div className="empty-state family-empty"><BookOpen size={34} /><strong>{tr.recipesEmpty}</strong><span>{tr.recipesEmptyHint}</span></div> : <div className="recipes-grid">{recipes.map(recipe => <article className="recipe-card" key={recipe.id}><button className="recipe-card-open" onClick={() => setSelected(recipe)}><div className="recipe-cover">{recipe.photoData ? <img src={recipe.photoData} alt="" loading="lazy" /> : <ChefHat size={38} />}</div><div className="recipe-card-copy"><strong>{recipe.title}</strong><span>{tr.recipeFrom}: {recipe.fromName}</span><small>{recipe.deviceLabel}</small></div></button>{recipe.deviceId === device.deviceId && <div className="recipe-card-actions"><button onClick={() => openEdit(recipe)} aria-label={tr.recipeEdit}><Edit3 size={16} /></button><button onClick={() => void removeRecipe(recipe)} aria-label={tr.delete}><Trash2 size={16} /></button></div>}</article>)}</div>}
    {selected && <div className="recipe-modal-backdrop" role="dialog" aria-modal="true" onMouseDown={event => { if (event.target === event.currentTarget) setSelected(null); }}><article className="recipe-modal"><button className="recipe-modal-close" onClick={() => setSelected(null)} aria-label={tr.close}><X size={20} /></button>{selected.photoData ? <img className="recipe-modal-photo" src={selected.photoData} alt="" /> : <div className="recipe-modal-photo recipe-modal-placeholder"><ChefHat size={54} /></div>}<div className="recipe-modal-body"><span className="eyebrow"><ChefHat size={15} /> {tr.recipeFrom}: {selected.fromName}</span><h2>{selected.title}</h2><h3>{tr.recipeIngredients}</h3><p className="recipe-pre">{selected.ingredients}</p><h3>{tr.recipeInstructions}</h3><p className="recipe-pre">{selected.instructions}</p><small>{selected.deviceLabel}</small></div></article></div>}
  </section>;
}
