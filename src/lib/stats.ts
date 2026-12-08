import { itemScore } from './scoring.ts'
import type { ResponseRow, Scale, Test } from './types.ts'

export const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length

/** Выборочная дисперсия (делитель n − 1), как в SPSS и R. */
export const variance = (x: number[]) => {
  const m = mean(x)
  return x.reduce((s, v) => s + (v - m) ** 2, 0) / (x.length - 1)
}

export const median = (x: number[]) => {
  const s = [...x].sort((a, b) => a - b)
  const h = s.length >> 1
  return s.length % 2 ? s[h]! : (s[h - 1]! + s[h]!) / 2
}

/** Альфа Кронбаха по взвешенным пунктам шкалы. null, если данных мало или нет разброса. */
export function cronbach(test: Test, scale: Scale, rows: ResponseRow[]): number | null {
  const k = scale.items.length
  if (rows.length < 3 || k < 2) return null
  const cols = scale.items.map(i => rows.map(r => itemScore(test, i, r.answers[test.code]![i.n]!) * (i.weight ?? 1)))
  const total = variance(rows.map((_, j) => cols.reduce((s, c) => s + c[j]!, 0)))
  if (total === 0) return null
  return (k / (k - 1)) * (1 - cols.reduce((s, c) => s + variance(c), 0) / total)
}
