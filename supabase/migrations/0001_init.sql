-- Схема базы. Её выполняют один раз в SQL Editor проекта Supabase (см. README).
-- Баллы в базе не хранятся: кабинет считает их из ответов по снимку теста в опросе,
-- поэтому испытуемый не может подделать результат, а ошибку в ключе можно исправить без пересчёта данных.

-- Библиотека тестов: вопросы, варианты ответа, ключ и нормы. definition – объект Test из src/lib/types.ts.
create table public.tests (
  code text primary key check (code ~ '^[A-Z][A-Z0-9]{0,7}$'),
  definition jsonb not null check (definition->>'code' = code),
  updated_at timestamptz not null default now()
);

-- Опрос = одна ссылка. definition = { fields, tests }: снимок анкеты и тестов на момент создания.
-- Он не меняется, поэтому правка теста в библиотеке не затрагивает уже собранные данные.
create table public.surveys (
  id text primary key check (id ~ '^[2-9a-hj-np-tv-z]{6}$'),
  title text not null check (length(title) between 1 and 200),
  definition jsonb not null check (jsonb_typeof(definition->'tests') = 'array' and jsonb_typeof(definition->'fields') = 'array'),
  is_open boolean not null default true,
  -- Кто начал до остановки набора, может закончить.
  closed_at timestamptz,
  is_main boolean not null default false,
  created_at timestamptz not null default now()
);
-- По общей ссылке открывается только один опрос.
create unique index one_main_survey on public.surveys (is_main) where is_main;

create table public.responses (
  id uuid primary key default gen_random_uuid(),
  participant text not null check (participant ~ '^[2-9A-HJ-NP-TV-Z]{6}$'),
  wave int not null check (wave > 0),
  survey text not null references public.surveys on delete restrict,
  age int not null check (age between 18 and 100),
  fields jsonb not null,
  answers jsonb not null,
  started_at timestamptz not null,
  finished_at timestamptz not null default now(),
  active_seconds int not null check (active_seconds between 0 and 604800),
  unique (survey, participant, wave)
);
create index responses_survey on public.responses (survey, finished_at);

-- Исследователи. Учётную запись создают в Authentication → Users, затем добавляют сюда (см. README).
create table public.researchers (
  user_id uuid primary key references auth.users on delete cascade,
  added_at timestamptz not null default now()
);

create function public.is_researcher() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.researchers where user_id = (select auth.uid()))
$$;

create function public.track_closing() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.is_open is distinct from old.is_open then
    new.closed_at := case when new.is_open then null else now() end;
  end if;
  return new;
end $$;
create trigger track_closing before update on public.surveys for each row execute function public.track_closing();

create function public.touch_test() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger touch_test before update on public.tests for each row execute function public.touch_test();

alter table public.tests enable row level security;
alter table public.surveys enable row level security;
alter table public.responses enable row level security;
alter table public.researchers enable row level security;

-- Испытуемый не имеет прямого доступа ни к одной таблице, только к двум функциям в конце файла.
revoke all on public.tests, public.surveys, public.responses, public.researchers from anon, authenticated;
grant select, insert, update, delete on public.tests to authenticated;
grant select, insert, delete on public.surveys to authenticated;
grant update (title, is_open, is_main) on public.surveys to authenticated;
grant select, delete on public.responses to authenticated;

create policy "researchers manage tests" on public.tests for all to authenticated
  using ((select public.is_researcher())) with check ((select public.is_researcher()));
create policy "researchers manage surveys" on public.surveys for all to authenticated
  using ((select public.is_researcher())) with check ((select public.is_researcher()));
create policy "researchers read responses" on public.responses for select to authenticated
  using ((select public.is_researcher()));
create policy "researchers delete responses" on public.responses for delete to authenticated
  using ((select public.is_researcher()));

-- Переключает общую ссылку одним действием. Права проверяет RLS: чужой вызов ничего не изменит.
create function public.set_main_survey(p_id text) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  update public.surveys set is_main = false where is_main and id <> p_id;
  update public.surveys set is_main = true where id = p_id;
  if not found then raise exception 'Нет опроса %', p_id using errcode = 'P0002'; end if;
end $$;

-- Опрос для испытуемого: без ключа, норм и индексов. p_id = null – опрос по общей ссылке.
create function public.respondent_survey(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id,
    'open', s.is_open,
    'fields', s.definition->'fields',
    'tests', (select jsonb_agg(t || '{"scales": [], "indices": []}' order by k)
              from jsonb_array_elements(s.definition->'tests') with ordinality as x(t, k)))
  from public.surveys s
  where case when p_id is null then s.is_main else s.id = lower(p_id) end
$$;

-- Принимает ответы, только если они точно соответствуют опросу: каждый вопрос и каждое поле анкеты
-- ровно один раз и только допустимыми значениями. Блокировка не даёт двум одновременным отправкам
-- одного участника получить одинаковый номер замера.
create function public.submit_response(
  p_survey text, p_participant text, p_age int, p_fields jsonb, p_answers jsonb, p_started timestamptz, p_seconds int
) returns int language plpgsql security definer set search_path = '' as $$
declare
  s public.surveys;
  t jsonb;
  f jsonb;
  given jsonb;
  w int;
begin
  if pg_column_size(p_fields) + pg_column_size(p_answers) > 200000 then
    raise exception 'Слишком большой ответ' using errcode = '22023';
  end if;
  select * into s from public.surveys where id = p_survey;
  if not found then raise exception 'Нет опроса %', p_survey using errcode = 'P0002'; end if;
  if not s.is_open and not (p_started < s.closed_at) then
    raise exception 'Набор в опрос остановлен' using errcode = 'P0001';
  end if;
  if p_started > now() + interval '10 minutes' then
    raise exception 'Время начала в будущем' using errcode = '22023';
  end if;

  if jsonb_typeof(p_fields) <> 'object'
    or (select count(*) from jsonb_object_keys(p_fields)) <> jsonb_array_length(s.definition->'fields') then
    raise exception 'Анкета не совпадает с опросом' using errcode = '22023';
  end if;
  for f in select * from jsonb_array_elements(s.definition->'fields') loop
    if not exists (select 1 from jsonb_array_elements(f->'options') o where o->'value' = p_fields->(f->>'code')) then
      raise exception 'Недопустимое значение поля %', f->>'code' using errcode = '22023';
    end if;
  end loop;

  if jsonb_typeof(p_answers) <> 'object'
    or (select count(*) from jsonb_object_keys(p_answers)) <> jsonb_array_length(s.definition->'tests') then
    raise exception 'Набор тестов не совпадает с опросом' using errcode = '22023';
  end if;
  for t in select * from jsonb_array_elements(s.definition->'tests') loop
    given := p_answers->(t->>'code');
    if jsonb_typeof(given) is distinct from 'object'
      or (select count(*) from jsonb_object_keys(given)) <> jsonb_array_length(t->'items')
      or exists (
        select 1 from jsonb_array_elements(t->'items') i
        where not exists (select 1 from jsonb_array_elements(t->'options') o where o->'value' = given->(i->>'n')))
    then
      raise exception 'Ответы на тест % не полные или недопустимые', t->>'code' using errcode = '22023';
    end if;
  end loop;

  perform pg_advisory_xact_lock(hashtext(p_survey || p_participant));
  select coalesce(max(wave), 0) + 1 into w from public.responses where survey = p_survey and participant = p_participant;
  insert into public.responses (participant, wave, survey, age, fields, answers, started_at, active_seconds)
  values (p_participant, w, p_survey, p_age, p_fields, p_answers, p_started, p_seconds);
  return w;
end $$;

-- Supabase по умолчанию открывает новые функции всем. Оставляем испытуемому только две.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.is_researcher(), public.set_main_survey(text) to authenticated;
grant execute on function public.respondent_survey(text), public.submit_response(text, text, int, jsonb, jsonb, timestamptz, int)
  to anon, authenticated;
