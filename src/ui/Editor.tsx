import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CATALOG, argLabel, type FnInfo } from '../core/catalog'
import { hasHole, tokenize } from '../core/parser'
import { rectName } from '../core/refs'
import { Code } from './Code'
import { analyze, cancel, commit, currentText, editCell, editPos, editorRef, focusEditor, gridRef, homeSheet, select, set, setDraft, show, useStore } from './store'
import { parseRect } from '../core/refs'

/** 커서를 감싸는 함수와 몇 번째 인수인지 */
function context(text: string, caret: number): { fn: string; arg: number } | null {
  const st: { fn: string; arg: number }[] = []
  let last = ''
  for (const t of tokenize(text, true)) {
    if (t.start >= caret) break
    if (t.kind === 'func') last = t.text.toUpperCase()
    else if (t.text === '(') { st.push({ fn: last, arg: 0 }); last = '' }
    else if (t.text === ')') st.pop()
    else if (t.text === ',' && st.length) st[st.length - 1].arg++
  }
  return [...st].reverse().find(x => x.fn) ?? null
}
interface Hint { label: string; desc: string; insert: string }

export function Editor() {
  const s = useStore(), text = currentText(s), pos = editPos(s), sheet = homeSheet(s)!, cell = editCell(s), a = analyze(s)
  const pre = useRef<HTMLPreElement>(null), [focus, setFocus] = useState(false), [pick, setPick] = useState(0), [closed, setClosed] = useState('')
  const [box, setBox] = useState<string | null>(null)
  const editing = s.draft !== null
  const hole = editing && !focus && a.ast && hasHole(a.ast)
  const error = editing || cell?.error ? a.error : null

  useLayoutEffect(() => {
    const e = editorRef.current
    if (!e) return
    e.style.height = 'auto'
    e.style.height = Math.min(190, Math.max(30, e.scrollHeight)) + 'px'
  }, [text])

  const hints = useMemo<Hint[]>(() => {
    if (!editing || !focus || !text.startsWith('=')) return []
    const t = tokenize(text.slice(0, s.caret), true).at(-1)
    if (!t || t.end !== s.caret || !['name', 'ref', 'func', 'bool'].includes(t.kind) || !/^[\p{L}_][\p{L}\p{N}_.]*$/u.test(t.text)) return []
    const q = t.text.toUpperCase(), out: Hint[] = []
    for (const f of CATALOG.values()) if (f.name.startsWith(q)) out.push({ label: f.name, desc: f.desc, insert: f.name + '(' })
    for (const n of s.wb!.names) if (n.name.toUpperCase().startsWith(q)) out.unshift({ label: n.name, desc: `이름 ${n.formula}`, insert: n.name })
    for (const x of s.wb!.tables) if (x.name.toUpperCase().startsWith(q)) out.unshift({ label: x.name, desc: `표 ${x.sheet.name}!${rectName(x.rect)}`, insert: x.name })
    return out.slice(0, 9)
  }, [editing, focus, text, s.caret, s.wb])
  const open = hints.length > 0 && closed !== text
  useEffect(() => setPick(0), [text])

  const accept = (h: Hint) => {
    const start = /[\p{L}\p{N}_.]*$/u.exec(text.slice(0, s.caret))!.index
    const rest = text.slice(s.caret), ins = h.insert.endsWith('(') && rest[0] === '(' ? h.label : h.insert
    setDraft(text.slice(0, start) + ins + rest, start + ins.length, true)
  }
  const ctx = editing && focus && text.startsWith('=') ? context(text, s.caret) : null
  const info = ctx && CATALOG.get(ctx.fn)

  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'F1' && info) { e.preventDefault(); set({ tab: 'tree', help: info.name }); return }
    if (e.nativeEvent.isComposing) return
    if (open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setPick((pick + (e.key === 'ArrowDown' ? 1 : hints.length - 1)) % hints.length); return }
      if (e.key === 'Tab') { e.preventDefault(); accept(hints[pick]); return }
      if (e.key === 'Escape') { e.preventDefault(); setClosed(text); return }
    }
    if (e.key === 'Enter' && e.altKey) { e.preventDefault(); const el = editorRef.current!; setDraft(text.slice(0, el.selectionStart) + '\n' + text.slice(el.selectionEnd), el.selectionStart + 1, true) }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); if (commit(e.key === 'Enter' ? (e.shiftKey ? -1 : 1) : 0, e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0)) gridRef.current?.focus() }
    else if (e.key === 'Escape') { e.preventDefault(); if (editing) cancel(); else gridRef.current?.focus() }
    else if (e.key === 'F4' && editing) { e.preventDefault(); cycleRef() }
  }
  /** F4: 커서 위치 참조의 $를 차례로 바꾼다 */
  const cycleRef = () => {
    const t = tokenize(text, true).find(x => x.ref && s.caret >= x.start && s.caret <= x.end)
    if (!t?.ref) return
    const next = cycle(text.slice(t.ref.addrStart, t.end)), out = text.slice(0, t.ref.addrStart) + next + text.slice(t.end)
    setDraft(out, t.ref.addrStart + next.length, true)
  }
  const jump = (v: string) => {
    setBox(null)
    const n = s.wb!.findName(v.trim(), s.sheet!.name), d = n?.ast ? s.wb!.depsOf(n.ast, s.sheet!, 0, 0).deps[0] : null
    const r = d ?? parseRect(v.trim())
    if (!r) return
    if (d && d.sheet !== s.sheet) set({ sheet: d.sheet })
    select(r.r1, r.c1); select(r.r2, r.c2, true); gridRef.current?.focus()
  }

  return (
    <div className="editor">
      <input className="addr" aria-label="셀 주소 또는 이름" value={box ?? rectName({ r1: pos.row, c1: pos.col, r2: pos.row, c2: pos.col })} disabled={editing}
        onFocus={e => { setBox(e.target.value); e.target.select() }} onBlur={() => setBox(null)} onChange={e => setBox(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') jump(box ?? ''); if (e.key === 'Escape') gridRef.current?.focus() }} />
      <div className={'code' + (error ? ' haserr' : '') + (editing ? ' editing' : '')}>
        <pre ref={pre} aria-hidden="true"><Code text={text} mark={s.node} bad={error?.pos} />{'\n'}</pre>
        <textarea ref={editorRef} rows={1} value={text} spellCheck={false} aria-label={`${sheet.name} 시트 ${rectName({ r1: pos.row, c1: pos.col, r2: pos.row, c2: pos.col })} 셀 내용`} aria-invalid={!!error}
          placeholder="값을 입력하거나 =로 수식을 시작하세요"
          onChange={e => setDraft(e.target.value, e.target.selectionStart)} onKeyDown={key}
          onSelect={e => { const c = e.currentTarget.selectionStart; if (c !== s.caret) set({ caret: c, point: null }) }}
          onScroll={e => { pre.current!.scrollTop = e.currentTarget.scrollTop }}
          onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} />
        {open && <ul className="hints" role="listbox">{hints.map((h, i) => (
          <li key={h.label} role="option" aria-selected={i === pick} onMouseDown={e => { e.preventDefault(); accept(h) }}><b>{h.label}</b><span>{h.desc}</span></li>
        ))}<li className="tip">Tab으로 넣기 · Esc로 닫기</li></ul>}
      </div>
      <div className="ebtns">
        <button className="primary" disabled={!editing} title="Enter" onClick={() => { if (commit()) gridRef.current?.focus() }}>적용</button>
        <button disabled={!editing} title="Esc" onClick={() => cancel()}>취소</button>
      </div>
      <div className="status">
        {error ? <span className="bad-msg">{error.message} <button className="link" onClick={() => focusEditor(error.pos)}>위치로 이동</button></span>
          : hole ? <span className="dim">빈 칸(□)을 채우면 적용할 수 있습니다.</span>
          : info ? <Signature info={info} arg={ctx!.arg} />
          : a.ast ? <span>결과 <b className={a.known ? '' : 'stale'}>{a.known ? show(a.value, 90) : `계산할 수 없음 (${a.why})`}</b>{editing && ' · 아직 적용하지 않았습니다'}{cell?.arrayRef && !editing && ` · 배열 수식 ${rectName(cell.arrayRef)}`}</span>
          : cell?.spillOf !== undefined ? <span>배열 수식의 결과 셀입니다.</span>
          : <span className="dim">{editing ? 'Enter로 적용, Esc로 취소' : 'F2로 편집, F4로 $ 전환, Alt+Enter로 줄 바꿈'}</span>}
      </div>
    </div>
  )
}

export function cycle(ref: string): string {
  const st = /^\$[A-Z]+\$?\d|^\$[A-Z]+:|^\$\d/i.test(ref) ? (/[A-Z]\$\d/i.test(ref) ? 0 : 3) : /[A-Z]\$\d/i.test(ref) ? 2 : 1
  // 상대 → $A$1 → A$1 → $A1 → 상대
  const [c, r] = st === 1 ? ['$', '$'] : st === 0 ? ['', '$'] : st === 2 ? ['$', ''] : ['', '']
  return ref.replace(/\$/g, '').replace(/([A-Z]+)?(\d+)?/gi, (_, a, b) => (a ? c + a : '') + (b ? (a ? r : c) + b : ''))
}

function Signature({ info, arg }: { info: FnInfo; arg: number }) {
  const i = Math.min(arg, info.args.length - 1)
  return <span><code>{info.name}({info.args.map((x, k) => <span key={k}>{k > 0 && ', '}{k === i ? <b>{x}</b> : x}</span>)}{info.max === 255 && ', …'})</code> <span className="dim">{info.desc}{info.args.length > 0 && ` 지금 입력: ${argLabel(info.name, arg)}`}</span> <button className="link" onMouseDown={e => { e.preventDefault(); set({ tab: 'tree', help: info.name }) }}>도움말</button></span>
}
