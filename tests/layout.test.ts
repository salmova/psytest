import assert from 'node:assert/strict'
import { test } from 'node:test'
import { optionLayout } from '../src/lib/layout.ts'

const BFNE = ['Совсем не характеризует меня', 'Слегка характеризует меня', 'Умеренно характеризует меня', 'В большой степени характеризует меня', 'Полностью характеризует меня']
const ZTPI = ['Совершенно не верно', 'Скорее не верно', 'Нейтрально', 'Скорее верно', 'Совершенно верно']

test('варианты ответа: сколько помещается в строке', () => {
  // Широкий экран: короткие в строку, подлиннее – с кружком сверху, длинные – в две колонки.
  assert.deepEqual(optionLayout(['Никогда', 'Редко', 'Иногда', 'Часто'], 682), { n: 4, top: false })
  assert.deepEqual(optionLayout(ZTPI, 682), { n: 5, top: true })
  assert.deepEqual(optionLayout(BFNE, 682), { n: 2, top: false })
  // Шесть вариантов – два ряда по три, больше шести – столбиком.
  assert.deepEqual(optionLayout(['Абсолютно не согласен', 'Не согласен', 'Не вполне согласен', 'Отчасти согласен', 'Согласен', 'Абсолютно согласен'], 682), { n: 3, top: false })
  assert.equal(optionLayout(Array.from({ length: 11 }, (_, i) => `${i * 10}%`), 682).n, 1)
  // Телефон: столбиком, только «Да / Нет» рядом.
  assert.equal(optionLayout(ZTPI, 343).n, 1)
  assert.equal(optionLayout(['Да', 'Нет'], 343).n, 2)
  // Слово длиннее колонки: остаётся столбик.
  assert.equal(optionLayout(['Да', 'а'.repeat(60)], 682).n, 1)
})
