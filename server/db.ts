import { and, asc, desc, eq, ne } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  birthdays,
  familyNotes,
  familyRecipes,
  InsertFamilyNote,
  InsertFamilyRecipe,
  InsertBirthday,
  InsertPushSubscription,
  InsertReminderSubscription,
  InsertUser,
  pushSubscriptions,
  reminderDispatches,
  reminderSubscriptions,
  users,
} from "../drizzle/schema";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("Database is not available");
  return db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await requireDb();
  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  const textFields = ["name", "email", "loginMethod"] as const;
  for (const field of textFields) {
    if (user[field] !== undefined) {
      values[field] = user[field] ?? null;
      updateSet[field] = user[field] ?? null;
    }
  }
  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }
  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (Object.keys(updateSet).length === 0) updateSet.lastSignedIn = new Date();
  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result.length > 0 ? result[0] : undefined;
}

export async function listBirthdays() {
  const db = await requireDb();
  return db.select().from(birthdays).orderBy(asc(birthdays.name));
}

export async function createBirthday(input: InsertBirthday) {
  const db = await requireDb();
  const result = await db.insert(birthdays).values(input);
  const id = Number(result[0].insertId);
  const created = await db.select().from(birthdays).where(eq(birthdays.id, id)).limit(1);
  return created[0];
}

export async function updateBirthday(id: number, input: Pick<InsertBirthday, "name" | "birthDate">) {
  const db = await requireDb();
  await db.update(birthdays).set({ ...input, updatedAt: new Date() }).where(eq(birthdays.id, id));
  const updated = await db.select().from(birthdays).where(eq(birthdays.id, id)).limit(1);
  return updated[0];
}

export async function deleteBirthday(id: number) {
  const db = await requireDb();
  await db.delete(birthdays).where(eq(birthdays.id, id));
  return { id };
}

export async function listReminderSubscriptions() {
  const db = await requireDb();
  return db
    .select()
    .from(reminderSubscriptions)
    .where(and(eq(reminderSubscriptions.enabled, 1), eq(reminderSubscriptions.channel, "telegram")))
    .orderBy(desc(reminderSubscriptions.createdAt));
}

export async function addReminderSubscription(input: InsertReminderSubscription) {
  const db = await requireDb();
  const existing = await db
    .select()
    .from(reminderSubscriptions)
    .where(and(eq(reminderSubscriptions.channel, "telegram"), eq(reminderSubscriptions.destination, input.destination)))
    .limit(1);
  if (existing[0]) {
    await db.update(reminderSubscriptions).set({ label: input.label, enabled: 1, updatedAt: new Date() }).where(eq(reminderSubscriptions.id, existing[0].id));
    return { ...existing[0], label: input.label, enabled: 1 };
  }
  const result = await db.insert(reminderSubscriptions).values(input);
  const id = Number(result[0].insertId);
  const created = await db.select().from(reminderSubscriptions).where(eq(reminderSubscriptions.id, id)).limit(1);
  return created[0];
}

export async function removeReminderSubscription(id: number) {
  const db = await requireDb();
  await db.update(reminderSubscriptions).set({ enabled: 0, updatedAt: new Date() }).where(eq(reminderSubscriptions.id, id));
  return { id };
}

export async function hasReminderDispatch(reminderDate: string) {
  const db = await requireDb();
  const result = await db.select({ id: reminderDispatches.id }).from(reminderDispatches).where(eq(reminderDispatches.reminderDate, reminderDate)).limit(1);
  return Boolean(result[0]);
}

export async function recordReminderDispatch(reminderDate: string, sentCount: number) {
  const db = await requireDb();
  await db.insert(reminderDispatches).values({ reminderDate, sentCount }).onDuplicateKeyUpdate({ set: { sentCount, attemptedAt: new Date() } });
}


// ── Web Push ──────────────────────────────────────────────────────────────────

export async function upsertPushSubscription(input: InsertPushSubscription) {
  const db = await requireDb();
  await db
    .insert(pushSubscriptions)
    .values(input)
    .onDuplicateKeyUpdate({ set: { userId: input.userId, endpoint: input.endpoint, p256dh: input.p256dh, auth: input.auth, lang: input.lang, updatedAt: new Date() } });
}

export async function removePushSubscription(endpointHash: string, userId?: string) {
  const db = await requireDb();
  const where = userId
    ? and(eq(pushSubscriptions.endpointHash, endpointHash), eq(pushSubscriptions.userId, userId))
    : eq(pushSubscriptions.endpointHash, endpointHash);
  await db.delete(pushSubscriptions).where(where);
}

export async function listPushSubscriptionsExcept(userId: string) {
  const db = await requireDb();
  return db.select().from(pushSubscriptions).where(ne(pushSubscriptions.userId, userId));
}


export async function listFamilyNotes() {
  const db = await requireDb();
  return db.select().from(familyNotes).orderBy(desc(familyNotes.updatedAt));
}

export async function createFamilyNote(input: InsertFamilyNote) {
  const db = await requireDb();
  const result = await db.insert(familyNotes).values(input);
  const id = Number(result[0].insertId);
  const created = await db.select().from(familyNotes).where(eq(familyNotes.id, id)).limit(1);
  return created[0];
}

export async function updateFamilyNote(id: number, deviceId: string, input: Pick<InsertFamilyNote, "personName" | "body">) {
  const db = await requireDb();
  await db.update(familyNotes).set({ ...input, updatedAt: new Date() }).where(and(eq(familyNotes.id, id), eq(familyNotes.deviceId, deviceId)));
  const updated = await db.select().from(familyNotes).where(eq(familyNotes.id, id)).limit(1);
  return updated[0];
}

export async function deleteFamilyNote(id: number, deviceId: string) {
  const db = await requireDb();
  await db.delete(familyNotes).where(and(eq(familyNotes.id, id), eq(familyNotes.deviceId, deviceId)));
  return { id };
}

export async function listFamilyRecipes() {
  const db = await requireDb();
  return db.select().from(familyRecipes).orderBy(desc(familyRecipes.updatedAt));
}

export async function createFamilyRecipe(input: InsertFamilyRecipe) {
  const db = await requireDb();
  const result = await db.insert(familyRecipes).values(input);
  const id = Number(result[0].insertId);
  const created = await db.select().from(familyRecipes).where(eq(familyRecipes.id, id)).limit(1);
  return created[0];
}

export async function updateFamilyRecipe(id: number, deviceId: string, input: Pick<InsertFamilyRecipe, "title" | "fromName" | "ingredients" | "instructions" | "photoData">) {
  const db = await requireDb();
  await db.update(familyRecipes).set({ ...input, updatedAt: new Date() }).where(and(eq(familyRecipes.id, id), eq(familyRecipes.deviceId, deviceId)));
  const updated = await db.select().from(familyRecipes).where(eq(familyRecipes.id, id)).limit(1);
  return updated[0];
}

export async function deleteFamilyRecipe(id: number, deviceId: string) {
  const db = await requireDb();
  await db.delete(familyRecipes).where(and(eq(familyRecipes.id, id), eq(familyRecipes.deviceId, deviceId)));
  return { id };
}
