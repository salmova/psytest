import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { hasOpen, kindOf, optionsOf, scoreTest, validateBattery } from '../src/lib/scoring.ts'
import { fromForm, toForm } from '../src/lib/testForm.ts'
import type { Answer, Test } from '../src/lib/types.ts'

const dir = new URL('../supabase/library/', import.meta.url)
const library = readdirSync(dir).filter(f => f.endsWith('.json')).sort()
  .map(f => [f, JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as Test] as const)

test('библиотека: ключи сходятся, тесты открываются в редакторе', () => {
  assert.ok(library.length > 0)
  const codes = new Set<string>()
  for (const [file, t] of library) {
    assert.equal(file, `${t.code}.json`)
    assert.ok(!codes.has(t.code), `код ${t.code} повторяется`)
    codes.add(t.code)
    assert.deepEqual(validateBattery({ version: '', fields: [], tests: [t] }), [], t.code)
    assert.deepEqual(t.items.map(i => i.n), t.items.map((_, k) => k + 1), `${t.code}: номера пунктов идут подряд`)
    for (const i of t.items) assert.ok(i.text.trim(), `${t.code}: пустой пункт ${i.n}`)
    // Самые маленькие ответы на все пункты считаются без ошибок.
    const answers: Record<number, Answer> = Object.fromEntries(t.items.map(i => [i.n,
      kindOf(i) === 'choice' ? Math.min(...optionsOf(t, i).map(o => o.value))
        : kindOf(i) === 'text' ? 'ответ'
          : Array.from({ length: i.list!.min }, () => ({ text: 'ответ', ...(i.list!.rate && { rate: i.list!.rate.options[0]!.value }) }))]))
    scoreTest(t, answers)
    // Тест можно открыть и сохранить в кабинете без правок (тесты со свободными ответами редактор пока не открывает).
    if (!hasOpen(t)) assert.deepEqual(fromForm(toForm(t), []).errors, {}, t.code)
  }
})

// Приписки чат-ботов из исходных документов не должны попадать ни в один текст теста.
const botNote = /informational purposes|AI responses|may include mistakes|not (a substitute for|medical) advice|consult (a|your) (doctor|professional)|as an AI|могут содержать ошибки|носит справочный характер|не является (медицинской )?консультаци/i

test('библиотека: в тестах нет приписок чат-ботов', () => {
  for (const [file, t] of library) {
    const found = JSON.stringify(t).match(botNote)
    assert.equal(found, null, `${file}: «${found?.[0]}»`)
  }
  const sql = readFileSync(new URL('../supabase/library.sql', import.meta.url), 'utf8')
  assert.equal(sql.match(botNote), null, 'library.sql')
})
