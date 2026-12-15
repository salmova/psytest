/** Как разложить варианты ответа: сколько в строке и стоит ли кружок над подписью. */
export interface OptionLayout { n: number; top: boolean }

/** Средняя ширина буквы при 15px с запасом. Точность не нужна: слишком длинное слово перенесётся (style.css, .opt). */
const CHAR = 8.2
const GAP = 8
/** Поля, рамка, кружок и отступ: кружок слева от подписи или над ней. */
const SIDE = 60, TOP = 18
/** Выше трёх строк подпись в узкой ячейке читается плохо. */
const LINES = 3
/** Уже этого – телефон: варианты столбиком. */
const PHONE = 560

function lines(label: string, room: number): number {
  let n = 1, used = 0
  for (const word of label.split(/\s+/)) {
    const w = word.length * CHAR
    if (w > room) return Infinity
    if (used && used + CHAR + w > room) { n++; used = w } else used += (used ? CHAR : 0) + w
  }
  return n
}

/**
 * Шкала по возможности стоит в одну строку: так видно, что это ступени.
 * Не помещается – кружок над подписью, дальше ровные ряды (шесть вариантов – по три), две колонки и столбик.
 */
export function optionLayout(labels: string[], width: number): OptionLayout {
  const count = labels.length
  const fits = (n: number, taken: number) => labels.every(l => lines(l, (width - GAP * (n - 1)) / n - taken) <= LINES)
  if (count > 6) return { n: 1, top: false }
  if (width < PHONE) return { n: count === 2 && fits(2, SIDE) ? 2 : 1, top: false }
  if (count < 6) {
    if (fits(count, SIDE)) return { n: count, top: false }
    if (fits(count, TOP)) return { n: count, top: true }
  } else if (fits(3, SIDE)) return { n: 3, top: false }
  return { n: fits(2, SIDE) ? 2 : 1, top: false }
}
