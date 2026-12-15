-- Анкеты по шаблонам (студенты, пациенты стационара, без анкеты), см. src/lib/forms.ts.
-- Вопрос анкеты получил тип (kind, см. Field в src/lib/types.ts):
--   нет или 'choice' – один вариант; 'multi' – несколько; 'text' – строка; 'number' – число;
--   'birth' – дата рождения ГГГГ-ММ-ДД, по ней считается возраст.
-- У варианта может быть уточнение текстом (specify), ответ на него – под ключом «код.вариант».
-- Вопросы с by = 'researcher' заполняет исследователь в кабинете: испытуемый их не видит и не отправляет,
-- ответы хранятся в responses.researcher_fields.
-- Возраст: при дате рождения – полных лет по ней, без анкеты – не спрашивается (null),
-- у анкет до шаблонов – отдельным вопросом, как раньше.
-- Те же правила проверяет src/lib/fields.ts (formProblems).

alter table public.responses alter column age drop not null;
alter table public.responses add column researcher_fields jsonb not null default '{}'::jsonb
  check (jsonb_typeof(researcher_fields) = 'object' and pg_column_size(researcher_fields) < 20000);

grant update (researcher_fields) on public.responses to authenticated;
create policy "researchers fill responses" on public.responses for update to authenticated
  using ((select public.is_researcher())) with check ((select public.is_researcher()));

-- Испытуемый получает только свои вопросы анкеты.
create or replace function public.respondent_survey(p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', s.id,
    'open', s.is_open,
    'fields', (select coalesce(jsonb_agg(f order by k), '[]'::jsonb)
               from jsonb_array_elements(s.definition->'fields') with ordinality as y(f, k)
               where f->>'by' is distinct from 'researcher'),
    'tests', (select jsonb_agg(t || '{"scales": [], "indices": []}' order by k)
              from jsonb_array_elements(s.definition->'tests') with ordinality as x(t, k)))
  from public.surveys s
  where case when p_id is null then s.is_main else s.id = lower(p_id) end
$$;

-- Проверка тестов – та же, что в 0003_open_answers.sql; заново написана проверка анкеты и возраста.
create or replace function public.submit_response(
  p_survey text, p_participant text, p_age int, p_fields jsonb, p_answers jsonb, p_started timestamptz, p_seconds int
) returns int language plpgsql security definer set search_path = '' as $$
declare
  s public.surveys;
  t jsonb;
  f jsonb;
  o jsonb;
  i jsonb;
  e jsonb;
  a jsonb;
  given jsonb;
  kind text;
  lim int;
  bad boolean;
  w int;
  allowed text[] := '{}';
  asked int := 0;
  birth date;
  born int;
  nk text;
begin
  if pg_column_size(p_fields) + pg_column_size(p_answers) > 200000 then
    raise exception 'Слишком большой ответ' using errcode = '22023';
  end if;
  select * into s from public.surveys where id = p_survey for share;
  if not found then raise exception 'Нет опроса %', p_survey using errcode = 'P0002'; end if;
  if not s.is_open and not (p_started < s.closed_at) then
    raise exception 'Набор в опрос остановлен' using errcode = 'P0001';
  end if;
  if p_started > now() + interval '10 minutes' then
    raise exception 'Время начала в будущем' using errcode = '22023';
  end if;

  if jsonb_typeof(p_fields) is distinct from 'object' then
    raise exception 'Анкета не совпадает с опросом' using errcode = '22023';
  end if;
  for f in select * from jsonb_array_elements(s.definition->'fields') loop
    continue when f->>'by' = 'researcher';
    asked := asked + 1;
    allowed := allowed || (f->>'code');
    a := p_fields->(f->>'code');
    kind := coalesce(f->>'kind', 'choice');
    if a is null then
      bad := not coalesce((f->>'optional')::boolean, false);
    elsif kind = 'choice' then
      bad := jsonb_typeof(a) <> 'number'
        or not exists (select 1 from jsonb_array_elements(f->'options') x where x->'value' = a);
    elsif kind = 'multi' then
      bad := jsonb_typeof(a) <> 'array' or jsonb_array_length(a) = 0
        or exists (select 1 from jsonb_array_elements(a) v
                   where not exists (select 1 from jsonb_array_elements(f->'options') x where x->'value' = v))
        or (select count(distinct v) from jsonb_array_elements(a) v) <> jsonb_array_length(a)
        or (jsonb_array_length(a) > 1 and exists (
              select 1 from jsonb_array_elements(f->'options') x
              where coalesce((x->>'only')::boolean, false) and a @> jsonb_build_array(x->'value')));
    elsif kind = 'text' then
      bad := jsonb_typeof(a) <> 'string' or btrim(a #>> '{}') = ''
        or length(a #>> '{}') > coalesce((f->>'maxLength')::int, 300);
    elsif kind = 'number' then
      bad := jsonb_typeof(a) <> 'number'
        or (f ? 'min' and (a #>> '{}')::numeric < (f->>'min')::numeric)
        or (f ? 'max' and (a #>> '{}')::numeric > (f->>'max')::numeric)
        or (coalesce((f->>'integer')::boolean, false) and (a #>> '{}')::numeric <> trunc((a #>> '{}')::numeric));
    elsif kind = 'birth' then
      bad := jsonb_typeof(a) <> 'string' or (a #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$';
      if not bad then
        begin
          birth := (a #>> '{}')::date;
        exception when others then
          bad := true;
        end;
      end if;
      if not bad then
        born := extract(year from age(current_date, birth))::int;
        -- День рождения у испытуемого и у сервера может приходиться на разные сутки: допуск в год.
        bad := birth < date '1900-01-01' or birth > current_date + 1
          or p_age is null or abs(p_age - born) > 1;
      end if;
    else
      bad := true;
    end if;
    if bad then
      raise exception 'Недопустимое значение поля %', f->>'code' using errcode = '22023';
    end if;
    -- Уточнение обязательно к отмеченному варианту и не принимается к неотмеченному.
    for o in select * from jsonb_array_elements(coalesce(f->'options', '[]'::jsonb)) loop
      continue when o->>'specify' is null
        or not coalesce(a = o->'value' or (jsonb_typeof(a) = 'array' and a @> jsonb_build_array(o->'value')), false);
      nk := (f->>'code') || '.' || (o->>'value');
      allowed := allowed || nk;
      a := p_fields->nk;
      if a is null then
        bad := not coalesce((f->>'optional')::boolean, false);
      else
        bad := jsonb_typeof(a) <> 'string' or btrim(a #>> '{}') = '' or length(a #>> '{}') > 300;
      end if;
      if bad then
        raise exception 'Недопустимое уточнение поля %', f->>'code' using errcode = '22023';
      end if;
      a := p_fields->(f->>'code');
    end loop;
  end loop;
  if exists (select 1 from jsonb_object_keys(p_fields) k where k <> all(allowed)) then
    raise exception 'Анкета не совпадает с опросом' using errcode = '22023';
  end if;
  -- Без анкеты возраст не спрашивается; у анкеты без даты рождения он отдельный вопрос.
  if (asked = 0) <> (p_age is null) then
    raise exception 'Возраст не совпадает с анкетой опроса' using errcode = '22023';
  end if;

  if jsonb_typeof(p_answers) <> 'object'
    or (select count(*) from jsonb_object_keys(p_answers)) <> jsonb_array_length(s.definition->'tests') then
    raise exception 'Набор тестов не совпадает с опросом' using errcode = '22023';
  end if;
  for t in select * from jsonb_array_elements(s.definition->'tests') loop
    given := p_answers->(t->>'code');
    if jsonb_typeof(given) is distinct from 'object'
      or (select count(*) from jsonb_object_keys(given)) <> jsonb_array_length(t->'items') then
      raise exception 'Ответы на тест % не полные или недопустимые', t->>'code' using errcode = '22023';
    end if;
    for i in select * from jsonb_array_elements(t->'items') loop
      a := given->(i->>'n');
      kind := coalesce(i->>'kind', 'choice');
      lim := coalesce((i->>'maxLength')::int, 300);
      if a is null then
        bad := true;
      elsif kind = 'choice' then
        bad := not exists (select 1 from jsonb_array_elements(coalesce(i->'options', t->'options')) x where x->'value' = a);
      elsif kind = 'text' then
        bad := jsonb_typeof(a) <> 'string' or btrim(a #>> '{}') = '' or length(a #>> '{}') > lim;
      elsif kind = 'list' then
        bad := jsonb_typeof(a) <> 'array'
          or jsonb_array_length(a) < (i->'list'->>'min')::int
          or jsonb_array_length(a) > (i->'list'->>'max')::int;
        if not bad then
          for e in select * from jsonb_array_elements(a) loop
            bad := bad
              or jsonb_typeof(e) <> 'object'
              or jsonb_typeof(e->'text') is distinct from 'string'
              or btrim(e->>'text') = '' or length(e->>'text') > lim
              or exists (select 1 from jsonb_object_keys(e) k where k not in ('text', 'rate'))
              or case when i->'list'->'rate' is null then e ? 'rate'
                 else not exists (select 1 from jsonb_array_elements(i->'list'->'rate'->'options') x where x->'value' = e->'rate') end;
          end loop;
        end if;
      else
        bad := true;
      end if;
      if bad then
        raise exception 'Ответы на тест % не полные или недопустимые (пункт %)', t->>'code', i->>'n' using errcode = '22023';
      end if;
    end loop;
  end loop;

  perform pg_advisory_xact_lock(hashtext(p_survey || p_participant));
  select coalesce(max(wave), 0) + 1 into w from public.responses where survey = p_survey and participant = p_participant;
  insert into public.responses (participant, wave, survey, age, fields, answers, started_at, active_seconds)
  values (p_participant, w, p_survey, p_age, p_fields, p_answers, p_started, p_seconds);
  return w;
end $$;

-- create or replace сохраняет права на функции из 0001_init.sql: испытуемому по-прежнему доступны только эти две.
