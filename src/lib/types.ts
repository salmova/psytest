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

export interface Field { code: string; title: string; options: Option[] }

export interface Battery { version: string; fields: Field[]; tests: Test[] }

/** Опрос = одна ссылка. Тесты идут подряд в порядке списка. */
export interface Survey {
  id: string; title: string; tests: string[]; open: boolean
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
  age: number
  fields: Record<string, number>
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
}
