import assert from 'node:assert/strict'
import { test } from 'node:test'
import { columns, longTable } from '../src/lib/export.ts'
import { ageMode, ageOn, cleanValues, dateRefusal, dateText, dateTyping, dateValue, fieldKind, formProblems, formScreens, forResearcher, forRespondent, showValue } from '../src/lib/fields.ts'
import { formOf, forms } from '../src/lib/forms.ts'
import { repo } from '../src/lib/repo.ts'
import type { Battery, FieldValues, ResponseRow } from '../src/lib/types.ts'

const day = new Date(2026, 11, 14)
const STUD = formOf('STUD').fields, PAC = formOf('PAC').fields

const stud: FieldValues = {
  FIO: 'Иванова А. Б.', SEX: 2, BIRTH: '2005-12-15', UNIV: 'Университет', SPEC: 'Психология', LEVEL: 2, COURSE: 3, FORM: 1, BASIS: 2,
  GRADES: 2, WORK: 1, MOVED: 2, LIVE: 2, REL: 1, PFAM: 1, MONEY: 2, TBI: 0, CHRON: 0, HELP: 1, MEDS: 0, SLEEP: 7.5, FATIGUE: 2, SMOKE: 1, ALC: 2, PAS: 0,
}
const pac: FieldValues = {
  FIO: 'Петров П. П.', SEX: 1, BIRTH: '1980-01-01', EDU: 4, PROF: 'инженер', STATUS: 1, FAM: 2, KIDS: 1, 'KIDS.1': '10 и 14',
  LIVE: 3, SUPPORT: 1, TBI: 0, CHRON: 0, TRIGGER: [2, 3], SMOKE: 1, ALC: 2,
}

test('анкеты: шаблоны без ошибок', () => {
  assert.deepEqual(forms.map(f => f.code), ['NONE', 'STUD', 'PAC', 'BASE'])
  for (const f of forms) {
    const codes = f.fields.map(x => x.code)
    assert.equal(new Set(codes).size, codes.length, `${f.code}: коды вопросов повторяются`)
    assert.ok(f.fields.filter(x => fieldKind(x) === 'birth').length <= 1, `${f.code}: две даты рождения`)
    for (const x of f.fields) {
      assert.match(x.code, /^[A-Z][A-Z0-9_]*$/, `${f.code}.${x.code}: код для SPSS`)
      const k = fieldKind(x)
      if (k === 'choice' || k === 'multi') {
        const v = x.options!.map(o => o.value)
        assert.ok(v.length >= 2 && new Set(v).size === v.length, `${f.code}.${x.code}: варианты`)
      } else assert.equal(x.options, undefined, `${f.code}.${x.code}: варианты у вопроса без выбора`)
      if (x.by === 'researcher') assert.ok(x.optional, `${f.code}.${x.code}: вопрос исследователя должен быть необязательным`)
    }
  }
  // Форма и основа обучения – разные вопросы; ФИО и дата рождения спрашиваются у обеих групп.
  assert.ok(STUD.some(x => x.code === 'FORM') && STUD.some(x => x.code === 'BASIS'))
  for (const f of [STUD, PAC]) assert.deepEqual(f.filter(x => x.personal).map(x => x.code), ['FIO', 'BIRTH'])
  assert.equal(forResearcher(STUD).length, 0)
  assert.deepEqual(forResearcher(PAC).map(x => x.code), ['DX', 'COMORB', 'ONSET', 'DUR', 'HOSP', 'DAY', 'HERED', 'RX_AD', 'RX_ANX', 'RX_AP', 'RX_OTH'])
  assert.deepEqual([ageMode(formOf('NONE').fields), ageMode(STUD), ageMode(formOf('BASE').fields)], ['none', 'birth', 'ask'])
})

test('анкеты: раздел – отдельный экран', () => {
  const titles = (code: string) => formScreens(formOf(code).fields).map(x => x[0]?.section)
  assert.deepEqual(titles('STUD'), ['Общие и образовательные сведения', 'Микросоциальная среда и адаптация', 'Здоровье и образ жизни'])
  assert.deepEqual(titles('PAC'), ['Социально-демографические сведения', 'Семья и близкое окружение', 'Субъективный анамнез'])
  // Ни один вопрос не теряется, порядок прежний. Без разделов и без анкеты экран один.
  for (const f of forms) assert.deepEqual(formScreens(f.fields).flat(), forRespondent(f.fields))
  assert.equal(formScreens(formOf('BASE').fields).length, 1)
  assert.deepEqual(formScreens([]), [[]])
})

test('анкеты: возраст по дате рождения', () => {
  assert.equal(ageOn('2005-12-15', day), 20)
  assert.equal(ageOn('2005-12-14', day), 21)
  assert.equal(ageOn('2004-02-29', new Date(2026, 1, 28)), 21)
  assert.equal(ageOn('2004-02-29', new Date(2026, 2, 1)), 22)
  for (const bad of ['2001-02-30', '2027-01-01', '1899-12-31', '15.12.2005', 20]) assert.equal(ageOn(bad, day), null, String(bad))
})

test('анкеты: дата рождения с клавиатуры', () => {
  // Точки ставятся сами, вставленная и автозаполненная дата тоже понимается.
  const type = (keys: string) => [...keys].reduce((t, c) => dateTyping(t + c), '')
  for (const [keys, out] of [['15031980', '15.03.1980'], ['5.3.1980', '05.03.1980'], ['15.03.1980', '15.03.1980'], ['1503', '15.03.'], ['150319801', '15.03.1980'], ['абв', '']] as const) assert.equal(type(keys), out, keys)
  assert.equal(dateTyping('1980-03-15'), '15.03.1980')
  assert.equal(dateTyping('113'), '11.03.')
  assert.equal(dateValue('15.03.1980'), '1980-03-15')
  assert.equal(dateValue(' 5/3/1980 '), '1980-03-05')
  assert.equal(dateText('1980-03-05'), '05.03.1980')
  // Недописанная дата остаётся видна, а проверка объясняет, что не так.
  assert.equal(dateText(dateValue('15.03.80')), '15.03.80')
  const birth = STUD.find(x => x.code === 'BIRTH')!
  assert.match(formProblems([birth], { BIRTH: dateValue('15.03.80') }, day).BIRTH!, /Допишите дату/)
  assert.match(formProblems([birth], { BIRTH: dateValue('31.02.1980') }, day).BIRTH!, /такой даты нет/)
  assert.match(formProblems([birth], { BIRTH: dateValue('10.12.2026') }, day).BIRTH!, /от 18/)
  assert.deepEqual(formProblems([birth], { BIRTH: dateValue('15.03.1980') }, day), {})
})

test('анкеты: невозможная дата не набирается', () => {
  // Как поле: цифра, с которой дата невозможна, не принимается.
  const type = (keys: string) => [...keys].reduce((t, c) => { const n = dateTyping(t + c); return dateRefusal(n, true, day) ? t : n }, '')
  assert.equal(type('36675678'), '3')
  assert.equal(type('41980'), '04.10.')
  assert.equal(type('15031980'), '15.03.1980')
  assert.match(dateRefusal('36', true, day)!, /^День/)
  assert.match(dateRefusal('00', true, day)!, /^День/)
  assert.match(dateRefusal('15.13', true, day)!, /^Месяц/)
  for (const y of ['5', '18', '21', '203', '2027']) assert.match(dateRefusal('15.03.' + y, true, day)!, /^Год/, y)
  for (const y of ['1', '2', '19', '20', '202', '1900', '2026']) assert.equal(dateRefusal('15.03.' + y, true, day), null, y)
  // Правка в середине: неполный год допустим, невозможный целый – нет.
  assert.equal(dateRefusal('15.03.180', false, day), null)
  assert.match(dateRefusal('15.03.1780', false, day)!, /^Год/)
  assert.match(dateRefusal('155.03.1980', false, day)!, /лишние/)
  assert.match(dateRefusal('1а.03.1980', false, day)!, /цифрами/)
})

test('анкеты: проверка ответов', () => {
  const p = (f: typeof STUD, v: FieldValues) => formProblems(forRespondent(f), v, day)
  assert.deepEqual(p(STUD, stud), {})
  assert.deepEqual(p(PAC, pac), {})
  // Обязательные вопросы, варианты, границы числа и длина текста.
  assert.match(p(STUD, { ...stud, SEX: undefined as never }).SEX!, /Выберите/)
  assert.ok(p(STUD, { ...stud, SEX: 3 }).SEX)
  assert.ok(p(STUD, { ...stud, SLEEP: 25 }).SLEEP)
  assert.deepEqual(p(STUD, { ...stud, SLEEP: 0 }), {})
  assert.ok(p(STUD, { ...stud, FIO: 'я'.repeat(151) }).FIO)
  assert.match(p(STUD, { ...stud, BIRTH: '2010-01-01' }).BIRTH!, /от 18/)
  // Уточнение: обязательно к отмеченному варианту, к неотмеченному – лишнее.
  assert.match(p(STUD, { ...stud, TBI: 1 })['TBI.1']!, /Уточните/)
  assert.deepEqual(p(STUD, { ...stud, TBI: 1, 'TBI.1': 'в 2019' }), {})
  assert.ok(p(STUD, { ...stud, 'TBI.1': 'в 2019' })['*'])
  // Несколько вариантов: «без видимой причины» не совмещается с остальными, «Другое» требует уточнения.
  assert.ok(p(PAC, { ...pac, TRIGGER: [1, 2] }).TRIGGER)
  assert.deepEqual(p(PAC, { ...pac, TRIGGER: [1] }), {})
  assert.ok(p(PAC, { ...pac, TRIGGER: [] }).TRIGGER)
  assert.ok(p(PAC, { ...pac, TRIGGER: [2, 5] })['TRIGGER.5'])
  assert.deepEqual(p(PAC, { ...pac, TRIGGER: [2, 5], 'TRIGGER.5': 'переезд' }), {})
  // Вопросы исследователя испытуемый не отправляет, а исследователь может оставить пустыми.
  assert.ok(p(PAC, { ...pac, DX: 'F32' })['*'])
  assert.deepEqual(formProblems(forResearcher(PAC), {}, day), {})
  assert.ok(formProblems(forResearcher(PAC), { DAY: 1.5 }, day).DAY)
})

test('анкеты: из формы в ответы', () => {
  const typed = { ...stud, SLEEP: '7,5', FIO: '  Иванова А. Б. ', TBI: 0, 'TBI.1': 'осталось от «Да»', X: 1 }
  assert.deepEqual(cleanValues(STUD, typed), stud)
  // Варианты в порядке анкеты, пустой необязательный ответ не отправляется.
  assert.deepEqual(cleanValues(PAC, { ...pac, TRIGGER: [3, 2] }).TRIGGER, [2, 3])
  assert.deepEqual(cleanValues(forResearcher(PAC), { DX: ' ', DAY: '12', HOSP: 2, 'HOSP.2': '3-я' }), { DAY: 12, HOSP: 2, 'HOSP.2': '3-я' })
  assert.equal(showValue(PAC.find(x => x.code === 'KIDS')!, pac), 'Да (10 и 14)')
  assert.equal(showValue(PAC.find(x => x.code === 'BIRTH')!, pac), '01.01.1980')
})

test('анкеты: выгрузка, блок исследователя и опрос без анкеты', async () => {
  const b: Battery = { version: 'p', form: 'PAC', fields: PAC, tests: [] }
  const row: ResponseRow = {
    id: 'x', participant: 'ABCDEF', wave: 1, survey: 'p', age: 46, fields: { ...pac, TRIGGER: [2, 5], 'TRIGGER.5': 'переезд' }, answers: {},
    startedAt: '2026-12-01T10:00:00Z', finishedAt: '2026-12-01T10:12:00Z', activeSeconds: 700, scores: {},
    researcher: { DX: 'F32.1', DAY: 12, HOSP: 2, 'HOSP.2': '3-я' },
  }
  const cols = columns(b), names = cols.map(c => c.name)
  const at = (name: string) => longTable(b, [row])[1]![names.indexOf(name)]
  assert.equal(new Set(names).size, names.length)
  assert.deepEqual(['TRIGGER_1', 'TRIGGER_2', 'TRIGGER_5', 'TRIGGER_5_TXT'].map(at), [0, 1, 1, 'переезд'])
  assert.deepEqual(['AGE', 'BIRTH', 'KIDS', 'KIDS_1_TXT', 'DX', 'DAY', 'HOSP_2_TXT', 'ONSET'].map(at), [46, '1980-01-01', 1, '10 и 14', 'F32.1', 12, '3-я', null])
  assert.equal(cols.find(c => c.name === 'DX')!.block, 'Данные исследователя')
  // Без анкеты нет ни столбца возраста, ни вопросов.
  assert.ok(!columns({ version: 'n', form: 'NONE', fields: [], tests: [] }).some(c => c.name === 'AGE'))

  await repo.reset()
  const s = await repo.addSurvey('Пациенты', ['A'], 'PAC')
  assert.equal((await repo.survey(s.id))!.battery.fields.length, PAC.length)
  const answers = { A: { 1: 1, 2: 1, 3: 1, 4: 1, 5: 1, 6: 1, 7: 1, 8: 1 } }
  const base = { participant: 'ABCDEF', answers, startedAt: '2026-12-01T10:00:00Z', finishedAt: '2026-12-01T10:12:00Z', activeSeconds: 60 }
  await assert.rejects(repo.submit(s.id, { ...base, age: 46, fields: { ...pac, DX: 'F32' } }), /Лишние/)
  const saved = await repo.submit(s.id, { ...base, age: 46, fields: pac })
  await repo.saveResearcher(saved.id, { DX: 'F32.1' })
  assert.deepEqual((await repo.list()).find(r => r.id === saved.id)!.researcher, { DX: 'F32.1' })

  const none = await repo.addSurvey('Без анкеты', ['A'], 'NONE')
  await assert.rejects(repo.submit(none.id, { ...base, age: 30, fields: {} }), /Возраст/)
  assert.equal((await repo.submit(none.id, { ...base, age: null, fields: {} })).age, null)
  await repo.reset()
})
