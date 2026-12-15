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
