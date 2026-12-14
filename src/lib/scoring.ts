import type { Answer, Answers, Battery, Entry, Item, Linear, Option, Scale, ScaleItem, Scores, Test, TestScore } from './types.ts'

export const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100

export const kindOf = (item: Item) => item.kind ?? 'choice'
/** Варианты вопроса: свои или общие для теста. */
export const optionsOf = (test: Test, item: Item): Option[] => item.options ?? test.options
/** Есть ли в тесте вопросы со свободным ответом или шкалы-счётчики: такие тесты пока не открываются в редакторе. */
export const hasOpen = (test: Test) => test.items.some(i => kindOf(i) !== 'choice' || i.options) || test.scales.some(s => s.count)
/** Предел длины записи, символов */
export const maxLength = (item: Item) => item.maxLength ?? 300

const range = (o: Option[]) => {
  const v = o.map(x => x.value)
  return { min: Math.min(...v), max: Math.max(...v) }
}

/** Границы общих вариантов теста. */
export const bounds = (test: Test) => range(test.options)

// Границы вариантов по номеру вопроса. Считаются один раз на тест: itemScore вызывается на каждый ответ.
const cache = new WeakMap<Test, Map<number, { min: number; max: number }>>()
function itemBounds(test: Test, n: number) {
  let m = cache.get(test)
  if (!m) cache.set(test, (m = new Map(test.items.map(i => [i.n, range(optionsOf(test, i))]))))
  return m.get(n) ?? range(test.options)
}

/** Балл пункта с учётом инверсии, но без веса. */
export function itemScore(test: Test, item: ScaleItem, answer: Answer): number {
  const { min, max } = itemBounds(test, item.n)
  const a = answer as number
  return item.reverse ? min + max - a : a
}

/** Записи списка, если ответ – список. */
export const entriesOf = (a: Answer | undefined): Entry[] => (Array.isArray(a) ? a : [])

/** Почему ответ не подходит к вопросу, или null. Те же правила проверяет база (0003_open_answers.sql). */
export function answerProblem(test: Test, item: Item, a: Answer | undefined): string | null {
  if (a === undefined) return 'нет ответа'
  const kind = kindOf(item)
  if (kind === 'choice') return optionsOf(test, item).some(o => o.value === a) ? null : `нет варианта ${JSON.stringify(a)}`
  if (kind === 'text') return typeof a === 'string' && a.trim() && a.length <= maxLength(item) ? null : 'нужен текст'
  const spec = item.list!
  if (!Array.isArray(a) || a.length < spec.min || a.length > spec.max) return `нужно от ${spec.min} до ${spec.max} записей`
  for (const e of a) {
    if (typeof e?.text !== 'string' || !e.text.trim() || e.text.length > maxLength(item)) return 'пустая или слишком длинная запись'
    if (spec.rate ? !spec.rate.options.some(o => o.value === e.rate) : e.rate !== undefined) return 'нет оценки записи'
  }
  return null
}

const linear = (f: Linear, raw: Record<string, number>) =>
  f.terms.reduce((s, t) => s + t.coef * raw[t.scale]!, f.const ?? 0)

/** Сырой балл шкалы: сумма пунктов или, у счётчика, число записей списка. */
function rawScore(test: Test, s: Scale, answers: Record<number, Answer>): number {
  if (s.count) {
    const list = entriesOf(answers[s.count.n])
    return s.count.rate === undefined ? list.length : list.filter(e => e.rate === s.count!.rate).length
  }
  return s.items.reduce((sum, i) => sum + itemScore(test, i, answers[i.n]!) * (i.weight ?? 1), 0)
}

export function scoreTest(test: Test, answers: Record<number, Answer>): TestScore {
  for (const i of test.items) {
    const a = answers[i.n]
    if (a === undefined) throw new Error(`${test.code}: нет ответа на пункт ${i.n}`)
    const p = answerProblem(test, i, a)
    if (p) throw new Error(`${test.code}: недопустимый ответ на пункт ${i.n}: ${p}`)
  }
  const raw: TestScore['raw'] = {}
  const t: TestScore['t'] = {}
  for (const s of test.scales) {
    const x = rawScore(test, s, answers)
    raw[s.code] = round2(x)
    if (s.norm) t[s.code] = round2(50 + (10 * (x - s.norm.m)) / s.norm.sd)
  }
  const indices: TestScore['indices'] = {}
  for (const i of test.indices) {
    const den = i.den ? linear(i.den, raw) : 1
    indices[i.code] = den === 0 ? null : round2(linear(i.num, raw) / den)
  }
  return { raw, t, indices }
}

export const scoreAll = (battery: Battery, answers: Answers): Scores =>
  Object.fromEntries(battery.tests.map(t => [t.code, scoreTest(t, answers[t.code] ?? {})]))

/** Возможный размах сырого балла шкалы: для оси гистограммы. */
export function scaleRange(test: Test, s: Scale) {
  if (s.count) return { lo: 0, hi: test.items.find(i => i.n === s.count!.n)?.list?.max ?? 0 }
  let lo = 0, hi = 0
  for (const i of s.items) {
    const b = itemBounds(test, i.n), w = i.weight ?? 1
    lo += Math.min(b.min * w, b.max * w)
    hi += Math.max(b.min * w, b.max * w)
  }
  return { lo, hi }
}

/** Проверяет ключ до запуска: опечатка в ключе испортит все собранные данные. */
export function validateBattery(b: Battery): string[] {
  const errors: string[] = []
  for (const t of b.tests) {
    const byN = new Map(t.items.map(i => [i.n, i]))
    if (byN.size !== t.items.length) errors.push(`${t.code}: номера пунктов повторяются`)
    for (const i of t.items) {
      const kind = kindOf(i)
      if (kind === 'choice' && optionsOf(t, i).length < 2) errors.push(`${t.code}: у вопроса ${i.n} меньше двух вариантов`)
      if (kind === 'list') {
        const l = i.list
        if (!l || !(l.min >= 1 && l.max >= l.min && l.max <= 100)) errors.push(`${t.code}: у списка ${i.n} нужно 1 ≤ min ≤ max ≤ 100`)
        else if (l.rate && new Set(l.rate.options.map(o => o.value)).size < 2) errors.push(`${t.code}: у списка ${i.n} меньше двух оценок`)
      }
    }
    const codes = new Set(t.scales.map(s => s.code))
    if (codes.size !== t.scales.length) errors.push(`${t.code}: коды шкал повторяются`)
    for (const s of t.scales) {
      if (new Set(s.items.map(i => i.n)).size !== s.items.length) errors.push(`${t.code}.${s.code}: пункт указан дважды`)
      for (const i of s.items) {
        const item = byN.get(i.n)
        if (!item) errors.push(`${t.code}.${s.code}: нет пункта ${i.n}`)
        else if (kindOf(item) !== 'choice') errors.push(`${t.code}.${s.code}: пункт ${i.n} без вариантов ответа нельзя суммировать`)
      }
      if (s.count) {
        const item = byN.get(s.count.n)
        if (s.items.length) errors.push(`${t.code}.${s.code}: у счётчика не бывает пунктов`)
        if (!item || kindOf(item) !== 'list') errors.push(`${t.code}.${s.code}: счётчик должен ссылаться на список`)
        else if (s.count.rate !== undefined && !item.list?.rate?.options.some(o => o.value === s.count!.rate))
          errors.push(`${t.code}.${s.code}: у списка ${s.count.n} нет оценки «${s.count.rate}»`)
      }
      if (s.norm && !(s.norm.sd > 0)) errors.push(`${t.code}.${s.code}: SD должно быть больше 0`)
    }
    for (const i of t.indices)
      for (const term of [...i.num.terms, ...(i.den?.terms ?? [])])
        if (!codes.has(term.scale)) errors.push(`${t.code}.${i.code}: нет шкалы ${term.scale}`)
  }
  return errors
}
