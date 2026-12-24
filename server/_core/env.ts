// Platform values are read at use time. See the Webdev service/authentication skills.
export const ENV = {
  get appId() { return process.env.MANUS_PROJECT_ID ?? ""; },
  get cookieSecret() { return process.env.MANUS_JWT_SECRET ?? ""; },
  get databaseUrl() { return process.env.DATABASE_URL ?? ""; },
  // Web Push (бесплатно): ключи VAPID создаются командой `npx web-push generate-vapid-keys`.
  get vapidPublicKey() { return process.env.VAPID_PUBLIC_KEY ?? ""; },
  get vapidPrivateKey() { return process.env.VAPID_PRIVATE_KEY ?? ""; },
  get vapidSubject() { return process.env.VAPID_SUBJECT ?? ""; },
  // Нужны серверу только для проверки, что запрос пришёл от участника семейного чата.
  get supabaseUrl() { return (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? "").replace(/\/$/, ""); },
  get supabaseAnonKey() { return process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY ?? ""; },
  get publicAppUrl() { return process.env.PUBLIC_APP_URL ?? ""; },
  get oAuthServerUrl() { return process.env.MANUS_OAUTH_API_URL ?? ""; },
  // Preserve the legacy hint when supplied; otherwise roles remain application data.
  get ownerOpenId() { return process.env.OWNER_OPEN_ID ?? ""; },
  get isProduction() { return process.env.NODE_ENV === "production"; },
  get forgeApiUrl() { return process.env.MANUS_API_URL ?? ""; },
  get forgeApiKey() { return process.env.MANUS_API_KEY ?? ""; },
};

