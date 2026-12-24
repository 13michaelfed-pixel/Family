import { supabase } from "@/chat/supabase";

export type Birthday = { id: number; name: string; birthDate: string };
export type FamilyNote = {
  id: number;
  personName: string;
  body: string;
  deviceId: string;
  deviceLabel: string;
  createdAt: string;
  updatedAt: string;
};
export type FamilyRecipe = {
  id: number;
  title: string;
  fromName: string;
  ingredients: string;
  instructions: string;
  photoData: string | null;
  deviceId: string;
  deviceLabel: string;
  createdAt: string;
  updatedAt: string;
};

type BirthdayRow = { id: number; name: string; birth_date: string };
type NoteRow = {
  id: number;
  person_name: string;
  body: string;
  device_id: string;
  device_label: string;
  created_at: string;
  updated_at: string;
};
type RecipeRow = {
  id: number;
  title: string;
  from_name: string;
  ingredients: string;
  instructions: string;
  photo_data: string | null;
  device_id: string;
  device_label: string;
  created_at: string;
  updated_at: string;
};

// ── Дни рождения ───────────────────────────────────────────────────────────
export async function listBirthdays(): Promise<Birthday[]> {
  const { data, error } = await supabase
    .from("birthdays")
    .select("id,name,birth_date")
    .order("name", { ascending: true });
  if (error) throw error;
  return ((data ?? []) as BirthdayRow[]).map(r => ({
    id: r.id,
    name: r.name,
    birthDate: r.birth_date,
  }));
}

export async function createBirthday(input: { name: string; birthDate: string }) {
  const { error } = await supabase.from("birthdays").insert({
    name: input.name,
    birth_date: input.birthDate,
  });
  if (error) throw error;
}

export async function updateBirthday(input: { id: number; name: string; birthDate: string }) {
  const { error } = await supabase
    .from("birthdays")
    .update({ name: input.name, birth_date: input.birthDate, updated_at: new Date().toISOString() })
    .eq("id", input.id);
  if (error) throw error;
}

export async function deleteBirthday(id: number) {
  const { error } = await supabase.from("birthdays").delete().eq("id", id);
  if (error) throw error;
}

// ── Заметки ────────────────────────────────────────────────────────────────
export async function listFamilyNotes(): Promise<FamilyNote[]> {
  const { data, error } = await supabase
    .from("family_notes")
    .select("id,person_name,body,device_id,device_label,created_at,updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as NoteRow[]).map(r => ({
    id: r.id,
    personName: r.person_name,
    body: r.body,
    deviceId: r.device_id,
    deviceLabel: r.device_label,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createFamilyNote(input: {
  personName: string;
  body: string;
  deviceId: string;
  deviceLabel: string;
}) {
  const { error } = await supabase.from("family_notes").insert({
    person_name: input.personName,
    body: input.body,
    device_id: input.deviceId,
    device_label: input.deviceLabel,
  });
  if (error) throw error;
}

export async function updateFamilyNote(input: {
  id: number;
  personName: string;
  body: string;
  deviceId: string;
  deviceLabel: string;
}) {
  const { error } = await supabase
    .from("family_notes")
    .update({
      person_name: input.personName,
      body: input.body,
      device_label: input.deviceLabel,
      updated_at: new Date().toISOString(),
    })
    .match({ id: input.id, device_id: input.deviceId });
  if (error) throw error;
}

export async function deleteFamilyNote(id: number, deviceId: string) {
  const { error } = await supabase
    .from("family_notes")
    .delete()
    .match({ id, device_id: deviceId });
  if (error) throw error;
}

// ── Рецепты ────────────────────────────────────────────────────────────────
export async function listFamilyRecipes(): Promise<FamilyRecipe[]> {
  const { data, error } = await supabase
    .from("family_recipes")
    .select("id,title,from_name,ingredients,instructions,photo_data,device_id,device_label,created_at,updated_at")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return ((data ?? []) as RecipeRow[]).map(r => ({
    id: r.id,
    title: r.title,
    fromName: r.from_name,
    ingredients: r.ingredients,
    instructions: r.instructions,
    photoData: r.photo_data,
    deviceId: r.device_id,
    deviceLabel: r.device_label,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function createFamilyRecipe(input: {
  title: string;
  fromName: string;
  ingredients: string;
  instructions: string;
  photoData?: string | null;
  deviceId: string;
  deviceLabel: string;
}) {
  const { error } = await supabase.from("family_recipes").insert({
    title: input.title,
    from_name: input.fromName,
    ingredients: input.ingredients,
    instructions: input.instructions,
    photo_data: input.photoData ?? null,
    device_id: input.deviceId,
    device_label: input.deviceLabel,
  });
  if (error) throw error;
}

export async function updateFamilyRecipe(input: {
  id: number;
  title: string;
  fromName: string;
  ingredients: string;
  instructions: string;
  photoData?: string | null;
  deviceId: string;
  deviceLabel: string;
}) {
  const { error } = await supabase
    .from("family_recipes")
    .update({
      title: input.title,
      from_name: input.fromName,
      ingredients: input.ingredients,
      instructions: input.instructions,
      photo_data: input.photoData ?? null,
      device_label: input.deviceLabel,
      updated_at: new Date().toISOString(),
    })
    .match({ id: input.id, device_id: input.deviceId });
  if (error) throw error;
}

export async function deleteFamilyRecipe(id: number, deviceId: string) {
  const { error } = await supabase
    .from("family_recipes")
    .delete()
    .match({ id, device_id: deviceId });
  if (error) throw error;
}
