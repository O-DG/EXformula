import { useMemo, useState } from 'react'
import { rectName, type Rect } from '../core/refs'
import { Arr, Ref, isErr } from '../core/values'
import type { Cell, Sheet, Workbook } from '../core/workbook'
import { clip } from './Tree'
import { cellText, get, goto, show, useStore } from './store'

interface Box { id: string; sheet: Sheet; rect: Rect; depth: number; cell?: Cell; y: number; more?: number }
const W = 172, H = 50, GX = 60, GY = 12, LIMIT = 10

function buildGraph(wb: Workbook, sheet: Sheet, row: number, col: number, levels: number) {
  const boxes = new Map<string, Box>(), edges: [string, string][] = [], keyOf = (s: Sheet, r: Rect) => s.name + '!' + rectName(r)
  const one = (r: Rect) => r.r1 === r.r2 && r.c1 === r.c2
  const add = (s: Sheet, rect: Rect, depth: number) => {
    const id = keyOf(s, rect)
    let b = boxes.get(id)
    if (b) return { b, fresh: false }
    b = { id, sheet: s, rect: { r1: rect.r1, c1: rect.c1, r2: rect.r2, c2: rect.c2 }, depth, y: 0, cell: one(rect) ? s.get(rect.r1, rect.c1) : undefined }
    boxes.set(id, b)
    return { b, fresh: true }
  }
  const root = add(sheet, { r1: row, c1: col, r2: row, c2: col }, 0).b
  const more = (at: Box, dir: number, n: number) => {
    const id = `${at.id}|more${dir}`
    boxes.set(id, { id, sheet: at.sheet, rect: at.rect, depth: at.depth + dir, y: 0, more: n })
    edges.push(dir < 0 ? [id, at.id] : [at.id, id])
  }
  // 앞쪽(참조하는 셀)
  let cur = [root]
  for (let d = 1; d <= levels; d++) {
    const next: Box[] = []
    for (const b of cur) {
      const c = b.cell
      if (!c?.formula) continue
      const seen = new Set<string>(), deps = wb.deps(c).filter(x => { const k = keyOf(x.sheet, x); return seen.has(k) ? false : (seen.add(k), true) })
      for (const x of deps.slice(0, LIMIT)) { const { b: n, fresh } = add(x.sheet, x, -d); edges.push([n.id, b.id]); if (fresh) next.push(n) }
      if (deps.length > LIMIT) more(b, -1, deps.length - LIMIT)
    }
    cur = next
  }
  // 뒤쪽(영향을 받는 셀)
  cur = [root]
  for (let d = 1; d <= levels; d++) {
    const next: Box[] = []
    for (const b of cur) {
      if (!one(b.rect)) continue
      const list = [...wb.dependents(b.cell ?? { sheet: b.sheet, row: b.rect.r1, col: b.rect.c1 })]
      for (const c of list.slice(0, LIMIT)) { const { b: n, fresh } = add(c.sheet, { r1: c.row, c1: c.col, r2: c.row, c2: c.col }, d); edges.push([b.id, n.id]); if (fresh) next.push(n) }
      if (list.length > LIMIT) more(b, 1, list.length - LIMIT)
    }
    cur = next
  }
  const cols = new Map<number, Box[]>()
  for (const b of boxes.values()) { if (!cols.has(b.depth)) cols.set(b.depth, []); cols.get(b.depth)!.push(b) }
  const min = Math.min(...cols.keys()), max = Math.max(...cols.keys()), tall = Math.max(...[...cols.values()].map(l => l.length)), height = tall * (H + GY) + 40
  for (const l of cols.values()) { const top = 30 + (height - 40 - l.length * (H + GY)) / 2; l.forEach((b, i) => { b.y = top + i * (H + GY) }) }
  return { boxes, edges, min, max, height, width: (max - min + 1) * (W + GX) + 10, root }
}

export function DepGraph() {
  const s = useStore(), wb = s.wb!, [levels, setLevels] = useState(2), { row, col } = s.sel
  const g = useMemo(() => buildGraph(wb, s.sheet!, row, col, levels), [wb, s.sheet, row, col, levels, s.tick])
  const x = (b: Box) => (b.depth - g.min) * (W + GX) + 10
  const value = (b: Box) => {
    if (b.cell || (b.rect.r1 === b.rect.r2 && b.rect.c1 === b.rect.c2)) return cellText(wb, b.cell) || '(빈 셀)'
    if ((b.rect.r2 - b.rect.r1) * (b.rect.c2 - b.rect.c1 + 1) > 5000) return `${(b.rect.r2 - b.rect.r1 + 1).toLocaleString()}행`
    const v = wb.evaluator({ sheet: b.sheet, row: 0, col: 0 }, true).deref(new Ref(b.sheet.name, b.rect.r1, b.rect.c1, b.rect.r2, b.rect.c2))
    return v instanceof Arr ? show(v, 16) : show(v)
  }
  const cut = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + '…' : t)
  return (
    <div className="graph">
      <div className="row">
        <label>단계 <select value={levels} onChange={e => setLevels(+e.target.value)}>{[1, 2, 3, 4].map(n => <option key={n}>{n}</option>)}</select></label>
        <span className="dim">왼쪽은 이 셀이 참조하는 곳, 오른쪽은 이 셀을 쓰는 곳입니다. 클릭하면 이동합니다.</span>
      </div>
      {g.boxes.size === 1 ? <div className="empty"><p>다른 셀과 연결되어 있지 않습니다.</p></div> :
        <div className="gscroll"><svg width={g.width} height={g.height}>
          <defs><marker id="ar" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L8 4L0 8z" /></marker></defs>
          {g.edges.map(([a, b], i) => {
            const p = g.boxes.get(a)!, q = g.boxes.get(b)!, x1 = x(p) + W, y1 = p.y + H / 2, x2 = x(q), y2 = q.y + H / 2, back = x2 <= x1 - W
            return <path key={i} className={'dep' + (back ? ' back' : '')} markerEnd="url(#ar)" d={back ? `M${x1 - W / 2} ${p.y}C${x1 - W / 2} ${p.y - 40} ${x2 + W / 2} ${q.y - 40} ${x2 + W / 2} ${q.y}` : `M${x1} ${y1}C${x1 + 30} ${y1} ${x2 - 30} ${y2} ${x2} ${y2}`} />
          })}
          {[...g.boxes.values()].map(b => b.more ? <text key={b.id} x={x(b) + 8} y={b.y + H / 2 + 4} className="moretxt">외 {b.more.toLocaleString()}개</text> : (
            <g key={b.id} transform={`translate(${x(b)} ${b.y})`} className={'gbox' + (b === g.root ? ' root' : '') + (b.cell?.formula ? ' fx' : '') + (isErr(b.cell?.value ?? null) ? ' bad' : '') + (b.cell && wb.circular.has(b.cell) ? ' bad' : '')} tabIndex={0} role="button"
              onClick={() => goto(b.sheet, b.rect.r1, b.rect.c1)} onKeyDown={e => { if (e.key === 'Enter') goto(b.sheet, b.rect.r1, b.rect.c1) }}>
              <title>{b.id}{b.cell?.formula ? '\n' + b.cell.formula : ''}</title>
              <rect width={W} height={H} rx="5" />
              <text x="9" y="17" className="lb">{b.sheet === get().sheet ? '' : cut(b.sheet.name, 10) + '!'}{rectName(b.rect)}</text>
              <text x={W - 9} y="17" textAnchor="end" className="vl">{cut(value(b), 13)}</text>
              <text x="9" y="38" className="fm">{clip(b.cell?.formula ?? (b.cell || b.rect.r1 !== b.rect.r2 || b.rect.c1 !== b.rect.c2 ? (b.cell ? '입력값' : '범위') : '빈 셀'), W - 26)}</text>
            </g>
          ))}
        </svg></div>}
    </div>
  )
}
