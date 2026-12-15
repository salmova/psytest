import { ammon } from './ammon.ts'
import { batteryOf } from './battery.ts'
import { demoTests } from './demoTests.ts'
import kuhnJson from '../../supabase/library/KUHN.json' with { type: 'json' }
import { ageMode, formProblems, forRespondent } from './fields.ts'
import { formOf } from './forms.ts'
import { newCode } from './participant.ts'
import { bounds, scoreAll } from './scoring.ts'
import type { Answers, Config, FieldValues, PublicSurvey, ResponseRow, Submission, Survey, Test } from './types.ts'

/** Единственная точка доступа к данным: здесь в браузере, в cloud.ts в Supabase. */
export interface Repo {
  /** Опрос для испытуемого по коду его ссылки. */
  survey(id: string): Promise<PublicSurvey | null>
  config(): Promise<Config>
  list(): Promise<ResponseRow[]>
  submit(survey: string, s: Submission): Promise<ResponseRow>
  /** Удаляет прохождения по номерам, возвращает, сколько удалено. */
  remove(ids: string[]): Promise<number>
  /**
   * Сохраняет тест и возвращает названия опросов, куда сразу попала новая версия.
   * Тест из опроса с ответами не меняется: ответы считаются по тем вопросам и ключу, на которые отвечали.
   */
  saveTest(t: Test): Promise<string[]>
  /** Убирает тест из списка. Опросы с ним работают дальше: у каждого своя копия теста. */
  removeTest(code: string): Promise<void>
  /** form – код шаблона анкеты из forms.ts */
  addSurvey(title: string, tests: string[], form: string): Promise<Survey>
  /** Название меняется всегда, анкета и состав тестов – только пока в опросе нет ответов. */
  updateSurvey(id: string, title: string, tests: string[], form: string): Promise<void>
  /** Сохраняет ответы на вопросы анкеты, которые заполняет исследователь. */
  saveResearcher(id: string, values: FieldValues): Promise<void>
  setOpen(id: string, open: boolean): Promise<void>
  removeSurvey(id: string): Promise<void>
  /** Возвращает демо-ответы, не трогая добавленные тесты и опросы. */
  reset(): Promise<void>
}

export const ANSWERED = 'В опросе уже есть ответы, его тесты не меняются'
export const TEST_ANSWERED = 'Тест входит в опрос с ответами, его нельзя изменить'

interface State extends Config { rows: ResponseRow[] }

const kuhn = kuhnJson as Test

export const KEY = 'psytest.state.3'

// В адресе нет названия методики: испытуемый не должен узнать его заранее.
const ammonSurvey: Survey = { id: 'k7m4qx', title: 'Тест Аммона', tests: [ammon.code], open: true }
const demoSurvey: Survey = { id: 'p3w9tc', title: 'Два коротких теста подряд (пример)', tests: demoTests.map(t => t.code), open: true }
const kuhnSurvey: Survey = { id: 'r5kh2n', title: 'Кто я? (пример)', tests: [kuhn.code], open: true }
export const seedConfig = (): Config => structuredClone({ tests: [ammon, ...demoTests, kuhn], surveys: [ammonSurvey, demoSurvey, kuhnSurvey] })

// Вымышленные ответы на вопрос «Кто я?» для демонстрации свободных ответов.
const selfWords = ['студентка', 'дочь', 'подруга', 'человек', 'люблю читать', 'иногда ленивая', 'будущий психолог', 'сладкоежка',
  'добрый', 'упрямый', 'оптимист', 'меломан', 'хорошо плаваю', 'устала', 'мечтатель', 'сестра', 'сын', 'специалист',
  'любитель природы', 'домосед', 'не знаю, кто я', 'хозяин кота', 'спортсмен', 'хочу создать семью', 'бываю вспыльчивым']

export function addRow(c: Config, survey: string, rows: ResponseRow[], s: Submission, id: string): ResponseRow {
  const found = c.surveys.find(x => x.id === survey)
  if (!found) throw new Error(`Нет опроса ${survey}`)
  const b = batteryOf(c, found)
  // Те же правила анкеты, что в базе (0004_forms.sql), чтобы демо не принимало того, что не примет база.
  const problems = Object.values(formProblems(forRespondent(b.fields), s.fields))
  if (problems.length) throw new Error('Анкета: ' + problems[0])
  if ((ageMode(b.fields) === 'none') !== (s.age === null)) throw new Error('Возраст не совпадает с анкетой опроса')
  const waves = rows.filter(r => r.survey === survey && r.participant === s.participant).map(r => r.wave)
  return { ...s, id, wave: Math.max(0, ...waves) + 1, survey, scores: scoreAll(b, s.answers), researcher: {} }
}

/** Искусственные ответы с постоянным зерном, чтобы демонстрация всегда выглядела одинаково. */
export function seedRows(): ResponseRow[] {
  let seed = 20261207
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd())
  const rows: ResponseRow[] = []
  const start = Date.UTC(2026, 9, 5, 7)

  // Доля ответов «Верно» подобрана так, чтобы средние были близки к нормам шкал.
  const ammonAnswers = (kinds: Record<string, number>): Answers => {
    const out: Record<number, number> = {}
    for (const s of ammon.scales) {
      const p = s.norm!.m / s.items.length
      const trait = 0.4 * kinds[s.kind]! + 0.35 * gauss()
      for (const i of s.items) out[i.n] = trait + gauss() + 0.7 * Math.log(p / (1 - p)) > 0 ? 1 : 0
    }
    return { [ammon.code]: out }
  }
  const demoAnswers = (): Answers => Object.fromEntries(demoTests.map(t => {
    const { min, max } = bounds(t)
    return [t.code, Object.fromEntries(t.scales.flatMap(s => {
      const trait = gauss()
      return s.items.map(i => {
        const x = Math.max(min, Math.min(max, Math.round((min + max) / 2 + (max - min) * 0.25 * (trait + gauss()))))
        return [i.n, i.reverse ? min + max - x : x]
      })
    }))]
  }))
  const push = (survey: Survey, participant: string, age: number, fields: Record<string, number>, answers: Answers, seconds: number, at: number) => {
    const activeSeconds = Math.round(seconds * (1 + rnd()))
    rows.push(addRow(seedConfig(), survey.id, rows, {
      participant, age, fields, answers, activeSeconds,
      startedAt: new Date(at).toISOString(), finishedAt: new Date(at + (activeSeconds + Math.round(rnd() * 90)) * 1000).toISOString(),
    }, `demo-${rows.length + 1}`))
  }
  for (let k = 0; k < 64; k++) {
    const code = newCode(rnd)
    const sex = rnd() < 0.42 ? 1 : 2
    const age = Math.round(18 + rnd() ** 1.4 * 47)
    const fields = { SEX: sex, EDU: rnd() < 0.2 ? 1 : rnd() < 0.4 ? 2 : 3, FAM: age < 25 ? 1 : 1 + Math.floor(rnd() * 3) }
    const health = gauss()
    const kinds = { Конструктивная: health, Деструктивная: gauss() - 0.4 * health, Дефицитарная: gauss() - 0.8 * health }
    const at = start + k * 15 * 3600e3 + rnd() * 5 * 3600e3
    push(ammonSurvey, code, age, fields, ammonAnswers(kinds), 1080, at)
    if (k % 4 === 0) push(ammonSurvey, code, age, fields, ammonAnswers({ ...kinds, Конструктивная: health + 0.6, Дефицитарная: kinds.Дефицитарная - 0.6 }), 1080, at + 21 * 86400e3)
    // Часть людей прошла и второй опрос с тем же кодом участника.
    if (k % 2) push(demoSurvey, code, age, fields, demoAnswers(), 110, at + 2 * 86400e3)
  }
  for (let k = 0; k < 16; k++) {
    const age = Math.round(18 + rnd() ** 1.6 * 40)
    const fields = { SEX: rnd() < 0.4 ? 1 : 2, EDU: rnd() < 0.5 ? 2 : 3, FAM: age < 25 ? 1 : 1 + Math.floor(rnd() * 3) }
    const words = [...selfWords].sort(() => rnd() - 0.5).slice(0, 6 + Math.floor(rnd() * 14))
    const marks = ['+', '+', '+', '–', '±', '?']
    const list = words.map(text => ({ text, rate: marks[Math.floor(rnd() * marks.length)]! }))
    push(kuhnSurvey, newCode(rnd), age, fields, { [kuhn.code]: { 1: list } }, 600, start + k * 30 * 3600e3)
  }
  return rows.sort((a, b) => a.finishedAt.localeCompare(b.finishedAt))
}

let memory: State | null = null

function load(): State {
  // Читаем заново каждый раз: тест и кабинет могут быть открыты в разных вкладках.
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) {
      const state = JSON.parse(saved) as State
      // Ответы, сохранённые до блока исследователя, получают его пустым.
      state.rows = state.rows.map(r => ({ ...r, researcher: r.researcher ?? {} }))
      return (memory = state)
    }
  } catch { /* хранилище недоступно: работаем в памяти */ }
  return (memory ??= { ...seedConfig(), rows: seedRows() })
}

function save(change: Partial<State>) {
  memory = { ...load(), ...change }
  try { localStorage.setItem(KEY, JSON.stringify(memory)) } catch { /* см. выше */ }
}

export const repo: Repo = {
  async survey(id) {
    const c = load()
    const s = c.surveys.find(x => x.id === id.toLowerCase())
    return s ? { battery: batteryOf(c, s), open: s.open } : null
  },
  async config() {
    const { tests, surveys } = load()
    return JSON.parse(JSON.stringify({ tests, surveys })) as Config
  },
  async list() { return [...load().rows] },
  async submit(survey, s) {
    const row = addRow(load(), survey, load().rows, s, crypto.randomUUID())
    save({ rows: [...load().rows, row] })
    return row
  },
  async remove(ids) {
    const { rows } = load(), gone = new Set(ids), keep = rows.filter(r => !gone.has(r.id))
    save({ rows: keep })
    return rows.length - keep.length
  },
  async saveTest(t) {
    const c = load(), answered = new Set(c.rows.map(r => r.survey))
    const using = c.surveys.filter(s => s.tests.includes(t.code))
    if (using.some(s => answered.has(s.id))) throw new Error(TEST_ANSWERED)
    // Опросы без копии берут тест из списка, с копией – получают новую версию в неё.
    const surveys = c.surveys.map(s => (s.battery && s.tests.includes(t.code)
      ? { ...s, battery: { ...s.battery, tests: s.battery.tests.map(x => (x.code === t.code ? t : x)) } }
      : s))
    save({ surveys, tests: c.tests.some(x => x.code === t.code) ? c.tests.map(x => (x.code === t.code ? t : x)) : [...c.tests, t] })
    return using.map(s => s.title)
  },
  async removeTest(code) {
    // Опросы демо ссылаются на тесты из списка, поэтому перед удалением сохраняем им копию.
    const c = load()
    save({
      surveys: c.surveys.map(s => (s.tests.includes(code) && !s.battery ? { ...s, battery: batteryOf(c, s) } : s)),
      tests: c.tests.filter(t => t.code !== code),
    })
  },
  async addSurvey(title, tests, form) {
    const s: Survey = { id: newCode().toLowerCase(), title, tests: [...tests], open: true, form }
    save({ surveys: [...load().surveys, s] })
    return s
  },
  async updateSurvey(id, title, tests, form) {
    const c = load(), s = c.surveys.find(x => x.id === id)
    if (!s) throw new Error('Опрос не найден')
    const same = s.tests.join() === tests.join() && formOf(s.form).code === form
    const locked = c.rows.some(r => r.survey === id)
    if (!same && locked) throw new Error(ANSWERED)
    const next: Survey = { ...s, title, tests: [...tests], form }
    // Пока ответов нет, анкета берётся из текущего шаблона, как и в рабочей версии (cloud.ts).
    if (!locked && s.battery) next.battery = { ...s.battery, form, fields: formOf(form).fields, tests: tests.map(code => c.tests.find(t => t.code === code) ?? s.battery!.tests.find(t => t.code === code)!) }
    save({ surveys: c.surveys.map(x => (x.id === id ? next : x)) })
  },
  async setOpen(id, open) { save({ surveys: load().surveys.map(s => (s.id === id ? { ...s, open } : s)) }) },
  async saveResearcher(id, values) { save({ rows: load().rows.map(r => (r.id === id ? { ...r, researcher: { ...values } } : r)) }) },
  async removeSurvey(id) {
    const { rows, surveys } = load()
    if (rows.some(r => r.survey === id)) throw new Error('У опроса есть ответы')
    save({ surveys: surveys.filter(s => s.id !== id) })
  },
  async reset() {
    const now = load(), seed = seedConfig(), ids = seed.surveys.map(s => s.id)
    save({
      tests: [...now.tests, ...seed.tests.filter(t => !now.tests.some(x => x.code === t.code))],
      surveys: [...now.surveys, ...seed.surveys.filter(s => !now.surveys.some(x => x.id === s.id))],
      rows: [...now.rows.filter(r => !ids.includes(r.survey)), ...seedRows()],
    })
  },
}
