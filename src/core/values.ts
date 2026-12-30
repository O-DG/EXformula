import type { Rect } from './refs'

export class XlError {
  constructor(public code: string) {}
  toString() { return this.code }
}
export const E = {
  VALUE: new XlError('#VALUE!'), REF: new XlError('#REF!'), DIV: new XlError('#DIV/0!'), NA: new XlError('#N/A'),
  NAME: new XlError('#NAME?'), NUM: new XlError('#NUM!'), NULL: new XlError('#NULL!'), CALC: new XlError('#CALC!'),
}
export type Scalar = number | string | boolean | XlError | null

export class Arr {
  constructor(public rows: Scalar[][]) {}
  get h() { return this.rows.length }
  get w() { return this.rows[0]?.length ?? 0 }
}
/** 셀 영역에 대한 참조. 값은 필요할 때 읽는다. */
export class Ref implements Rect {
  constructor(public sheet: string, public r1: number, public c1: number, public r2: number, public c2: number) {}
  get single() { return this.r1 === this.r2 && this.c1 === this.c2 }
}
export class Union { constructor(public refs: Ref[]) {} }
export class Lambda { constructor(public params: string[], public call: (args: Value[]) => Value) {} }
export type Value = Scalar | Arr | Ref | Union | Lambda

export const isErr = (v: unknown): v is XlError => v instanceof XlError

const EPOCH = Date.UTC(1899, 11, 30)
/** 날짜 → 일련번호. 1900-02-29가 있다고 보는 Excel의 규칙에 맞춘다. */
export function toSerial(y: number, m: number, d: number): number {
  const n = Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 864e5)
  return n < 61 ? n - 1 : n
}
export function fromSerial(n: number): { y: number; m: number; d: number } {
  const day = Math.floor(n)
  if (day === 60) return { y: 1900, m: 2, d: 29 }
  if (day === 0) return { y: 1900, m: 1, d: 0 }
  const t = new Date(EPOCH + (day < 60 ? day + 1 : day) * 864e5)
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }
}

export function parseDateText(s: string): number | null {
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\s+(.+))?$/.exec(s) || /^(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일(?:\s+(.+))?$/.exec(s)
  if (m) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]]
    if (y < 1900 || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null
    const t = m[4] ? parseTimeText(m[4]) : 0
    return t === null ? null : toSerial(y, mo, d) + t
  }
  return parseTimeText(s)
}
function parseTimeText(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?(?:\s*(AM|PM))?$/i.exec(s.trim())
  if (!m || +m[2] > 59) return null
  let h = +m[1]
  if (m[4]) h = (h % 12) + (/pm/i.test(m[4]) ? 12 : 0)
  return (h * 3600 + +m[2] * 60 + (m[3] ? +m[3] : 0)) / 86400
}

export function parseNumberText(raw: string): number | null {
  let s = raw.trim()
  if (!s) return null
  let sign = 1
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1) }
  s = s.replace(/^([+-]?)\s*[₩$€¥\\]/, '$1')
  const m = /^([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d*)?(?:[Ee][+-]?\d+)?)\s*(%?)$/.exec(s)
  if (!m || !/\d/.test(m[1])) return null
  const n = Number(m[1].replace(/,/g, ''))
  return Number.isFinite(n) ? (sign * n) / (m[2] ? 100 : 1) : null
}

export function toNum(v: Scalar): number | XlError {
  if (typeof v === 'number') return v
  if (v === null) return 0
  if (typeof v === 'boolean') return v ? 1 : 0
  if (isErr(v)) return v
  return parseNumberText(v) ?? parseDateText(v.trim()) ?? E.VALUE
}

/** 숫자를 텍스트로 바꾼다. 유효 숫자 15자리, 일반 표기가 20자를 넘으면 지수 표기 (Excel에서 확인한 규칙) */
export function numText(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n || 0)
  const [m, e] = Number(n.toPrecision(15)).toExponential().split('e')
  const x = +e, sign = m[0] === '-' ? '-' : '', digits = m.replace(/[-.]/g, '')
  const plain = x < 0 ? '0.' + '0'.repeat(-x - 1) + digits
    : digits.length <= x + 1 ? digits.padEnd(x + 1, '0') : digits.slice(0, x + 1) + '.' + digits.slice(x + 1)
  return plain.length <= 20 ? sign + plain : `${m}E${x < 0 ? '-' : '+'}${String(Math.abs(x)).padStart(2, '0')}`
}

export function toText(v: Scalar): string | XlError {
  if (v === null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number') return numText(v)
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  return v
}

export function toBool(v: Scalar): boolean | XlError {
  if (typeof v === 'boolean') return v
  if (v === null) return false
  if (typeof v === 'number') return v !== 0
  if (isErr(v)) return v
  return /^true$/i.test(v) ? true : /^false$/i.test(v) ? false : E.VALUE
}

const r15 = (n: number) => (Number.isInteger(n) ? n : Number(n.toPrecision(15)))
const rank = (v: Scalar) => (typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2)
const collator = new Intl.Collator('ko', { sensitivity: 'accent' })

/** Excel 비교 규칙: 숫자 < 텍스트 < 논리값, 대소문자 무시, 15자리 비교 */
export function compare(a: Scalar, b: Scalar): number {
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0
  const ra = rank(a), rb = rank(b)
  if (ra !== rb) return ra - rb
  if (typeof a === 'number') return Math.sign(r15(a) - r15(b as number))
  if (typeof a === 'string') return a === b ? 0 : a.toLowerCase() === (b as string).toLowerCase() ? 0 : collator.compare(a, b as string) || (a < (b as string) ? -1 : 1)
  return Number(a) - Number(b)
}

export function wildcard(p: string): RegExp | null {
  if (!/[*?~]/.test(p)) return null
  let s = ''
  for (let i = 0; i < p.length; i++) {
    const ch = p[i]
    if (ch === '~' && /[*?~]/.test(p[i + 1] ?? '')) s += '\\' + p[++i]
    else if (ch === '*') s += '[\\s\\S]*'
    else if (ch === '?') s += '[\\s\\S]'
    else s += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${s}$`, 'i')
}

/** COUNTIF 계열의 조건 */
export function criteria(c: Scalar): (v: Scalar) => boolean {
  if (c === null) c = 0
  if (typeof c !== 'string') {
    if (isErr(c)) { const code = c.code; return v => isErr(v) && v.code === code }
    const k = c
    return v => v !== null && !isErr(v) && (typeof v === typeof k ? compare(v, k) === 0 : typeof v === 'string' && typeof k === 'number' && parseNumberText(v) === k)
  }
  const m = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/.exec(c)!
  const op = m[1] ?? '', rhs = m[2]
  const num = rhs === '' ? null : parseNumberText(rhs) ?? parseDateText(rhs.trim())
  if (op === '' || op === '=' || op === '<>') {
    let eq: (v: Scalar) => boolean
    if (rhs === '') eq = op === '' ? v => v === null || v === '' : v => v === null
    else if (num !== null) eq = v => (typeof v === 'number' ? compare(v, num) === 0 : typeof v === 'string' && parseNumberText(v) === num)
    else if (/^(true|false)$/i.test(rhs)) { const b = /^t/i.test(rhs); eq = v => v === b }
    else if (rhs[0] === '#') { const code = rhs.toUpperCase(); eq = v => isErr(v) && v.code === code }
    else { const w = wildcard(rhs), low = rhs.toLowerCase(); eq = v => typeof v === 'string' && (w ? w.test(v) : v.toLowerCase() === low) }
    return op === '<>' ? v => !eq(v) : eq
  }
  const test = (d: number) => (op === '<' ? d < 0 : op === '>' ? d > 0 : op === '<=' ? d <= 0 : d >= 0)
  if (num !== null) return v => typeof v === 'number' && test(compare(v, num))
  return v => typeof v === 'string' && test(compare(v, rhs))
}

