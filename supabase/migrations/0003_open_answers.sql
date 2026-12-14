-- Свободные ответы. У вопроса теста появился тип (kind, см. Item в src/lib/types.ts):
--   нет или 'choice' – выбор варианта, варианты свои (options у вопроса) или общие для теста;
--   'text' – одна фраза; 'list' – несколько записей, у каждой при необходимости самооценка.
-- Функция приёма ответов проверяет каждый тип так же строго, как раньше выбор варианта:
-- каждый вопрос ровно один раз, допустимые варианты, непустой текст не длиннее предела,
-- число записей списка в пределах и оценка из списка оценок. Те же правила в scoring.ts (answerProblem).
-- Остальное тело функции то же, что в 0002_edit_surveys.sql.
create or replace function public.submit_response(
  p_survey text, p_participant text, p_age int, p_fields jsonb, p_answers jsonb, p_started timestamptz, p_seconds int
) returns int language plpgsql security definer set search_path = '' as $$
declare
  s public.surveys;
  t jsonb;
  f jsonb;
  i jsonb;
  e jsonb;
  a jsonb;
  given jsonb;
  kind text;
  lim int;
  bad boolean;
  w int;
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
        bad := not exists (select 1 from jsonb_array_elements(coalesce(i->'options', t->'options')) o where o->'value' = a);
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
                 else not exists (select 1 from jsonb_array_elements(i->'list'->'rate'->'options') o where o->'value' = e->'rate') end;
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
