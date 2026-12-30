import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { argLabel } from '../core/catalog'
import * as ed from '../core/edit'
import { OPERATORS } from '../core/help'
import { hasHole, isHole, type Node } from '../core/parser'
import { Ref, isErr, type Scalar, type Value } from '../core/values'
import { dropRef, startDrag, useDrag, type Payload } from './dnd'
import { Inspector } from './Inspector'
import { OpBar, Palette, Picker, type PickAt } from './Palette'
import { cancel, commit, edit, editPos, editorRef, get, gridRef, homeSheet, selectNode, set, show, toast, useStore, type Analysis } from './store'

export interface V { n: Node; label: string; note: string; kind: string; kids: { v: V; arg: string }[]; x: number; y: number; w: number; id: string }

function build(n: Node, text: string, id = '0'): V {
  while (n.type === 'paren') n = n.arg
  const mk = (label: string, note: string, kind: string, kids: [Node, string][] = []): V =>
    ({ n, label, note, kind, x: 0, y: 0, w: 0, id, kids: kids.map(([c, arg], i) => ({ v: build(c, text, `${id}.${i}`), arg })) })
  const src = text.slice(n.start, n.end)
  switch (n.type) {
    case 'func': return mk(n.name, '', 'fn', n.args.map((a, i) => [a, argLabel(n.name, i)]))
    case 'call': return mk('호출', '', 'fn', [[n.callee, '함수'], ...n.args.map((a, i): [Node, string] => [a, `인수 ${i + 1}`])])
    case 'binary': {
      // a+b+c처럼 같은 연산이 이어지면 한 노드로 편다
      const list = ed.operands(n)
      return mk(n.op === ' ' ? '∩' : n.op, OPERATORS[n.op]?.name ?? '', 'op', list.map(x => [x, '']))
    }
    case 'unary': if (n.op === '-' && n.arg.type === 'number') return mk(src, '', 'const')
      return mk(n.op, n.op === '-' ? '부호 바꾸기' : OPERATORS[n.op]?.name ?? '', 'op', [[n.arg, '']])
    case 'postfix': return mk(n.op, OPERATORS[n.op]?.name ?? '', 'op', [[n.arg, '']])
    case 'ref': return mk(src, '', 'ref')
    case 'name': case 'struct': return mk(src, n.type === 'name' ? '이름' : '표', 'ref')
    case 'array': return mk('배열 상수', '', 'const')
    case 'missing': return mk(isHole(n) ? '빈 칸' : '생략', '', isHole(n) ? 'slot need' : 'slot')
    default: return mk(src, '', n.type === 'error' ? 'const bad' : 'const')
  }
}
const textW = (s: string) => { let w = 0; for (const ch of s) w += ch.charCodeAt(0) > 0x2e7f ? 12.5 : 7.4; return w }
export const clip = (s: string, max: number) => { let w = 0, i = 0; for (const ch of s) { w += ch.charCodeAt(0) > 0x2e7f ? 12.5 : 7.4; if (w > max) return s.slice(0, i) + '…'; i += ch.length } return s }
const H = 42, GAP = 20, GX = 60

function layout(root: V, folded: Set<string>, a: Analysis) {
  const nodes: V[] = [], colW: number[] = []
  let y = 0
  const place = (v: V, d: number) => {
    nodes.push(v)
    v.w = Math.min(190, Math.max(58, 22 + Math.max(textW(clip(v.label, 164)) + (v.note ? textW(v.note) + 10 : 0), Math.min(164, textW(valueText(a, v))))))
    colW[d] = Math.max(colW[d] ?? 0, v.w)
    const ks = folded.has(v.id) ? [] : v.kids
    if (!ks.length) { v.y = y; y += H + GAP; return }
    ks.forEach(k => place(k.v, d + 1))
    v.y = (ks[0].v.y + ks[ks.length - 1].v.y) / 2
  }
  place(root, 0)
  const xs: number[] = [34]
  colW.forEach((w, i) => { xs[i + 1] = xs[i] + w + GX + 44 })
  const setX = (v: V, d: number) => { v.x = xs[d]; if (!folded.has(v.id)) v.kids.forEach(k => setX(k.v, d + 1)) }
  setX(root, 0)
  return { nodes, width: xs[colW.length], height: y + 10 }
}
/** 참조는 가리키는 값을, 나머지는 계산 결과를 보여준다 */
export function resolved(a: Analysis, n: Node): Value | undefined {
  const v = a.trace.get(n), s = get()
  if (!(v instanceof Ref) || !s.wb) return v
  const e = s.wb.evaluator({ sheet: homeSheet(s)!, ...editPos(s) }, true)
  return (v.r2 - v.r1) * (v.c2 - v.c1 + 1) > 50000 ? v : e.deref(v)
}
const cache = new WeakMap<Node, { a: Analysis; t: string }>()
function valueText(a: Analysis, v: V): string {
  const hit = cache.get(v.n)
  if (hit?.a === a) return hit.t
  const t = v.n.type === 'missing' ? '' : hasHole(v.n) ? '미완성' : v.kind.startsWith('const') && v.n.type !== 'array' ? '' : a.trace.has(v.n) ? show(resolved(a, v.n), 26) : a.trace.size ? '계산 안 함' : ''
  cache.set(v.n, { a, t })
  return t
}

/** 이 노드가 어떤 함수의 몇 번째 인수인지 */
function parentArg(root: V, id: string): { name: string; arg: number } | null {
  const steps = id.split('.').slice(1).map(Number)
  let v = root, out: { name: string; arg: number } | null = null
  for (const k of steps) { out = v.n.type === 'func' ? { name: v.n.name, arg: k } : out; v = v.kids[k].v }
  return out
}

/** frozen: 입력 중인 수식을 아직 해석할 수 없어 마지막으로 해석한 구조를 보여주는 상태 */
export function Tree({ a, ast, frozen }: { a: Analysis; ast: Node; frozen?: string }) {
  const s = useStore(), drag = useDrag(), [folded, setFolded] = useState<Set<string>>(new Set()), [zoom, setZoom] = useState(1)
  const [showPal, setShowPal] = useState(() => localStorage.getItem('palette') !== '0')
  const [picker, setPicker] = useState<(PickAt & { target: ed.Span; act: 'put' | 'wrap' | 'replace' | 'fn' }) | null>(null)
  const text = a.text, root = useMemo(() => build(ast, text), [ast, text])
  const box = useRef<HTMLDivElement>(null), pan = useRef<{ x: number; y: number; l: number; t: number } | null>(null)
  const ran = a.trace.size > 0 && !hasHole(ast) // 빈 칸이 있으면 어느 분기로 갈지 아직 알 수 없다
  const pos = editPos(s), cellId = `${homeSheet(s)?.name}!${pos.row},${pos.col}`
  // 아주 큰 수식은 깊은 부분을 접어 둔다. 편집하는 동안에는 접은 상태를 바꾸지 않는다
  useEffect(() => {
    let n = 0
    const all: [V, number][] = []
    const go = (v: V, d: number) => { n++; all.push([v, d]); v.kids.forEach(k => go(k.v, d + 1)) }
    go(root, 0)
    setFolded(n > 120 ? new Set(all.filter(([v, d]) => d === 4 && v.kids.length).map(([v]) => v.id)) : new Set())
    setPicker(null)
  }, [cellId])
  const { nodes, width, height } = useMemo(() => layout(root, folded, a), [root, folded, a])
  const byId = useMemo(() => new Map(nodes.map(v => [v.id, v])), [nodes])
  const same = (v: V, q: ed.Span | null) => !!q && v.n.start === q.start && v.n.end === q.end
  const sel = nodes.find(v => same(v, s.node)) ?? null
  // 수식란에서 커서가 있는 부분
  const typing = document.activeElement === editorRef.current && !s.node
  const caret = typing ? nodes.filter(v => v.n.start <= s.caret && s.caret <= v.n.end).sort((x, y) => x.n.end - x.n.start - (y.n.end - y.n.start))[0] : undefined

  // 접힌 곳에 있는 노드가 선택되면 펼친다
  useEffect(() => {
    if (!s.node || sel) return
    const open = new Set(folded)
    const go = (v: V): boolean => same(v, s.node) || v.kids.some(k => go(k.v) && (open.delete(v.id), true))
    if (go(root) && open.size !== folded.size) setFolded(open)
  }, [s.node, root])
  useLayoutEffect(() => { if (sel) box.current?.querySelector(`[data-id="${sel.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [sel?.id])
  useEffect(() => {
    const e = box.current!, f = (ev: WheelEvent) => { if (!ev.ctrlKey) return; ev.preventDefault(); setZoom(z => Math.min(2, Math.max(0.3, z * (ev.deltaY < 0 ? 1.1 : 0.9)))) }
    e.addEventListener('wheel', f, { passive: false })
    return () => e.removeEventListener('wheel', f)
  }, [])
  const fit = () => { const e = box.current!; setZoom(Math.min(1.2, Math.max(0.3, Math.min((e.clientWidth - 16) / width, (e.clientHeight - 16) / height)))); e.scrollTo(0, 0) }
  const toggle = (id: string) => setFolded(f => { const n = new Set(f); if (!n.delete(id)) n.add(id); return n })
  const refocus = () => box.current?.focus({ preventScroll: true })

  const run = (f: () => ed.Edited | null, seek = false) => { if (frozen) { toast('수식의 오류를 먼저 고치세요.', true); return } if (edit(f, seek)) refocus() }
  const insert = (item: ed.Item) => {
    const t = s.node ?? (root.n.type === 'missing' ? root.n : null)
    if (!t) { toast('넣을 곳을 먼저 클릭하세요. 원하는 자리로 끌어다 놓아도 됩니다.'); return }
    run(() => ed.put(text, t, item), true)
  }
  const openPicker = (el: Element | null, v: V, act: 'put' | 'wrap' | 'replace' | 'fn') => {
    if (!el || frozen) return
    const r = el.getBoundingClientRect()
    setPicker({ x: r.left, y: r.bottom + 6, target: { start: v.n.start, end: v.n.end }, act, mode: act === 'put' ? 'fill' : act === 'replace' ? 'edit' : act, initial: act === 'replace' ? text.slice(v.n.start, v.n.end) : '',
      title: act === 'wrap' ? `${clip(v.label, 120)} 바깥에 넣을 함수` : act === 'fn' ? `${v.label} 대신 쓸 함수` : act === 'put' ? '빈 칸 채우기' : '이 부분 고치기' })
  }
  const elOf = (id: string) => box.current?.querySelector(`[data-id="${id}"]`) ?? null
  const picked = (i: ed.Item) => {
    const p = picker!
    setPicker(null)
    run(() => (p.act === 'wrap' ? ed.wrap(text, p.target, i) : p.act === 'fn' && i.kind === 'fn' ? ed.changeFunction(text, p.target, i.name) : p.act === 'replace' ? ed.replace(text, p.target, ed.itemText(i)) : ed.put(text, p.target, i)), i.kind !== 'text')
  }
  const closePicker = useCallback(() => setPicker(null), [])
  const click = (v: V) => {
    if (frozen) return
    if (v.n.type === 'missing') { selectNode(text, v.n); openPicker(elOf(v.id), v, 'put'); return }
    selectNode(text, v.n, sel === v)
    refocus()
  }

  // 끌어다 놓기: n=노드, w=노드 바로 바깥, a=마지막 인수, del=지우기
  dropRef.accepts = (p, target) => {
    if (frozen) return false
    if (target === 'del') return !!p.node
    const v = byId.get(target.slice(2))
    if (!v) return false
    if (target[0] === 'w') return !!p.item && p.item.kind !== 'text'
    if (target[0] === 'a') return !p.node || (ed.canMove(text, p.node, v.n) && !same(v, p.node))
    return !p.node || ed.canMove(text, p.node, v.n)
  }
  dropRef.drop = (p: Payload, target, copy) => {
    if (target === 'del') { run(() => ed.remove(text, p.node!)); return }
    const v = byId.get(target.slice(2))!
    if (p.node) { run(() => ed.move(text, p.node!, v.n, target[0] === 'a' ? 'arg' : 'node', copy)); return }
    const i = p.item!
    run(() => (target[0] === 'w' ? ed.wrap(text, v.n, i) : target[0] === 'a' ? ed.append(text, v.n, ed.itemText(i)) : ed.put(text, v.n, i)), i.kind !== 'text')
  }

  const key = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || frozen) return
    const go = (v: V | undefined) => { e.preventDefault(); if (v) selectNode(text, v.n) }
    const up = sel && byId.get(sel.id.slice(0, sel.id.lastIndexOf('.')))
    const sib = (d: number) => { const l = nodes.filter(v => v.x === sel?.x).sort((x, y) => x.y - y.y); return l[l.indexOf(sel!) + d] }
    if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); if (commit()) gridRef.current?.focus() }
    else if (e.key === 'Escape') { if (s.draft !== null) { e.preventDefault(); cancel() } else set({ node: null }) }
    else if (!sel) { if (/^Arrow/.test(e.key)) go(nodes[0]) }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (!isHole(sel.n) || sel.id !== '0') run(() => ed.remove(text, sel.n)) }
    else if (e.key === 'Enter' || e.key === 'F2') { e.preventDefault(); openPicker(elOf(sel.id), sel, sel.n.type === 'missing' ? 'put' : 'replace') }
    else if (e.key === 'ArrowLeft') go(up || undefined)
    else if (e.key === 'ArrowRight') go(folded.has(sel.id) ? undefined : sel.kids[0]?.v)
    else if (e.key === 'ArrowDown') go(sib(1))
    else if (e.key === 'ArrowUp') go(sib(-1))
  }

  const plus = (id: string, x: number, y: number, title: string, act: (el: Element) => void) => (
    <g className={'plus' + (drag?.over === id ? ' over' : '')} data-drop={id} role="button" aria-label={title} transform={`translate(${x} ${y})`} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); act(e.currentTarget) }}>
      <title>{title}</title><circle r="10" className="hit" /><circle r="6.5" /><path d="M-3 0h6M0-3v6" />
    </g>
  )

  return (
    <div className="treewrap">
      <div className="treebar">
        <button aria-pressed={showPal} title="함수 목록 보이기/숨기기" onClick={() => { localStorage.setItem('palette', showPal ? '0' : '1'); setShowPal(!showPal) }}>함수 목록</button>
        <OpBar insert={insert} />
        <div className="zoom">
          <button title="축소" aria-label="축소" onClick={() => setZoom(z => Math.max(0.3, z / 1.2))}>−</button>
          <button title="화면에 맞추기" onClick={fit}>맞춤</button>
          <button title="확대" aria-label="확대" onClick={() => setZoom(z => Math.min(2, z * 1.2))}>+</button>
        </div>
      </div>
      <div className="tree2">
        {showPal && <Palette insert={insert} />}
        <div className={'treearea' + (drag ? ' dragging' : '') + (frozen ? ' frozen' : '')}>
          <div className="treebox" ref={box} tabIndex={0} onKeyDown={key}
            onPointerDown={e => { if ((e.target as Element).closest('.node,.plus')) return; const b = box.current!; pan.current = { x: e.clientX, y: e.clientY, l: b.scrollLeft, t: b.scrollTop } }}
            onPointerMove={e => { const p = pan.current; if (p && e.buttons) { box.current!.scrollLeft = p.l - e.clientX + p.x; box.current!.scrollTop = p.t - e.clientY + p.y } }}
            onPointerUp={() => { pan.current = null }}>
            <svg width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} role="tree" aria-label="수식 구조">
              {!frozen && root.n.type !== 'missing' && <g className="edge"><path d={`M8 ${root.y + H / 2}H${root.x}`} />{plus('w:0', 14, root.y + H / 2, '전체를 함수로 감싸기', el => openPicker(el, root, 'wrap'))}</g>}
              {nodes.flatMap(v => (folded.has(v.id) ? [] : v.kids).map(k => {
                const x1 = v.x + v.w, y1 = v.y + H / 2, x2 = k.v.x, y2 = k.v.y + H / 2, off = !a.trace.has(k.v.n) && ran
                return <g key={k.v.id} className={'edge' + (off ? ' off' : '')}>
                  <path d={`M${x1} ${y1}C${x1 + 26} ${y1} ${x1 + 14} ${y2} ${x1 + 40} ${y2}L${x2} ${y2}`} />
                  {k.arg && <text x={x2 - 21} y={y2 - 5} textAnchor="end">{clip(k.arg, 76)}</text>}
                  {!frozen && k.v.n.type !== 'missing' && plus('w:' + k.v.id, x2 - 11, y2, '중간에 함수 넣기', el => openPicker(el, k.v, 'wrap'))}
                </g>
              }))}
              {nodes.map(v => {
                const off = !a.trace.has(v.n) && ran, val = valueText(a, v), raw = a.trace.get(v.n), bad = !hasHole(v.n) && (isErr(raw as Scalar) || (raw instanceof Ref && /^#/.test(val))), over = drag?.over === 'n:' + v.id
                const add = !frozen && ed.canAppend(v.n)
                return (
                  <g key={v.id} data-id={v.id} data-drop={'n:' + v.id} transform={`translate(${v.x} ${v.y})`} className={`node k-${v.kind}${off ? ' off' : ''}${bad ? ' err' : ''}${sel === v ? ' on' : ''}${caret === v ? ' caret' : ''}${over ? ' over' : ''}${drag?.node && same(v, drag.node) ? ' lifted' : ''}`} role="treeitem" aria-selected={sel === v} aria-label={`${v.label} ${v.note} ${val}`}
                    onPointerDown={e => { if (!frozen && v.n.type !== 'missing') startDrag(e, { label: clip(text.slice(v.n.start, v.n.end), 200), node: { start: v.n.start, end: v.n.end } }) }}
                    onClick={() => click(v)} onDoubleClick={e => { if (v.n.type !== 'missing') openPicker(e.currentTarget, v, 'replace') }}>
                    <title>{text.slice(v.n.start, v.n.end)}</title>
                    <rect width={v.w} height={H} rx={v.kind === 'op' ? 21 : 5} />
                    <text x={v.w / 2} y={val ? 17 : 26} textAnchor="middle" className="lb">{clip(v.label, v.note ? 158 - textW(v.note) : 164)}{v.note && <tspan className="note" dx="6">{v.note}</tspan>}</text>
                    {val && <text x={v.w / 2} y={33} textAnchor="middle" className="vl">{clip(val, 164)}</text>}
                    {v.kids.length > 0 && <g className="fold" role="button" aria-label={folded.has(v.id) ? '펼치기' : '접기'} transform={`translate(${v.w} ${H / 2})`} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); toggle(v.id) }}><circle r="7" /><path d={folded.has(v.id) ? 'M-3.5 0h7M0-3.5v7' : 'M-3.5 0h7'} /></g>}
                    {add && plus('a:' + v.id, v.w / 2, H + 4, v.n.type === 'func' ? `인수 추가: ${argLabel(v.n.name, v.n.args.length)}` : '항 추가', () => run(() => ed.append(text, v.n), true))}
                  </g>
                )
              })}
            </svg>
          </div>
          {drag?.node && <div className={'trash' + (drag.over === 'del' ? ' over' : '')} data-drop="del">여기에 놓으면 삭제</div>}
        </div>
      </div>
      {frozen ? <p className="warnmsg">{frozen} 고치면 구조가 다시 표시됩니다.</p>
        : hasHole(ast) ? s.draft !== null && <p className="warnmsg">빈 칸을 모두 채우면 적용할 수 있습니다.</p>
        : !a.known && <p className="warnmsg">일부를 계산하지 못했습니다: {a.why}</p>}
      {(!frozen || s.help) && <Inspector key={cellId} v={sel} a={a} parent={sel && parentArg(root, sel.id)} insert={insert} pick={m => sel && openPicker(elOf(sel.id), sel, m)} />}
      {picker && <Picker key={`${picker.act}${picker.target.start}`} at={picker} onPick={picked} onClose={closePicker} />}
      {drag && <div className="ghost" style={{ left: drag.x + 12, top: drag.y + 10 }}>{drag.label}{drag.copy && drag.node && ' (복사)'}</div>}
    </div>
  )
}
