import { baseFields, formOf } from './forms.ts'
import type { Battery, Config, Field, Survey } from './types.ts'

/** Краткая анкета опросов, созданных до шаблонов (см. forms.ts). */
export const fields: Field[] = baseFields

export const batteryOf = (c: Config, s: Survey): Battery =>
  s.battery ?? { version: s.id, ...(s.form && { form: s.form }), fields: formOf(s.form).fields, tests: s.tests.map(code => c.tests.find(t => t.code === code)!) }
