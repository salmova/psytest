-- Библиотека тестов: вопросы, варианты ответа, ключ и нормы.
create table public.tests (
  code text primary key check (code ~ '^[A-Z][A-Z0-9]{0,7}$'),
  definition jsonb not null,
  updated_at timestamptz not null default now()
);

-- Опрос = одна ссылка. definition хранит снимок анкеты и тестов на момент создания и больше не меняется,
-- поэтому правка теста в библиотеке не затрагивает уже собранные данные.
create table public.surveys (
  id text primary key check (id ~ '^[2-9a-hj-np-tv-z]{6}$'),
  title text not null,
  definition jsonb not null,
  is_open boolean not null default true,
  is_main boolean not null default false,
  created_at timestamptz not null default now()
);
-- По общей ссылке открывается только один опрос.
create unique index one_main_survey on public.surveys (is_main) where is_main;

create table public.responses (
  id uuid primary key default gen_random_uuid(),
  participant text not null check (participant ~ '^[2-9A-HJ-NP-TV-Z]{6}$'),
  wave int not null check (wave > 0),
  survey text not null references public.surveys,
  age int not null check (age between 18 and 100),
  fields jsonb not null,
  answers jsonb not null,
  scores jsonb not null,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  active_seconds int not null check (active_seconds >= 0),
  unique (survey, participant, wave)
);

create table public.researchers (
  user_id uuid primary key references auth.users on delete cascade
);

alter table public.tests enable row level security;
alter table public.surveys enable row level security;
alter table public.responses enable row level security;
alter table public.researchers enable row level security;

-- Респондент не имеет прямого доступа ни к одной таблице.
revoke all on public.tests, public.surveys, public.responses, public.researchers from anon, authenticated;
grant select on public.researchers to authenticated;
grant select, insert, update, delete on public.tests to authenticated;
grant select, insert, delete, update (title, is_open, is_main) on public.surveys to authenticated;
grant select, delete on public.responses to authenticated;

create policy "researcher sees own membership" on public.researchers
  for select to authenticated using (user_id = (select auth.uid()));
create policy "researchers manage tests" on public.tests
  for all to authenticated using (exists (select 1 from public.researchers where user_id = (select auth.uid())))
  with check (exists (select 1 from public.researchers where user_id = (select auth.uid())));
create policy "researchers manage surveys" on public.surveys
  for all to authenticated using (exists (select 1 from public.researchers where user_id = (select auth.uid())))
  with check (exists (select 1 from public.researchers where user_id = (select auth.uid())));
create policy "researchers read responses" on public.responses
  for select to authenticated using (exists (select 1 from public.researchers where user_id = (select auth.uid())));
create policy "researchers delete responses" on public.responses
  for delete to authenticated using (exists (select 1 from public.researchers where user_id = (select auth.uid())));

-- Вызывается только серверной функцией после подсчёта баллов. Она же отдаёт испытуемому вопросы без ключа. Блокировка не даёт
-- двум одновременным отправкам одного участника получить одинаковый номер замера.
create function public.submit_response(
  p_participant text, p_survey text, p_age int, p_fields jsonb, p_answers jsonb,
  p_scores jsonb, p_started timestamptz, p_seconds int
) returns int language plpgsql set search_path = '' as $$
declare w int;
begin
  perform pg_advisory_xact_lock(hashtext(p_survey || p_participant));
  select coalesce(max(wave), 0) + 1 into w from public.responses where survey = p_survey and participant = p_participant;
  insert into public.responses (participant, wave, survey, age, fields, answers, scores, started_at, active_seconds)
  values (p_participant, w, p_survey, p_age, p_fields, p_answers, p_scores, p_started, p_seconds);
  return w;
end $$;
revoke execute on function public.submit_response from public, anon, authenticated;
grant execute on function public.submit_response to service_role;
grant select on public.surveys to service_role;
grant select, insert on public.responses to service_role;
