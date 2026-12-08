import { validateBattery } from './scoring.ts'
import type { Index, Option, ScaleItem, Test } from './types.ts'

export interface ScaleForm { code: string; short: string; title: string; kind: string; direct: string; reverse: string; m: string; sd: string }

/** Тест в том виде, в каком его вводит исследователь: списки вставляются текстом из Word или Excel. */
export interface TestForm {
  code: string; title: string; publicTitle: string; instruction: string; reminder: string; warning: string
  options: string; items: string; scales: ScaleForm[]; indices: Index[]; pageSize: number
}

export const presets: { title: string; text: string }[] = [
  { title: 'Верно / Неверно', text: '1 = Верно\n0 = Неверно' },
  { title: 'Да / Нет', text: '1 = Да\n0 = Нет' },
  { title: 'Согласие, 5 вариантов', text: '1 = Совершенно не согласен\n2 = Скорее не согласен\n3 = Трудно сказать\n4 = Скорее согласен\n5 = Совершенно согласен' },
  { title: 'Частота, 5 вариантов', text: '0 = Никогда\n1 = Редко\n2 = Иногда\n3 = Часто\n4 = Всегда' },
]

export const blankScale = (): ScaleForm => ({ code: '', short: '', title: '', kind: '', direct: '', reverse: '', m: '', sd: '' })

/** Первый свободный код вида T1, T2… */
export function freeCode(taken: string[]): string {
  let n = 1
  while (taken.includes('T' + n)) n++
  return 'T' + n
}

export const blankForm = (taken: string[]): TestForm => ({
  code: freeCode(taken), title: '', publicTitle: 'Опросник', instruction: '', reminder: '', warning: '',
  options: presets[0]!.text, items: '', scales: [blankScale()], indices: [], pageSize: 10,
})

const keyText = (items: ScaleItem[]) => items.map(i => i.n + (i.weight ? `×${i.weight}` : '')).join(', ')
const dec = (v?: number) => (v === undefined ? '' : String(v).replace('.', ','))

export const toForm = (t: Test): TestForm => ({
  code: t.code, title: t.title, publicTitle: t.publicTitle, instruction: t.instruction.join('\n'), reminder: t.reminder, warning: t.warning ?? '',
  options: t.options.map(o => `${o.value} = ${o.label}`).join('\n'),
  items: t.items.map(i => `${i.n}. ${i.text}`).join('\n'),
  scales: t.scales.map(s => ({
    code: s.code, short: s.short, title: s.title, kind: s.kind, m: dec(s.norm?.m), sd: dec(s.norm?.sd),
    direct: keyText(s.items.filter(i => !i.reverse)), reverse: keyText(s.items.filter(i => i.reverse)),
  })),
  indices: JSON.parse(JSON.stringify(t.indices)) as Index[], pageSize: t.pageSize,
})

const lines = (s: string) => s.split(/\r?\n/).map(x => x.trim()).filter(Boolean)
const number = (s: string) => (/^[-−]?\d+([.,]\d+)?$/.test(s.trim()) ? +s.trim().replace('−', '-').replace(',', '.') : NaN)

/** Понимает «1, 3, 5–8» и вес «12×2». */
export function parseKey(text: string, reverse = false): { items: ScaleItem[]; bad: string[] } {
  const items: ScaleItem[] = [], bad: string[] = []
  const tokens = text.replace(/\s*[-–—]\s*/g, '-').replace(/\s*[×xх*]\s*/gi, '×').split(/[\s,;.]+/).filter(Boolean)
  for (const token of tokens) {
    const m = /^(\d{1,4})(?:-(\d{1,4}))?(?:×(\d{1,2}))?$/.exec(token)
    const from = +(m?.[1] ?? 0), to = +(m?.[2] ?? from), weight = +(m?.[3] ?? 1)
    if (!m || from < 1 || to < from || weight < 1) { bad.push(token); continue }
    for (let n = from; n <= to; n++) items.push({ n, ...(reverse && { reverse }), ...(weight > 1 && { weight }) })
  }
  return { items, bad }
}

export interface Parsed { test: Test; errors: Record<string, string>; unused: number[] }

/** Собирает тест из формы. taken – коды других тестов. Сохранять можно, только если errors пуст. */
export function fromForm(f: TestForm, taken: string[]): Parsed {
  const errors: Record<string, string> = {}
  const code = f.code.trim().toUpperCase()
  if (!/^[A-Z][A-Z0-9]{0,7}$/.test(code)) errors.code = 'До 8 латинских букв и цифр, первая буква.'
  else if (taken.includes(code)) errors.code = 'Такой код уже есть у другого теста.'
  if (!f.title.trim()) errors.title = 'Введите название.'
  if (!f.publicTitle.trim()) errors.publicTitle = 'Введите заголовок.'

  const options: Option[] = []
  for (const line of lines(f.options)) {
    const m = /^([-−]?\d+(?:[.,]\d+)?)\s*[=–—:-]\s*(.+)$/.exec(line)
    if (m) options.push({ value: number(m[1]!), label: m[2]! })
    else errors.options ??= `Не понимаю строку «${line}». Нужно так: 1 = Верно.`
  }
  if (!errors.options && options.length < 2) errors.options = 'Нужно хотя бы два варианта ответа.'
  if (!errors.options && new Set(options.map(o => o.value)).size < options.length) errors.options = 'У двух вариантов одинаковый балл.'

  const items = lines(f.items).map((line, i) => {
    const m = /^(\d{1,4})(?:[.)](?!\d)|\t)\s*(.*)$/.exec(line)
    // Сбой нумерации означает пропущенный вопрос или вопрос, разорванный на две строки: ключ бы съехал.
    if (m && +m[1]! !== i + 1) errors.items ??= `Вопрос по порядку ${i + 1}, а в тексте номер ${m[1]}. Проверьте, не пропущен ли вопрос и не разбит ли он на две строки.`
    const text = m ? m[2]! : line
    if (!text) errors.items ??= `У вопроса ${i + 1} нет текста.`
    return { n: i + 1, text }
  })
  if (!items.length) errors.items = 'Вставьте вопросы, каждый с новой строки.'

  // Сначала занимаем сохранённые коды, чтобы новая шкала не получила уже занятый.
  const codes = new Set(f.scales.map(s => s.code).filter(Boolean))
  const scales = f.scales.map((s, i) => {
    let own = s.code
    for (let k = i + 1; !own; k++) if (!codes.has('S' + k)) codes.add(own = 'S' + k)
    const direct = parseKey(s.direct), reverse = parseKey(s.reverse, true)
    const all = [...direct.items, ...reverse.items]
    const bad = [...direct.bad, ...reverse.bad], outside = all.filter(x => x.n > items.length).map(x => x.n)
    const twice = all.filter((x, k) => all.findIndex(y => y.n === x.n) !== k).map(x => x.n)
    const m = number(s.m), sd = number(s.sd), hasNorm = !!(s.m.trim() || s.sd.trim())
    const e = !s.title.trim() ? 'Введите название шкалы.'
      : bad.length ? `Не понимаю «${bad.join(' ')}». Номера пишутся так: 1, 3, 5–8.`
        : !all.length ? 'Укажите номера вопросов.'
          : outside.length ? `Нет вопросов с номерами ${outside.join(', ')}.`
            : twice.length ? `Вопросы указаны дважды: ${twice.join(', ')}.`
              : hasNorm && !(Number.isFinite(m) && sd > 0) ? 'Для Т-балла нужны оба числа, SD больше нуля. Или оставьте оба поля пустыми.' : ''
    if (e) errors['scale' + i] = e
    return {
      code: own, short: s.short.trim() || `Ш${i + 1}`, title: s.title.trim(), kind: s.kind.trim(),
      items: all.sort((a, b) => a.n - b.n), ...(hasNorm && { norm: { m, sd } }),
    }
  })
  if (!scales.length) errors.scales = 'Добавьте хотя бы одну шкалу.'

  const test: Test = {
    code, title: f.title.trim(), publicTitle: f.publicTitle.trim(), instruction: lines(f.instruction), reminder: f.reminder,
    ...(f.warning.trim() && { warning: f.warning.trim() }), pageSize: f.pageSize, options, items, scales, indices: JSON.parse(JSON.stringify(f.indices)) as Index[],
  }
  if (!Object.keys(errors).length) {
    const rest = validateBattery({ version: '', fields: [], tests: [test] })
    if (rest.length) errors.scales = rest.join('; ')
  }
  const inKey = new Set(scales.flatMap(s => s.items.map(i => i.n)))
  return { test, errors, unused: items.map(i => i.n).filter(n => !inKey.has(n)) }
}
