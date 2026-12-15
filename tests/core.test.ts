import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ammon } from '../src/lib/ammon.ts'
import { batteryOf, fields } from '../src/lib/battery.ts'
import { demoTests } from '../src/lib/demoTests.ts'
import { colName, columns, longTable, openTable, toCsv, wideTable, workbook } from '../src/lib/export.ts'
import { isValidCode, newCode } from '../src/lib/participant.ts'
import { addRow, repo, seedConfig, seedRows } from '../src/lib/repo.ts'
import { answerProblem, hasOpen, scaleRange, scoreTest, validateBattery } from '../src/lib/scoring.ts'
import { cronbach } from '../src/lib/stats.ts'
import { blankForm, fromForm, parseKey, toForm } from '../src/lib/testForm.ts'
import type { Battery, ResponseRow, Test } from '../src/lib/types.ts'

const demo: Battery = { version: 'demo', fields, tests: demoTests }
const config = seedConfig()
const battery = batteryOf(config, config.surveys[0]!)

const [A, B] = demo.tests as [Test, Test]
const all = (t: Test, v: number) => Object.fromEntries(t.items.map(i => [i.n, v]))

// Ожидаемые значения посчитаны вручную по ключу, а не взяты из программы.
test('все минимумы', () => {
  const a = scoreTest(A, all(A, 1)) // LOAD 1+5+1+1; REST 1+1+5+1*2
  assert.deepEqual(a.raw, { LOAD: 8, REST: 9 })
  assert.deepEqual(a.t, { LOAD: 37.5, REST: 33.75 })
  assert.equal(a.indices.BAL, 1)
  const b = scoreTest(B, all(B, 0))
  assert.deepEqual(b.raw, { CON: 0, DES: 1, DEF: 1 })
  assert.deepEqual(b.indices, { DIFF: -2, PCT: 0 })
})

test('все максимумы', () => {
  assert.deepEqual(scoreTest(A, all(A, 5)).raw, { LOAD: 16, REST: 21 })
  const b = scoreTest(B, all(B, 1))
  assert.deepEqual(b.raw, { CON: 4, DES: 3, DEF: 3 })
  assert.deepEqual(b.indices, { DIFF: -2, PCT: 40 })
})

test('смешанные ответы', () => {
  // LOAD = 4 + (6-2) + 3 + 5 = 16; REST = 2 + 3 + (6-4) + 1*2 = 9
  const a = scoreTest(A, { 1: 4, 2: 2, 3: 2, 4: 3, 5: 3, 6: 4, 7: 5, 8: 1 })
  assert.deepEqual(a.raw, { LOAD: 16, REST: 9 })
  assert.equal(a.indices.BAL, -7)
})

test('деление на ноль в индексе даёт пустое значение', () => {
  assert.equal(scoreTest(B, { ...all(B, 0), 8: 1, 12: 1 }).indices.PCT, null)
})

test('пропуск и недопустимый ответ не принимаются', () => {
  const { 8: _, ...missing } = all(A, 3)
  assert.throws(() => scoreTest(A, missing), /нет ответа на пункт 8/)
  assert.throws(() => scoreTest(A, { ...all(A, 3), 2: 9 }), /недопустимый ответ/)
})

test('ключ проверяется на ошибки', () => {
  assert.deepEqual(validateBattery(battery), [])
  assert.deepEqual(validateBattery(demo), [])
  const broken = structuredClone(demo)
  broken.tests[0]!.scales[0]!.items.push({ n: 99 })
  assert.match(validateBattery(broken)[0]!, /нет пункта 99/)
})

test('код участника ловит опечатки', () => {
  for (let k = 0; k < 300; k++) {
    const c = newCode()
    assert.ok(isValidCode(c))
    const i = k % 5
    assert.ok(!isValidCode(c.slice(0, i) + (c[i] === 'A' ? 'B' : 'A') + c.slice(i + 1)))
    if (i < 4 && c[i] !== c[i + 1]) assert.ok(!isValidCode(c.slice(0, i) + c[i + 1] + c[i] + c.slice(i + 2)))
  }
})

test('альфа Кронбаха', () => {
  const t: Test = { ...A, items: A.items.slice(0, 2), scales: [{ code: 'S', title: '', short: '', kind: '', items: [{ n: 1 }, { n: 2 }] }] }
  const rows = [[1, 2], [2, 1], [3, 4], [4, 3]].map(([x, y]) => ({ answers: { A: { 1: x, 2: y } } }) as unknown as ResponseRow)
  // дисперсии 5/3 и 5/3, дисперсия суммы 16/3: 2·(1 − (10/3)/(16/3)) = 0.75
  assert.ok(Math.abs(cronbach(t, t.scales[0]!, rows)! - 0.75) < 1e-12)
})

test('матрицы: строки, столбцы, повторные замеры', () => {
  const rows = seedRows().filter(r => r.survey === battery.version)
  assert.equal(rows.length, 80)
  const people = new Set(rows.map(r => r.participant)).size
  assert.equal(people, 64)
  const wide = wideTable(battery, rows), long = longTable(battery, rows)
  assert.equal(wide.length, people + 1)
  assert.equal(long.length, rows.length + 1)
  for (const t of [wide, long]) {
    assert.ok(t.every(r => r.length === t[0]!.length))
    assert.equal(new Set(t[0]).size, t[0]!.length)
  }
  assert.ok(columns(battery).every(c => /^[A-Z][A-Z0-9_]*$/.test(c.name)))
  assert.equal(colName(27), 'AB')
  assert.equal(toCsv([['a;b', 1.5, null]]), '﻿"a;b";1,5;')
  assert.ok(workbook(battery, rows).length > 1000)
})

test('тест Аммона: каждый из 220 пунктов входит ровно в одну из 18 шкал', () => {
  assert.equal(ammon.items.length, 220)
  assert.equal(ammon.scales.length, 18)
  assert.deepEqual(ammon.scales.flatMap(s => s.items.map(i => i.n)).sort((a, b) => a - b), Array.from({ length: 220 }, (_, i) => i + 1))
})

test('тест Аммона: контрольные ответы', () => {
  const none = scoreTest(ammon, all(ammon, 0)), yes = scoreTest(ammon, all(ammon, 1))
  assert.ok(Object.values(none.raw).every(x => x === 0))
  assert.deepEqual(Object.values(yes.raw), [13, 14, 12, 12, 11, 14, 11, 11, 11, 12, 12, 13, 12, 12, 13, 13, 13, 11])
  assert.equal(yes.t.A1, 67.48) // 50 + 10·(13 − 9,12)/2,22
  assert.equal(none.t.S3, 36.96) // 50 − 10·2,79/2,14
  // «Верно» только на шесть пунктов дефицитарного внешнего отграничения
  const r = scoreTest(ammon, { ...all(ammon, 0), 7: 1, 17: 1, 57: 1, 71: 1, 84: 1, 218: 1 })
  assert.equal(r.raw.O3, 6)
  assert.equal(Object.values(r.raw).reduce((a, b) => a + b), 6)
  assert.equal(r.t.O3, 41.48) // 50 + 10·(6 − 7,90)/2,23
})

test('форма теста: встроенные тесты собираются обратно без потерь', () => {
  // Тесты со свободными ответами редактор пока не открывает.
  for (const t of config.tests.filter(x => !hasOpen(x))) {
    const r = fromForm(toForm(t), [])
    assert.deepEqual(r.errors, {})
    assert.deepEqual(r.test, { ...t, scales: t.scales.map(s => ({ ...s, items: [...s.items].sort((a, b) => a.n - b.n) })) })
  }
})

test('форма теста: новый тест из вставленного текста', () => {
  const f = { ...blankForm(['T1']), title: 'Проба', options: '0 = Нет\n1 - Иногда\n2 = Да', items: '1. Один\n2)\tДва\n\n3\tТри\n2.5 часа сна мне хватает' }
  Object.assign(f.scales[0]!, { title: 'Шкала', direct: '1, 3–4', reverse: '2х2', m: '4,5', sd: '2' })
  const { test: t, errors, unused } = fromForm(f, ['T1'])
  assert.deepEqual(errors, {})
  assert.deepEqual(unused, [])
  assert.equal(t.code, 'T2')
  assert.deepEqual(t.items.map(i => i.text), ['Один', 'Два', 'Три', '2.5 часа сна мне хватает'])
  // 2 + (2 − 0)·2 + 1 + 0 = 7; 50 + 10·(7 − 4,5)/2 = 62,5
  const r = scoreTest(t, { 1: 2, 2: 0, 3: 1, 4: 0 })
  assert.equal(r.raw.S1, 7)
  assert.equal(r.t.S1, 62.5)
})

test('форма теста: ошибки не проходят', () => {
  const ok = toForm(demoTests[1]!)
  const errors = (change: object, scale: object = {}) => fromForm({ ...ok, ...change, scales: ok.scales.map((s, i) => (i ? s : { ...s, ...scale })) }, ['ISTA']).errors
  assert.deepEqual(errors({}), {})
  assert.match(errors({ code: 'ista' }).code!, /уже есть/)
  assert.match(errors({ code: 'Тест' }).code!, /латинских/)
  assert.match(errors({ items: '1. а\n3. б' }).items!, /по порядку 2/)
  assert.match(errors({ options: '1 = Да\n1 = Нет' }).options!, /одинаковый/)
  assert.match(errors({ options: 'Да\nНет' }).options!, /Не понимаю/)
  assert.match(errors({}, { direct: '1, 99' }).scale0!, /99/)
  assert.match(errors({}, { direct: '1, 2', reverse: '2' }).scale0!, /дважды/)
  assert.match(errors({}, { direct: '1, два' }).scale0!, /два/)
  assert.match(errors({}, { sd: '0' }).scale0!, /SD/)
  assert.deepEqual(errors({}, { m: '', sd: '' }), {})
  assert.deepEqual(parseKey('8-5').bad, ['8-5'])
})

test('опросы: замеры считаются отдельно, опрос с ответами защищён от изменений', async () => {
  const rows = seedRows(), [first, second] = config.surveys
  const person = rows.find(r => r.survey === second!.id)!
  assert.ok(rows.some(r => r.survey === first!.id && r.participant === person.participant))
  assert.equal(person.wave, 1)
  assert.equal(addRow(config, second!.id, rows, person, 'x').wave, 2)

  const t = fromForm({ ...toForm(demoTests[1]!), code: 'NEW' }, []).test
  await repo.saveTest(t)
  const s = await repo.addSurvey('Новый', ['A'], 'BASE')
  // Пока ответов нет, меняются и состав опроса, и тесты в нём.
  await repo.updateSurvey(s.id, 'Новый', ['NEW', 'A'], 'BASE')
  assert.deepEqual(await repo.saveTest({ ...t, title: 'Правка до ответов' }), ['Новый'])
  assert.equal((await repo.survey(s.id))!.battery.tests[0]!.title, 'Правка до ответов')
  await repo.submit(s.id, { ...person, answers: { NEW: all(t, 1), A: all(A, 5) } })
  await assert.rejects(repo.removeSurvey(s.id), /есть ответы/)
  // После ответов не меняются ни тест, ни состав опроса, только название.
  await assert.rejects(repo.saveTest({ ...t, title: 'Правка после ответов' }), /с ответами/)
  assert.equal((await repo.survey(s.id))!.battery.tests[0]!.title, 'Правка до ответов')
  await assert.rejects(repo.updateSurvey(s.id, 'Новый', ['A'], 'BASE'), /есть ответы/)
  await assert.rejects(repo.updateSurvey(s.id, 'Новый', ['NEW', 'A'], 'STUD'), /есть ответы/)
  await repo.updateSurvey(s.id, 'Переименован', ['NEW', 'A'], 'BASE')
  assert.equal((await repo.config()).surveys.find(x => x.id === s.id)!.title, 'Переименован')
  await repo.reset()
  assert.equal((await repo.list()).filter(r => r.survey === s.id).length, 1)
  assert.ok((await repo.config()).tests.some(x => x.code === 'NEW'))
})

test('supabase/seed.sql совпадает с тестом Аммона в коде', async () => {
  const { execFileSync } = await import('node:child_process')
  const { readFileSync } = await import('node:fs')
  const fresh = execFileSync(process.execPath, ['--no-warnings', 'scripts/seed.ts'], { encoding: 'utf8' })
  assert.equal(fresh, readFileSync('supabase/seed.sql', 'utf8'), 'перегенерируйте: node scripts/seed.ts > supabase/seed.sql')
})

test('опрос для испытуемого в демо: только по коду своей ссылки', async () => {
  await repo.reset()
  assert.equal((await repo.survey('k7m4qx'))?.battery.version, 'k7m4qx')
  assert.equal((await repo.survey('P3W9TC'))?.battery.tests.length, 2)
  assert.equal(await repo.survey('zzzzzz'), null)
})

test('удаление: тест из опроса и несколько прохождений сразу', async () => {
  await repo.reset()
  const before = await repo.list()
  // Тест убирается из списка, а опрос с ним открывается и считает баллы по своей копии.
  await repo.removeTest('A')
  const c = await repo.config()
  assert.ok(!c.tests.some(t => t.code === 'A'))
  assert.deepEqual((await repo.survey('p3w9tc'))?.battery.tests.map(t => t.code), ['A', 'B'])
  const person = before.find(r => r.survey === 'p3w9tc')!
  const row = await repo.submit('p3w9tc', person)
  assert.deepEqual(row.scores.A, person.scores.A)

  const two = before.filter(r => r.participant === person.participant).map(r => r.id)
  assert.equal(await repo.remove([...two, 'нет-такого']), two.length)
  const after = await repo.list()
  assert.equal(after.length, before.length + 1 - two.length)
  assert.ok(!after.some(r => two.includes(r.id)))
  await repo.reset()
})

test('свободные ответы: список с самооценкой, фраза и свои варианты у вопроса', () => {
  const t: Test = {
    code: 'OPEN', title: 'Открытые', publicTitle: 'Открытые', instruction: [], reminder: '', pageSize: 5,
    options: [{ value: 0, label: 'Нет' }, { value: 1, label: 'Да' }],
    items: [
      { n: 1, text: 'Кто я?', kind: 'list', maxLength: 20, list: { min: 2, max: 4, rate: { prompt: 'Оцените', options: [{ value: '+', label: 'нравится' }, { value: '–', label: 'нет' }] } } },
      { n: 2, text: 'Я думаю, что…', kind: 'text' },
      { n: 3, text: 'Самочувствие', options: [{ value: 0, label: '0%' }, { value: 50, label: '50%' }, { value: 100, label: '100%' }] },
      { n: 4, text: 'Устаю', kind: 'choice' }],
    scales: [
      { code: 'N', short: 'N', title: 'Всего', kind: '', items: [], count: { n: 1 } },
      { code: 'P', short: '+', title: 'Плюсов', kind: '', items: [], count: { n: 1, rate: '+' } },
      { code: 'W', short: 'W', title: 'Самочувствие', kind: '', items: [{ n: 3, reverse: true }, { n: 4 }] }],
    indices: [{ code: 'PP', title: 'Доля плюсов', formula: '100 · P / N', num: { terms: [{ scale: 'P', coef: 100 }] }, den: { terms: [{ scale: 'N', coef: 1 }] } }],
  }
  assert.deepEqual(validateBattery({ version: '', fields: [], tests: [t] }), [])
  assert.ok(hasOpen(t))
  const ok = { 1: [{ text: 'студентка', rate: '+' }, { text: 'упрямая', rate: '–' }, { text: 'дочь', rate: '+' }], 2: 'всё получится', 3: 0, 4: 1 }
  const s = scoreTest(t, ok)
  // Инверсия по своим вариантам вопроса: 0 → 100.
  assert.deepEqual(s.raw, { N: 3, P: 2, W: 101 })
  assert.equal(s.indices.PP, 66.67)
  assert.deepEqual(scaleRange(t, t.scales[2]!), { lo: 0, hi: 101 })
  assert.deepEqual(scaleRange(t, t.scales[0]!), { lo: 0, hi: 4 })
  // Ошибки: мало записей, нет оценки, пустая фраза, чужой вариант, слишком длинная запись.
  assert.throws(() => scoreTest(t, { ...ok, 1: [{ text: 'одна', rate: '+' }] }), /от 2 до 4/)
  assert.throws(() => scoreTest(t, { ...ok, 1: [{ text: 'а' }, { text: 'б', rate: '+' }] }), /оценки/)
  assert.throws(() => scoreTest(t, { ...ok, 2: '  ' }), /нужен текст/)
  assert.throws(() => scoreTest(t, { ...ok, 3: 1 }), /недопустимый ответ на пункт 3/)
  assert.equal(answerProblem(t, t.items[0]!, [{ text: 'x'.repeat(21), rate: '+' }, { text: 'y', rate: '+' }]), 'пустая или слишком длинная запись')
  // Ключ не может суммировать фразу, счётчик – только по списку и существующей оценке.
  const bad = { ...t, scales: [
    { code: 'X', short: 'X', title: 'X', kind: '', items: [{ n: 2 }] },
    { code: 'Y', short: 'Y', title: 'Y', kind: '', items: [], count: { n: 2 } },
    { code: 'Z', short: 'Z', title: 'Z', kind: '', items: [], count: { n: 1, rate: '?' } }], indices: [] }
  assert.equal(validateBattery({ version: '', fields: [], tests: [bad] }).length, 3)

  // Выгрузка: у списка число записей, сами записи – отдельным листом.
  const b: Battery = { version: 'o', fields, tests: [t] }
  const row: ResponseRow = { id: 'x', participant: 'ABCDEF', wave: 1, survey: 'o', age: 30, fields: { SEX: 1, EDU: 3, FAM: 1 }, answers: { OPEN: ok }, startedAt: '2026-12-01T10:00:00Z', finishedAt: '2026-12-01T10:12:00Z', activeSeconds: 700, scores: { OPEN: s }, researcher: {} }
  const names = columns(b).map(c => c.name)
  assert.ok(names.includes('OPEN_1_N') && names.includes('OPEN_2') && names.includes('OPEN_3_R'))
  const long = longTable(b, [row])
  assert.equal(long[1]![names.indexOf('OPEN_1_N')], 3)
  assert.equal(long[1]![names.indexOf('OPEN_2')], 'всё получится')
  const open = openTable(b, [row])
  assert.deepEqual(open.slice(1).map(r => [r[5], r[6], r[7], r[8]]), [[1, 1, 'студентка', '+'], [1, 2, 'упрямая', '–'], [1, 3, 'дочь', '+'], [2, 1, 'всё получится', null]])
})
