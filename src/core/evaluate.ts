import type { Node, RefNode } from './parser'
import { children, parse, refRect } from './parser'
import { MAX_COL, MAX_ROW, quoteSheet, rectName, type Rect } from './refs'
import { Arr, E, Lambda, Ref, Union, XlError, compare, isErr, toNum, toText, type Scalar, type Value } from './values'
import { FUNCTIONS } from './functions'

export interface DataSource {
  value(sheet: string, row: number, col: number): Scalar
  /** 계산하지 못해 값을 믿을 수 없는 셀인지 */
  stale(sheet: string, row: number, col: number): boolean
  /** 통합 문서 전체에서 사용한 최대 행·열 */
  bounds(): { rows: number; cols: number }
  sheetName(name: string): string | null
  definedName(name: string, sheet: string): Node | XlError | null
  struct(table: string, spec: string, sheet: string, row: number, col: number): Ref | XlError
  formulaAt(sheet: string, row: number, col: number): string | undefined
  spillRect(sheet: string, row: number, col: number): Rect | null
  rowHidden(sheet: string, row: number): boolean
}

export class Evaluator {
  /** 계산할 수 없었던 이유(지원하지 않는 함수 등) */
  unsupported = new Set<string>()
  sawStale = false
  trace?: Map<Node, Value>
  /** 입력값이 바뀌지 않는 일괄 검사에서만 넣는다 */
  arrCache?: Map<string, Arr>
  private scopes: Map<string, Value>[] = []
  private depth = 0

  constructor(public ds: DataSource, public sheet: string, public row: number, public col: number, public arrayMode: boolean) {}

  /** 셀 하나에 들어갈 결과를 계산한다. 배열 결과는 Arr로 돌려준다. */
  run(ast: Node): { value: Scalar | Arr; known: boolean } {
    let v: Scalar | Arr
    try {
      const raw = this.eval(ast)
      const top = raw instanceof Union ? E.VALUE : raw instanceof Lambda ? E.CALC : raw
      v = top instanceof Ref && !this.arrayMode ? this.intersect(top) : this.deref(top)
      if (v instanceof Arr && v.h === 1 && v.w === 1) v = v.rows[0][0]
      if (v === null) v = 0
    } catch (e) {
      if (e instanceof XlError) v = e
      else if (e instanceof RangeError) { this.unsupported.add('수식이 너무 깊게 중첩됨'); v = E.CALC }
      else throw e
    }
    return { value: v, known: this.unsupported.size === 0 && !this.sawStale }
  }

  eval(n: Node): Value {
    let v: Value
    try { v = this.eval0(n) } catch (e) { if (e instanceof XlError) v = e; else throw e }
    this.trace?.set(n, v)
    return v
  }

  private eval0(n: Node): Value {
    switch (n.type) {
      case 'number': case 'string': case 'bool': return n.value
      case 'error': return new XlError(n.value)
      case 'missing': if (n.end > n.start) this.unsupported.add('아직 채우지 않은 칸이 있음'); return null
      case 'paren': return this.eval(n.arg)
      case 'array': return new Arr(n.rows.map(r => r.map(c => this.scalar(this.eval(c)))))
      case 'ref': return this.ref(n)
      case 'struct': return this.ds.struct(n.table, n.spec, this.sheet, this.row, this.col)
      case 'name': return this.name(n)
      case 'func': return this.func(n.name, n.args)
      case 'call': {
        const f = this.eval(n.callee), args = n.args.map(a => this.eval(a))
        return f instanceof Lambda ? f.call(args) : isErr(f) ? f : E.REF
      }
      case 'unary': {
        const a = this.eval(n.arg)
        if (n.op === '@') return a instanceof Ref ? this.intersect(a) : a instanceof Arr ? a.rows[0][0] : a
        if (n.op === '+') return a
        return this.lift([a], ([x]) => { const v = toNum(x); return isErr(v) ? v : -v })
      }
      case 'postfix': {
        const a = this.eval(n.arg)
        if (n.op === '%') return this.lift([a], ([x]) => { const v = toNum(x); return isErr(v) ? v : v / 100 })
        return this.anchor(a)
      }
      case 'binary': return this.binary(n.op, this.eval(n.left), this.eval(n.right))
    }
  }

  anchor(a: Value): Value {
    if (!(a instanceof Ref)) return isErr(a) ? a : E.REF
    const r = this.ds.spillRect(a.sheet, a.r1, a.c1)
    return r ? new Ref(a.sheet, r.r1, r.c1, r.r2, r.c2) : E.REF
  }

  private ref(n: RefNode): Value {
    if (n.book !== undefined) { this.unsupported.add('외부 통합 문서 참조'); return E.REF }
    if (n.sheetEnd) { this.unsupported.add('여러 시트를 묶은 3차원 참조'); return E.REF }
    const sheet = n.sheet === undefined ? this.sheet : this.ds.sheetName(n.sheet)
    if (sheet === null) return E.REF
    const r = refRect(n)
    return new Ref(sheet, r.r1, r.c1, r.r2, r.c2)
  }

  private name(n: Extract<Node, { type: 'name' }>): Value {
    const key = n.name.toLowerCase()
    for (let i = this.scopes.length - 1; i >= 0; i--) if (this.scopes[i].has(key)) return this.scopes[i].get(key)!
    if (n.book !== undefined) { this.unsupported.add('외부 통합 문서 참조'); return E.REF }
    const d = this.ds.definedName(n.name, n.sheet ?? this.sheet)
    if (d === null) return E.NAME
    if (isErr(d)) return d
    if (++this.depth > 40) { this.depth--; return E.NAME }
    const t = this.trace; this.trace = undefined
    try { return this.eval(d) } finally { this.depth--; this.trace = t }
  }

  withScope<T>(vars: Map<string, Value>, fn: () => T): T {
    this.scopes.push(vars)
    try { return fn() } finally { this.scopes.pop() }
  }
  makeLambda(params: string[], body: Node): Lambda {
    const captured = [...this.scopes]
    return new Lambda(params, args => {
      if (args.length > params.length) return E.VALUE
      if (++this.depth > 200) { this.depth--; return E.NUM }
      const saved = this.scopes
      this.scopes = [...captured, new Map(params.map((p, i) => [p.toLowerCase(), args[i] ?? null]))]
      try { return this.eval(body) } finally { this.scopes = saved; this.depth-- }
    })
  }

  private func(name: string, args: Node[]): Value {
    const def = FUNCTIONS.get(name)
    if (!def) {
      const key = name.toLowerCase()
      for (let i = this.scopes.length - 1; i >= 0; i--) {
        const f = this.scopes[i].get(key)
        if (f instanceof Lambda) return f.call(args.map(a => this.eval(a)))
      }
      const d = name.includes('!') ? null : this.ds.definedName(name, this.sheet)
      const vals = args.map(a => this.eval(a)) // 지원하지 않는 함수라도 인수 값은 보여준다
      if (d && !isErr(d)) { const f = this.eval(d); if (f instanceof Lambda) return f.call(vals) }
      this.unsupported.add(name)
      return E.NAME
    }
    if (def.lazy) return def.lazy(args, this)
    const saved = this.arrayMode
    const vals = args.map((a, i) => {
      if (def.forceArray?.(i)) this.arrayMode = true
      try {
        const v = this.eval(a)
        return v instanceof Arr && def.legacyFirst && !this.arrayMode && def.scalarArg?.(i) ? this.scalar(v) : v
      } finally { this.arrayMode = saved }
    })
    if (def.scalar) return this.lift(vals, def.scalar, def.keepErrors)
    return def.raw!(vals, this, args)
  }

  /** 참조 → 값. 여러 셀이면 배열 */
  deref(v: Value): Scalar | Arr {
    if (v instanceof Ref) {
      if (v.single) return this.cell(v.sheet, v.r1, v.c1)
      const key = this.arrCache && `${v.sheet}!${v.r1},${v.c1},${v.r2},${v.c2}`
      const hit = key && this.arrCache!.get(key)
      if (hit) return hit
      const { r2, c2 } = this.clip(v)
      const rows: Scalar[][] = []
      for (let r = v.r1; r <= r2; r++) {
        const row: Scalar[] = []
        for (let c = v.c1; c <= c2; c++) row.push(this.cell(v.sheet, r, c))
        rows.push(row)
      }
      const a = new Arr(rows)
      if (key) this.arrCache!.set(key, a)
      return a
    }
    if (v instanceof Union || v instanceof Lambda) return E.VALUE
    return v
  }
  /** 전체 열/행 참조는 실제로 쓰는 범위까지만 읽는다 */
  clip(v: Ref): { r2: number; c2: number } {
    const b = this.ds.bounds()
    return {
      r2: v.r2 === MAX_ROW - 1 || v.r2 - v.r1 > 200000 ? Math.min(v.r2, Math.max(v.r1, b.rows - 1)) : v.r2,
      c2: v.c2 === MAX_COL - 1 ? Math.min(v.c2, Math.max(v.c1, b.cols - 1)) : v.c2,
    }
  }
  cell(sheet: string, r: number, c: number): Scalar {
    if (this.ds.stale(sheet, r, c)) this.sawStale = true
    return this.ds.value(sheet, r, c)
  }
  arr(v: Value): Arr {
    const d = this.deref(v)
    return d instanceof Arr ? d : new Arr([[d]])
  }
  /** 암시적 교차: 여러 셀 참조에서 수식과 같은 행이나 열의 값 하나를 고른다 */
  intersect(v: Ref): Scalar {
    if (v.single) return this.cell(v.sheet, v.r1, v.c1)
    if (v.c1 === v.c2 && this.row >= v.r1 && this.row <= v.r2) return this.cell(v.sheet, this.row, v.c1)
    if (v.r1 === v.r2 && this.col >= v.c1 && this.col <= v.c2) return this.cell(v.sheet, v.r1, this.col)
    return E.VALUE
  }
  scalar(v: Value): Scalar {
    if (v instanceof Ref) return this.intersect(v)
    if (v instanceof Arr) return v.rows[0]?.[0] ?? E.CALC
    if (v instanceof Union || v instanceof Lambda) return E.VALUE
    return v
  }
  /** 스칼라 함수용 인수: 배열 모드면 배열을 유지하고 아니면 암시적 교차 */
  operand(v: Value): Scalar | Arr {
    return v instanceof Ref && !v.single && !this.arrayMode ? this.intersect(v) : this.deref(v)
  }
  /** 스칼라 함수를 배열 인수에 맞춰 요소별로 적용한다 */
  lift(args: Value[], fn: (a: Scalar[]) => Scalar, keepErrors = false): Scalar | Arr {
    const ops = args.map(a => this.operand(a))
    const one = (xs: Scalar[]): Scalar => {
      if (!keepErrors) for (const x of xs) if (isErr(x)) return x
      try { return fn(xs) } catch (e) { if (e instanceof XlError) return e; throw e }
    }
    if (!ops.some(o => o instanceof Arr)) return one(ops as Scalar[])
    let h = 1, w = 1
    for (const o of ops) if (o instanceof Arr) { h = Math.max(h, o.h); w = Math.max(w, o.w) }
    const rows: Scalar[][] = []
    for (let r = 0; r < h; r++) {
      const row: Scalar[] = []
      for (let c = 0; c < w; c++) {
        let miss = false
        const xs = ops.map(o => {
          if (!(o instanceof Arr)) return o
          const rr = o.h === 1 ? 0 : r, cc = o.w === 1 ? 0 : c
          if (rr >= o.h || cc >= o.w) { miss = true; return null }
          return o.rows[rr][cc]
        })
        row.push(miss ? E.NA : one(xs))
      }
      rows.push(row)
    }
    return new Arr(rows)
  }

  private binary(op: string, a: Value, b: Value): Value {
    if (op === ':' || op === ' ' || op === ',') {
      if (isErr(a)) return a
      if (isErr(b)) return b
      const refs = (v: Value) => (v instanceof Ref ? [v] : v instanceof Union ? v.refs : null)
      const x = refs(a), y = refs(b)
      if (!x || !y) return E.VALUE
      if (op === ',') return new Union([...x, ...y])
      const p = x[0], q = y[0]
      if (p.sheet !== q.sheet) return E.VALUE
      if (op === ':') return new Ref(p.sheet, Math.min(p.r1, q.r1), Math.min(p.c1, q.c1), Math.max(p.r2, q.r2), Math.max(p.c2, q.c2))
      const r1 = Math.max(p.r1, q.r1), c1 = Math.max(p.c1, q.c1), r2 = Math.min(p.r2, q.r2), c2 = Math.min(p.c2, q.c2)
      return r1 <= r2 && c1 <= c2 ? new Ref(p.sheet, r1, c1, r2, c2) : E.NULL
    }
    return this.lift([a, b], ([x, y]) => binaryOp(op, x, y))
  }
}

export function binaryOp(op: string, x: Scalar, y: Scalar): Scalar {
  if (op === '&') { const s = toText(x), t = toText(y); return isErr(s) ? s : isErr(t) ? t : s + t }
  switch (op) {
    case '=': return compare(x, y) === 0
    case '<>': return compare(x, y) !== 0
    case '<': return compare(x, y) < 0
    case '>': return compare(x, y) > 0
    case '<=': return compare(x, y) <= 0
    case '>=': return compare(x, y) >= 0
  }
  const a = toNum(x), b = toNum(y)
  if (isErr(a)) return a
  if (isErr(b)) return b
  let r: number
  switch (op) {
    case '+': r = a + b; break
    case '-': r = a - b; break
    case '*': r = a * b; break
    case '/': if (b === 0) return E.DIV; r = a / b; break
    case '^': if (a === 0 && b === 0) return E.NUM; if (a === 0 && b < 0) return E.DIV; r = a ** b; break
    default: return E.VALUE
  }
  // 부동소수점 뺄셈 찌꺼기를 0으로 맞추는 Excel의 동작
  if ((op === '+' || op === '-') && r !== 0 && Math.abs(r) < Math.abs(a) * 2 ** -49) r = 0
  return Number.isFinite(r) ? r : E.NUM
}

/** 배열 계산이 필요한 수식인지 정적으로 판단한다 (새로 입력한 수식의 저장 형식을 정할 때 사용) */
export function needsArray(n: Node, isRangeName: (n: Node) => boolean, forced = false): boolean {
  const multi = (x: Node): boolean =>
    (x.type === 'ref' && x.kind !== 'cell') || ((x.type === 'name' || x.type === 'struct') && isRangeName(x)) ||
    (x.type === 'paren' && multi(x.arg)) || (x.type === 'binary' && x.op === ':') || (x.type === 'postfix' && x.op === '#')
  const go = (x: Node, f: boolean) => needsArray(x, isRangeName, f)
  switch (n.type) {
    case 'binary':
      if (n.op === ':' || n.op === ' ' || n.op === ',') return go(n.left, forced) || go(n.right, forced)
      return (!forced && (multi(n.left) || multi(n.right))) || go(n.left, forced) || go(n.right, forced)
    case 'unary': return n.op === '@' ? false : (!forced && multi(n.arg)) || go(n.arg, forced)
    case 'postfix': return (n.op === '%' && !forced && multi(n.arg)) || go(n.arg, forced)
    case 'paren': return go(n.arg, forced)
    case 'func': {
      const def = FUNCTIONS.get(n.name)
      if (def?.dynamic) return true
      return n.args.some((a, i) => {
        const f = forced || !!def?.forceArray?.(i)
        const one = !f && !!def && (!!def.scalar || !!def.scalarArg?.(i))
        return (one && multi(a)) || (one && !!def.legacyFirst && isArrayish(a)) || go(a, f)
      })
    }
    case 'call': return go(n.callee, forced) || n.args.some(a => go(a, forced))
    default: return false
  }
}

/** 배열이 나올 수 있는 식인지 */
function isArrayish(n: Node): boolean {
  return n.type === 'array' || (n.type !== 'func' || !!FUNCTIONS.get(n.name)?.scalar ? children(n).some(isArrayish) : false)
}

export function refText(v: Ref, home?: string): string {
  return (v.sheet === home ? '' : quoteSheet(v.sheet) + '!') + rectName(v)
}

export function evalText(text: string, ev: Evaluator): Value {
  try { return ev.eval(parse(text)) } catch { return E.REF }
}

/** 화면 표시용 값 문자열 */
export function show(v: Value | undefined, max = 60): string {
  const one = (x: Scalar): string => (x === null ? '(빈 셀)' : typeof x === 'string' ? `"${x}"` : String(toText(x)))
  let s: string
  if (v === undefined) s = ''
  else if (v instanceof Ref) s = refText(v)
  else if (v instanceof Union) s = v.refs.map(r => refText(r)).join(', ')
  else if (v instanceof Lambda) s = 'LAMBDA(…)'
  else if (v instanceof Arr) {
    const cut = v.rows.slice(0, 6).map(r => r.slice(0, 6).map(one).join(', ') + (r.length > 6 ? ', …' : '')).join('; ')
    s = `{${cut}${v.h > 6 ? '; …' : ''}}`
    if (s.length > max) s = s.slice(0, max - 1) + '…}'
    return `${s} ${v.h}×${v.w}`
  } else s = one(v)
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

