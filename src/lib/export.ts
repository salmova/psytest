import { strToU8, zipSync } from 'fflate'
import { ageMode, fieldKind, noteKey } from './fields.ts'
import { entriesOf, itemScore, kindOf, optionsOf } from './scoring.ts'
import type { Battery, Field, FieldValues, ResponseRow, Scale } from './types.ts'

export const scaleName = (s: Scale) => (s.kind ? `${s.title}, ${s.kind.toLowerCase()}` : s.title)

export type Cell = string | number | null
export interface Column { name: string; label: string; block: string; perWave: boolean; get: (r: ResponseRow) => Cell }

const pad = (n: number) => String(n).padStart(2, '0')
const stamp = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** Имена столбцов латиницей: их без переименования принимают SPSS, R, Python и Statistica. */
export function columns(b: Battery): Column[] {
  const c: Column[] = []
  const add = (block: string, name: string, label: string, get: Column['get'], perWave = true) => c.push({ block, name, label, get, perWave })
  const coding = (o: { value: number; label: string }[]) => o.map(x => `${x.value} = ${x.label}`).join('; ')

  add('Технические данные', 'ID', 'Код участника', r => r.participant, false)
  add('Технические данные', 'WAVE', 'Номер замера', r => r.wave)
  add('Технические данные', 'DATE', 'Дата и время завершения', r => stamp(r.finishedAt))
  add('Технические данные', 'TIME_S', 'Активное время заполнения, секунды', r => r.activeSeconds)
  add('Технические данные', 'SURVEY', 'Код опроса из ссылки', r => r.survey)
  const age = ageMode(b.fields)
  if (age !== 'none') add('Анамнестические данные', 'AGE', age === 'birth' ? 'Возраст, полных лет (по дате рождения на день заполнения)' : 'Возраст, полных лет', r => r.age)
  for (const f of b.fields) fieldColumns(f, add, coding)
  for (const t of b.tests) {
    for (const i of t.items) {
      const name = `${t.code}_${String(i.n).padStart(String(t.items.length).length, '0')}`
      const kind = kindOf(i), a = (r: ResponseRow) => r.answers[t.code]![i.n]
      if (kind === 'choice') add('Ответы', name, `${i.text} (${coding(optionsOf(t, i))})`, r => a(r) as number)
      else if (kind === 'text') add('Ответы', name, `${i.text} (свободный ответ)`, r => a(r) as string)
      else add('Ответы', `${name}_N`, `${i.text}: число записей; сами записи – на листе «Открытые ответы»`, r => entriesOf(a(r)).length)
      const rev = t.scales.flatMap(s => s.items).find(x => x.n === i.n && x.reverse)
      if (rev) add('Ответы', `${name}_R`, `Пункт ${name} после инверсии`, r => itemScore(t, rev, r.answers[t.code]![i.n]!))
    }
  }
  for (const t of b.tests) {
    for (const s of t.scales) {
      add('Шкалы', `${t.code}_${s.code}_SUM`, `${t.title}: ${scaleName(s)}, сырой балл`, r => r.scores[t.code]!.raw[s.code]!)
      if (s.norm) add('Шкалы', `${t.code}_${s.code}_T`, `${t.title}: ${scaleName(s)}, Т-балл (M = ${s.norm.m}, SD = ${s.norm.sd})`, r => r.scores[t.code]!.t[s.code]!)
    }
    for (const i of t.indices) add('Индексы', `${t.code}_${i.code}`, `${t.title}: ${i.title} = ${i.formula}`, r => r.scores[t.code]!.indices[i.code] ?? null)
  }
  return c
}

/**
 * Столбцы вопроса анкеты. Несколько вариантов – столбец 0/1 на каждый вариант: так их считают SPSS и R.
 * Уточнение к варианту – отдельный текстовый столбец с окончанием _TXT.
 */
function fieldColumns(f: Field, add: (block: string, name: string, label: string, get: Column['get']) => void, coding: (o: { value: number; label: string }[]) => string) {
  const block = f.by === 'researcher' ? 'Данные исследователя' : 'Анамнестические данные'
  const src = (r: ResponseRow): FieldValues => (f.by === 'researcher' ? r.researcher ?? {} : r.fields)
  const kind = fieldKind(f)
  if (kind === 'multi') {
    for (const o of f.options ?? []) add(block, `${f.code}_${o.value}`, `${f.title}: ${o.label} (1 = отмечено, 0 = нет)`, r => {
      const v = src(r)[f.code]
      return Array.isArray(v) ? (v.includes(o.value) ? 1 : 0) : null
    })
  } else {
    const label = kind === 'choice' ? `${f.title}: ${coding(f.options ?? [])}` : kind === 'birth' ? `${f.title}, ГГГГ-ММ-ДД` : kind === 'text' ? `${f.title} (текст)` : f.title
    add(block, f.code, label, r => {
      const v = src(r)[f.code]
      return typeof v === 'number' || typeof v === 'string' ? v : null
    })
  }
  for (const o of f.options ?? []) {
    if (!o.specify) continue
    add(block, `${f.code}_${o.value}_TXT`, `${f.title}: «${o.label}» – ${o.specify.toLowerCase()} (текст)`, r => {
      const v = src(r)[noteKey(f.code, o.value)]
      return typeof v === 'string' ? v : null
    })
  }
}

/** Одна строка = одно прохождение. */
export const longTable = (b: Battery, rows: ResponseRow[]): Cell[][] => {
  const cols = columns(b)
  return [cols.map(c => c.name), ...rows.map(r => cols.map(c => c.get(r)))]
}

/** Одна строка = один респондент; повторные замеры идут столбцами с суффиксами _M1, _M2 и так далее. */
export function wideTable(b: Battery, rows: ResponseRow[]): Cell[][] {
  const cols = columns(b).filter(c => c.perWave && c.name !== 'WAVE')
  const waves = [...new Set(rows.map(r => r.wave))].sort((a, z) => a - z)
  const people = new Map<string, ResponseRow[]>()
  for (const r of rows) people.set(r.participant, [...(people.get(r.participant) ?? []), r])
  return [
    ['ID', ...waves.flatMap(w => cols.map(c => `${c.name}_M${w}`))],
    ...[...people].map(([id, list]) => [id, ...waves.flatMap(w => {
      const r = list.find(x => x.wave === w)
      return cols.map(c => (r ? c.get(r) : null))
    })]),
  ]
}

/** Свободные ответы: одна строка = одна запись списка или один текстовый ответ. */
export function openTable(b: Battery, rows: ResponseRow[]): Cell[][] {
  const out: Cell[][] = [['ID', 'WAVE', 'DATE', 'SURVEY', 'TEST', 'ITEM', 'POS', 'TEXT', 'RATE']]
  for (const r of rows) for (const t of b.tests) for (const i of t.items) {
    const a = r.answers[t.code]?.[i.n], head = [r.participant, r.wave, stamp(r.finishedAt), r.survey, t.code, i.n]
    if (kindOf(i) === 'text') out.push([...head, 1, a as string, null])
    else if (kindOf(i) === 'list') entriesOf(a).forEach((e, k) => out.push([...head, k + 1, e.text, e.rate ?? null]))
  }
  return out
}
const hasOpenItems = (b: Battery) => b.tests.some(t => t.items.some(i => kindOf(i) !== 'choice'))

const codebook = (b: Battery): Cell[][] => [['Столбец', 'Блок', 'Описание'], ...columns(b).map(c => [c.name, c.block, c.label])]

/** Точка с запятой и десятичная запятая: файл сразу открывается в русском Excel и через read.csv2 в R. */
export const toCsv = (table: Cell[][]) => '﻿' + table.map(r => r.map(v => {
  const s = v === null ? '' : typeof v === 'number' ? String(v).replace('.', ',') : v
  return /[;"\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s
}).join(';')).join('\r\n')

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26))

/** Минимальная запись .xlsx: закреплённая шапка и первый столбец, автофильтр на всех столбцах. */
export function toXlsx(sheets: { name: string; table: Cell[][]; widths?: number[] }[]): Uint8Array<ArrayBuffer> {
  const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const M = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const P = 'http://schemas.openxmlformats.org/package/2006'
  const T = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  const range = (t: Cell[][]) => `A1:${colName(t[0]!.length - 1)}${t.length}`
  const abs = (t: Cell[][]) => `$A$1:$${colName(t[0]!.length - 1)}$${t.length}`
  const files: Record<string, string> = {
    '[Content_Types].xml': `${X}<Types xmlns="${P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${T}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${T}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${T}.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${X}<Relationships xmlns="${P}/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${X}<workbook xmlns="${M}" xmlns:r="${R}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${sheets.map((s, i) => `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(s.name)}'!${abs(s.table)}</definedName>`).join('')}</definedNames></workbook>`,
    'xl/_rels/workbook.xml.rels': `${X}<Relationships xmlns="${P}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${R}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${R}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${X}<styleSheet xmlns="${M}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf xfId="0"/><xf xfId="0" fontId="1" applyFont="1"/></cellXfs></styleSheet>`,
  }
  sheets.forEach((s, i) => {
    const widths = s.widths ?? s.table[0]!.map(h => Math.max(9, String(h).length + 4))
    const body = s.table.map((row, y) => `<row r="${y + 1}">${row.map((v, x) => {
      const at = `r="${colName(x)}${y + 1}"${y === 0 ? ' s="1"' : ''}`
      return v === null ? '' : typeof v === 'number' ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`
    }).join('')}</row>`).join('')
    files[`xl/worksheets/sheet${i + 1}.xml`] = `${X}<worksheet xmlns="${M}"><sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, x) => `<col min="${x + 1}" max="${x + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${body}</sheetData><autoFilter ref="${range(s.table)}"/></worksheet>`
  })
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)])))
}

export const workbook = (b: Battery, rows: ResponseRow[]) => toXlsx([
  { name: 'Респонденты', table: wideTable(b, rows) },
  { name: 'Замеры', table: longTable(b, rows) },
  ...(hasOpenItems(b) ? [{ name: 'Открытые ответы', table: openTable(b, rows), widths: [10, 7, 17, 9, 9, 7, 6, 60, 7] }] : []),
  { name: 'Описание столбцов', table: codebook(b), widths: [18, 26, 110] },
])
