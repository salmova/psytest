import type { Battery, Config, Field, Survey } from './types.ts'

/** Анкета, общая для всех опросов. */
export const fields: Field[] = [
  { code: 'SEX', title: 'Пол', options: [{ value: 1, label: 'Мужской' }, { value: 2, label: 'Женский' }] },
  {
    code: 'EDU', title: 'Образование', options: [
      { value: 1, label: 'Среднее' }, { value: 2, label: 'Среднее специальное' }, { value: 3, label: 'Высшее' }],
  },
  {
    code: 'FAM', title: 'Семейное положение', options: [
      { value: 1, label: 'Не в браке' }, { value: 2, label: 'В браке или в паре' },
      { value: 3, label: 'В разводе' }, { value: 4, label: 'Вдовец или вдова' }],
  },
]

export const batteryOf = (c: Config, s: Survey): Battery =>
  s.battery ?? { version: s.id, fields, tests: s.tests.map(code => c.tests.find(t => t.code === code)!) }
