import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { MAX_COL, MAX_ROW, cellKey, colName, rectName, type Rect } from '../core/refs'
import { isErr } from '../core/values'
import type { Severity } from '../core/lint'
import { startDrag } from './dnd'
import {
  canPoint, cellInput, cellText, clearCells, commit, copy, currentText, editPos, fill, focusEditor, get, gridRef, homeSheet, paste, pointTo, refColors, refFor, restore, select, selRect, setDraft, snap, useStore, type Snap,
} from './store'

const RH = 24, HH = 24, HW = 52

export function Grid() {
  const s = useStore(), sheet = s.sheet!, wb = s.wb!
  const [view, setView] = useState({ top: 0, left: 0, w: 800, h: 500 })
  const anchor = useRef<{ row: number; col: number; mode: 'select' | 'point' | 'lift'; before?: Snap } | null>(null)

  const rows = Math.min(MAX_ROW, Math.max(100, sheet.maxRow + 40, s.sel.row + 20)), cols = Math.min(MAX_COL, Math.max(26, sheet.maxCol + 6, s.sel.col + 4))
  const xs = useMemo(() => {
    const a = [0]
    for (let c = 0; c < cols; c++) { const w = sheet.widths.get(c); a.push(a[c] + (w === undefined ? 72 : w === 0 ? 0 : Math.max(20, Math.min(420, Math.round(w * 7.4 + 6))))) }
    return a
  }, [sheet, cols])
  const colAt = (x: number) => { let lo = 0, hi = cols - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (xs[m] <= x) lo = m; else hi = m - 1 } return lo }

  useLayoutEffect(() => {
    const e = gridRef.current!, f = () => setView({ top: e.scrollTop, left: e.scrollLeft, w: e.clientWidth, h: e.clientHeight })
    f()
    const o = new ResizeObserver(f); o.observe(e)
    return () => o.disconnect()
  }, [])
  // 선택한 셀이 보이도록 스크롤
  useEffect(() => {
    const e = gridRef.current!, r = s.sel.row2, c = Math.min(s.sel.col2, cols - 1), y = r * RH, x = xs[c], w = xs[c + 1] - x
    if (y < e.scrollTop) e.scrollTop = y
    else if (y + RH > e.scrollTop + e.clientHeight - HH) e.scrollTop = y + RH - e.clientHeight + HH
    if (x < e.scrollLeft) e.scrollLeft = x
    else if (x + w > e.scrollLeft + e.clientWidth - HW) e.scrollLeft = Math.min(x, x + w - e.clientWidth + HW)
  }, [s.sel, sheet, xs, cols])

  const marks = useMemo(() => {
    const m = new Map<number, Severity>(), rank = { error: 3, warning: 2, info: 1 }
    for (const i of s.issues) if (i.rule.severity !== 'info') for (const c of i.cells) if (c.sheet === sheet) { const k = cellKey(c.row, c.col), v = m.get(k); if (!v || rank[v] < rank[i.rule.severity]) m.set(k, i.rule.severity) }
    return m
  }, [s.issues, sheet])

  const text = currentText(s), home = homeSheet(s)!
  const refs = useMemo(() => refColors(text).filter(r => (r.sheet === undefined ? home : wb.findSheet(r.sheet)) === sheet), [text, home, sheet, wb])
  const r1 = Math.max(0, Math.floor(view.top / RH) - 2), r2 = Math.min(rows - 1, Math.ceil((view.top + view.h) / RH) + 2)
  const c1 = Math.max(0, colAt(view.left) - 1), c2 = Math.min(cols - 1, colAt(view.left + view.w) + 1)
  const sel = selRect(s.sel), ep = editPos(s), editingHere = s.draft !== null && home === sheet
  const box = (q: Rect) => { const a = Math.min(q.c1, cols), b = Math.min(q.c2, cols - 1); return { left: HW + xs[a], top: HH + q.r1 * RH, width: xs[b + 1] - xs[a], height: (Math.min(q.r2, rows - 1) - q.r1 + 1) * RH } }

  const hit = (e: { clientX: number; clientY: number }) => {
    const g = gridRef.current!, b = g.getBoundingClientRect(), x = e.clientX - b.left - HW + g.scrollLeft, y = e.clientY - b.top - HH + g.scrollTop
    return { row: Math.max(0, Math.min(rows - 1, Math.floor(y / RH))), col: colAt(Math.max(0, x)), head: e.clientY - b.top < HH ? 'col' : e.clientX - b.left < HW ? 'row' : null }
  }
  const down = (e: React.PointerEvent) => {
    const g = gridRef.current!
    if (e.button !== 0 || e.clientX - g.getBoundingClientRect().left > g.clientWidth || e.clientY - g.getBoundingClientRect().top > g.clientHeight) return
    const h = hit(e), full: Rect = h.head === 'col' ? { r1: 0, r2: MAX_ROW - 1, c1: h.col, c2: h.col } : h.head === 'row' ? { r1: h.row, r2: h.row, c1: 0, c2: MAX_COL - 1 } : { r1: h.row, r2: h.row, c1: h.col, c2: h.col }
    if (get().draft !== null) {
      e.preventDefault()
      if (canPoint()) { const before = snap(); pointTo(full); if (!h.head) { anchor.current = { ...h, mode: 'point', before }; g.setPointerCapture(e.pointerId) } return }
      if (get().tab === 'tree' && !h.head) { anchor.current = { ...h, mode: 'lift' }; g.setPointerCapture(e.pointerId); return }
      if (!commit()) return
    }
    if (h.head) { select(h.head === 'row' ? h.row : 0, h.head === 'col' ? h.col : 0); select(h.head === 'row' ? h.row : Math.max(0, sheet.maxRow), h.head === 'col' ? h.col : Math.max(0, sheet.maxCol), true); return }
    select(h.row, h.col, e.shiftKey)
    if (!e.shiftKey) anchor.current = { ...h, mode: 'select' }
    g.setPointerCapture(e.pointerId)
  }
  const move = (e: React.PointerEvent) => {
    const a = anchor.current
    if (!a || !gridRef.current!.hasPointerCapture(e.pointerId)) return
    // 편집 중에 셀을 누른 채 구조 화면으로 넘어가면 그 셀을 끌어다 놓는 동작이 된다 (지나온 칸은 범위에 넣지 않는다)
    if (a.mode !== 'select' && document.elementFromPoint(e.clientX, e.clientY)?.closest('.treebox')) {
      anchor.current = null
      gridRef.current!.releasePointerCapture(e.pointerId)
      if (a.before) restore(a.before)
      const text = refFor({ r1: a.row, r2: a.row, c1: a.col, c2: a.col })
      startDrag(e, { label: text, item: { kind: 'text', text } }, true)
      return
    }
    const g = gridRef.current!.getBoundingClientRect()
    if (a.mode !== 'select' && e.clientX > g.right) return
    const h = hit(e), rect = { r1: Math.min(a.row, h.row), r2: Math.max(a.row, h.row), c1: Math.min(a.col, h.col), c2: Math.max(a.col, h.col) }
    if (a.mode === 'point') pointTo(rect)
    else if (a.mode === 'lift') return
    else if (h.row !== get().sel.row2 || h.col !== get().sel.col2) select(h.row, h.col, true)
  }
  const begin = (t: string) => setDraft(t, t.length, true)

  const key = (e: React.KeyboardEvent) => {
    const { sel: q } = s, ctrl = e.ctrlKey || e.metaKey
    if (e.nativeEvent.isComposing || e.key === 'Process') { begin(''); return }
    const go = (dr: number, dc: number) => {
      e.preventDefault()
      let r = e.shiftKey ? q.row2 : q.row, c = e.shiftKey ? q.col2 : q.col
      const filled = (a: number, b: number) => { const x = sheet.get(a, b); return !!x && (x.value !== null || !!x.formula) }
      const ok = (a: number, b: number) => a >= 0 && b >= 0 && a < rows && b < cols
      if (ctrl && (dr || dc)) {
        const run = filled(r, c) && filled(r + dr, c + dc)
        do { r += dr; c += dc } while (ok(r + dr, c + dc) && (run ? filled(r + dr, c + dc) : !filled(r, c)))
      } else { r += dr; c += dc }
      select(Math.max(0, Math.min(MAX_ROW - 1, r)), Math.max(0, Math.min(MAX_COL - 1, c)), e.shiftKey)
    }
    const page = Math.max(1, Math.floor(view.h / RH) - 2)
    switch (e.key) {
      case 'ArrowDown': return go(1, 0)
      case 'ArrowUp': return go(-1, 0)
      case 'ArrowRight': return go(0, 1)
      case 'ArrowLeft': return go(0, -1)
      case 'PageDown': e.preventDefault(); return select(Math.min(MAX_ROW - 1, q.row + page), q.col)
      case 'PageUp': e.preventDefault(); return select(Math.max(0, q.row - page), q.col)
      case 'Home': e.preventDefault(); return select(ctrl ? 0 : q.row, 0)
      case 'End': if (ctrl) { e.preventDefault(); select(sheet.maxRow, sheet.maxCol) } return
      case 'Enter': e.preventDefault(); return select(Math.max(0, q.row + (e.shiftKey ? -1 : 1)), q.col)
      case 'Tab': e.preventDefault(); return select(q.row, Math.max(0, q.col + (e.shiftKey ? -1 : 1)))
      case 'F2': e.preventDefault(); return begin(cellInput(sheet.get(q.row, q.col)))
      case 'Delete': case 'Backspace': e.preventDefault(); return clearCells()
    }
    if (ctrl) {
      const k = e.key.toLowerCase()
      if (k === 'd') { e.preventDefault(); fill(false) } else if (k === 'r') { e.preventDefault(); fill(true) }
      else if (k === 'a') { e.preventDefault(); select(0, 0); select(sheet.maxRow, sheet.maxCol, true) }
      return
    }
    if (e.key.length === 1 && !e.altKey) { e.preventDefault(); begin(e.key) }
  }

  const cells = []
  for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) {
    const w = xs[c + 1] - xs[c]
    if (!w) continue
    const x = sheet.cells.get(cellKey(r, c)), mk = marks.get(cellKey(r, c)), editing = editingHere && ep.row === r && ep.col === c
    if (!x && !editing) continue
    const t = editing ? s.draft! : cellText(wb, x), v = x?.value
    cells.push(
      <div key={r * MAX_COL + c} className={'cell' + (typeof v === 'number' && !editing ? ' num' : '') + (isErr(v) ? ' err' : '') + (s.highlight && x?.formula ? ' fx' : '') + (x?.spillOf !== undefined ? ' spill' : '') + (x?.stale ? ' stale' : '') + (mk ? ' mk-' + mk : '')}
        title={x?.stale ? `최신 값이 아닐 수 있음: ${x.stale}` : undefined}
        style={{ left: HW + xs[c], top: HH + r * RH, width: w, height: RH }}>{t}</div>)
  }

  return (
    <div className="grid" ref={gridRef} tabIndex={0} role="grid" aria-label={`${sheet.name} 시트, 선택 ${rectName(sel)}`} aria-rowcount={rows} aria-colcount={cols}
      onScroll={e => setView({ top: e.currentTarget.scrollTop, left: e.currentTarget.scrollLeft, w: e.currentTarget.clientWidth, h: e.currentTarget.clientHeight })}
      onPointerDown={down} onPointerMove={move} onPointerUp={() => { const a = anchor.current; anchor.current = null; if (a?.mode === 'lift' && commit()) select(a.row, a.col) }}
      onDoubleClick={() => { if (get().draft === null) begin(cellInput(sheet.get(s.sel.row, s.sel.col))); else focusEditor() }} onKeyDown={key}
      onCopy={e => { e.preventDefault(); e.clipboardData.setData('text/plain', copy()) }} onPaste={e => { e.preventDefault(); paste(e.clipboardData.getData('text/plain')) }}>
      <div className="canvas" style={{ width: HW + xs[cols], height: HH + rows * RH }}>
        <div className="lines" style={{ left: HW, top: HH, backgroundSize: `100% ${RH}px` }} />
        {Array.from({ length: c2 - c1 + 1 }, (_, i) => c1 + i).map(c => <div key={'v' + c} className="vline" style={{ left: HW + xs[c + 1] - 1, top: HH }} />)}
        {cells}
        {refs.map((r, i) => <div key={i} className={'refbox c' + r.color} style={box(r.rect)} />)}
        <div className="selbox" style={box(sel)} />
        {editingHere && <div className="editbox" style={box({ r1: ep.row, r2: ep.row, c1: ep.col, c2: ep.col })} />}
        <div className="heads" style={{ width: HW + xs[cols], height: HH }}>
          <div className="corner" style={{ width: HW }} />
          {Array.from({ length: c2 - c1 + 1 }, (_, i) => c1 + i).map(c => <div key={c} className={'ch' + (c >= sel.c1 && c <= sel.c2 ? ' on' : '')} style={{ left: HW + xs[c], width: xs[c + 1] - xs[c] }}>{colName(c)}</div>)}
        </div>
        <div className="rheads" style={{ width: HW, height: rows * RH }}>
          {Array.from({ length: r2 - r1 + 1 }, (_, i) => r1 + i).map(r => <div key={r} className={'rh' + (r >= sel.r1 && r <= sel.r2 ? ' on' : '') + (sheet.hiddenRows.has(r) ? ' hidrow' : '')} title={sheet.hiddenRows.has(r) ? 'Excel에서 숨겨진 행' : undefined} style={{ top: r * RH }}>{r + 1}</div>)}
        </div>
      </div>
    </div>
  )
}
