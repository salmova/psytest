/** Запасной способ для страниц, где браузер закрыл доступ к буферу, например внутри чужого фрейма. */
function legacyCopy(text: string): boolean {
  const focused = document.activeElement as HTMLElement | null
  const field = Object.assign(document.createElement('textarea'), { value: text, readOnly: true })
  field.style.cssText = 'position:fixed;top:0;opacity:0'
  document.body.append(field)
  field.select()
  try { return document.execCommand('copy') } catch { return false } finally {
    field.remove()
    focused?.focus({ preventScroll: true })
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch { return legacyCopy(text) }
}

// На демо-странице claude.ai адрес фрейма служебный и никуда не ведёт, поэтому там показываем образец.
const base = window.claude || window.top !== window ? 'ваш-сайт/' : location.origin + location.pathname
export const linkTo = (hash: string) => base + hash
