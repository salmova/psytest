import type { Answers, Battery, Linear, ScaleItem, Scores, Test, TestScore } from './types.ts'

export const round2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100

export const bounds = (test: Test) => {
  const v = test.options.map(o => o.value)
  return { min: Math.min(...v), max: Math.max(...v) }
}

/** Балл пункта с учётом инверсии, но без веса. */
export function itemScore(test: Test, item: ScaleItem, answer: number): number {
  const { min, max } = bounds(test)
  return item.reverse ? min + max - answer : answer
}

const linear = (f: Linear, raw: Record<string, number>) =>
  f.terms.reduce((s, t) => s + t.coef * raw[t.scale]!, f.const ?? 0)

export function scoreTest(test: Test, answers: Record<number, number>): TestScore {
  const allowed = new Set(test.options.map(o => o.value))
  for (const { n } of test.items) {
    const a = answers[n]
    if (a === undefined) throw new Error(`${test.code}: нет ответа на пункт ${n}`)
    if (!allowed.has(a)) throw new Error(`${test.code}: недопустимый ответ ${a} на пункт ${n}`)
  }
  const raw: TestScore['raw'] = {}
  const t: TestScore['t'] = {}
  for (const s of test.scales) {
    const x = s.items.reduce((sum, i) => sum + itemScore(test, i, answers[i.n]!) * (i.weight ?? 1), 0)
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

/** Проверяет ключ до запуска: опечатка в ключе испортит все собранные данные. */
export function validateBattery(b: Battery): string[] {
  const errors: string[] = []
  for (const t of b.tests) {
    const numbers = new Set(t.items.map(i => i.n))
    if (numbers.size !== t.items.length) errors.push(`${t.code}: номера пунктов повторяются`)
    const codes = new Set(t.scales.map(s => s.code))
    if (codes.size !== t.scales.length) errors.push(`${t.code}: коды шкал повторяются`)
    for (const s of t.scales) {
      if (new Set(s.items.map(i => i.n)).size !== s.items.length) errors.push(`${t.code}.${s.code}: пункт указан дважды`)
      for (const i of s.items) if (!numbers.has(i.n)) errors.push(`${t.code}.${s.code}: нет пункта ${i.n}`)
      if (s.norm && !(s.norm.sd > 0)) errors.push(`${t.code}.${s.code}: SD должно быть больше 0`)
    }
    for (const i of t.indices)
      for (const term of [...i.num.terms, ...(i.den?.terms ?? [])])
        if (!codes.has(term.scale)) errors.push(`${t.code}.${i.code}: нет шкалы ${term.scale}`)
  }
  return errors
}
