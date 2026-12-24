import { int, mediumtext, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/** Core user table retained from the managed starter. */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const birthdays = mysqlTable("birthdays", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  /** YYYY-MM-DD; year is 0000 when the family does not want to store it. */
  birthDate: varchar("birthDate", { length: 10 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Birthday = typeof birthdays.$inferSelect;
export type InsertBirthday = typeof birthdays.$inferInsert;

export const reminderSubscriptions = mysqlTable("reminder_subscriptions", {
  id: int("id").autoincrement().primaryKey(),
  channel: mysqlEnum("channel", ["telegram"]).default("telegram").notNull(),
  label: varchar("label", { length: 80 }).notNull(),
  destination: varchar("destination", { length: 120 }).notNull(),
  enabled: int("enabled").default(1).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ReminderSubscription = typeof reminderSubscriptions.$inferSelect;
export type InsertReminderSubscription = typeof reminderSubscriptions.$inferInsert;

export const reminderDispatches = mysqlTable("reminder_dispatches", {
  id: int("id").autoincrement().primaryKey(),
  reminderDate: varchar("reminderDate", { length: 10 }).notNull().unique(),
  sentCount: int("sentCount").default(0).notNull(),
  attemptedAt: timestamp("attemptedAt").defaultNow().notNull(),
});

export type ReminderDispatch = typeof reminderDispatches.$inferSelect;

export const familyNotes = mysqlTable("family_notes", {
  id: int("id").autoincrement().primaryKey(),
  personName: varchar("personName", { length: 80 }).notNull(),
  body: text("body").notNull(),
  deviceId: varchar("deviceId", { length: 100 }).notNull(),
  deviceLabel: varchar("deviceLabel", { length: 120 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type FamilyNote = typeof familyNotes.$inferSelect;
export type InsertFamilyNote = typeof familyNotes.$inferInsert;

export const familyRecipes = mysqlTable("family_recipes", {
  id: int("id").autoincrement().primaryKey(),
  title: varchar("title", { length: 120 }).notNull(),
  fromName: varchar("fromName", { length: 80 }).notNull(),
  ingredients: text("ingredients").notNull(),
  instructions: text("instructions").notNull(),
  photoData: mediumtext("photoData"),
  deviceId: varchar("deviceId", { length: 100 }).notNull(),
  deviceLabel: varchar("deviceLabel", { length: 120 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type FamilyRecipe = typeof familyRecipes.$inferSelect;
export type InsertFamilyRecipe = typeof familyRecipes.$inferInsert;


/** Адреса устройств для Web Push. Хранятся только с согласия и удаляются при выключении или выходе из чата. */
export const pushSubscriptions = mysqlTable("push_subscriptions", {
  id: int("id").autoincrement().primaryKey(),
  /** id участника чата в Supabase (uuid) */
  userId: varchar("userId", { length: 36 }).notNull(),
  endpointHash: varchar("endpointHash", { length: 64 }).notNull().unique(),
  endpoint: text("endpoint").notNull(),
  p256dh: varchar("p256dh", { length: 255 }).notNull(),
  auth: varchar("auth", { length: 64 }).notNull(),
  lang: varchar("lang", { length: 2 }).default("uk").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;
export type InsertPushSubscription = typeof pushSubscriptions.$inferInsert;
