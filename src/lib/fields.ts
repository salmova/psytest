import type { Field, FieldValue, FieldValues } from './types.ts'

// Анкета: типы вопросов, проверка ответов и возраст. Те же правила проверяет база (0004_forms.sql).

export const fieldKind = (f: Field) => f.kind ?? 'choice'
export const forRespondent = (fields: Field[]) => fields.filter(f => f.by !== 'researcher')
export const forResearcher = (fields: Field[]) => fields.filter(f => f.by === 'researcher')

/** Экраны анкеты испытуемого: каждый раздел – отдельный экран. Без разделов, как и без анкеты, экран один. */
export function formScreens(fields: Field[]): Field[][] {
  const screens: Field[][] = [[]]
  for (const f of forRespondent(fields)) {
    if (f.section && screens.at(-1)!.length) screens.push([])
    screens.at(-1)!.push(f)
  }
  return screens
}
/** Ключ уточнения к варианту: «TBI.1» */
export const noteKey = (code: string, value: number) => `${code}.${value}`
/** Предел длины текста и уточнения, символов */
export const textMax = (f?: Field) => f?.maxLength ?? 300
export const AGE_MIN = 18
export const AGE_MAX = 100

/** Как спрашивается возраст: по дате рождения, отдельным вопросом (анкеты до шаблонов) или никак. */
export const ageMode = (fields: Field[]): 'birth' | 'ask' | 'none' =>
  fields.some(f => fieldKind(f) === 'birth') ? 'birth' : forRespondent(fields).length ? 'ask' : 'none'

/** Отмеченные варианты вопроса. */
export function picked(f: Field, v: FieldValue | undefined): number[] {
  const kind = fieldKind(f)
  if (kind === 'choice') return typeof v === 'number' ? [v] : []
  return kind === 'multi' && Array.isArray(v) ? v : []
}

/** «7,5» → 7.5; пустая строка или не число → NaN. */
export const parseNumber = (s: string) => (/^\s*-?\d+([.,]\d+)?\s*$/.test(s) ? +s.trim().replace(',', '.') : NaN)

/** Дата ГГГГ-ММ-ДД, если она настоящая и не позже сегодняшней. */
function birthDate(s: unknown, today: Date): Date | null {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const [y, m, d] = s.split('-').map(Number) as [number, number, number]
  const date = new Date(y, m - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d || y < 1900 || date > today) return null
  return date
}

/** Дата для поля ввода: ГГГГ-ММ-ДД → ДД.ММ.ГГГГ, недописанная дата остаётся как введена. */
export const dateText = (v: unknown) => (typeof v !== 'string' ? '' : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('.') : v)

/** Дата введена целиком: ГГГГ-ММ-ДД. Бывает ли такая, решает fieldProblem. */
export const dateDone = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

/** Введённая дата: «5.3.1980», «05/03/1980», «05 03 1980» → 1980-03-05. Недописанная возвращается как есть. */
export function dateValue(text: string): string {
  const m = /^\s*(\d{1,2})[^\d]+(\d{1,2})[^\d]+(\d{4})\s*$/.exec(text)
  return m ? `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}` : text.trim()
}

/** Точки и нули расставляются по ходу набора: 05031980 → 05.03.1980, «5» → «05.»: дня с пятёркой впереди не бывает. */
export function dateTyping(text: string): string {
  const parts = ['']
  for (const c of dateText(text.trim())) {
    if (/\d/.test(c) && parts.length < 3 && parts.at(-1)!.length === 2) parts.push('')
    const k = parts.length - 1, part = parts[k]!
    if (/\d/.test(c)) {
      if (k === 2 && part.length === 4) break
      parts[k] = !part && k < 2 && +c > (k ? 1 : 3) ? '0' + c : part + c
    } else if (part && k < 2) {
      parts[k] = part.padStart(2, '0')
      parts.push('')
    }
  }
  if (parts.length < 3 && parts.at(-1)!.length === 2) parts.push('')
  return parts.join('.')
}

/**
 * Почему такой набор не принимается, или null. Год проверяется по первым цифрам, пока набирается в конце поля;
 * при правке в середине – только целиком, иначе цифру в нём нельзя было бы заменить.
 */
export function dateRefusal(text: string, atEnd: boolean, today = new Date()): string | null {
  const [d = '', m = '', y = '', ...rest] = text.split('.'), now = today.getFullYear()
  if (/[^\d.]/.test(text)) return 'Дата пишется цифрами: день, месяц, год.'
  if (rest.length || d.length > 2 || m.length > 2 || y.length > 4) return 'Сначала сотрите лишние цифры.'
  if (d.length === 2 && (+d < 1 || +d > 31)) return 'День бывает от 01 до 31.'
  if (m.length === 2 && (+m < 1 || +m > 12)) return 'Месяц бывает от 01 до 12.'
  // Самый ранний и самый поздний год с таким началом: 19 → 1900…1999.
  const from = +y.padEnd(4, '0'), to = +y.padEnd(4, '9')
  if (y && (atEnd || y.length === 4) && (to < 1900 || from > now)) return `Год бывает от 1900 до ${now}.`
  return null
}

/** Полных лет на дату today, или null, если дата рождения неправильная. */
export function ageOn(birth: unknown, today = new Date()): number | null {
  const b = birthDate(birth, today)
  if (!b) return null
  const before = today.getMonth() < b.getMonth() || (today.getMonth() === b.getMonth() && today.getDate() < b.getDate())
  return today.getFullYear() - b.getFullYear() - (before ? 1 : 0)
}

const blank = (v: FieldValue | undefined) => v === undefined || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)

/** Почему ответ на вопрос не подходит, или null. Текст – для человека, который заполняет анкету. */
export function fieldProblem(f: Field, v: FieldValue | undefined, today = new Date()): string | null {
  const kind = fieldKind(f)
  if (blank(v)) {
    if (f.optional || f.by === 'researcher') return null
    return kind === 'choice' ? 'Выберите один вариант.' : kind === 'multi' ? 'Отметьте хотя бы один вариант.' : kind === 'birth' ? 'Укажите дату рождения.' : kind === 'number' ? 'Укажите число.' : 'Заполните поле.'
  }
  const values = (f.options ?? []).map(o => o.value)
  if (kind === 'choice') return typeof v === 'number' && values.includes(v) ? null : 'Выберите один из вариантов.'
  if (kind === 'multi') {
    if (!Array.isArray(v) || v.some(x => !values.includes(x)) || new Set(v).size !== v.length) return 'Отметьте варианты из списка.'
    const only = f.options!.find(o => o.only && v.includes(o.value))
    return only && v.length > 1 ? `Вариант «${only.label}» не совмещается с другими.` : null
  }
  if (kind === 'text') return typeof v === 'string' && v.length <= textMax(f) ? null : `Не длиннее ${textMax(f)} знаков.`
  if (kind === 'number') {
    const ok = typeof v === 'number' && Number.isFinite(v) && (f.min === undefined || v >= f.min) && (f.max === undefined || v <= f.max) && (!f.integer || Number.isInteger(v))
    return ok ? null : `Укажите ${f.integer ? 'целое число' : 'число'}${f.min !== undefined && f.max !== undefined ? ` от ${f.min} до ${f.max}` : ''}.`
  }
  if (kind === 'birth') {
    const age = ageOn(v, today)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return 'Допишите дату, например 15.03.1980.'
    if (age === null) return 'Проверьте дату: такой даты нет или она ещё не наступила.'
    return age < AGE_MIN || age > AGE_MAX ? `Участвовать могут люди от ${AGE_MIN} до ${AGE_MAX} лет.` : null
  }
  return 'Неизвестный тип вопроса.'
}

/**
 * Все ошибки ответов на эти вопросы: по коду вопроса, по ключу уточнения и «*» для лишних ключей.
 * Пустой объект – всё верно.
 */
export function formProblems(fields: Field[], v: FieldValues, today = new Date()): Record<string, string> {
  const e: Record<string, string> = {}
  const allowed = new Set<string>()
  for (const f of fields) {
    allowed.add(f.code)
    const p = fieldProblem(f, v[f.code], today)
    if (p) e[f.code] = p
    for (const o of f.options ?? []) {
      if (!o.specify || !picked(f, v[f.code]).includes(o.value)) continue
      const k = noteKey(f.code, o.value), note = v[k]
      allowed.add(k)
      if (blank(note) ? !(f.optional || f.by === 'researcher') : typeof note !== 'string' || note.length > textMax()) e[k] = blank(note) ? 'Уточните ответ.' : `Не длиннее ${textMax()} знаков.`
    }
  }
  const extra = Object.keys(v).filter(k => !allowed.has(k))
  if (extra.length) e['*'] = `Лишние ответы: ${extra.join(', ')}.`
  return e
}

/**
 * Ответы для отправки из того, что введено в форму: числа из строк, текст без крайних пробелов,
 * без пустых ответов, без уточнений к неотмеченным вариантам и без чужих ключей.
 */
export function cleanValues(fields: Field[], typed: Record<string, unknown>): FieldValues {
  const out: FieldValues = {}
  for (const f of fields) {
    const kind = fieldKind(f), raw = typed[f.code]
    let v: FieldValue | undefined
    if (kind === 'number') v = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? parseNumber(raw) : undefined
    else if (kind === 'text' || kind === 'birth') v = typeof raw === 'string' && raw.trim() ? raw.trim() : undefined
    else if (kind === 'multi') v = Array.isArray(raw) && raw.length ? (f.options ?? []).map(o => o.value).filter(x => raw.includes(x)) : undefined
    else v = typeof raw === 'number' ? raw : undefined
    if (v === undefined) continue
    out[f.code] = v
    for (const o of f.options ?? []) {
      const note = typed[noteKey(f.code, o.value)]
      if (o.specify && picked(f, v).includes(o.value) && typeof note === 'string' && note.trim()) out[noteKey(f.code, o.value)] = note.trim()
    }
  }
  return out
}

/** Ответ для таблицы и карточки: подписи вариантов, уточнения в скобках. */
export function showValue(f: Field, v: FieldValues): string {
  const a = v[f.code]
  if (a === undefined) return ''
  const kind = fieldKind(f)
  if (kind === 'choice' || kind === 'multi') {
    return picked(f, a).map(x => {
      const o = f.options?.find(y => y.value === x), note = v[noteKey(f.code, x)]
      return (o?.label ?? String(x)) + (typeof note === 'string' ? ` (${note})` : '')
    }).join('; ')
  }
  if (kind === 'birth' && typeof a === 'string') return a.split('-').reverse().join('.')
  return typeof a === 'number' ? a.toLocaleString('ru') : String(a)
}
