import { useEffect, useMemo, useRef, useState } from 'react'
import { CATALOG, argLabel } from '../core/catalog'
import type { Node } from '../core/parser'
import { rectName } from '../core/refs'
import { Arr, Ref, isErr, toText, type Scalar, type Value } from '../core/values'
import { cycle } from './Editor'
import { editPos, focusEditor, get, goto, homeSheet, replacePart, set, show, useStore, type Analysis } from './store'

const OPS: Record<string, string> = { '+': '더하기', '-': '빼기', '*': '곱하기', '/': '나누기', '^': '거듭제곱', '&': '이어 붙이기', '=': '같다', '<>': '같지 않다', '<': '작다', '>': '크다', '<=': '작거나 같다', '>=': '크거나 같다', ':': '범위', ' ': '교집합', ',': '여러 영역', '%': '백분율', '#': '분산 범위', '@': '암시적 교차' }
interface V { n: Node; label: string; note: string; kind: string; kids: { v: V; arg: string }[]; x: number; y: number; w: number; id: string }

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
      const list: Node[] = []
      const flat = (x: Node) => { if (x.type === 'binary' && x.op === n.op && '+*&,'.includes(n.op)) { flat(x.left); list.push(x.right) } else list.push(x) }
      if ('+*&,'.includes(n.op)) flat(n); else list.push(n.left, n.right)
      return mk(n.op === ' ' ? '∩' : n.op, OPS[n.op] ?? '', 'op', list.map(x => [x, '']))
    }
    case 'unary': if (n.op === '-' && n.arg.type === 'number') return mk(src, '', 'const')
      return mk(n.op, n.op === '-' ? '부호 바꾸기' : OPS[n.op], 'op', [[n.arg, '']])
    case 'postfix': return mk(n.op, OPS[n.op], 'op', [[n.arg, '']])
    case 'ref': return mk(src, '', 'ref')
    case 'name': case 'struct': return mk(src, n.type === 'name' ? '이름' : '표', 'ref')
    case 'array': return mk('배열 상수', '', 'const')
    case 'missing': return mk('(생략)', '', 'const')
    default: return mk(src, '', n.type === 'error' ? 'const bad' : 'const')
  }
}
const textW = (s: string) => { let w = 0; for (const ch of s) w += ch.charCodeAt(0) > 0x2e7f ? 12.5 : 7.4; return w }
export const clip = (s: string, max: number) => { let w = 0, i = 0; for (const ch of s) { w += ch.charCodeAt(0) > 0x2e7f ? 12.5 : 7.4; if (w > max) return s.slice(0, i) + '…'; i += ch.length } return s }
const H = 42, GAP = 14, GX = 46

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
  const xs: number[] = [8]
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
  const t = v.kind.startsWith('const') && v.n.type !== 'array' ? '' : a.trace.has(v.n) ? show(resolved(a, v.n), 26) : a.trace.size ? '계산 안 함' : ''
  cache.set(v.n, { a, t })
  return t
}

export function Tree({ a, ast }: { a: Analysis; ast: Node }) {
  const s = useStore(), [folded, setFolded] = useState<Set<string>>(new Set()), [zoom, setZoom] = useState(1)
  const root = useMemo(() => build(ast, a.text), [ast, a.text])
  const box = useRef<HTMLDivElement>(null), pan = useRef<{ x: number; y: number; l: number; t: number } | null>(null)
  // 아주 큰 수식은 깊은 부분을 접어 둔다
  useEffect(() => {
    let n = 0
    const all: [V, number][] = []
    const go = (v: V, d: number) => { n++; all.push([v, d]); v.kids.forEach(k => go(k.v, d + 1)) }
    go(root, 0)
    setFolded(n > 120 ? new Set(all.filter(([v, d]) => d === 4 && v.kids.length).map(([v]) => v.id)) : new Set())
  }, [root])
  const { nodes, width, height } = useMemo(() => layout(root, folded, a), [root, folded, a])
  const sel = s.node && nodes.find(v => v.n.start === s.node!.start && v.n.end === s.node!.end)
  useEffect(() => {
    const e = box.current!, f = (ev: WheelEvent) => { if (!ev.ctrlKey) return; ev.preventDefault(); setZoom(z => Math.min(2, Math.max(0.3, z * (ev.deltaY < 0 ? 1.1 : 0.9)))) }
    e.addEventListener('wheel', f, { passive: false })
    return () => e.removeEventListener('wheel', f)
  }, [])
  const fit = () => { const e = box.current!; setZoom(Math.min(1.2, Math.max(0.3, Math.min((e.clientWidth - 16) / width, (e.clientHeight - 16) / height)))); e.scrollTo(0, 0) }
  const toggle = (id: string) => setFolded(f => { const n = new Set(f); if (!n.delete(id)) n.add(id); return n })
  const open = (v: V) => {
    const r = a.trace.get(v.n)
    if (r instanceof Ref) goto(s.wb!.findSheet(r.sheet)!, r.r1, r.c1)
  }

  return (
    <div className="treewrap">
      <div className="zoom">
        <button title="축소" aria-label="축소" onClick={() => setZoom(z => Math.max(0.3, z / 1.2))}>−</button>
        <button title="화면에 맞추기" onClick={fit}>맞춤</button>
        <button title="확대" aria-label="확대" onClick={() => setZoom(z => Math.min(2, z * 1.2))}>+</button>
      </div>
      <div className="treebox" ref={box}
        onPointerDown={e => { if ((e.target as Element).closest('.node')) return; const b = box.current!; pan.current = { x: e.clientX, y: e.clientY, l: b.scrollLeft, t: b.scrollTop } }}
        onPointerMove={e => { const p = pan.current; if (p && e.buttons) { box.current!.scrollLeft = p.l - e.clientX + p.x; box.current!.scrollTop = p.t - e.clientY + p.y } }}
        onPointerUp={() => { pan.current = null }}>
        <svg width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} role="tree" aria-label="수식 구조">
          {nodes.flatMap(v => (folded.has(v.id) ? [] : v.kids).map(k => {
            const x1 = v.x + v.w, y1 = v.y + H / 2, x2 = k.v.x, y2 = k.v.y + H / 2, off = !a.trace.has(k.v.n) && a.trace.size > 0
            return <g key={k.v.id} className={'edge' + (off ? ' off' : '')}>
              <path d={`M${x1} ${y1}C${x1 + 26} ${y1} ${x1 + 14} ${y2} ${x1 + 40} ${y2}L${x2} ${y2}`} />
              {k.arg && <text x={x2 - 6} y={y2 - 5} textAnchor="end">{clip(k.arg, 74)}</text>}
            </g>
          }))}
          {nodes.map(v => {
            const off = !a.trace.has(v.n) && a.trace.size > 0, val = valueText(a, v), raw = a.trace.get(v.n), bad = isErr(raw as Scalar) || (raw instanceof Ref && /^#/.test(val))
            return (
              <g key={v.id} transform={`translate(${v.x} ${v.y})`} className={`node k-${v.kind}${off ? ' off' : ''}${bad ? ' bad' : ''}${sel === v ? ' on' : ''}`} role="treeitem" tabIndex={0} aria-label={`${v.label} ${v.note} ${val}`}
                onClick={() => set({ node: sel === v ? null : { start: v.n.start, end: v.n.end } })} onDoubleClick={() => open(v)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); set({ node: { start: v.n.start, end: v.n.end } }) } }}>
                <title>{a.text.slice(v.n.start, v.n.end)}{v.kind === 'ref' ? '\n두 번 클릭하면 셀로 이동' : ''}</title>
                <rect width={v.w} height={H} rx={v.kind === 'op' ? 21 : 5} />
                <text x={v.w / 2} y={val ? 17 : 26} textAnchor="middle" className="lb">{clip(v.label, v.note ? 158 - textW(v.note) : 164)}{v.note && <tspan className="note" dx="6">{v.note}</tspan>}</text>
                {val && <text x={v.w / 2} y={33} textAnchor="middle" className="vl">{clip(val, 164)}</text>}
                {v.kids.length > 0 && <g className="fold" role="button" aria-label={folded.has(v.id) ? '펼치기' : '접기'} transform={`translate(${v.w} ${H / 2})`} onClick={e => { e.stopPropagation(); toggle(v.id) }}><circle r="7" /><path d={folded.has(v.id) ? 'M-3.5 0h7M0-3.5v7' : 'M-3.5 0h7'} /></g>}
              </g>
            )
          })}
        </svg>
      </div>
      {!a.known && <p className="warnmsg">일부를 계산하지 못했습니다: {a.why}</p>}
      <Inspector key={sel ? `${sel.n.start}-${sel.n.end}` : 'none'} v={sel ?? null} a={a} />
    </div>
  )
}

function Inspector({ v, a }: { v: V | null; a: Analysis }) {
  const s = useStore(), src = v ? a.text.slice(v.n.start, v.n.end) : '', [edit, setEdit] = useState(src)
  useEffect(() => setEdit(src), [src])
  if (!v) return <div className="inspect dim">항목을 클릭하면 자세한 내용을 보고 그 부분만 고칠 수 있습니다.</div>
  const n = v.n, info = n.type === 'func' ? CATALOG.get(n.name) : undefined, val = resolved(a, n), ref = a.trace.get(n)
  const span = { start: n.start, end: n.end }
  const change = (t: string) => { if (t.trim() && t !== src) { replacePart(span, t); focusEditor() } }
  const swap = get().wb && n.type === 'ref'
  return (
    <div className="inspect">
      <div className="ihead">
        <b>{info ? info.syntax : v.kind === 'op' ? `${v.label} ${v.note}` : src.length > 60 ? src.slice(0, 60) + '…' : src}</b>
        {info && <span> {info.desc}</span>}
        {ref instanceof Ref && <button className="link" onClick={() => goto(s.wb!.findSheet(ref.sheet)!, ref.r1, ref.c1)}>{ref.sheet}!{rectName(ref)}(으)로 이동</button>}
      </div>
      {val instanceof Arr ? <ArrTable v={val} /> : !v.kind.startsWith('const') && <div>값 <b className={isErr(val as Scalar) ? 'errtxt' : ''}>{val === undefined ? '조건에 해당하지 않아 계산하지 않음' : show(val, 300)}</b></div>}
      <form onSubmit={e => { e.preventDefault(); change(edit) }}>
        <input value={edit} spellCheck={false} aria-label="이 부분의 수식" onChange={e => setEdit(e.target.value)} />
        <button disabled={edit === src || !edit.trim()}>이 부분 바꾸기</button>
      </form>
      <div className="row">
        {swap && <button onClick={() => change(src.slice(0, src.lastIndexOf('!') + 1) + cycle(src.slice(src.lastIndexOf('!') + 1)))}>$ 고정 전환</button>}
        {n.type === 'func' && n.name === 'IFERROR'
          ? <button onClick={() => change(a.text.slice(n.args[0].start, n.args[0].end))}>IFERROR 벗기기</button>
          : v.kind !== 'const' && <button onClick={() => change(`IFERROR(${src},"")`)}>IFERROR로 감싸기</button>}
        {v.kind !== 'const' && v.kind !== 'ref' && !(n.type === 'func' && n.name === 'ROUND') && <button onClick={() => change(`ROUND(${src},0)`)}>ROUND로 감싸기</button>}
      </div>
    </div>
  )
}

function ArrTable({ v }: { v: Arr }) {
  const R = 8, C = 6
  return (
    <div className="arr"><table><tbody>{v.rows.slice(0, R).map((r, i) => <tr key={i}>{r.slice(0, C).map((x, j) => <td key={j} className={isErr(x) ? 'errtxt' : typeof x === 'number' ? 'n' : ''}>{x === null ? <i>빈 셀</i> : String(toText(x))}</td>)}</tr>)}</tbody></table>
      <small>{v.h}행 {v.w}열{(v.h > R || v.w > C) && ' 중 일부'}</small></div>
  )
}
