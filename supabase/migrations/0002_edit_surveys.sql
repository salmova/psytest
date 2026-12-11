-- Правка опросов и тестов из кабинета.
-- Снимок тестов в опросе (definition) и сам тест меняются, только пока по ним нет ответов:
-- ответы всегда считаются по тем вопросам и ключу, на которые человек отвечал.

grant update (definition) on public.surveys to authenticated;

create function public.keep_answered_definition() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.definition is distinct from old.definition
    and exists (select 1 from public.responses where survey = old.id) then
    raise exception 'В опросе уже есть ответы, его тесты не меняются' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger keep_answered_definition before update of definition on public.surveys
  for each row execute function public.keep_answered_definition();

-- Тест из опроса с ответами не меняется и в списке: иначе список и копия в опросе разойдутся.
-- Удалять такой тест можно: опрос остаётся со своей копией.
create function public.keep_answered_test() returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (
    select 1 from public.surveys s join public.responses r on r.survey = s.id
    where s.definition->'tests' @> jsonb_build_array(jsonb_build_object('code', old.code))
  ) then
    raise exception 'Тест входит в опрос с ответами, его нельзя изменить' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger keep_answered_test before update on public.tests
  for each row execute function public.keep_answered_test();

-- Испытуемый сдаёт ответы с блокировкой строки опроса. Иначе снимок могли бы заменить
-- между проверкой ответов и их записью, и ответы легли бы под чужие вопросы.
-- Тело функции то же, что в 0001_init.sql, изменена только строка с for share.
create or replace function public.submit_response(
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

-- Как и в 0001: новые функции Supabase открывает всем, триггерные закрываем.
revoke execute on function public.keep_answered_definition(), public.keep_answered_test() from public, anon, authenticated;
