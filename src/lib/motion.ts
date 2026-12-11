/** Плавное появление и исчезновение блоков. Если в системе отключена анимация, всё меняется сразу. */
export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches
export const EASE = 'cubic-bezier(.2,0,0,1)'
export const wait = (ms: number) => new Promise(r => setTimeout(r, calm() ? 0 : ms))

const BOX = ['height', 'paddingTop', 'paddingBottom', 'marginTop', 'marginBottom', 'borderBottomWidth'] as const

function size(el: HTMLElement): Keyframe {
  const s = getComputedStyle(el)
  return Object.fromEntries([...BOX.map(k => [k, k === 'height' ? el.offsetHeight + 'px' : s[k]]), ['opacity', 1]])
}
const flat: Keyframe = Object.fromEntries([...BOX.map(k => [k, '0px']), ['opacity', 0]])

function play(el: Element, frames: Keyframe[], done: () => void) {
  const e = el as HTMLElement
  if (calm()) return done()
  // На время анимации содержимое не вылезает за уменьшенную высоту.
  e.style.overflow = 'hidden'
  e.animate(frames, { duration: 300, easing: EASE }).finished.catch(() => {}).then(() => { e.style.overflow = ''; done() })
}

/** Новый блок раскрывается с нуля, соседи плавно расступаются. */
export const grow = (el: Element, done: () => void) => play(el, [flat, size(el as HTMLElement)], done)
/** Удалённый блок сворачивается, соседи плавно смыкаются. */
export const shrink = (el: Element, done: () => void) => play(el, [size(el as HTMLElement), flat], done)
