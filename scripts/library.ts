// Печатает supabase/library.sql: тесты из supabase/library/*.json для библиотеки в базе.
// Запуск: node scripts/library.ts > supabase/library.sql
// Уже существующий тест не перезаписывается: его могли поправить в кабинете или он уже в опросе с ответами.
import { readdirSync, readFileSync } from 'node:fs'

const dir = new URL('../supabase/library/', import.meta.url)
const files = readdirSync(dir).filter(f => f.endsWith('.json')).sort()
const rows = files.map(f => {
  const t = JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { code: string }
  return `  ('${t.code}', $json$${JSON.stringify(t)}$json$::jsonb)`
})
process.stdout.write(`-- Создано scripts/library.ts из supabase/library/*.json. Повторный запуск ничего не меняет.
insert into public.tests (code, definition) values
${rows.join(',\n')}
on conflict (code) do nothing;
`)
