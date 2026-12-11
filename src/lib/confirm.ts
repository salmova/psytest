import { shallowRef } from 'vue'

export interface Question {
  title: string
  text: string
  /** Кнопка действия, по умолчанию «Удалить». */
  ok?: string
  /** Кнопка отказа, по умолчанию «Отмена». */
  cancel?: string
}

export const pending = shallowRef<Question & { answer: (yes: boolean) => void }>()

/** Спрашивает в отдельном окне перед необратимым действием. Окно одно, его показывает Confirm.vue. */
export function confirm(q: Question): Promise<boolean> {
  pending.value?.answer(false)
  return new Promise(answer => { pending.value = { ...q, answer } })
}
