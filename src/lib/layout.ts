/** Как разложить варианты ответа: сколько в строке и стоит ли кружок над подписью. */
export interface OptionLayout { n: number; top: boolean }

/** Ширина текста в пикселях. На странице её меряет браузер тем же шрифтом, в тестах хватает оценки по числу букв. */
export type Measure = (text: string) => number
const estimate: Measure = text => text.length * 8.8
const GAP = 8
/** Поля, рамка, кружок и отступ: кружок слева от подписи или над ней. */
const SIDE = 60, TOP = 18
/** Выше трёх строк подпись в узкой ячейке читается плохо. */
const LINES = 3
/** Уже этого – телефон: варианты столбиком. */
const PHONE = 560

function lines(label: string, room: number, measure: Measure): number {
  const space = measure(' ')
  let n = 1, used = 0
  for (const word of label.split(/\s+/)) {
    // Пиксель запаса: браузер округляет ширину, и впритык слово может порваться.
    const w = measure(word) + 1
    if (w > room) return Infinity
    if (used && used + space + w > room) { n++; used = w } else used += (used ? space : 0) + w
  }
  return n
}

/**
 * Шкала по возможности стоит в одну строку: так видно, что это ступени.
 * Не помещается – кружок над подписью, дальше ровные ряды (шесть вариантов – по три), две колонки и столбик.
 */
export function optionLayout(labels: string[], width: number, measure: Measure = estimate): OptionLayout {
  const count = labels.length
  const fits = (n: number, taken: number) => labels.every(l => lines(l, (width - GAP * (n - 1)) / n - taken, measure) <= LINES)
  if (count > 6) return { n: 1, top: false }
  if (width < PHONE) return { n: count === 2 && fits(2, SIDE) ? 2 : 1, top: false }
  if (count < 6) {
    if (fits(count, SIDE)) return { n: count, top: false }
    if (fits(count, TOP)) return { n: count, top: true }
  } else if (fits(3, SIDE)) return { n: 3, top: false }
  return { n: fits(2, SIDE) ? 2 : 1, top: false }
}
