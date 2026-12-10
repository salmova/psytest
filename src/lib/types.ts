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
  /** Нормы для T = 50 + 10·(X − M)/SD. Без норм Т-балл не считается. */
  norm?: { m: number; sd: number }
}

/** Сумма coef·балл шкалы плюс константа. */
export interface Linear { terms: { scale: string; coef: number }[]; const?: number }

/** Производный индекс: num либо num/den. Так задаются разности, средние, проценты и отношения. */
export interface Index { code: string; title: string; formula: string; num: Linear; den?: Linear }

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
  items: { n: number; text: string }[]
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

/** main – опрос, который открывается по общей ссылке. */
export interface Config { tests: Test[]; surveys: Survey[]; main: string }

/** answers[код теста][номер пункта] = исходный код ответа */
export type Answers = Record<string, Record<number, number>>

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
