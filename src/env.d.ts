interface ImportMetaEnv {
  /** Адрес проекта Supabase. Пусто – демо без базы. */
  readonly VITE_SUPABASE_URL: string
  /** Публичный ключ (publishable). Его можно показывать: доступ ограничивают правила в базе. */
  readonly VITE_SUPABASE_KEY: string
}
