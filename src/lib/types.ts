export interface Option { value: number; label: string }

/** Вхождение пункта в шкалу. Один пункт может входить в несколько шкал. */
export interface ScaleItem { n: number; reverse?: boolean; weight?: number }

export interface Scale {
  code: string
  /** Обозначение для шапки таблицы, например А1 */
  short: string
  title: string
  /** Группа шкал на профиле, например «Конструктивная» */
  kind: string
  items: ScaleItem[]
  /** Шкала-счётчик: число записей в списке (вопрос n), при rate – только с этой самооценкой. Тогда items пуст. */
  count?: { n: number; rate?: string }
  /** Нормы для T = 50 + 10·(X − M)/SD. Без норм Т-балл не считается. */
  norm?: { m: number; sd: number }
}

/** Сумма coef·балл шкалы плюс константа. */
export interface Linear { terms: { scale: string; coef: number }[]; const?: number }

/** Производный индекс: num либо num/den. Так задаются разности, средние, проценты и отношения. */
export interface Index { code: string; title: string; formula: string; num: Linear; den?: Linear }

/** Самооценка записи в списке, например «+» – нравится. */
export interface Rate { value: string; label: string }

/** Список: человек пишет несколько ответов, потом при необходимости оценивает каждый. */
export interface ListSpec {
  /** Сколько записей нужно хотя бы и сколько можно самое большее */
  min: number
  max: number
  /** Подсказка в пустом поле */
  placeholder?: string
  /** Мягкий таймер: показывает оставшееся время, но не обрывает работу */
  minutes?: number
  /** Второй шаг: оценка каждой записи. Пока человек пишет, оценки он не видит. */
  rate?: { prompt: string; options: Rate[] }
}

/**
 * Вопрос теста. Без kind – выбор из вариантов теста, как у всех тестов до открытых ответов.
 * choice: выбор, варианты свои (options) или общие для теста.
 * text: одна фраза. list: несколько записей (см. ListSpec).
 */
export interface Item {
  n: number
  text: string
  kind?: 'choice' | 'text' | 'list'
  options?: Option[]
  list?: ListSpec
  /** Предел длины одного ответа для text и list, символов */
  maxLength?: number
}

/** Запись списка с самооценкой */
export interface Entry { text: string; rate?: string }

/** Ответ на вопрос: код варианта, текст или записи списка */
export type Answer = number | string | Entry[]

export interface Test {
  code: string
  title: string
  /** Нейтральный заголовок для респондента */
  publicTitle: string
  instruction: string[]
  /** Короткое напоминание на всех страницах, кроме первой */
  reminder: string
  /** Предупреждение о тяжёлых темах: попадает в согласие, а в конце добавляет контакты помощи */
  warning?: string
  pageSize: number
  options: Option[]
  items: Item[]
  scales: Scale[]
  indices: Index[]
}

/** Вариант ответа в анкете. */
export interface FieldOption extends Option {
  /** Вопрос-уточнение текстом, если выбран этот вариант: «Укажите, какие» */
  specify?: string
  /** Для выбора нескольких: этот вариант исключает остальные, например «Без видимой причины» */
  only?: boolean
}

/**
 * Вопрос анкеты. Без kind – выбор одного варианта, как у всех анкет до шаблонов.
 * multi: несколько вариантов; text: строка; number: число; birth: дата рождения, по ней считается возраст.
 */
export interface Field {
  code: string
  title: string
  kind?: 'choice' | 'multi' | 'text' | 'number' | 'birth'
  options?: FieldOption[]
  /** Подсказка под вопросом */
  hint?: string
  /** Заголовок раздела анкеты: показывается перед этим вопросом */
  section?: string
  /** Общий подзаголовок нескольких вопросов подряд, например «Употребление ПАВ» */
  group?: string
  /** Можно не отвечать. Вопросы исследователя необязательны всегда. */
  optional?: boolean
  /** Заполняет исследователь в кабинете, например по истории болезни. Испытуемый этот вопрос не видит. */
  by?: 'researcher'
  /** Персональные данные (ФИО, дата рождения): меняют текст согласия */
  personal?: boolean
  /** Для числа: границы и только целые */
  min?: number
  max?: number
  integer?: boolean
  /** Для текста: предел длины, символов */
  maxLength?: number
}

/** Ответ на вопрос анкеты: вариант, несколько вариантов, текст, число или дата ГГГГ-ММ-ДД. */
export type FieldValue = number | number[] | string
/** Ответы анкеты по кодам вопросов. Уточнение к варианту – под ключом «код.вариант». */
export type FieldValues = Record<string, FieldValue>

/** Шаблон анкеты, который выбирают при создании опроса. */
export interface Form { code: string; title: string; fields: Field[] }

export interface Battery {
  version: string
  /** Код шаблона анкеты (см. forms.ts); у опросов до шаблонов его нет */
  form?: string
  fields: Field[]
  tests: Test[]
}

/** Опрос = одна ссылка. Тесты идут подряд в порядке списка. */
export interface Survey {
  id: string; title: string; tests: string[]; open: boolean
  /** Шаблон анкеты; у опросов до шаблонов его нет, у них краткая анкета */
  form?: string
  /** Снимок анкеты и тестов из базы. Без него тесты берутся из библиотеки. */
  battery?: Battery
}

/** Опрос глазами испытуемого: вопросы без ключа и норм. */
export interface PublicSurvey { battery: Battery; open: boolean }

export interface Config { tests: Test[]; surveys: Survey[] }

/** answers[код теста][номер пункта] = исходный код ответа */
export type Answers = Record<string, Record<number, Answer>>

export interface TestScore {
  raw: Record<string, number>
  t: Record<string, number>
  indices: Record<string, number | null>
}
export type Scores = Record<string, TestScore>

export interface Submission {
  participant: string
  /** Полных лет; null – в опросе без анкеты возраст не спрашивается */
  age: number | null
  fields: FieldValues
  answers: Answers
  startedAt: string
  finishedAt: string
  activeSeconds: number
}

export interface ResponseRow extends Submission {
  id: string
  /** Который раз человек проходит этот опрос */
  wave: number
  survey: string
  scores: Scores
  /** Ответы на вопросы анкеты, которые заполняет исследователь */
  researcher: FieldValues
}
