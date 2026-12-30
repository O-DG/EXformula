import SSF from 'ssf'
import type { Node } from './parser'
import { type Evaluator, evalText } from './evaluate'
import { MAX_COL, MAX_ROW, colName, quoteSheet } from './refs'
import {
  Arr, E, Lambda, Ref, Union, XlError, compare, criteria, fromSerial, isErr, parseDateText, parseNumberText,
  toBool, toNum, toSerial, toText, wildcard, type Scalar, type Value,
} from './values'

export interface FnDef {
  /** 값 하나씩 받는 함수. 배열이 오면 요소별로 적용한다 */
  scalar?: (a: Scalar[]) => Scalar
  keepErrors?: boolean
  raw?: (a: Value[], ev: Evaluator, nodes: Node[]) => Value
  lazy?: (a: Node[], ev: Evaluator) => Value
  /** i번째 인수를 항상 배열로 계산하는 함수(SUMPRODUCT 등) */
  forceArray?: (i: number) => boolean
  /** raw/lazy 함수에서 값 하나를 기대하는 인수 */
  scalarArg?: (i: number) => boolean
  /** 배열 수식이 아니면 배열 인수의 첫 값만 쓰는 함수 (Excel에서 확인한 동작) */
  legacyFirst?: boolean
  /** 배열을 돌려주는 함수 */
  dynamic?: boolean
}
export const FUNCTIONS = new Map<string, FnDef>()

const S = (names: string, scalar: (...a: Scalar[]) => Scalar, keepErrors = false) =>
  names.split(' ').forEach(n => FUNCTIONS.set(n, { scalar: a => scalar(...a), keepErrors }))
const R = (names: string, raw: FnDef['raw'], opt: Partial<FnDef> = {}) =>
  names.split(' ').forEach(n => FUNCTIONS.set(n, { raw, ...opt }))
const L = (names: string, lazy: FnDef['lazy'], opt: Partial<FnDef> = {}) =>
  names.split(' ').forEach(n => FUNCTIONS.set(n, { lazy, ...opt }))

const must = <T>(v: T | XlError): T => { if (isErr(v)) throw v; return v as T }
const num = (v: Scalar | undefined, dflt = 0) => (v === undefined ? dflt : must(toNum(v)))
const int = (v: Scalar | undefined, dflt = 0) => Math.floor(num(v, dflt))
const text = (v: Scalar | undefined, dflt = '') => (v === undefined ? dflt : must(toText(v)))
const bool = (v: Scalar | undefined, dflt = false) => (v === undefined ? dflt : must(toBool(v)))
const fin = (n: number): Scalar => (Number.isFinite(n) ? n : E.NUM)
/** 숫자 인수만 받는 함수 */
const N = (names: string, fn: (...a: number[]) => Scalar) => S(names, (...a) => {
  const r = fn(...a.map(x => num(x)))
  return typeof r === 'number' ? fin(r) : r
})
const r15 = (n: number) => Number(n.toPrecision(15))

/** 10진 자리 이동. 1.005처럼 2진수로 딱 떨어지지 않는 값도 Excel처럼 반올림되게 한다 */
function shift(n: number, d: number): number {
  const s = String(r15(n))
  return s.includes('e') ? n * 10 ** d : Number(`${s}e${d}`)
}
const rounder = (f: (x: number) => number) => (n: number, d = 0) => {
  d = Math.trunc(d)
  return Math.sign(n) * shift(f(r15(shift(Math.abs(n), d))), -d) || 0
}
export const round = rounder(Math.round)

// ── 수학 ──────────────────────────────────────────────
N('ABS', Math.abs); N('SIGN', Math.sign); N('EXP', Math.exp); N('INT', n => Math.floor(r15(n)))
N('SQRT', n => (n < 0 ? E.NUM : Math.sqrt(n)))
N('LN', n => (n <= 0 ? E.NUM : Math.log(n)))
N('LOG10', n => (n <= 0 ? E.NUM : Math.log10(n)))
N('LOG', (n, b = 10) => (n <= 0 || b <= 0 ? E.NUM : b === 1 ? E.DIV : b === 10 ? Math.log10(n) : r15(Math.log(n) / Math.log(b))))
N('SIN', Math.sin); N('COS', Math.cos); N('TAN', Math.tan); N('ASIN', Math.asin); N('ACOS', Math.acos); N('ATAN', Math.atan)
N('ATAN2', (x, y) => (x === 0 && y === 0 ? E.DIV : Math.atan2(y, x)))
N('DEGREES', n => (n * 180) / Math.PI); N('RADIANS', n => (n * Math.PI) / 180)
N('ROUND', round); N('ROUNDUP', rounder(Math.ceil)); N('ROUNDDOWN TRUNC', rounder(Math.floor))
N('MOD', (n, d) => { if (d === 0) return E.DIV; const m = n % d; return m && m < 0 !== d < 0 ? m + d : m })
N('QUOTIENT', (n, d) => (d === 0 ? E.DIV : Math.trunc(n / d)))
N('POWER', (a, b) => (a === 0 && b === 0 ? E.NUM : a === 0 && b < 0 ? E.DIV : a ** b))
N('MROUND', (n, m) => (m === 0 || n === 0 ? 0 : n * m < 0 ? E.NUM : r15(Math.round(r15(n / m)) * m)))
N('CEILING', (n, s) => (s === 0 || n === 0 ? 0 : n > 0 && s < 0 ? E.NUM : r15(Math.ceil(r15(n / s)) * s)))
N('FLOOR', (n, s) => (n === 0 ? 0 : s === 0 ? E.DIV : n > 0 && s < 0 ? E.NUM : r15(Math.floor(r15(n / s)) * s)))
N('CEILING.MATH', (n, s = 1, m = 0) => { s = Math.abs(s); return s === 0 ? 0 : r15((n < 0 && m ? Math.floor(r15(n / s)) : Math.ceil(r15(n / s))) * s) })
N('FLOOR.MATH', (n, s = 1, m = 0) => { s = Math.abs(s); return s === 0 ? 0 : r15((n < 0 && m ? Math.ceil(r15(n / s)) : Math.floor(r15(n / s))) * s) })
N('EVEN', n => Math.sign(n) * Math.ceil(Math.abs(n) / 2) * 2 || 0)
N('ODD', n => (n === 0 ? 1 : (n < 0 ? -1 : 1) * (Math.ceil((Math.abs(n) - 1) / 2) * 2 + 1)))
const fact = (n: number) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r }
N('FACT', n => (n < 0 || n > 170 ? E.NUM : fact(Math.floor(n))))
N('PERMUT', (n, k) => { n = Math.trunc(n); k = Math.trunc(k); if (n < k || k < 0) return E.NUM; let r = 1; for (let i = 0; i < k; i++) r *= n - i; return r })
N('COMBIN', (n, k) => { n = Math.trunc(n); k = Math.trunc(k); if (n < k || k < 0) return E.NUM; let r = 1; for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i; return Math.round(r) })
S('PI', () => Math.PI); S('RAND', () => Math.random())
N('RANDBETWEEN', (a, b) => { a = Math.ceil(a); b = Math.floor(b); return a > b ? E.NUM : a + Math.floor(Math.random() * (b - a + 1)) })

// ── 범위 집계 ─────────────────────────────────────────
function* cells(v: Value, ev: Evaluator): Generator<Scalar> {
  if (v instanceof Union) { for (const r of v.refs) yield* cells(r, ev); return }
  const d = ev.deref(v)
  if (d instanceof Arr) for (const r of d.rows) yield* r
  else yield d
}
const isRange = (v: Value) => v instanceof Ref || v instanceof Arr || v instanceof Union
/** 집계 함수의 숫자 수집: 범위 안의 텍스트·논리값은 무시하고, 직접 쓴 인수는 숫자로 바꾼다 */
function nums(args: Value[], ev: Evaluator): number[] {
  const out: number[] = []
  for (const a of args) {
    if (isRange(a)) { for (const v of cells(a, ev)) { if (typeof v === 'number') out.push(v); else if (isErr(v)) throw v } }
    else if (a instanceof Lambda) throw E.VALUE
    else out.push(must(toNum(a as Scalar)))
  }
  return out
}
const sum = (a: number[]) => { let s = 0; for (const x of a) s += x; return s }
const mean = (a: number[]) => { if (!a.length) throw E.DIV; return sum(a) / a.length }
const variance = (a: number[], sample: boolean) => {
  if (a.length < (sample ? 2 : 1)) throw E.DIV
  const m = mean(a)
  return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - (sample ? 1 : 0))
}
const maxOf = (a: number[]) => { let m = -Infinity; for (const x of a) if (x > m) m = x; return a.length ? m : 0 }
const minOf = (a: number[]) => { let m = Infinity; for (const x of a) if (x < m) m = x; return a.length ? m : 0 }
const asc = (a: number[]) => [...a].sort((x, y) => x - y)
const percentile = (a: number[], k: number) => {
  if (!a.length || k < 0 || k > 1) throw E.NUM
  const s = asc(a), p = k * (s.length - 1), i = Math.floor(p)
  return i + 1 < s.length ? s[i] + (p - i) * (s[i + 1] - s[i]) : s[i]
}
const mode = (a: number[]) => {
  const c = new Map<number, number>()
  for (const x of a) c.set(x, (c.get(x) ?? 0) + 1)
  let best = 1, v: number | undefined
  for (const [x, n] of c) if (n > best) { best = n; v = x }
  if (v === undefined) throw E.NA
  return v
}
const kth = (a: number[], k: number, large: boolean) => {
  k = Math.ceil(k)
  if (!a.length || k < 1 || k > a.length) throw E.NUM
  const s = asc(a)
  return large ? s[s.length - k] : s[k - 1]
}
const agg: Record<string, (a: number[]) => number> = {
  SUM: sum, AVERAGE: mean, MAX: maxOf, MIN: minOf,
  PRODUCT: a => (a.length ? a.reduce((x, y) => x * y, 1) : 0),
  SUMSQ: a => sum(a.map(x => x * x)),
  MEDIAN: a => percentile(a, 0.5), MODE: mode, 'MODE.SNGL': mode,
  STDEV: a => Math.sqrt(variance(a, true)), 'STDEV.S': a => Math.sqrt(variance(a, true)),
  STDEVP: a => Math.sqrt(variance(a, false)), 'STDEV.P': a => Math.sqrt(variance(a, false)),
  VAR: a => variance(a, true), 'VAR.S': a => variance(a, true), VARP: a => variance(a, false), 'VAR.P': a => variance(a, false),
  GEOMEAN: a => { if (!a.length || a.some(x => x <= 0)) throw E.NUM; return Math.exp(sum(a.map(Math.log)) / a.length) },
  GCD: a => a.map(x => Math.trunc(x)).reduce(gcd, 0),
  LCM: a => a.map(x => Math.trunc(x)).reduce((x, y) => (x && y ? (x * y) / gcd(x, y) : 0), 1),
}
function gcd(a: number, b: number): number { if (a < 0 || b < 0) throw E.NUM; while (b) [a, b] = [b, a % b]; return a }
for (const [k, f] of Object.entries(agg)) R(k, (a, ev) => fin(f(nums(a, ev))))

const count = (a: Value[], ev: Evaluator) => {
  let n = 0
  for (const x of a) {
    if (isRange(x)) { for (const v of cells(x, ev)) if (typeof v === 'number') n++ }
    else if (x === null || (!(x instanceof Lambda) && !isErr(x) && !isErr(toNum(x as Scalar)))) n++
  }
  return n
}
const counta = (a: Value[], ev: Evaluator) => {
  let n = 0
  for (const x of a) if (isRange(x)) { for (const v of cells(x, ev)) if (v !== null) n++ } else n++
  return n
}
R('COUNT', count); R('COUNTA', counta)
R('COUNTBLANK', ([a], ev) => {
  if (!(a instanceof Ref)) return E.VALUE
  let n = (a.r2 - a.r1 + 1) * (a.c2 - a.c1 + 1)
  for (const v of cells(a, ev)) if (v !== null && v !== '') n--
  return n
})
R('AVERAGEA', (a, ev) => {
  const o: number[] = []
  for (const x of a) for (const v of cells(x, ev)) if (v !== null) o.push(typeof v === 'string' && isRange(x) ? 0 : must(toNum(v)))
  return mean(o)
})
const scal = (ev: Evaluator, v: Value | undefined): Scalar | undefined => (v === undefined ? undefined : ev.scalar(v))
/** 첫 인수는 범위, 둘째 인수는 값(배열이면 요소별) */
const kfn = (names: string, f: (a: number[], k: number) => number) =>
  R(names, ([a, k], ev) => { const v = nums([a], ev); return ev.lift([k], ([x]) => f(v, num(x))) }, { scalarArg: i => i === 1 })
kfn('LARGE', (a, k) => kth(a, k, true)); kfn('SMALL', (a, k) => kth(a, k, false))
kfn('PERCENTILE PERCENTILE.INC', percentile)
const quartile = (a: number[], q: number) => { q = Math.trunc(q); if (q < 0 || q > 4) throw E.NUM; return percentile(a, q / 4) }
kfn('QUARTILE QUARTILE.INC', quartile)
const rankFn = (avg: boolean): FnDef['raw'] => ([v, range, ord], ev) => {
  const a = nums([range], ev), up = num(scal(ev, ord)) !== 0
  return ev.lift([v], ([x]) => {
    const n = num(x), same = a.filter(y => y === n).length
    if (!same) return E.NA
    return 1 + a.filter(y => (up ? y < n : y > n)).length + (avg ? (same - 1) / 2 : 0)
  })
}
R('RANK RANK.EQ', rankFn(false), { scalarArg: i => i !== 1 }); R('RANK.AVG', rankFn(true), { scalarArg: i => i !== 1 })
R('CORREL', ([a, b], ev) => {
  const x = [...cells(a, ev)], y = [...cells(b, ev)]
  if (x.length !== y.length) return E.NA
  const p = x.map((v, i) => [v, y[i]]).filter((q): q is [number, number] => typeof q[0] === 'number' && typeof q[1] === 'number')
  const mx = mean(p.map(q => q[0])), my = mean(p.map(q => q[1]))
  let sxy = 0, sx = 0, sy = 0
  for (const [i, j] of p) { sxy += (i - mx) * (j - my); sx += (i - mx) ** 2; sy += (j - my) ** 2 }
  return sx && sy ? sxy / Math.sqrt(sx * sy) : E.DIV
})
R('SUMPRODUCT', (a, ev) => {
  const m = a.map(x => ev.arr(x))
  if (m.some(x => x.h !== m[0].h || x.w !== m[0].w)) return E.VALUE
  let s = 0
  for (let r = 0; r < m[0].h; r++) for (let c = 0; c < m[0].w; c++) {
    let p = 1
    for (const x of m) { const v = x.rows[r][c]; if (isErr(v)) return v; p *= typeof v === 'number' ? v : 0 }
    s += p
  }
  return fin(s)
}, { forceArray: () => true })

const SUB = ['AVERAGE', 'COUNT', 'COUNTA', 'MAX', 'MIN', 'PRODUCT', 'STDEV.S', 'STDEV.P', 'SUM', 'VAR.S', 'VAR.P']
const visible = (refs: Value[], ev: Evaluator, skipHidden: boolean, skipNested: boolean, skipErr: boolean): Scalar[] => {
  const out: Scalar[] = []
  for (const a of refs) for (const v of a instanceof Union ? a.refs : [a]) {
    if (!(v instanceof Ref)) { for (const x of cells(v, ev)) if (!(skipErr && isErr(x))) out.push(x); continue }
    const { r2, c2 } = ev.clip(v)
    for (let r = v.r1; r <= r2; r++) {
      if (skipHidden && ev.ds.rowHidden(v.sheet, r)) continue
      for (let c = v.c1; c <= c2; c++) {
        if (skipNested && /\b(SUBTOTAL|AGGREGATE)\(/i.test(ev.ds.formulaAt(v.sheet, r, c) ?? '')) continue
        const x = ev.cell(v.sheet, r, c)
        if (!(skipErr && isErr(x))) out.push(x)
      }
    }
  }
  return out
}
const subagg = (fn: number, vals: Scalar[], ev: Evaluator): Scalar => {
  const arr = [new Arr([vals.length ? vals : [null]])]
  if (fn === 2) return count(arr, ev)
  if (fn === 3) return counta(arr, ev)
  return fin(agg[SUB[fn - 1]](nums(arr, ev)))
}
R('SUBTOTAL', ([f, ...refs], ev) => {
  let fn = int(scal(ev, f))
  if (fn > 100) fn -= 100
  if (fn < 1 || fn > 11) return E.VALUE
  return subagg(fn, visible(refs, ev, true, true, false), ev)
})
R('AGGREGATE', ([f, o, ...rest], ev) => {
  const fn = int(scal(ev, f)), opt = int(scal(ev, o))
  if (fn < 1 || fn > 19 || opt < 0 || opt > 7) return E.VALUE
  const err = [2, 3, 6, 7].includes(opt), hid = [1, 3, 5, 7].includes(opt), nest = opt < 4
  if (fn <= 13) {
    const v = visible(rest, ev, hid, nest, err)
    return fn === 12 ? agg.MEDIAN(nums([new Arr([v])], ev)) : fn === 13 ? mode(nums([new Arr([v])], ev)) : subagg(fn, v, ev)
  }
  const a = nums([new Arr([visible([rest[0]], ev, hid, nest, err)])], ev)
  return ev.lift([rest[1]], ([x]) => {
    const k = num(x)
    if (fn === 14 || fn === 15) return kth(a, k, fn === 14)
    if (fn === 16) return percentile(a, k)
    if (fn === 17) return quartile(a, k)
    ev.unsupported.add(`AGGREGATE(${fn}, …)`)
    return E.VALUE
  })
}, { forceArray: i => i === 2 })

// ── 조건부 집계 ───────────────────────────────────────
/** 조건에 모두 맞는 위치를 순회한다. 조건이 배열이면 요소별 결과를 돌려준다 */
function byCriteria(ev: Evaluator, pairs: Value[], target: Value | undefined, finish: (hit: Scalar[]) => Scalar): Value {
  if (pairs.length % 2) return E.VALUE
  const ranges = pairs.filter((_, i) => i % 2 === 0), crits = pairs.filter((_, i) => i % 2 === 1)
  if (ranges.some(r => !(r instanceof Ref)) || (target !== undefined && !(target instanceof Ref))) return E.VALUE
  const arrs = ranges.map(r => ev.arr(r)), { h, w } = arrs[0]
  const t = target === undefined ? arrs[0] : ev.arr(target)
  if (arrs.some(a => a.h !== h || a.w !== w)) return E.VALUE
  return ev.lift(crits, cs => {
    const tests = cs.map(criteria), hit: Scalar[] = []
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++)
      if (tests.every((f, i) => f(arrs[i].rows[r][c]))) hit.push(t.rows[r]?.[c] ?? null)
    return finish(hit)
  }, true)
}
const hitNums = (h: Scalar[]) => h.filter(v => { if (isErr(v)) throw v; return typeof v === 'number' }) as number[]
/** SUMIF의 합계 범위는 왼쪽 위 셀만 의미가 있고 크기는 조건 범위를 따른다 */
const alignTo = (range: Value, target: Value | undefined) => {
  if (target === undefined) return range
  if (!(target instanceof Ref) || !(range instanceof Ref)) return target
  return new Ref(target.sheet, target.r1, target.c1, Math.min(MAX_ROW - 1, target.r1 + range.r2 - range.r1), Math.min(MAX_COL - 1, target.c1 + range.c2 - range.c1))
}
const critArg = { scalarArg: (i: number) => i % 2 === 1 }, critArgs = { scalarArg: (i: number) => i > 0 && i % 2 === 0 }
R('COUNTIF COUNTIFS', (a, ev) => byCriteria(ev, a, undefined, h => h.length), critArg)
R('SUMIF', ([r, c, t], ev) => byCriteria(ev, [r, c], alignTo(r, t), h => sum(hitNums(h))), critArg)
R('AVERAGEIF', ([r, c, t], ev) => byCriteria(ev, [r, c], alignTo(r, t), h => mean(hitNums(h))), critArg)
R('SUMIFS', ([t, ...p], ev) => byCriteria(ev, p, t, h => sum(hitNums(h))), critArgs)
R('AVERAGEIFS', ([t, ...p], ev) => byCriteria(ev, p, t, h => mean(hitNums(h))), critArgs)
R('MAXIFS', ([t, ...p], ev) => byCriteria(ev, p, t, h => maxOf(hitNums(h))), critArgs)
R('MINIFS', ([t, ...p], ev) => byCriteria(ev, p, t, h => minOf(hitNums(h))), critArgs)

// ── 논리 ──────────────────────────────────────────────
const isMulti = (v: Scalar | Arr): v is Arr => v instanceof Arr && (v.h > 1 || v.w > 1)
const one = (v: Scalar | Arr): Scalar => (v instanceof Arr ? v.rows[0]?.[0] ?? E.CALC : v)
L('IF', ([c, a, b], ev) => {
  if (!c) return E.VALUE
  const cond = ev.operand(ev.eval(c))
  if (isMulti(cond)) {
    const x = a ? ev.eval(a) : true, y = b ? ev.eval(b) : false
    return ev.lift([cond, x, y], ([k, p, q]) => { const t = toBool(k); return isErr(t) ? t : t ? p ?? 0 : q ?? 0 }, true)
  }
  const t = toBool(one(cond))
  if (isErr(t)) return t
  return t ? (a ? ev.eval(a) : true) : b ? ev.eval(b) : false
}, { scalarArg: i => i === 0 })
L('IFS', (a, ev) => {
  for (let i = 0; i + 1 < a.length; i += 2) {
    const cond = ev.operand(ev.eval(a[i]))
    if (isMulti(cond)) {
      const vals = a.map((n, j) => (j === i ? cond : ev.eval(n)))
      return ev.lift(vals, xs => { for (let j = i; j + 1 < xs.length; j += 2) { const t = toBool(xs[j]); if (isErr(t)) return t; if (t) return xs[j + 1] } return E.NA }, true)
    }
    const t = toBool(one(cond))
    if (isErr(t)) return t
    if (t) return ev.eval(a[i + 1])
  }
  return E.NA
}, { scalarArg: i => i % 2 === 0 })
const ifErr = (bad: (e: XlError) => boolean): FnDef['lazy'] => ([a, b], ev) => {
  const raw = ev.eval(a), v = ev.arrayMode ? ev.operand(raw) : ev.scalar(raw)
  if (isMulti(v)) {
    if (!v.rows.some(r => r.some(x => isErr(x) && bad(x)))) return v
    return ev.lift([v, b ? ev.eval(b) : null], ([x, y]) => (isErr(x) && bad(x) ? y ?? '' : x), true)
  }
  const s = one(v)
  return isErr(s) && bad(s) ? (b ? ev.eval(b) ?? '' : '') : raw instanceof Ref ? raw : s
}
L('IFERROR', ifErr(() => true), { scalarArg: i => i === 0, legacyFirst: true }); L('IFNA', ifErr(e => e.code === '#N/A'), { scalarArg: i => i === 0, legacyFirst: true })
const logic = (name: string, f: (b: boolean[]) => boolean) => R(name, (a, ev) => {
  const o: boolean[] = []
  for (const x of a) for (const v of cells(x, ev)) {
    if (isErr(v)) return v
    if (isRange(x)) { if (typeof v === 'boolean' || typeof v === 'number') o.push(!!v) } else o.push(must(toBool(v)))
  }
  return o.length ? f(o) : E.VALUE
})
logic('AND', b => b.every(Boolean)); logic('OR', b => b.some(Boolean)); logic('XOR', b => b.filter(Boolean).length % 2 === 1)
S('NOT', v => !bool(v)); S('TRUE', () => true); S('FALSE', () => false)
L('SWITCH', ([e, ...rest], ev) => {
  const v = ev.scalar(ev.eval(e))
  if (isErr(v)) return v
  let i = 0
  for (; i + 1 < rest.length; i += 2) { const k = ev.scalar(ev.eval(rest[i])); if (isErr(k)) return k; if (compare(v, k) === 0) return ev.eval(rest[i + 1]) }
  return i < rest.length ? ev.eval(rest[i]) : E.NA
}, { scalarArg: i => i === 0 })
L('CHOOSE', ([k, ...v], ev) => {
  const x = ev.operand(ev.eval(k))
  if (isMulti(x)) {
    const all = v.map(n => ev.arr(ev.eval(n)))
    if (x.h === 1) { // CHOOSE({1,2}, 범위1, 범위2): 열을 이어 붙이는 관용구
      const h = Math.max(...all.map(a => a.h))
      return new Arr(Array.from({ length: h }, (_, r) => x.rows[0].map(i => { const a = all[int(i) - 1]; return a ? a.rows[a.h === 1 ? 0 : r]?.[0] ?? E.NA : E.VALUE })))
    }
    return ev.lift([x], ([i]) => all[int(i) - 1]?.rows[0][0] ?? E.VALUE)
  }
  const i = int(one(x))
  return i >= 1 && i <= v.length ? ev.eval(v[i - 1]) : E.VALUE
}, { scalarArg: i => i === 0 })
L('LET', (a, ev) => {
  if (a.length < 3 || a.length % 2 === 0) return E.VALUE
  const scope = new Map<string, Value>()
  return ev.withScope(scope, () => {
    for (let i = 0; i + 1 < a.length; i += 2) {
      const n = a[i]
      if (n.type !== 'name') return E.NAME
      scope.set(n.name.toLowerCase(), ev.eval(a[i + 1]))
    }
    return ev.eval(a[a.length - 1])
  })
})
L('LAMBDA', (a, ev) => {
  const params = a.slice(0, -1)
  if (!a.length || params.some(p => p.type !== 'name')) return E.VALUE
  return ev.makeLambda(params.map(p => (p as { name: string }).name), a[a.length - 1])
})
const lam = (v: Value | undefined): Lambda => { if (v instanceof Lambda) return v; throw isErr(v) ? v : E.VALUE }
R('MAP', (a, ev) => {
  const f = lam(a[a.length - 1]), arrs = a.slice(0, -1).map(x => ev.arr(x)), h = Math.max(...arrs.map(x => x.h)), w = Math.max(...arrs.map(x => x.w))
  return new Arr(Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => ev.scalar(f.call(arrs.map(x => { const v = x.rows[r]?.[c]; return v === undefined ? E.NA : v }))))))
}, { dynamic: true, forceArray: () => true })
R('REDUCE', ([init, a, f], ev) => { let acc = init; for (const v of cells(a, ev)) acc = lam(f).call([acc, v]); return acc }, { forceArray: () => true })
R('SCAN', ([init, a, f], ev) => { let acc: Value = init; return new Arr(ev.arr(a).rows.map(r => r.map(v => { acc = ev.scalar(lam(f).call([acc, v])); return acc as Scalar }))) }, { dynamic: true, forceArray: () => true })
R('BYROW', ([a, f], ev) => new Arr(ev.arr(a).rows.map(r => [ev.scalar(lam(f).call([new Arr([r])]))])), { dynamic: true, forceArray: () => true })
R('BYCOL', ([a, f], ev) => new Arr([transpose(ev.arr(a)).rows.map(c => ev.scalar(lam(f).call([new Arr(c.map(x => [x]))])))]), { dynamic: true, forceArray: () => true })
R('MAKEARRAY', ([h, w, f], ev) => new Arr(Array.from({ length: int(scal(ev, h)) }, (_, r) => Array.from({ length: int(scal(ev, w)) }, (_, c) => ev.scalar(lam(f).call([r + 1, c + 1]))))), { dynamic: true })

// ── 찾기/참조 ─────────────────────────────────────────
const vec = (a: Arr) => (a.w === 1 ? a.rows.map(r => r[0]) : a.h === 1 ? a.rows[0] : null)
const sameType = (a: Scalar, b: Scalar) => a !== null && !isErr(a) && typeof a === typeof b
function matchExact(v: Scalar, list: Scalar[], wild: boolean, reverse = false): number {
  const w = wild && typeof v === 'string' ? wildcard(v) : null
  if (v === null) v = 0
  const low = typeof v === 'string' ? v.toLowerCase() : v
  const hit = (x: Scalar) => (w ? typeof x === 'string' && w.test(x) : typeof x === 'string' ? x.toLowerCase() === low : sameType(x, v) && compare(x, v) === 0)
  if (reverse) { for (let i = list.length - 1; i >= 0; i--) if (hit(list[i])) return i } else for (let i = 0; i < list.length; i++) if (hit(list[i])) return i
  return -1
}
/** 근사 일치. 정렬되지 않은 자료에서도 Excel과 비슷한 결과가 나오도록 이진 탐색을 쓴다 */
function matchApprox(v: Scalar, list: Scalar[]): number {
  if (v === null) v = 0
  let lo = 0, hi = list.length - 1, best = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    let m = mid
    while (m <= hi && !sameType(list[m], v)) m++
    if (m > hi) { hi = mid - 1; continue }
    if (compare(list[m], v) <= 0) { best = m; lo = m + 1 } else hi = mid - 1
  }
  return best
}
const lookupArg = { scalarArg: (i: number) => i === 0 || i === 2, legacyFirst: true }
const vh = (vertical: boolean): FnDef['raw'] => ([v, t, idx, approx], ev) => {
  if (isErr(t)) return t
  const range = ev.arr(t)
  const keys = vertical ? range.rows.map(r => r[0]) : range.rows[0]
  const ap = bool(scal(ev, approx), true), limit = vertical ? range.w : range.h
  return ev.lift([v, idx], ([x, k]) => {
    const i = int(k)
    if (i < 1) return E.VALUE
    if (i > limit) return E.REF
    const at = ap ? matchApprox(x, keys) : matchExact(x, keys, true)
    return at < 0 ? E.NA : (vertical ? range.rows[at][i - 1] : range.rows[i - 1][at]) ?? 0
  })
}
R('VLOOKUP', vh(true), lookupArg); R('HLOOKUP', vh(false), lookupArg)
R('LOOKUP', ([v, a, b], ev) => {
  if (isErr(a)) return a
  const t = ev.arr(a), wide = t.w > t.h
  const keys = vec(t) ?? (wide ? t.rows[0] : t.rows.map(r => r[0]))
  const res = b !== undefined ? vec(ev.arr(b)) : vec(t) ?? (wide ? t.rows[t.h - 1] : t.rows.map(r => r[t.w - 1]))
  if (!res) return E.NA
  return ev.lift([v], ([x]) => { const i = matchApprox(x, keys); return i < 0 ? E.NA : res[i] ?? 0 })
}, { forceArray: i => i > 0, scalarArg: i => i === 0 })
R('MATCH', ([v, a, t], ev) => {
  if (isErr(a)) return a
  const keys = vec(ev.arr(a)), type = num(scal(ev, t), 1)
  if (!keys) return E.NA
  return ev.lift([v], ([x]) => {
    let i = -1
    if (type === 0) i = matchExact(x, keys, true)
    else if (type > 0) i = matchApprox(x, keys)
    else for (let k = 0; k < keys.length; k++) { if (!sameType(keys[k], x)) continue; if (compare(keys[k], x) < 0) break; i = k }
    return i < 0 ? E.NA : i + 1
  })
}, { scalarArg: i => i === 0 })
function xmatch(v: Scalar, keys: Scalar[], mode: number, search: number): number {
  if (v === null) { const i = keys.findIndex(k => k === null || k === ''); if (i >= 0) return i }
  const i = matchExact(v, keys, mode === 2, search < 0)
  if (i >= 0 || mode === 0 || mode === 2) return i
  let best = -1
  keys.forEach((k, j) => {
    if (!sameType(k, v)) return
    const d = compare(k, v)
    if (mode === -1 ? d < 0 : d > 0) if (best < 0 || (mode === -1 ? compare(k, keys[best]) > 0 : compare(k, keys[best]) < 0)) best = j
  })
  return best
}
R('XMATCH', ([v, a, m, s], ev) => {
  const keys = vec(ev.arr(a))
  if (!keys) return E.VALUE
  return ev.lift([v], ([x]) => { const i = xmatch(x, keys, num(scal(ev, m)), num(scal(ev, s), 1)); return i < 0 ? E.NA : i + 1 })
}, { scalarArg: i => i === 0 })
L('XLOOKUP', (n, ev) => {
  const [v, la, ra] = [ev.eval(n[0]), ev.eval(n[1]), ev.eval(n[2])]
  for (const x of [la, ra]) if (isErr(x)) return x
  const m = n[4] ? num(ev.scalar(ev.eval(n[4]))) : 0, s = n[5] ? num(ev.scalar(ev.eval(n[5])), 1) || 1 : 1
  const l = ev.arr(la), keys = vec(l), ret = ev.arr(ra), vertical = l.w === 1
  if (!keys || (vertical ? ret.h : ret.w) !== keys.length) return E.VALUE
  const none = (): Value => (n[3] && n[3].type !== 'missing' ? ev.eval(n[3]) : E.NA)
  const key = ev.arrayMode ? ev.operand(v) : ev.scalar(v)
  if (isMulti(key)) {
    const other = ev.scalar(none())
    return ev.lift([key], ([x]) => { const i = xmatch(x, keys, m, s); return i < 0 ? other : (vertical ? ret.rows[i][0] : ret.rows[0][i]) ?? 0 })
  }
  const k = one(key)
  if (isErr(k)) return k
  const i = xmatch(k, keys, m, s)
  if (i < 0) return none()
  if (ra instanceof Ref) return vertical ? new Ref(ra.sheet, ra.r1 + i, ra.c1, ra.r1 + i, ra.c2) : new Ref(ra.sheet, ra.r1, ra.c1 + i, ra.r2, ra.c1 + i)
  return vertical ? new Arr([ret.rows[i]]) : new Arr(ret.rows.map(r => [r[i]]))
}, { scalarArg: i => i === 0, legacyFirst: true })
R('INDEX', ([a, r, c, area], ev) => {
  if (isErr(a)) return a
  if (a instanceof Union) a = a.refs[num(scal(ev, area), 1) - 1] ?? E.REF
  const rv = ev.operand(r ?? null), cv = c === undefined ? undefined : ev.operand(c)
  const pick = (ri: number, ci: number | undefined): Value => {
    const h = a instanceof Ref ? a.r2 - a.r1 + 1 : ev.arr(a).h, w = a instanceof Ref ? a.c2 - a.c1 + 1 : ev.arr(a).w
    if (ci === undefined) { if (h === 1 && w > 1) { ci = ri; ri = 1 } else ci = w === 1 ? 1 : 0 }
    if (ri < 0 || ci < 0) return E.VALUE
    if (ri > h || ci > w) return E.REF
    if (a instanceof Ref) return new Ref(a.sheet, ri ? a.r1 + ri - 1 : a.r1, ci ? a.c1 + ci - 1 : a.c1, ri ? a.r1 + ri - 1 : a.r2, ci ? a.c1 + ci - 1 : a.c2)
    const m = ev.arr(a), rows = ri ? [m.rows[ri - 1]] : m.rows
    const out = ci ? rows.map(x => [x[ci! - 1]]) : rows
    return out.length === 1 && out[0].length === 1 ? out[0][0] : new Arr(out)
  }
  if (isMulti(rv) || (cv !== undefined && isMulti(cv)))
    return ev.lift(cv === undefined ? [rv] : [rv, cv], ([x, y]) => ev.scalar(pick(int(x), y === undefined ? undefined : int(y))))
  return pick(int(one(rv)), cv === undefined ? undefined : int(one(cv)))
}, { forceArray: i => i === 0, scalarArg: i => i > 0, legacyFirst: true })
R('OFFSET', ([a, r, c, h, w], ev) => {
  if (!(a instanceof Ref)) return isErr(a) ? a : E.VALUE
  const r1 = a.r1 + int(scal(ev, r)), c1 = a.c1 + int(scal(ev, c))
  const sz = (v: Value | undefined, d: number) => { const s = scal(ev, v); return s === undefined || s === null ? d : int(s) }
  const hh = sz(h, a.r2 - a.r1 + 1), ww = sz(w, a.c2 - a.c1 + 1)
  if (!hh || !ww) return E.REF
  const r2 = r1 + hh - Math.sign(hh), c2 = c1 + ww - Math.sign(ww)
  if (Math.min(r1, r2, c1, c2) < 0 || Math.max(r1, r2) >= MAX_ROW || Math.max(c1, c2) >= MAX_COL) return E.REF
  return new Ref(a.sheet, Math.min(r1, r2), Math.min(c1, c2), Math.max(r1, r2), Math.max(c1, c2))
})
R('INDIRECT', ([t, a1], ev) => {
  const s = text(scal(ev, t))
  if (!bool(scal(ev, a1), true)) { ev.unsupported.add('INDIRECT의 R1C1 형식'); return E.REF }
  const v = evalText(s, ev)
  return v instanceof Ref ? v : E.REF
})
S('ADDRESS', (r, c, abs, a1, sheet) => {
  const row = int(r), col = int(c), k = int(abs, 1)
  if (row < 1 || col < 1 || row > MAX_ROW || col > MAX_COL) return E.VALUE
  const pre = sheet === undefined || sheet === null ? '' : quoteSheet(text(sheet)) + '!'
  if (a1 !== undefined && a1 !== null && !bool(a1)) return `${pre}R${k === 1 || k === 2 ? row : `[${row}]`}C${k === 1 || k === 3 ? col : `[${col}]`}`
  return `${pre}${k === 1 || k === 3 ? '$' : ''}${colName(col - 1)}${k === 1 || k === 2 ? '$' : ''}${row}`
})
const rowcol = (isRow: boolean): FnDef['raw'] => ([a], ev) => {
  if (a === undefined) return (isRow ? ev.row : ev.col) + 1
  if (!(a instanceof Ref)) return isErr(a) ? a : E.VALUE
  const s = isRow ? a.r1 : a.c1, n = Math.min(100000, (isRow ? a.r2 : a.c2) - s + 1)
  if (n === 1 || !ev.arrayMode) return s + 1
  return new Arr(isRow ? Array.from({ length: n }, (_, i) => [s + i + 1]) : [Array.from({ length: n }, (_, i) => s + i + 1)])
}
R('ROW', rowcol(true)); R('COLUMN', rowcol(false))
R('ROWS', ([a], ev) => (a instanceof Ref ? a.r2 - a.r1 + 1 : isErr(a) ? a : ev.arr(a).h))
R('COLUMNS', ([a], ev) => (a instanceof Ref ? a.c2 - a.c1 + 1 : isErr(a) ? a : ev.arr(a).w))
R('AREAS', ([a]) => (a instanceof Union ? a.refs.length : a instanceof Ref ? 1 : E.VALUE))
const transpose = (a: Arr) => new Arr(Array.from({ length: a.w }, (_, c) => a.rows.map(r => r[c])))
const zero = (a: Arr) => new Arr(a.rows.map(r => r.map(v => v ?? 0)))
/** 배열을 돌려주는 함수 */
const D = (names: string, raw: FnDef['raw']) => R(names, (a, ev, n) => {
  const v = raw!(a, ev, n)
  return v instanceof Arr && (!v.h || !v.w) ? E.CALC : v
}, { dynamic: true, forceArray: () => true })
D('TRANSPOSE', ([a], ev) => zero(transpose(ev.arr(a))))
D('SEQUENCE', (a, ev) => {
  const [h, w, s, d] = [int(scal(ev, a[0]), 1), int(scal(ev, a[1]) ?? 1), num(scal(ev, a[2]) ?? 1), num(scal(ev, a[3]) ?? 1)]
  if (h < 0 || w < 0 || h * w > 2e6) return E.VALUE
  return new Arr(Array.from({ length: h }, (_, r) => Array.from({ length: w }, (_, c) => s + (r * w + c) * d)))
})
D('RANDARRAY', (a, ev) => {
  const [h, w, lo, hi, whole] = [int(scal(ev, a[0]) ?? 1), int(scal(ev, a[1]) ?? 1), num(scal(ev, a[2]) ?? 0), num(scal(ev, a[3]) ?? 1), bool(scal(ev, a[4]) ?? false)]
  return new Arr(Array.from({ length: h }, () => Array.from({ length: w }, () => (whole ? lo + Math.floor(Math.random() * (hi - lo + 1)) : lo + Math.random() * (hi - lo)))))
})
D('FILTER', ([a, cond, none], ev) => {
  const m = ev.arr(a), c = ev.arr(cond)
  const flag = (v: Scalar) => must(toBool(v))
  let out: Arr
  if (c.w === 1 && c.h === m.h) out = new Arr(m.rows.filter((_, i) => flag(c.rows[i][0])))
  else if (c.h === 1 && c.w === m.w) { const keep = c.rows[0].map(flag); out = keep.some(Boolean) ? new Arr(m.rows.map(r => r.filter((_, i) => keep[i]))) : new Arr([]) }
  else return E.VALUE
  return out.h ? zero(out) : none !== undefined ? none : E.CALC
})
const keyOf = (r: Scalar[]) => r.map(v => (isErr(v) ? v.code : typeof v === 'string' ? 's' + v.toLowerCase() : `${typeof v}${v}`)).join('\u0001')
D('UNIQUE', ([a, by, once], ev) => {
  const col = bool(scal(ev, by) ?? false), m = col ? transpose(ev.arr(a)) : ev.arr(a), n = new Map<string, number>()
  for (const r of m.rows) n.set(keyOf(r), (n.get(keyOf(r)) ?? 0) + 1)
  const seen = new Set<string>(), only = bool(scal(ev, once) ?? false)
  const out = zero(new Arr(m.rows.filter(r => { const k = keyOf(r); if (seen.has(k) || (only && n.get(k)! > 1)) return false; seen.add(k); return true })))
  return col && out.h ? transpose(out) : out
})
/** 정렬 비교: 빈 셀은 항상 뒤로 */
const sortCmp = (a: Scalar, b: Scalar, d: number) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : isErr(a) || isErr(b) ? Number(isErr(a)) - Number(isErr(b)) : compare(a, b) * d)
D('SORT', ([a, idx, ord, by], ev) => {
  const col = bool(scal(ev, by) ?? false), m = col ? transpose(ev.arr(a)) : ev.arr(a)
  const ks = [...cells(idx ?? 1, ev)].map(v => int(v ?? 1) - 1), ds = [...cells(ord ?? 1, ev)].map(v => num(v ?? 1))
  if (ks.some(k => k < 0 || k >= m.w)) return E.VALUE
  const out = zero(new Arr([...m.rows].sort((x, y) => { for (let i = 0; i < ks.length; i++) { const d = sortCmp(x[ks[i]], y[ks[i]], ds[i] ?? ds[0]); if (d) return d } return 0 })))
  return col ? transpose(out) : out
})
D('SORTBY', ([a, ...by], ev) => {
  const m = ev.arr(a), keys: { v: Scalar[]; d: number }[] = []
  for (let i = 0; i < by.length; i += 2) { const v = vec(ev.arr(by[i])); if (!v || v.length !== m.h) return E.VALUE; keys.push({ v, d: num(scal(ev, by[i + 1]) ?? 1) }) }
  const ix = m.rows.map((_, i) => i).sort((x, y) => { for (const k of keys) { const d = sortCmp(k.v[x], k.v[y], k.d); if (d) return d } return 0 })
  return zero(new Arr(ix.map(i => m.rows[i])))
})
const cut = (rows: Scalar[][], n: number | null, take: boolean) =>
  n === null ? rows : take ? (n >= 0 ? rows.slice(0, n) : rows.slice(n)) : n >= 0 ? rows.slice(n) : rows.slice(0, n)
const takeDrop = (take: boolean): FnDef['raw'] => ([a, r, c], ev) => {
  const nn = (v: Value | undefined) => { const s = scal(ev, v); return s === undefined || s === null ? null : Math.trunc(num(s)) }
  const m = new Arr(cut(ev.arr(a).rows, nn(r), take))
  return m.h ? zero(transpose(new Arr(cut(transpose(m).rows, nn(c), take)))) : m
}
D('TAKE', takeDrop(true)); D('DROP', takeDrop(false))
const choose = (cols: boolean): FnDef['raw'] => ([a, ...ix], ev) => {
  const m = cols ? transpose(ev.arr(a)) : ev.arr(a), out: Scalar[][] = []
  for (const x of ix) for (const v of cells(x, ev)) { let i = int(v); if (i < 0) i = m.h + i + 1; if (i < 1 || i > m.h) return E.VALUE; out.push(m.rows[i - 1]) }
  return zero(cols ? transpose(new Arr(out)) : new Arr(out))
}
D('CHOOSECOLS', choose(true)); D('CHOOSEROWS', choose(false))
const vstack = (ms: Arr[]) => { const w = Math.max(...ms.map(m => m.w)); return new Arr(ms.flatMap(m => m.rows.map(r => Array.from({ length: w }, (_, i) => (i < r.length ? r[i] ?? 0 : E.NA))))) }
D('VSTACK', (a, ev) => vstack(a.map(x => ev.arr(x)))); D('HSTACK', (a, ev) => transpose(vstack(a.map(x => transpose(ev.arr(x))))))
const flatten = (a: Value[], ev: Evaluator) => {
  const ig = int(scal(ev, a[1]) ?? 0), m = bool(scal(ev, a[2]) ?? false) ? transpose(ev.arr(a[0])) : ev.arr(a[0])
  return m.rows.flat().filter(v => !((ig & 1 && v === null) || (ig & 2 && isErr(v)))).map(v => v ?? 0)
}
D('TOCOL', (a, ev) => new Arr(flatten(a, ev).map(v => [v]))); D('TOROW', (a, ev) => { const f = flatten(a, ev); return f.length ? new Arr([f]) : E.CALC })
S('HYPERLINK', (u, n) => n ?? u)
R('ANCHORARRAY', ([a], ev) => ev.anchor(a)); R('SINGLE', ([a], ev) => (a instanceof Ref ? ev.intersect(a) : ev.scalar(a)))
R('FORMULATEXT', ([a], ev) => (a instanceof Ref ? ev.ds.formulaAt(a.sheet, a.r1, a.c1) ?? E.NA : E.VALUE))

// ── 텍스트 ────────────────────────────────────────────
const cnt = (v: Scalar | undefined, d: number) => { const n = v === undefined ? d : int(v); if (n < 0) throw E.VALUE; return n }
S('LEFT', (t, n) => text(t).slice(0, cnt(n, 1)))
S('RIGHT', (t, n) => { const s = text(t), k = cnt(n, 1); return k ? s.slice(-k) : '' })
S('MID', (t, s, n) => { const a = int(s); if (a < 1) return E.VALUE; return text(t).slice(a - 1, a - 1 + cnt(n, 0)) })
S('LEN', t => text(t).length)
S('FIND', (f, t, s) => { const a = int(s, 1), h = text(t); if (a < 1 || a > h.length + 1) return E.VALUE; const i = h.indexOf(text(f), a - 1); return i < 0 ? E.VALUE : i + 1 })
S('SEARCH', (f, t, s) => {
  const a = int(s, 1), h = text(t).toLowerCase(), p = text(f).toLowerCase()
  if (a < 1 || a > h.length + 1) return E.VALUE
  const w = wildcard(p)
  if (!w) { const i = h.indexOf(p, a - 1); return i < 0 ? E.VALUE : i + 1 }
  const m = new RegExp(w.source.slice(1, -1).replace(/\[\\s\\S\]\*/g, '[\\s\\S]*?')).exec(h.slice(a - 1))
  return m ? m.index + a : E.VALUE
})
S('SUBSTITUTE', (t, f, r, k) => {
  const s = text(t), o = text(f), n = text(r)
  if (!o) return s
  if (k === undefined) return s.split(o).join(n)
  const c = int(k)
  if (c < 1) return E.VALUE
  let i = -1, from = 0
  for (let j = 0; j < c; j++) { i = s.indexOf(o, from); if (i < 0) return s; from = i + o.length }
  return s.slice(0, i) + n + s.slice(i + o.length)
})
S('REPLACE', (t, a, n, r) => { const s = text(t), i = int(a); if (i < 1) return E.VALUE; return s.slice(0, i - 1) + text(r) + s.slice(i - 1 + cnt(n, 0)) })
S('TRIM', t => text(t).replace(/ +/g, ' ').replace(/^ | $/g, ''))
S('CLEAN', t => text(t).replace(/[\x00-\x1f]/g, ''))
S('UPPER', t => text(t).toUpperCase()); S('LOWER', t => text(t).toLowerCase())
S('PROPER', t => text(t).toLowerCase().replace(/\p{L}+/gu, w => w[0].toUpperCase() + w.slice(1)))
R('CONCAT', (a, ev) => { let s = ''; for (const x of a) for (const v of cells(x, ev)) s += text(v); return s })
S('CONCATENATE', (...a) => a.map(x => text(x)).join(''))
R('TEXTJOIN', ([d, skip, ...a], ev) => {
  const ds = [...cells(d, ev)].map(v => text(v)), sk = bool(scal(ev, skip) ?? true), parts: string[] = []
  for (const x of a) for (const v of cells(x, ev)) { const s = text(v); if (!sk || s !== '') parts.push(s) }
  return parts.reduce((s, p, i) => (i ? s + ds[(i - 1) % ds.length] + p : p), '')
})
const around = (before: boolean) => (t: Scalar, d: Scalar, k: Scalar, m: Scalar, e: Scalar, none: Scalar): Scalar => {
  const s = text(t), ci = int(m ?? 0) === 1, h = ci ? s.toLowerCase() : s, q = ci ? text(d).toLowerCase() : text(d), n = Math.trunc(num(k ?? 1))
  if (n === 0) return E.VALUE
  if (!q) return before === n > 0 ? '' : s
  const at: number[] = []
  for (let i = h.indexOf(q); i >= 0; i = h.indexOf(q, i + q.length)) at.push(i)
  const i = n > 0 ? at[n - 1] : at[at.length + n]
  if (i === undefined) return int(e ?? 0) === 1 && Math.abs(n) === at.length + 1 ? (before === n > 0 ? s : '') : none ?? E.NA
  return before ? s.slice(0, i) : s.slice(i + q.length)
}
S('TEXTBEFORE', around(true)); S('TEXTAFTER', around(false))
D('TEXTSPLIT', ([t, cd, rd, ig, , pad], ev) => {
  const esc = (v: Value | undefined) => (v === undefined || v === null ? null : new RegExp([...cells(v, ev)].map(x => text(x).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')))
  const s = text(scal(ev, t)), c = esc(cd), r = esc(rd), skip = bool(scal(ev, ig) ?? false)
  const split = (x: string, re: RegExp | null) => (re ? x.split(re).filter(p => !skip || p) : [x])
  const rows = split(s, r).map(x => split(x, c)), w = Math.max(...rows.map(x => x.length))
  return new Arr(rows.map(x => Array.from({ length: w }, (_, i) => x[i] ?? scal(ev, pad) ?? E.NA)))
})
const DAYS_KO = '일월화수목금토'
export function formatValue(v: number | string | boolean, fmt: string): string {
  if (/a{3,4}/i.test(fmt) && typeof v === 'number') {
    const d = DAYS_KO[(Math.floor(v) + 6) % 7]
    fmt = fmt.replace(/"[^"]*"|\[[^\]]*\]|am\/pm|a{3,4}/gi, m => (/^a{4}$/i.test(m) ? `"${d}요일"` : /^a{3}$/i.test(m) ? `"${d}"` : m))
  }
  return SSF.format(fmt.replace(/\[\$-[0-9A-Fa-f]+\]/g, ''), v)
}
S('TEXT', (v, f) => {
  const fmt = text(f)
  if (v === null) v = 0
  if (typeof v === 'string') v = parseNumberText(v) ?? parseDateText(v) ?? v
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (!fmt) return ''
  try { return formatValue(v as number, fmt) } catch { return E.VALUE }
})
S('VALUE', v => (typeof v === 'boolean' ? E.VALUE : num(v)))
S('NUMBERVALUE', (t, d, g) => { const s = text(t).replace(/\s/g, ''); if (!s) return 0; return parseNumberText(s.split(text(g, ',')[0] ?? ',').join('').replace(text(d, '.')[0], '.')) ?? E.VALUE })
S('REPT', (t, n) => { const s = text(t), k = cnt(n, 0); return s.length * k > 32767 ? E.VALUE : s.repeat(k) })
S('EXACT', (a, b) => text(a) === text(b))
R('CHAR', ([a], ev) => ev.lift([a], ([v]) => { const n = int(v); if (n < 1 || n > 255) return E.VALUE; if (n > 127) ev.unsupported.add('CHAR(128 이상)'); return String.fromCharCode(n) }), { scalarArg: () => true })
R('CODE', ([a], ev) => ev.lift([a], ([v]) => { const s = text(v); if (!s) return E.VALUE; const n = s.charCodeAt(0); if (n > 127) ev.unsupported.add('CODE(한글 등)'); return n }), { scalarArg: () => true })
S('UNICHAR', n => { const k = int(n); return k < 1 || k > 0x10ffff ? E.VALUE : String.fromCodePoint(k) })
S('UNICODE', t => text(t).codePointAt(0) ?? E.VALUE)
R('T', ([a], ev) => { const v = ev.scalar(a); return isErr(v) || typeof v === 'string' ? v : '' })

// ── 날짜 ──────────────────────────────────────────────
const nowSerial = () => { const d = new Date(); return toSerial(d.getFullYear(), d.getMonth() + 1, d.getDate()) + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400 }
S('NOW', nowSerial); S('TODAY', () => Math.floor(nowSerial()))
const day = (v: Scalar | undefined) => { const n = num(v); if (n < 0 || n > 2958465.99999) throw E.NUM; return n }
N('DATE', (y, m, d) => { y = Math.trunc(y); if (y < 0 || y > 9999) return E.NUM; const n = toSerial(y < 1900 ? y + 1900 : y, Math.trunc(m), Math.trunc(d)); return n < 0 ? E.NUM : n })
N('TIME', (h, m, s) => { const t = Math.trunc(h) * 3600 + Math.trunc(m) * 60 + Math.trunc(s); return t < 0 ? E.NUM : (t / 86400) % 1 })
S('YEAR', v => fromSerial(day(v)).y); S('MONTH', v => fromSerial(day(v)).m); S('DAY', v => fromSerial(day(v)).d)
const secs = (v: Scalar) => Math.round((day(v) % 1) * 86400) % 86400
S('HOUR', v => Math.floor(secs(v) / 3600)); S('MINUTE', v => Math.floor((secs(v) % 3600) / 60)); S('SECOND', v => secs(v) % 60)
/** 0=일요일 */
const dow = (n: number) => (Math.floor(n) + 6) % 7
S('WEEKDAY', (v, t) => {
  const d = dow(day(v)), k = int(t, 1)
  if (k === 1 || k === 17) return d + 1
  if (k === 2 || k === 11) return ((d + 6) % 7) + 1
  if (k === 3) return (d + 6) % 7
  return k >= 12 && k <= 16 ? ((d - (k - 10) + 7) % 7) + 1 : E.NUM
})
const isoWeek = (n: number) => { const th = Math.floor(n) - ((dow(n) + 6) % 7) + 3; return Math.floor((th - toSerial(fromSerial(th).y, 1, 1)) / 7) + 1 }
S('ISOWEEKNUM', v => isoWeek(day(v)))
S('WEEKNUM', (v, t) => {
  const n = Math.floor(day(v)), k = int(t, 1)
  if (k === 21) return isoWeek(n)
  const start = k === 1 || k === 17 ? 0 : k === 2 || k === 11 ? 1 : k >= 12 && k <= 16 ? k - 10 : -1
  if (start < 0) return E.NUM
  const jan1 = toSerial(fromSerial(n).y, 1, 1)
  return Math.floor((n - jan1 + ((dow(jan1) - start + 7) % 7)) / 7) + 1
})
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const addMonths = (n: number, k: number, end: boolean) => {
  const { y, m, d } = fromSerial(n), t = y * 12 + m - 1 + Math.trunc(k), yy = Math.floor(t / 12), mm = (t % 12) + 1
  if (yy < 1900 || yy > 9999) throw E.NUM
  return toSerial(yy, mm, end ? lastDay(yy, mm) : Math.min(d, lastDay(yy, mm)))
}
S('EDATE', (v, k) => addMonths(day(v), num(k), false)); S('EOMONTH', (v, k) => addMonths(day(v), num(k), true))
S('DAYS', (e, s) => Math.floor(day(e)) - Math.floor(day(s)))
S('DATEVALUE', t => { const n = typeof t === 'string' ? parseDateText(t.trim()) : null; return n === null ? E.VALUE : Math.floor(n) })
S('DATEDIF', (s, e, u) => {
  const a = Math.floor(day(s)), b = Math.floor(day(e)), p = fromSerial(a), q = fromSerial(b)
  if (a > b) return E.NUM
  const months = (q.y - p.y) * 12 + q.m - p.m - (q.d < p.d ? 1 : 0)
  switch (text(u).toUpperCase()) {
    case 'D': return b - a
    case 'M': return months
    case 'Y': return Math.floor(months / 12)
    case 'YM': return months % 12
    case 'MD': { if (q.d >= p.d) return q.d - p.d; const pm = q.m === 1 ? 12 : q.m - 1; return q.d + lastDay(q.m === 1 ? q.y - 1 : q.y, pm) - p.d }
    case 'YD': { const y = q.m < p.m || (q.m === p.m && q.d < p.d) ? q.y - 1 : q.y; return b - toSerial(y, p.m, p.d) }
    default: return E.NUM
  }
})
const holidays = (v: Value | undefined, ev: Evaluator) => { const s = new Set<number>(); if (v !== undefined) for (const x of cells(v, ev)) if (x !== null) s.add(Math.floor(num(x))); return s }
const workday = (n: number, h: Set<number>) => { const d = dow(n); return d !== 0 && d !== 6 && !h.has(n) }
const wdArg = { scalarArg: (i: number) => i < 2 }
R('NETWORKDAYS', ([s, e, h], ev) => { const hs = holidays(h, ev); return ev.lift([s, e], ([x, y]) => { let a = Math.floor(day(x)), b = Math.floor(day(y)); const sg = a > b ? -1 : 1; if (a > b) [a, b] = [b, a]; let n = 0; for (let i = a; i <= b; i++) if (workday(i, hs)) n++; return n * sg }) }, wdArg)
R('WORKDAY', ([s, k, h], ev) => { const hs = holidays(h, ev); return ev.lift([s, k], ([x, y]) => { let d = Math.floor(day(x)), n = Math.trunc(num(y)); const st = Math.sign(n); while (n) { d += st; if (d < 0) return E.NUM; if (workday(d, hs)) n -= st } return d }) }, wdArg)

// ── 정보 ──────────────────────────────────────────────
S('ISBLANK', v => v === null, true); S('ISNUMBER', v => typeof v === 'number', true); S('ISTEXT', v => typeof v === 'string', true)
S('ISNONTEXT', v => typeof v !== 'string', true); S('ISLOGICAL', v => typeof v === 'boolean', true)
S('ISERROR', v => isErr(v), true); S('ISERR', v => isErr(v) && v.code !== '#N/A', true); S('ISNA', v => isErr(v) && v.code === '#N/A', true)
S('ISEVEN', v => Math.trunc(num(v)) % 2 === 0); S('ISODD', v => Math.trunc(num(v)) % 2 !== 0)
R('ISREF', ([a]) => a instanceof Ref || a instanceof Union); S('NA', () => E.NA)
R('ISFORMULA', ([a], ev) => (a instanceof Ref ? ev.ds.formulaAt(a.sheet, a.r1, a.c1) !== undefined : E.VALUE))
S('N', v => (typeof v === 'string' ? 0 : num(v)))
S('ERROR.TYPE', v => (isErr(v) ? { '#NULL!': 1, '#DIV/0!': 2, '#VALUE!': 3, '#REF!': 4, '#NAME?': 5, '#NUM!': 6, '#N/A': 7 }[v.code] ?? E.NA : E.NA), true)
R('TYPE', ([a], ev) => { const v = ev.deref(a); return v instanceof Arr ? 64 : isErr(v) ? 16 : typeof v === 'boolean' ? 4 : typeof v === 'string' ? 2 : 1 })

// ── 재무 ──────────────────────────────────────────────
const fvOf = (r: number, n: number, p: number, pv = 0, t = 0) => (r === 0 ? -(pv + p * n) : -(pv * (1 + r) ** n + (p * (1 + r * (t ? 1 : 0)) * ((1 + r) ** n - 1)) / r))
const pmtOf = (r: number, n: number, pv: number, fv = 0, t = 0) => (r === 0 ? -(pv + fv) / n : (-(pv * (1 + r) ** n + fv) * r) / ((1 + r * (t ? 1 : 0)) * ((1 + r) ** n - 1)))
const ipmtOf = (r: number, k: number, n: number, pv: number, fv = 0, t = 0): number => {
  if (t && k === 1) return 0
  const p = pmtOf(r, n, pv, fv, t), i = fvOf(r, k - 1, p, pv, t) * r
  return t ? (fvOf(r, k - 2, p, pv, t) - p) * r : i
}
N('PMT', (r, n, pv, fv, t) => (n === 0 ? E.NUM : pmtOf(r, n, pv, fv, t)))
N('FV', fvOf)
N('PV', (r, n, p, fv = 0, t = 0) => (r === 0 ? -(fv + p * n) : -(fv + (p * (1 + r * (t ? 1 : 0)) * ((1 + r) ** n - 1)) / r) / (1 + r) ** n))
N('IPMT', (r, k, n, pv, fv, t) => (k < 1 || k > n ? E.NUM : ipmtOf(r, k, n, pv, fv, t)))
N('PPMT', (r, k, n, pv, fv, t) => (k < 1 || k > n ? E.NUM : pmtOf(r, n, pv, fv, t) - ipmtOf(r, k, n, pv, fv, t)))
N('NPER', (r, p, pv, fv = 0, t = 0) => { if (r === 0) return p === 0 ? E.NUM : -(pv + fv) / p; const q = p * (1 + r * (t ? 1 : 0)); return Math.log((q - fv * r) / (pv * r + q)) / Math.log(1 + r) })
function solve(f: (r: number) => number, guess: number): Scalar {
  let r = guess
  for (let i = 0; i < 100; i++) {
    const y = f(r), h = 1e-7, d = (f(r + h) - f(r - h)) / (2 * h)
    if (!Number.isFinite(y) || !d) break
    const nx = r - y / d
    if (Math.abs(nx - r) < 1e-12) return nx
    r = nx <= -1 ? (r - 1) / 2 : nx
  }
  let lo = -0.99, flo = f(lo) // 뉴턴법이 실패하면 부호가 바뀌는 구간을 찾아 이분법으로 푼다
  for (let x = -0.98; x < 10; x += 0.02) {
    const fx = f(x)
    if (flo * fx <= 0) { let hi = x; for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; if (f(m) * flo > 0) lo = m; else hi = m } return (lo + hi) / 2 }
    lo = x; flo = fx
  }
  return E.NUM
}
S('RATE', (n, p, pv, fv, t, g) => { const [a, b, c, d, e] = [num(n), num(p), num(pv), num(fv), num(t)]; return solve(r => fvOf(r, a, b, c, e) - d, num(g, 0.1)) })
const npv = (r: number, v: number[]) => v.reduce((s, x, i) => s + x / (1 + r) ** (i + 1), 0)
R('NPV', ([r, ...v], ev) => { const k = num(scal(ev, r)); return k === -1 ? E.DIV : fin(npv(k, nums(v, ev))) })
R('IRR', ([v, g], ev) => { const a = nums([v], ev); return a.some(x => x > 0) && a.some(x => x < 0) ? solve(r => npv(r, a), num(scal(ev, g), 0.1)) : E.NUM })
N('SLN', (c, s, l) => (l === 0 ? E.DIV : (c - s) / l))

