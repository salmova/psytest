import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js'
import { formOf } from './forms.ts'
import { newCode } from './participant.ts'
import type { Repo } from './repo.ts'
import { scoreAll } from './scoring.ts'
import type { Answers, Battery, Config, Field, FieldValues, ResponseRow, Survey, Test } from './types.ts'

/** Рабочая версия: данные в Supabase. Права проверяет база (supabase/migrations), здесь – только удобство. */
let client: SupabaseClient | undefined
const db = () => (client ??= createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY))

/** Ошибка базы с понятным текстом для кабинета. */
function check<T>(r: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (r.error) throw new Error(r.error.code === '42501' ? 'Нет доступа. Войдите заново.' : r.error.message)
  return r.data as T
}

interface SurveyRow { id: string; title: string; definition: { form?: string; fields: Field[]; tests: Test[] }; is_open: boolean }
interface ResponseDb {
  id: string; participant: string; wave: number; survey: string; age: number | null; fields: FieldValues
  answers: Answers; started_at: string; finished_at: string; active_seconds: number; researcher_fields: FieldValues
}

const toSurvey = (r: SurveyRow): Survey => ({
  id: r.id, title: r.title, open: r.is_open, tests: r.definition.tests.map(t => t.code),
  ...(r.definition.form && { form: r.definition.form }),
  battery: { version: r.id, ...(r.definition.form && { form: r.definition.form }), fields: r.definition.fields, tests: r.definition.tests },
})

async function surveys(): Promise<SurveyRow[]> {
  return check(await db().from('surveys').select('id, title, definition, is_open').order('created_at')) as SurveyRow[]
}

async function library(): Promise<Test[]> {
  return (check(await db().from('tests').select('definition').order('code')) as { definition: Test }[]).map(t => t.definition)
}
async function answered(id: string) {
  const r = await db().from('responses').select('id', { count: 'exact', head: true }).eq('survey', id)
  check(r)
  return !!r.count
}

// PostgREST отдаёт не больше 1000 строк за запрос.
const PAGE = 1000

export const cloudRepo: Repo = {
  async survey(id) {
    const s = check(await db().rpc('respondent_survey', { p_id: id })) as
      { id: string; open: boolean; fields: Field[]; tests: Test[] } | null
    return s && { open: s.open, battery: { version: s.id, fields: s.fields, tests: s.tests } }
  },
  async config(): Promise<Config> {
    const [rows, tests] = await Promise.all([surveys(), library()])
    return { tests, surveys: rows.map(toSurvey) }
  },
  async list() {
    const batteries = new Map<string, Battery>((await surveys()).map(r => [r.id, toSurvey(r).battery!]))
    const out: ResponseRow[] = []
    for (let from = 0; ; from += PAGE) {
      const page = check(await db().from('responses')
        .select('id, participant, wave, survey, age, fields, answers, started_at, finished_at, active_seconds, researcher_fields')
        .order('finished_at').order('id').range(from, from + PAGE - 1)) as ResponseDb[]
      for (const r of page) out.push({
        id: r.id, participant: r.participant, wave: r.wave, survey: r.survey, age: r.age, fields: r.fields, answers: r.answers,
        startedAt: r.started_at, finishedAt: r.finished_at, activeSeconds: r.active_seconds,
        scores: scoreAll(batteries.get(r.survey)!, r.answers), researcher: r.researcher_fields,
      })
      if (page.length < PAGE) return out
    }
  },
  async submit(survey, s) {
    const wave = check(await db().rpc('submit_response', {
      p_survey: survey, p_participant: s.participant, p_age: s.age, p_fields: s.fields, p_answers: s.answers,
      p_started: s.startedAt, p_seconds: s.activeSeconds,
    })) as number
    // Испытуемый не может читать ответы, поэтому строку собираем сами. Баллы ему не показываются.
    return { ...s, id: '', wave, survey, scores: {}, researcher: {} }
  },
  async remove(ids) {
    let n = 0
    // Номера уходят в адрес запроса, поэтому длинный список делим на части.
    for (let i = 0; i < ids.length; i += 100) {
      const r = await db().from('responses').delete({ count: 'exact' }).in('id', ids.slice(i, i + 100))
      check(r)
      n += r.count ?? 0
    }
    return n
  },
  async saveTest(t) {
    const using = (await surveys()).filter(x => x.definition.tests.some(y => y.code === t.code))
    // База тоже не даст изменить такой тест, см. supabase/migrations/0002_edit_surveys.sql.
    for (const s of using) if (await answered(s.id)) throw new Error('Тест входит в опрос с ответами, его нельзя изменить')
    check(await db().from('tests').upsert({ code: t.code, definition: t }))
    for (const s of using) {
      const definition = { ...s.definition, tests: s.definition.tests.map(x => (x.code === t.code ? t : x)) }
      check(await db().from('surveys').update({ definition }).eq('id', s.id))
    }
    return using.map(s => s.title)
  },
  async removeTest(code) {
    check(await db().from('tests').delete().eq('code', code))
  },
  async addSurvey(title, codes, form) {
    const library = (await this.config()).tests
    const definition = { form, fields: formOf(form).fields, tests: codes.map(c => library.find(t => t.code === c)!) }
    // Код ссылки случайный: при редком совпадении с существующим пробуем другой.
    for (let attempt = 0; ; attempt++) {
      const id = newCode().toLowerCase()
      const r = await db().from('surveys').insert({ id, title, definition })
      if (!r.error) return toSurvey({ id, title, definition, is_open: true })
      if (r.error.code !== '23505' || attempt > 3) check(r)
    }
  },
  async updateSurvey(id, title, codes, form) {
    const s = (await surveys()).find(x => x.id === id)
    if (!s) throw new Error('Опрос не найден')
    const change: { title: string; definition?: SurveyRow['definition'] } = { title }
    const sameTests = s.definition.tests.map(t => t.code).join() === codes.join()
    const sameForm = formOf(s.definition.form).code === form
    const locked = await answered(id)
    if (locked && (!sameTests || !sameForm)) throw new Error('В опросе уже есть ответы, его анкета и тесты не меняются')
    // Пока ответов нет, анкета при сохранении берётся из текущего шаблона: в опросе могла остаться его прежняя версия.
    if (!locked) {
      const tests = sameTests ? s.definition.tests : await library()
      change.definition = {
        ...s.definition,
        form, fields: formOf(form).fields,
        tests: codes.map(c => tests.find(t => t.code === c) ?? s.definition.tests.find(t => t.code === c)!),
      }
    }
    check(await db().from('surveys').update(change).eq('id', id))
  },
  async setOpen(id, open) { check(await db().from('surveys').update({ is_open: open }).eq('id', id)) },
  async saveResearcher(id, values) {
    const r = await db().from('responses').update({ researcher_fields: values }, { count: 'exact' }).eq('id', id)
    check(r)
    if (!r.count) throw new Error('Прохождение не найдено или нет прав')
  },
  async removeSurvey(id) {
    const s = (await surveys()).find(x => x.id === id)
    const { count } = await db().from('responses').select('id', { count: 'exact', head: true }).eq('survey', id)
    if (!s || count) throw new Error('У опроса есть ответы')
    check(await db().from('surveys').delete().eq('id', id))
  },
  async reset() { throw new Error('В рабочей версии демо-ответов нет') },
}

/** Вход исследователя. */
export const auth = {
  async session(): Promise<Session | null> {
    const r = await db().auth.getSession()
    if (r.error) throw r.error
    return r.data.session
  },
  async signIn(email: string, password: string) {
    const r = await db().auth.signInWithPassword({ email, password })
    if (r.error) throw new Error(r.error.code === 'invalid_credentials' ? 'Неверная почта или пароль.' : r.error.message)
  },
  async signOut() { await db().auth.signOut({ scope: 'local' }) },
  async isResearcher() { return check(await db().rpc('is_researcher')) as boolean },
  onChange(f: (s: Session | null) => void) { return db().auth.onAuthStateChange((_, s) => f(s)).data.subscription },
}
