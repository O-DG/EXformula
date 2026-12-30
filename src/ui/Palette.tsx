import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CATALOG } from '../core/catalog'
import type { Item } from '../core/edit'
import { OPERATORS } from '../core/help'
import { parse } from '../core/parser'
import { startDrag } from './dnd'
import { set, useStore } from './store'

export const PICK_OPS = ['+', '-', '*', '/', '^', '&', '%', '=', '<>', '>', '<', '>=', '<=']
const VALUES: [string, string][] = [['숫자', '0'], ['텍스트', '""'], ['TRUE', 'TRUE'], ['FALSE', 'FALSE']]
const COMMON = ['SUM', 'AVERAGE', 'IF', 'IFERROR', 'ROUND', 'SUMIF', 'SUMIFS', 'COUNTIF', 'COUNTIFS', 'VLOOKUP', 'XLOOKUP', 'INDEX', 'MATCH', 'MAX', 'MIN', 'COUNT', 'COUNTA', 'AND', 'OR', 'IFS', 'LEFT', 'MID', 'TEXT', 'TODAY', 'DATE']
const CATS = [...new Set([...CATALOG.values()].map(f => f.category))]

/** 이름으로 시작하는 것을 먼저, 그다음 이름이나 설명에 포함된 것 */
export function searchFns(q: string, cat = ''): string[] {
  const k = q.trim().toUpperCase()
  if (!k) return cat ? [...CATALOG.values()].filter(f => f.category === cat).map(f => f.name) : COMMON
  const all = [...CATALOG.values()].filter(f => !cat || f.category === cat)
  const head = all.filter(f => f.name.startsWith(k)), rest = all.filter(f => !f.name.startsWith(k) && (f.name.includes(k) || f.desc.toUpperCase().includes(k)))
  return [...head, ...rest].map(f => f.name)
}

/** 트리 위의 연산자·상수 줄 */
export function OpBar({ insert }: { insert: (i: Item) => void }) {
  const chip = (label: string, item: Item, title: string) => (
    <button key={label} title={title} onPointerDown={e => startDrag(e, { label, item })} onClick={() => insert(item)}>{label}</button>
  )
  return <div className="chips ops" role="group" aria-label="연산자와 값">{PICK_OPS.map(o => chip(o, { kind: 'op', op: o }, OPERATORS[o].name))}{VALUES.map(([l, t]) => chip(l, { kind: 'text', text: t }, `${l} 값 넣기`))}</div>
}

export function Palette({ insert }: { insert: (i: Item) => void }) {
  const s = useStore(), [q, setQ] = useState(''), [cat, setCat] = useState('')
  const list = useMemo(() => searchFns(q, cat), [q, cat])
  return (
    <aside className="palette" aria-label="넣을 항목">
      <div className="pfind">
        <input type="search" placeholder="함수 검색" aria-label="함수 검색" value={q} onChange={e => setQ(e.target.value)} />
        <select aria-label="함수 분류" value={cat} onChange={e => setCat(e.target.value)}><option value="">자주 쓰는 함수</option>{CATS.map(c => <option key={c}>{c}</option>)}</select>
      </div>
      <ul>{list.map(n => (
        <li key={n}><button className={s.help === n ? 'on' : ''} title={CATALOG.get(n)!.desc} onPointerDown={e => startDrag(e, { label: n, item: { kind: 'fn', name: n } })}
          onClick={() => set({ help: n })} onDoubleClick={() => insert({ kind: 'fn', name: n })}>{n}</button></li>
      ))}{!list.length && <li className="dim none">찾는 함수가 없습니다.</li>}</ul>
      <p className="dim">끌어다 놓거나 두 번 클릭해 넣기. 한 번 클릭하면 도움말.</p>
    </aside>
  )
}

export type PickMode = 'fill' | 'wrap' | 'edit' | 'fn'
export interface PickAt { x: number; y: number; mode: PickMode; initial: string; title: string }

/** 노드 옆에 뜨는 입력 창. 함수를 고르거나 값·주소·수식을 직접 입력한다. */
export function Picker({ at, onPick, onClose }: { at: PickAt; onPick: (i: Item) => void; onClose: () => void }) {
  const [q, setQ] = useState(at.initial), [i, setI] = useState(-1), [err, setErr] = useState('')
  const box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), [pos, setPos] = useState({ left: at.x, top: at.y })
  const raw = at.mode === 'fill' || at.mode === 'edit', word = /^=?\s*[A-Za-z가-힣.]*\d*$/.test(q) || !q
  const list = useMemo(() => (q === at.initial && at.mode === 'edit' ? [] : word ? searchFns(q.replace(/^=/, '')).slice(0, 60) : []), [q, word, at])
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect()
    setPos({ left: Math.max(6, Math.min(at.x, innerWidth - r.width - 6)), top: at.y + r.height > innerHeight - 6 ? Math.max(6, innerHeight - r.height - 6) : at.y })
  }, [at])
  useEffect(() => { input.current!.focus(); input.current!.select() }, [])
  useEffect(() => {
    const f = (e: PointerEvent) => { if (!box.current?.contains(e.target as globalThis.Node)) onClose() }
    window.addEventListener('pointerdown', f, true)
    return () => window.removeEventListener('pointerdown', f, true)
  }, [onClose])
  const enter = () => {
    const t = q.trim().replace(/^=/, '')
    if (i >= 0 && list[i]) return onPick({ kind: 'fn', name: list[i] })
    if (CATALOG.has(t.toUpperCase())) return onPick({ kind: 'fn', name: t.toUpperCase() })
    if (!raw) { if (list[0]) onPick({ kind: 'fn', name: list[0] }); return }
    if (!t) return
    try { parse(t, true); onPick({ kind: 'text', text: t }) } catch (e) { setErr((e as Error).message) }
  }
  return (
    <div className="picker" ref={box} style={pos} role="dialog" aria-label={at.title}>
      <label>{at.title}<input ref={input} value={q} spellCheck={false} placeholder={raw ? 'A1:B5, 100, "텍스트", 함수 이름' : '함수 이름이나 설명으로 검색'} onChange={e => { setQ(e.target.value); setI(-1); setErr('') }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') { e.preventDefault(); enter() }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
          else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.length) setI((i + (e.key === 'ArrowDown' ? 1 : list.length - 1 + (i < 0 ? 1 : 0))) % list.length) }
        }} /></label>
      {err && <p className="errtxt">{err}</p>}
      {at.mode !== 'fn' && !q && <div className="chips ops">{PICK_OPS.map(o => <button key={o} title={OPERATORS[o].name} onClick={() => onPick({ kind: 'op', op: o })}>{o}</button>)}</div>}
      {list.length > 0 && <ul>{list.map((n, k) => <li key={n}><button className={k === i ? 'on' : ''} ref={k === i ? e => e?.scrollIntoView({ block: 'nearest' }) : undefined} onClick={() => onPick({ kind: 'fn', name: n })}><b>{n}</b><span>{CATALOG.get(n)!.desc}</span></button></li>)}</ul>}
      {at.mode === 'fill' && <p className="dim">시트에서 셀을 클릭하거나 끌어서 범위를 넣을 수도 있습니다.</p>}
    </div>
  )
}
