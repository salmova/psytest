// Печатает supabase/seed.sql: тест Аммона в библиотеке и опрос с ним, открытый по общей ссылке.
// Запуск: node scripts/seed.ts > supabase/seed.sql
import { ammon } from '../src/lib/ammon.ts'
import { fields } from '../src/lib/battery.ts'

const json = (x: unknown) => `$json$${JSON.stringify(x)}$json$::jsonb`
process.stdout.write(`-- Создано scripts/seed.ts. Повторный запуск ничего не меняет.
insert into public.tests (code, definition) values ('${ammon.code}', ${json(ammon)})
on conflict (code) do nothing;

insert into public.surveys (id, title, definition, is_main)
select 'k7m4qx', 'Тест Аммона', ${json({ fields, tests: [ammon] })}, not exists (select 1 from public.surveys where is_main)
on conflict (id) do nothing;
`)
