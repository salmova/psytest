// Без I, O, U, 0 и 1, чтобы код легко переписать от руки. 31 символ: простое число нужно контрольной сумме.
const ABC = '23456789ABCDEFGHJKLMNPQRSTVWXYZ'

const check = (body: string) =>
  ABC[[...body].reduce((s, c, i) => s + (i + 1) * ABC.indexOf(c), 0) % ABC.length]!

/** Пять случайных символов и контрольный: опечатка в одном символе или перестановка соседних будет замечена. */
export function newCode(random: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32): string {
  const body = Array.from({ length: 5 }, () => ABC[Math.floor(random() * ABC.length)]).join('')
  return body + check(body)
}

export const normalizeCode = (s: string) => s.toUpperCase().replace(/[\s-]/g, '')

export const isValidCode = (s: string) =>
  s.length === 6 && [...s].every(c => ABC.includes(c)) && check(s.slice(0, 5)) === s[5]
