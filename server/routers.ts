import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router } from "./_core/trpc";
import * as db from "./db";

const birthdayInput = z.object({
  name: z.string().trim().min(1, "Введите имя").max(60, "Имя слишком длинное"),
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Неверный формат даты").refine(isValidBirthDate, "Проверьте день и месяц"),
});

const birthdayIdInput = z.object({ id: z.number().int().positive() });

const deviceInput = z.object({
  deviceId: z.string().trim().min(8).max(100),
  deviceLabel: z.string().trim().min(1).max(120),
});

const noteInput = deviceInput.extend({
  personName: z.string().trim().min(1, "Введите имя").max(80),
  body: z.string().trim().min(1, "Введите текст заметки").max(5000),
});
const noteUpdateInput = noteInput.extend({ id: z.number().int().positive() });

const recipeInput = deviceInput.extend({
  title: z.string().trim().min(1, "Введите название рецепта").max(120),
  fromName: z.string().trim().min(1, "Укажите, от кого рецепт").max(80),
  ingredients: z.string().trim().min(1, "Введите ингредиенты").max(10000),
  instructions: z.string().trim().min(1, "Введите способ приготовления").max(15000),
  photoData: z.string().max(8_000_000).nullable().optional(),
});
const recipeUpdateInput = recipeInput.extend({ id: z.number().int().positive() });

function isValidBirthDate(value: string) {
  const [, monthText, dayText] = value.split("-");
  const month = Number(monthText);
  const day = Number(dayText);
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const leapSafeYear = 2000;
  const lastDay = new Date(Date.UTC(leapSafeYear, month, 0)).getUTCDate();
  return day <= lastDay;
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),

  birthdays: router({
    list: publicProcedure.query(() => db.listBirthdays()),
    create: publicProcedure.input(birthdayInput).mutation(({ input }) => db.createBirthday(input)),
    update: publicProcedure.input(birthdayIdInput.merge(birthdayInput)).mutation(({ input }) =>
      db.updateBirthday(input.id, { name: input.name, birthDate: input.birthDate })
    ),
    remove: publicProcedure.input(birthdayIdInput).mutation(({ input }) => db.deleteBirthday(input.id)),
  }),

  familyNotes: router({
    list: publicProcedure.query(() => db.listFamilyNotes()),
    create: publicProcedure.input(noteInput).mutation(({ input }) => db.createFamilyNote(input)),
    update: publicProcedure.input(noteUpdateInput).mutation(({ input }) => db.updateFamilyNote(input.id, input.deviceId, { personName: input.personName, body: input.body })),
    remove: publicProcedure.input(deviceInput.extend({ id: z.number().int().positive() })).mutation(({ input }) => db.deleteFamilyNote(input.id, input.deviceId)),
  }),

  familyRecipes: router({
    list: publicProcedure.query(() => db.listFamilyRecipes()),
    create: publicProcedure.input(recipeInput).mutation(({ input }) => db.createFamilyRecipe(input)),
    update: publicProcedure.input(recipeUpdateInput).mutation(({ input }) => db.updateFamilyRecipe(input.id, input.deviceId, { title: input.title, fromName: input.fromName, ingredients: input.ingredients, instructions: input.instructions, photoData: input.photoData ?? null })),
    remove: publicProcedure.input(deviceInput.extend({ id: z.number().int().positive() })).mutation(({ input }) => db.deleteFamilyRecipe(input.id, input.deviceId)),
  }),
});

export type AppRouter = typeof appRouter;

export function ensureScheduledRequest(isCron: boolean) {
  if (!isCron) throw new TRPCError({ code: "FORBIDDEN", message: "Scheduled endpoint is restricted" });
}
