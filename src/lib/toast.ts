import { reactive } from 'vue'

export interface Toast { id: number; text: string; error: boolean }

/** Всплывающие сообщения внизу экрана. Не сдвигают страницу и сами исчезают. */
export const toasts = reactive<Toast[]>([])
let last = 0

export function dismiss(id: number) {
  const i = toasts.findIndex(t => t.id === id)
  if (i >= 0) toasts.splice(i, 1)
}

export function notify(text: string, error = false) {
  if (!text) return
  const t = { id: ++last, text, error }
  toasts.push(t)
  if (toasts.length > 3) toasts.shift()
  // Ошибку читают дольше, поэтому она держится дольше.
  setTimeout(() => dismiss(t.id), error ? 10000 : 5000)
}
