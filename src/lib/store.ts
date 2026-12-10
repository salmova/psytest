import { auth, cloudRepo } from './cloud.ts'
import { repo as localRepo } from './repo.ts'

/** Рабочая сборка подключается к Supabase (.env.production). Без настроек – демо в браузере. */
export const cloud = !!import.meta.env.VITE_SUPABASE_URL
export const repo = cloud ? cloudRepo : localRepo
export { auth }
