import { MAX_COL, MAX_ROW, colIndex, colName, type Rect } from './refs'

interface Base { start: number; end: number }
export interface Corner { row: number; col: number; rowAbs: boolean; colAbs: boolean }
export interface RefNode extends Base {
  type: 'ref'; kind: 'cell' | 'area' | 'cols' | 'rows'
  /** 따옴표를 벗긴 시트 이름 */
  sheet?: string
  /** 3차원 참조의 끝 시트 (Sheet1:Sheet3!A1) */
  sheetEnd?: string
  /** 외부 통합 문서 */
  book?: string
  a: Corner; b: Corner
  /** 시트 접두어를 뺀 주소 부분이 시작되는 위치 */
  addrStart: number
}
export interface FuncNode extends Base { type: 'func'; name: string; args: Node[] }
export type Node =
  | (Base & { type: 'number'; value: number })
  | (Base & { type: 'string'; value: string })
  | (Base & { type: 'bool'; value: boolean })
  | (Base & { type: 'error'; value: string })
  | RefNode
  | (Base & { type: 'name'; name: string; sheet?: string; book?: string })
  | (Base & { type: 'struct'; table: string; spec: string })
  | FuncNode
  | (Base & { type: 'call'; callee: Node; args: Node[] })
  | (Base & { type: 'binary'; op: string; left: Node; right: Node })
  | (Base & { type: 'unary'; op: string; arg: Node })
  | (Base & { type: 'postfix'; op: string; arg: Node })
  | (Base & { type: 'paren'; arg: Node })
  | (Base & { type: 'array'; rows: Node[][] })
  | (Base & { type: 'missing' })

/** 아직 채우지 않은 자리를 나타내는 글자. 편집 중인 수식에만 쓰고 셀에는 저장하지 않는다. */
export const HOLE = '□'

export class ParseError extends Error {
  constructor(message: string, public pos: number) { super(message) }
}

export type TokKind = 'num' | 'str' | 'err' | 'ref' | 'name' | 'func' | 'struct' | 'bool' | 'op' | 'ws' | 'hole'
export interface Token { kind: TokKind; text: string; start: number; end: number; ref?: RefNode; sheet?: string; sheetEnd?: string; book?: string; table?: string }

const WS = /\s+/y
const NUM = /(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?/y
const ERR = /#(?:REF!|N\/A|DIV\/0!|NAME\?|NULL!|NUM!|VALUE!|SPILL!|CALC!|GETTING_DATA|FIELD!|BLOCKED!|CONNECT!|BUSY!|UNKNOWN!|PYTHON!)/iy
const SHEET_Q = /'((?:[^']|'')+)'!/y
const SHEET_U = /((?:\[[^\]]+\])?[\p{L}\p{N}_.\\]+(?::[\p{L}\p{N}_.\\]+)?|\[[^\]]+\])!/uy
const TAIL = '(?![\\p{L}\\p{N}_.(!\\[])'
const AREA = new RegExp(`(\\$?)([A-Za-z]{1,3})(\\$?)(\\d{1,7}):(\\$?)([A-Za-z]{1,3})(\\$?)(\\d{1,7})${TAIL}`, 'uy')
const CELL = new RegExp(`(\\$?)([A-Za-z]{1,3})(\\$?)(\\d{1,7})${TAIL}`, 'uy')
const COLS = new RegExp(`(\\$?)([A-Za-z]{1,3}):(\\$?)([A-Za-z]{1,3})${TAIL}`, 'uy')
const ROWS = new RegExp(`(\\$?)(\\d{1,7}):(\\$?)(\\d{1,7})${TAIL}`, 'uy')
const IDENT = /[\p{L}_\\][\p{L}\p{N}_.\\?]*/uy
const OPS = /<>|<=|>=|[=<>+\-*\/^&%,;(){}@#:]/y

const at = (re: RegExp, s: string, i: number) => { re.lastIndex = i; return re.exec(s) }

function matchRef(src: string, i: number): { kind: RefNode['kind']; a: Corner; b: Corner; len: number } | null {
  const okC = (c: number) => c >= 0 && c < MAX_COL
  const okR = (r: number) => r >= 0 && r < MAX_ROW
  let m = at(AREA, src, i)
  if (m) {
    const a = { colAbs: !!m[1], col: colIndex(m[2]), rowAbs: !!m[3], row: +m[4] - 1 }
    const b = { colAbs: !!m[5], col: colIndex(m[6]), rowAbs: !!m[7], row: +m[8] - 1 }
    if (okC(a.col) && okC(b.col) && okR(a.row) && okR(b.row)) return { kind: 'area', a, b, len: m[0].length }
  }
  m = at(CELL, src, i)
  if (m) {
    const a = { colAbs: !!m[1], col: colIndex(m[2]), rowAbs: !!m[3], row: +m[4] - 1 }
    if (okC(a.col) && okR(a.row)) return { kind: 'cell', a, b: a, len: m[0].length }
  }
  m = at(COLS, src, i)
  if (m) {
    const a = { colAbs: !!m[1], col: colIndex(m[2]), rowAbs: true, row: 0 }
    const b = { colAbs: !!m[3], col: colIndex(m[4]), rowAbs: true, row: MAX_ROW - 1 }
    if (okC(a.col) && okC(b.col)) return { kind: 'cols', a, b, len: m[0].length }
  }
  m = at(ROWS, src, i)
  if (m) {
    const a = { rowAbs: !!m[1], row: +m[2] - 1, colAbs: true, col: 0 }
    const b = { rowAbs: !!m[3], row: +m[4] - 1, colAbs: true, col: MAX_COL - 1 }
    if (okR(a.row) && okR(b.row)) return { kind: 'rows', a, b, len: m[0].length }
  }
  return null
}

function bracketEnd(src: string, i: number): number {
  let depth = 0
  for (let j = i; j < src.length; j++) {
    const ch = src[j]
    if (ch === "'") j++
    else if (ch === '[') depth++
    else if (ch === ']' && --depth === 0) return j + 1
  }
  return -1
}

/** 앞의 '='는 건너뛴다. 토큰 위치는 원문 기준. tolerant면 잘못된 문자를 op로 넘긴다(구문 강조용). */
export function tokenize(src: string, tolerant = false): Token[] {
  const out: Token[] = []
  let i = src.startsWith('=') ? 1 : 0
  const push = (kind: TokKind, len: number, extra?: Partial<Token>) => {
    out.push({ kind, text: src.slice(i, i + len), start: i, end: i + len, ...extra })
    i += len
  }
  while (i < src.length) {
    let m = at(WS, src, i)
    if (m) { push('ws', m[0].length); continue }
    if (src[i] === HOLE) { push('hole', 1); continue }
    if (src[i] === '"') {
      let j = i + 1
      for (; j < src.length; j++) if (src[j] === '"') { if (src[j + 1] === '"') j++; else break }
      if (j >= src.length && !tolerant) throw new ParseError('큰따옴표(")가 닫히지 않았습니다.', i)
      push('str', Math.min(j + 1, src.length) - i); continue
    }
    if ((m = at(ERR, src, i))) { push('err', m[0].length); continue }

    let sheet: string | undefined, sheetEnd: string | undefined, book: string | undefined, plen = 0
    if ((m = at(SHEET_Q, src, i)) || (m = at(SHEET_U, src, i))) {
      plen = m[0].length
      let s = m[1].replace(/''/g, "'")
      const b = /^(.*)\[([^\]]+)\](.*)$/.exec(s)
      if (b) { book = b[1] + b[2]; s = b[3] }
      const c = s.indexOf(':')
      if (c > 0) { sheetEnd = s.slice(c + 1); s = s.slice(0, c) }
      sheet = s
    }
    const r = matchRef(src, i + plen)
    if (r) {
      const start = i, end = i + plen + r.len
      push('ref', plen + r.len, { ref: { type: 'ref', kind: r.kind, a: r.a, b: r.b, sheet, sheetEnd, book, start, end, addrStart: start + plen } })
      continue
    }
    if (plen && (m = at(ERR, src, i + plen))) { push('err', plen + m[0].length); continue }
    if ((m = at(IDENT, src, i + plen))) {
      const len = plen + m[0].length, next = src[i + len]
      if (next === '(') { push('func', len); continue }
      if (next === '[' && !plen) {
        const e = bracketEnd(src, i + len)
        if (e > 0) { push('struct', e - i, { table: m[0] }); continue }
        if (!tolerant) throw new ParseError('대괄호([)가 닫히지 않았습니다.', i + len)
      }
      if (!plen && /^(true|false)$/i.test(m[0])) { push('bool', len); continue }
      push('name', len, { sheet, book, sheetEnd }); continue
    }
    if (plen) {
      if (!tolerant) throw new ParseError('시트 이름 뒤에 셀 주소가 필요합니다.', i + plen)
      push('op', plen); continue
    }
    if (src[i] === '[') {
      const e = bracketEnd(src, i)
      if (e > 0) { push('struct', e - i, { table: '' }); continue }
    }
    if ((m = at(NUM, src, i))) { push('num', m[0].length); continue }
    if ((m = at(OPS, src, i))) { push('op', m[0].length); continue }
    if (!tolerant) throw new ParseError(`사용할 수 없는 문자입니다: ${src[i]}`, i)
    push('op', 1)
  }
  return out
}

const PREC: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 }

/** holes를 켜면 빈 칸(□)을 'missing' 노드로 받아들인다 */
export function parse(src: string, holes = false): Node {
  const all = tokenize(src)
  const toks: (Token & { ws: boolean })[] = []
  let ws = false
  for (const t of all) { if (t.kind === 'ws') ws = true; else { toks.push({ ...t, ws }); ws = false } }
  let p = 0
  const peek = () => toks[p] as (Token & { ws: boolean }) | undefined
  const isOp = (s: string) => peek()?.kind === 'op' && peek()!.text === s
  const pos = () => peek()?.start ?? src.length
  const fail = (msg: string, at = pos()): never => { throw new ParseError(msg, at) }

  function expr(min: number): Node {
    let left = unary()
    for (;;) {
      const t = peek()
      const pr = t?.kind === 'op' ? PREC[t.text] : undefined
      if (!pr || pr < min) return left
      p++
      if (!peek()) fail(`'${t!.text}' 뒤에 값이 필요합니다.`)
      const right = expr(pr + 1)
      left = { type: 'binary', op: t!.text, left, right, start: left.start, end: right.end }
    }
  }
  function unary(): Node {
    const t = peek()
    if (t?.kind === 'op' && (t.text === '-' || t.text === '+' || t.text === '@')) {
      p++
      const arg = unary()
      return { type: 'unary', op: t.text, arg, start: t.start, end: arg.end }
    }
    let n = rangeOp()
    while (isOp('%')) n = { type: 'postfix', op: '%', arg: n, start: n.start, end: toks[p++].end }
    return n
  }
  const refLike = (n: Node) => n.type === 'ref' || n.type === 'name' || n.type === 'struct' || n.type === 'func' || n.type === 'paren' || (n.type === 'binary' && (n.op === ':' || n.op === ' ')) || n.type === 'postfix'
  function rangeOp(): Node {
    let n = colon()
    for (;;) {
      const t = peek()
      if (t && t.ws && refLike(n) && (t.kind === 'ref' || t.kind === 'name' || t.kind === 'struct' || t.kind === 'func')) {
        const r = colon()
        n = { type: 'binary', op: ' ', left: n, right: r, start: n.start, end: r.end }
      } else return n
    }
  }
  function colon(): Node {
    let n = suffix()
    while (isOp(':')) {
      p++
      const r = suffix()
      n = { type: 'binary', op: ':', left: n, right: r, start: n.start, end: r.end }
    }
    return n
  }
  function suffix(): Node {
    let n = primary()
    for (;;) {
      if (isOp('#')) n = { type: 'postfix', op: '#', arg: n, start: n.start, end: toks[p++].end }
      else if (isOp('(') && !peek()!.ws && (n.type === 'func' || n.type === 'call')) {
        const a = args()
        n = { type: 'call', callee: n, args: a.args, start: n.start, end: a.end }
      } else return n
    }
  }
  function args(): { args: Node[]; end: number } {
    const open = toks[p++] // '('
    const list: Node[] = []
    if (isOp(')')) return { args: list, end: toks[p++].end }
    for (;;) {
      if (isOp(',') || isOp(')')) list.push({ type: 'missing', start: pos(), end: pos() })
      else list.push(expr(1))
      const t = peek()
      if (!t) fail('괄호가 닫히지 않았습니다.', open.start)
      if (isOp(',')) { p++; continue }
      if (isOp(')')) return { args: list, end: toks[p++].end }
      if (isOp(';')) fail("인수는 쉼표(,)로 구분해야 합니다.")
      fail(`인수 사이에 쉼표(,)나 연산자가 필요합니다: ${t!.text}`)
    }
  }
  function primary(): Node {
    const t = peek()
    if (!t) return fail(toks.length ? '수식이 완성되지 않았습니다.' : '수식이 비어 있습니다.')
    const base = { start: t.start, end: t.end }
    switch (t.kind) {
      case 'num': p++; return { type: 'number', value: parseFloat(t.text), ...base }
      case 'str': p++; return { type: 'string', value: t.text.slice(1, -1).replace(/""/g, '"'), ...base }
      case 'bool': p++; return { type: 'bool', value: t.text.toUpperCase() === 'TRUE', ...base }
      case 'err': p++; return { type: 'error', value: t.text.slice(t.text.lastIndexOf('#')).toUpperCase(), ...base }
      case 'ref': p++; return t.ref!
      case 'name': p++; {
        const bang = t.text.lastIndexOf('!')
        return { type: 'name', name: t.text.slice(bang + 1), sheet: t.sheet, book: t.book, ...base }
      }
      case 'struct': p++; return { type: 'struct', table: t.table!, spec: t.text.slice(t.table!.length), ...base }
      case 'func': {
        p++
        const a = args()
        return { type: 'func', name: t.text.toUpperCase(), args: a.args, start: t.start, end: a.end }
      }
      case 'hole':
        if (!holes) return fail('빈 칸(□)을 채워야 적용할 수 있습니다.')
        p++; return { type: 'missing', ...base }
      case 'op':
        if (t.text === '(') {
          p++
          let n = expr(1)
          while (isOp(',')) {
            p++
            const r = expr(1)
            n = { type: 'binary', op: ',', left: n, right: r, start: n.start, end: r.end }
          }
          if (!isOp(')')) fail('괄호가 닫히지 않았습니다.', peek() ? pos() : t.start)
          return { type: 'paren', arg: n, start: t.start, end: toks[p++].end }
        }
        if (t.text === '{') return arrayLit()
        return fail(t.text === ')' ? '짝이 맞지 않는 닫는 괄호입니다.' : `'${t.text}' 앞에 값이 필요합니다.`)
    }
    return fail('해석할 수 없는 수식입니다.')
  }
  function arrayLit(): Node {
    const open = toks[p++]
    const rows: Node[][] = [[]]
    for (;;) {
      const sign = isOp('-') || isOp('+') ? toks[p++] : null
      const t = peek()
      if (!t || !['num', 'str', 'bool', 'err'].includes(t.kind)) fail('배열 상수에는 숫자, 텍스트, 논리값만 쓸 수 있습니다.')
      let n = primary()
      if (sign) n = { type: 'unary', op: sign.text, arg: n, start: sign.start, end: n.end }
      rows[rows.length - 1].push(n)
      if (isOp(',')) p++
      else if (isOp(';')) { p++; rows.push([]) }
      else if (isOp('}')) {
        if (rows.some(r => r.length !== rows[0].length)) fail('배열 상수의 행마다 열 개수가 같아야 합니다.', open.start)
        return { type: 'array', rows, start: open.start, end: toks[p++].end }
      } else fail('중괄호가 닫히지 않았습니다.', open.start)
    }
  }

  const n = expr(1)
  if (p < toks.length) fail(isOp(')') ? '짝이 맞지 않는 닫는 괄호입니다.' : `예상하지 못한 내용입니다: ${toks[p].text}`)
  return n
}

export const isHole = (n: Node) => n.type === 'missing' && n.end > n.start
export const hasHole = (n: Node): boolean => isHole(n) || children(n).some(hasHole)

export function children(n: Node): Node[] {
  switch (n.type) {
    case 'func': return n.args
    case 'call': return [n.callee, ...n.args]
    case 'binary': return [n.left, n.right]
    case 'unary': case 'postfix': case 'paren': return [n.arg]
    case 'array': return n.rows.flat()
    default: return []
  }
}

export function walk(n: Node, fn: (n: Node, parent: Node | null) => void, parent: Node | null = null) {
  fn(n, parent)
  for (const c of children(n)) walk(c, fn, n)
}

export const refRect = (n: RefNode): Rect => ({
  r1: Math.min(n.a.row, n.b.row), c1: Math.min(n.a.col, n.b.col),
  r2: Math.max(n.a.row, n.b.row), c2: Math.max(n.a.col, n.b.col),
})

/** 원문에서 여러 구간을 한꺼번에 바꾼다. */
export function replaceSpans(src: string, spans: { start: number; end: number; text: string }[]): string {
  let out = '', i = 0
  for (const s of [...spans].sort((a, b) => a.start - b.start || a.end - b.end)) {
    out += src.slice(i, s.start) + s.text
    i = s.end
  }
  return out + src.slice(i)
}

const cornerText = (c: Corner, kind: RefNode['kind']) =>
  (kind === 'rows' ? '' : (c.colAbs ? '$' : '') + colName(c.col)) + (kind === 'cols' ? '' : (c.rowAbs ? '$' : '') + (c.row + 1))

export const refAddrText = (n: Pick<RefNode, 'a' | 'b' | 'kind'>) =>
  n.kind === 'cell' ? cornerText(n.a, 'cell') : `${cornerText(n.a, n.kind)}:${cornerText(n.b, n.kind)}`

function tokenRefs(src: string): RefNode[] {
  return tokenize(src, true).filter(t => t.ref).map(t => t.ref!)
}

/** 수식을 (dr, dc)만큼 복사해 옮겼을 때의 수식. 상대 참조만 이동한다. */
export function shiftFormula(src: string, dr: number, dc: number): string {
  if (!dr && !dc) return src
  return replaceSpans(src, tokenRefs(src).map(n => {
    const mv = (c: Corner): Corner => ({ ...c, row: c.rowAbs ? c.row : c.row + dr, col: c.colAbs ? c.col : c.col + dc })
    // cols/rows는 고정 축을 Abs=true로 두었으므로 그대로 이동해도 안전하다
    const a = mv(n.a), b = mv(n.b)
    const bad = [a, b].some(c => c.row < 0 || c.col < 0 || c.row >= MAX_ROW || c.col >= MAX_COL)
    return { start: n.addrStart, end: n.end, text: bad ? '#REF!' : refAddrText({ a, b, kind: n.kind }) }
  }))
}

/** 위치와 무관하게 수식 패턴을 비교하기 위한 상대(R1C1) 표기 */
export function relativeKey(src: string, row: number, col: number): string {
  let out = ''
  for (const t of tokenize(src, true)) {
    if (t.kind === 'ws') continue
    if (!t.ref) { out += t.kind === 'str' ? t.text : t.text.toUpperCase(); continue }
    const n = t.ref
    const c = (k: Corner) =>
      (n.kind === 'cols' ? '' : k.rowAbs ? `R${k.row + 1}` : `R[${k.row - row}]`) +
      (n.kind === 'rows' ? '' : k.colAbs ? `C${k.col + 1}` : `C[${k.col - col}]`)
    out += src.slice(n.start, n.addrStart).toUpperCase() + c(n.a) + (n.kind === 'cell' ? '' : ':' + c(n.b))
  }
  return out
}

/** 긴 수식을 들여쓰기한 여러 줄로 정리한다. 결과도 Excel에서 그대로 유효하다. */
export function formatFormula(src: string, width = 48): string {
  const ast = parse(src, true)
  const flat = (n: Node) => src.slice(n.start, n.end).replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|\s*\n\s*/g, s => (s[0] === '"' || s[0] === "'" ? s : ' '))
  const pad = (d: number) => '  '.repeat(d)
  function go(n: Node, d: number): string {
    const f = flat(n)
    if (f.length + d * 2 <= width && !f.includes('\n')) return f
    if (n.type === 'func' && n.args.length)
      return `${src.slice(n.start, n.start + n.name.length)}(\n${n.args.map(a => pad(d + 1) + go(a, d + 1)).join(',\n')}\n${pad(d)})`
    if (n.type === 'paren') return `(\n${pad(d + 1)}${go(n.arg, d + 1)}\n${pad(d)})`
    if (n.type === 'unary') return n.op + go(n.arg, d)
    if (n.type === 'binary' && PREC[n.op]) return `${go(n.left, d)}\n${pad(d)}${n.op} ${go(n.right, d)}`
    return f
  }
  return '=' + go(ast, 0)
}
