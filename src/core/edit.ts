/**
 * 수식 트리를 고치는 연산. 모두 원문의 필요한 부분만 바꾸므로 나머지 표기(띄어쓰기, $ 등)는 그대로 남는다.
 * 고친 뒤에는 항상 다시 해석해서, 의도한 부분이 정확히 하나의 노드인지 확인하고 필요하면 괄호를 붙인다.
 */
import { CATALOG } from './catalog'
import { HOLE, children, isHole, parse, type Node } from './parser'

export interface Span { start: number; end: number }
export interface Edited { text: string; node: Span }

const CHAIN = '+*&'
const strip = (n: Node): Node => (n.type === 'paren' ? strip(n.arg) : n)

/** 뿌리에서 해당 노드까지의 경로 */
export function pathTo(ast: Node, s: Span): Node[] | null {
  if (s.start < ast.start || s.end > ast.end) return null
  if (ast.start === s.start && ast.end === s.end) return [ast]
  for (const c of children(ast)) { const p = pathTo(c, s); if (p) return [ast, ...p] }
  return null
}
function find(text: string, s: Span, ast = parse(text, true)) {
  const path = pathTo(ast, s)
  if (!path) throw new Error('수식이 바뀌어 고칠 부분을 찾지 못했습니다.')
  const node = path[path.length - 1]
  let i = path.length - 1
  while (i > 0 && path[i - 1].type === 'paren') i--
  return { node, outer: path[i], parent: path[i - 1] as Node | undefined, path }
}
/** a+b+c처럼 같은 연산이 이어진 부분을 항목 목록으로 편다 */
export function operands(n: Extract<Node, { type: 'binary' }>): Node[] {
  if (!CHAIN.includes(n.op) && n.op !== ',') return [n.left, n.right]
  return n.left.type === 'binary' && n.left.op === n.op ? [...operands(n.left), n.right] : [n.left, n.right]
}
/** 노드의 원문. 바깥 괄호는 벗기되, 여러 영역을 묶은 괄호는 뜻이 있으므로 남긴다 */
export function sourceOf(text: string, n: Node): string {
  const x = strip(n), s = text.slice(x.start, x.end) || HOLE
  return x.type === 'binary' && x.op === ',' ? `(${s})` : s
}

/** pre + src + post를 [from, to) 자리에 넣는다. src가 한 덩어리로 해석되지 않으면 괄호로 감싼다. */
function insert(text: string, from: number, to: number, src: string, pre = '', post = ''): Edited {
  src = src.trim().replace(/^=/, '').trim()
  parse(src.startsWith('(') || !/,/.test(src) ? src : `(${src})`, true) // 문법 오류를 먼저 알린다
  for (const [l, r] of [['', ''], ['(', ')']]) {
    const t = text.slice(0, from) + pre + l + src + r + post + text.slice(to), start = from + pre.length + l.length
    try {
      const ast = parse(t, true), s = strip(parse(l + src + r, true)), want = { start: start + s.start - l.length, end: start + s.end - l.length }
      if (pathTo(ast, { start, end: start + src.length }) || (s.type !== 'missing' && src[0] === '(' && pathTo(ast, want))) return { text: t, node: want }
    } catch { /* 괄호를 붙여 다시 시도 */ }
  }
  throw new Error('이 자리에는 넣을 수 없는 내용입니다.')
}

export function replace(text: string, at: Span, src: string): Edited {
  const { outer } = find(text, at)
  return insert(text, outer.start, outer.end, src)
}

/** 새로 넣을 때 자주 쓰는 값으로 미리 채워 두는 인수 */
const PRESET: Record<string, Record<number, string>> = {
  IF: { 2: HOLE }, IFERROR: { 1: '""' }, IFNA: { 1: '""' }, ROUND: { 1: '0' }, ROUNDUP: { 1: '0' }, ROUNDDOWN: { 1: '0' },
  VLOOKUP: { 3: 'FALSE' }, HLOOKUP: { 3: 'FALSE' }, MATCH: { 2: '0' }, TEXT: { 1: '"#,##0"' }, SUBTOTAL: { 0: '9' }, AGGREGATE: { 0: '9', 1: '6' },
  TEXTJOIN: { 0: '","', 1: 'TRUE' }, DATEDIF: { 2: '"D"' }, LET: { 0: '이름', 2: '이름' }, LAMBDA: { 0: 'x', 1: 'x' },
  MAP: { 1: 'LAMBDA(x,x)' }, REDUCE: { 0: '0', 2: 'LAMBDA(누계,x,누계+x)' }, SCAN: { 0: '0', 2: 'LAMBDA(누계,x,누계+x)' },
  BYROW: { 1: 'LAMBDA(행,SUM(행))' }, BYCOL: { 1: 'LAMBDA(열,SUM(열))' }, MAKEARRAY: { 2: 'LAMBDA(행,열,행*열)' },
}
/** 기존 식을 감쌀 때 그 식이 들어갈 인수 자리 */
const HOST: Record<string, number> = { SUBTOTAL: 1, AGGREGATE: 2, TEXTJOIN: 2, LET: 1, LAMBDA: 1, FIND: 1, SEARCH: 1, CHOOSE: 1, NPV: 1, REDUCE: 1, SCAN: 1, IFS: 1 }
const isTest = (n: Node): boolean => {
  n = strip(n)
  return n.type === 'bool' || (n.type === 'binary' && /[=<>]/.test(n.op)) || (n.type === 'func' && (/^IS|^(AND|OR|NOT|XOR|EXACT|TRUE|FALSE)$/.test(n.name) && n.name !== 'ISOWEEKNUM'))
}

/** 함수 호출 문자열. inner를 주면 알맞은 인수 자리에 넣는다. */
export function callText(name: string, inner?: string): string {
  const f = CATALOG.get(name), preset = PRESET[name] ?? {}
  if (!f || f.max === 0) return `${name}()`
  let host = HOST[name] ?? 0
  if (inner !== undefined && name === 'IF') host = isTest(parse(/,/.test(inner) ? `(${inner})` : inner, true)) ? 0 : 1
  if (inner !== undefined && name === 'IFS') host = isTest(parse(/,/.test(inner) ? `(${inner})` : inner, true)) ? 0 : 1
  const need = name === 'LAMBDA' ? 2 : f.min, n = Math.max(need, 1, ...Object.keys(preset).map(k => +k + 1), inner === undefined ? 0 : host + 1)
  const a = Array.from({ length: n }, (_, i) => preset[i] ?? HOLE)
  if (inner !== undefined) a[host] = inner
  return `${name}(${a.join(',')})`
}

/** 두 식을 연산자로 잇는다. 계산 순서가 바뀌지 않도록 필요한 쪽에만 괄호를 붙인다. */
export function join(op: string, l: string, r: string): string {
  for (const [a, b] of [[l, r], [`(${l})`, r], [l, `(${r})`], [`(${l})`, `(${r})`]]) try {
    const n = parse(a + op + b, true)
    if (n.type === 'binary' && n.op === op && n.left.end === a.length && n.right.start === a.length + op.length) return a + op + b
  } catch { /* 다음 조합 */ }
  throw new Error('연산자로 이을 수 없는 내용입니다.')
}
const opText = (op: string, inner: string) => {
  if (op !== '%') return join(op, inner, HOLE)
  const n = parse(inner, true)
  return ['ref', 'number', 'func', 'name', 'missing', 'struct', 'postfix'].includes(n.type) ? inner + '%' : `(${inner})%`
}

/** 앞에서부터 첫 빈 칸 */
export function firstHole(n: Node): Node | null {
  if (isHole(n)) return n
  for (const c of children(n)) { const h = firstHole(c); if (h) return h }
  return null
}

/** 끌어다 놓거나 목록에서 고를 수 있는 항목 */
export type Item = { kind: 'fn'; name: string } | { kind: 'op'; op: string } | { kind: 'text'; text: string }
export const itemText = (i: Item): string => (i.kind === 'fn' ? callText(i.name) : i.kind === 'op' ? opText(i.op, HOLE) : i.text)

/** 노드와 그 위 단계 사이에 함수나 연산자를 끼워 넣는다 */
export function wrap(text: string, at: Span, item: Item): Edited {
  const { node } = find(text, at), src = sourceOf(text, node)
  if (item.kind === 'text') return replace(text, at, item.text)
  if (item.kind === 'fn' && CATALOG.get(item.name)?.max === 0) return replace(text, at, itemText(item))
  return replace(text, at, item.kind === 'fn' ? callText(item.name, src) : opText(item.op, src))
}
/** 빈 칸이면 채우고, 이미 식이 있으면 함수·연산자는 감싸고 값은 바꾼다 */
export function put(text: string, at: Span, item: Item): Edited {
  return find(text, at).node.type === 'missing' ? replace(text, at, itemText(item)) : wrap(text, at, item)
}

const PAIRED = new Set(['SUMIFS', 'AVERAGEIFS', 'COUNTIFS', 'MAXIFS', 'MINIFS', 'IFS', 'SWITCH'])
/** 인수 순서에 뜻이 있어 개수를 마음대로 바꿀 수 없는 함수 */
const FIXED = new Set(['LET', 'LAMBDA', 'MAP'])
/** 같은 종류의 인수를 원하는 만큼 넣을 수 있는 함수 (SUM 등) */
const isList = (n: Node) => n.type === 'func' && CATALOG.get(n.name)?.max === 255 && !PAIRED.has(n.name) && !FIXED.has(n.name)

export function canAppend(n: Node): boolean {
  if (n.type === 'binary') return CHAIN.includes(n.op)
  if (n.type !== 'func' || FIXED.has(n.name)) return false
  const f = CATALOG.get(n.name)
  return !!f && n.args.length < f.max
}
/** 마지막에 인수(또는 항)를 추가한다 */
export function append(text: string, at: Span, src: string = HOLE): Edited {
  const { node: n } = find(text, at)
  if (!canAppend(n)) throw new Error('인수를 더 추가할 수 없습니다.')
  if (n.type === 'binary') { const e = insert(text, n.end, n.end, src, n.op); return e }
  if (n.type !== 'func') throw new Error('인수를 더 추가할 수 없습니다.')
  const last = n.args[n.args.length - 1], end = n.end - 1
  if (last?.type === 'missing' && last.start === last.end) return insert(text, last.start, last.end, src)
  return insert(text, end, end, src, n.args.length ? ',' : '', PAIRED.has(n.name) ? ',' + HOLE : '')
}
export function canInsertBefore(text: string, at: Span): boolean {
  const { parent } = find(text, at)
  return !!parent && (isList(parent) || (parent.type === 'binary' && CHAIN.includes(parent.op)))
}
/** 형제 인수(항) 사이에 빈 칸을 끼운다 */
export function insertBefore(text: string, at: Span): Edited {
  const { outer, parent } = find(text, at)
  if (!parent || !canInsertBefore(text, at)) throw new Error('이 앞에는 추가할 수 없습니다.')
  const sep = parent.type === 'binary' ? parent.op : ','
  return { text: text.slice(0, outer.start) + HOLE + sep + text.slice(outer.start), node: { start: outer.start, end: outer.start + 1 } }
}

/** 지운다. 꼭 필요한 자리는 빈 칸으로 남기고, 없어도 되는 자리는 없앤다. */
export function remove(text: string, at: Span): Edited {
  const { node, outer, parent } = find(text, at)
  if (parent?.type === 'binary') return replace(text, parent, sourceOf(text, parent.left === outer ? parent.right : parent.left))
  if (parent?.type === 'func') {
    const i = parent.args.indexOf(outer), k = parent.args.length, min = CATALOG.get(parent.name)?.min ?? k
    const cutOut = (from: number, to: number): Edited => {
      const t = text.slice(0, from) + text.slice(to), p = pathTo(parse(t, true), { start: parent.start, end: parent.end - (to - from) })
      return { text: t, node: { start: parent.start, end: p ? parent.end - (to - from) : parent.start } }
    }
    if ((isList(parent) && k > min) || (i === k - 1 && k > min && !PAIRED.has(parent.name) && !FIXED.has(parent.name)))
      return i ? cutOut(parent.args[i - 1].end, outer.end) : cutOut(outer.start, parent.args[1].start)
    if (i >= min && !PAIRED.has(parent.name) && !FIXED.has(parent.name)) return { text: text.slice(0, outer.start) + text.slice(outer.end), node: { start: parent.start, end: parent.end - (outer.end - outer.start) } }
  }
  if (node.type === 'missing' && node.end > node.start) return { text, node: at }
  return replace(text, at, HOLE)
}
/** 함수나 연산을 벗기고 안쪽 식 하나만 남긴다 */
export function unwrap(text: string, at: Span): Edited {
  const { node } = find(text, at), k = children(node)
  const host = node.type === 'func' ? k[HOST[node.name] ?? (node.name === 'IF' ? 1 : 0)] : k[0]
  const keep = [host, ...k].find(c => c && strip(c).type !== 'missing')
  if (!keep) return replace(text, at, HOLE)
  return replace(text, at, sourceOf(text, keep))
}
/** 인수는 그대로 두고 함수만 바꾼다. 모자란 필수 인수는 빈 칸으로 채운다. */
export function changeFunction(text: string, at: Span, name: string): Edited {
  const { node } = find(text, at), f = CATALOG.get(name)
  if (node.type !== 'func' || !f) return replace(text, at, callText(name))
  const args = node.args.map(a => text.slice(a.start, a.end)).slice(0, f.max)
  while (args.length < f.min) args.push(PRESET[name]?.[args.length] ?? HOLE)
  return replace(text, at, `${name}(${args.join(',')})`)
}
export function changeOperator(text: string, at: Span, op: string): Edited {
  const { node } = find(text, at)
  if (node.type !== 'binary') throw new Error('연산자가 아닙니다.')
  return replace(text, at, operands(node).map(n => sourceOf(text, n)).reduce((a, b) => join(op, a, b)))
}

/** 옮기는 동안 자리를 표시해 두는 임시 이름. 한 덩어리라서 주변 구조를 바꾸지 않는다. */
const FROM = '__exf_from__', TO = '__exf_to__'
const fill = (text: string, mark: string, src: string): Edited => { const i = text.indexOf(mark); return insert(text, i, i + mark.length, src) }
const cut = (text: string, s: Span, mark: string) => text.slice(0, s.start) + mark + text.slice(s.end)

/**
 * 노드를 끌어다 놓는다.
 * - 빈 칸 위: 옮긴다  - 다른 노드 위: 서로 자리를 바꾼다  - 자신을 포함한 상위 노드 위: 그 자리를 대신한다
 * - arg: 그 함수(연산)의 마지막에 추가한다  - copy이면 원본을 남긴다
 */
export function move(text: string, from: Span, to: Span, mode: 'node' | 'arg', copy = false): Edited | null {
  // 노드를 서로 비교하므로 같은 해석 결과에서 찾아야 한다
  const ast = parse(text, true), a = find(text, from, ast), b = find(text, to, ast), src = sourceOf(text, a.node)
  if (a.node === b.node && mode === 'node') return null
  if (b.path.includes(a.node)) return null // 자기 안쪽으로는 옮길 수 없다
  if (a.node.type === 'missing') return null
  if (copy) return mode === 'arg' ? append(text, to, src) : replace(text, to, src)
  if (mode === 'node' && a.path.includes(b.node)) return replace(text, to, src)
  const drop = (t: string): Edited => { // 원래 자리를 정리한 다음 새 자리를 채운다
    const i = t.indexOf(FROM)
    return fill(remove(t, { start: i, end: i + FROM.length }).text, TO, src)
  }
  if (mode === 'arg') {
    const t = cut(text, a.outer, FROM), d = t.length - text.length
    const s = a.outer.start < to.start ? to.start + (a.path.includes(b.node) ? 0 : d) : to.start
    return drop(append(t, { start: s, end: to.end + (a.outer.start < to.end ? d : 0) }, TO).text)
  }
  const aFirst = a.outer.start < b.outer.start
  const t = aFirst ? cut(cut(text, b.outer, TO), a.outer, FROM) : cut(cut(text, a.outer, FROM), b.outer, TO)
  if (b.node.type === 'missing' && a.parent !== b.parent) return drop(t)
  return fill(fill(t, FROM, sourceOf(text, b.node)).text, TO, src)
}

/** 놓을 수 있는 자리인지 (끌고 있는 동안 표시하는 용도) */
export function canMove(text: string, from: Span, to: Span): boolean {
  try { const ast = parse(text, true), a = find(text, from, ast), b = find(text, to, ast); return a.node.type !== 'missing' && a.node !== b.node && !b.path.includes(a.node) } catch { return false }
}
