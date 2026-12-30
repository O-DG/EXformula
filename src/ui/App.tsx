import { useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from './api'
import { Bottom } from './Bottom'
import { Editor } from './Editor'
import { Grid } from './Grid'
import { Icon } from './Icon'
import { Panel } from './Panel'
import { canUndoDraft, dropFile, exportReport, get, newFile, openFile, openPending, openSample, save, set, showSheet, undo, undoDraft, useStore } from './store'

export function App() {
  const s = useStore()
  const [right, setRight] = useState(() => Number(localStorage.getItem('right')) || 0.46)
  const [bottom, setBottom] = useState(() => Number(localStorage.getItem('bottom')) || 210)
  const [drag, setDrag] = useState(false)
  const main = useRef<HTMLDivElement>(null)

  useEffect(() => { document.documentElement.dataset.theme = s.theme; localStorage.setItem('theme', s.theme) }, [s.theme])
  useEffect(() => { localStorage.setItem('right', String(right)); localStorage.setItem('bottom', String(bottom)) }, [right, bottom])
  const title = s.file ? `${s.wb?.dirty ? '● ' : ''}${s.file.name} - EXformula` : 'EXformula'
  useEffect(() => { document.title = title }, [title])
  useEffect(() => {
    void openPending()
    api.onOpenPending(() => void openPending())
    api.onSaveAndClose(async () => { if (await save()) api.closeNow() })
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase(), editing = get().draft !== null
      const run = (f: () => unknown) => { e.preventDefault(); void f() }
      if (k === 'o') run(openFile)
      else if (k === 'n') run(newFile)
      else if (k === 's') run(() => save(e.shiftKey))
      else if ((k === 'z' || k === 'y') && !(e.target instanceof HTMLInputElement)) run(() => (editing ? undoDraft : undo)(k === 'y' || e.shiftKey))
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])

  const over = (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true) } }
  const drop = (e: React.DragEvent) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) void dropFile(f) }

  return (
    <div className="app" onDragOver={over} onDragLeave={e => { if (e.currentTarget === e.target || !e.relatedTarget) setDrag(false) }} onDrop={drop}>
      <Toolbar />
      {s.wb ? <>
        <Editor />
        <div className="main" ref={main}>
          <section className="left" style={{ flex: `${1 - right} 1 0` }}>
            <Grid />
            <SheetTabs />
            <Splitter dir="y" onMove={y => setBottom(Math.min(innerHeight - 380, Math.max(90, innerHeight - y)))} />
            <div style={{ height: bottom }} className="bottomwrap"><Bottom /></div>
          </section>
          <Splitter dir="x" onMove={x => { const r = main.current!.getBoundingClientRect(); setRight(Math.min(0.75, Math.max(0.25, (r.right - x) / r.width))) }} />
          <section className="right" style={{ flex: `${right} 1 0` }}><Panel /></section>
        </div>
      </> : <Welcome />}
      {drag && <div className="drop">여기에 놓으면 파일을 엽니다</div>}
      {s.busy && <div className="busy" role="status">{s.busy}</div>}
      {s.toast && <div className={'toast' + (s.toast.error ? ' err' : '')} role={s.toast.error ? 'alert' : 'status'}>{s.toast.text}</div>}
    </div>
  )
}

function Splitter({ dir, onMove }: { dir: 'x' | 'y'; onMove: (p: number) => void }) {
  return <div className={'split ' + dir} role="separator" aria-orientation={dir === 'x' ? 'vertical' : 'horizontal'}
    onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onMove(dir === 'x' ? e.clientX : e.clientY) }} />
}

function Btn({ icon, children, title, ...p }: { icon: string; children?: ReactNode; title: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button className="tb" title={title} aria-label={title} {...p}><Icon name={icon} />{children && <span>{children}</span>}</button>
}

function Toolbar() {
  const s = useStore(), has = !!s.wb
  const [menu, setMenu] = useState(false)
  useEffect(() => { if (!menu) return; const f = () => setMenu(false); window.addEventListener('click', f); return () => window.removeEventListener('click', f) }, [menu])
  return (
    <header className="toolbar">
      <Btn icon="new" title="새 문서 (Ctrl+N)" onClick={() => void newFile()}>새로 만들기</Btn>
      <Btn icon="open" title="열기 (Ctrl+O)" onClick={() => void openFile()}>열기</Btn>
      <Btn icon="save" title="저장 (Ctrl+S)" disabled={!has || (!s.wb!.dirty && !s.file?.fresh && s.draft === null)} onClick={() => void save()}>저장</Btn>
      <Btn icon="saveas" title="다른 이름으로 저장 (Ctrl+Shift+S)" disabled={!has} onClick={() => void save(true)} />
      <i className="sep" />
      <Btn icon="undo" title="실행 취소 (Ctrl+Z)" disabled={s.draft !== null ? !canUndoDraft(false) : !s.wb?.undoStack.length} onClick={() => (s.draft !== null ? undoDraft() : undo())} />
      <Btn icon="redo" title="다시 실행 (Ctrl+Y)" disabled={s.draft !== null ? !canUndoDraft(true) : !s.wb?.redoStack.length} onClick={() => (s.draft !== null ? undoDraft(true) : undo(true))} />
      <i className="sep" />
      <Btn icon="tint" title="수식 셀에 배경색 표시" disabled={!has} aria-pressed={s.highlight} onClick={() => set({ highlight: !s.highlight })}>수식 셀 표시</Btn>
      <div className="menuwrap">
        <Btn icon="report" title="검증 보고서 내보내기" disabled={!has || s.linting !== null} aria-expanded={menu} onClick={e => { e.stopPropagation(); setMenu(!menu) }}>보고서</Btn>
        {menu && <div className="menu" role="menu">
          <button role="menuitem" onClick={() => void exportReport('html')}>HTML로 내보내기 (인쇄용)</button>
          <button role="menuitem" onClick={() => void exportReport('csv')}>CSV로 내보내기</button>
        </div>}
      </div>
      <div className="fname">{s.file && <>{s.file.name}{s.wb?.dirty && <em> 수정됨</em>}</>}</div>
      <Btn icon={s.theme === 'dark' ? 'sun' : 'moon'} title={s.theme === 'dark' ? '밝은 화면으로' : '어두운 화면으로'} onClick={() => set({ theme: s.theme === 'dark' ? 'light' : 'dark' })} />
    </header>
  )
}

function SheetTabs() {
  const s = useStore()
  return (
    <div className="sheets" role="tablist" aria-label="시트">
      {s.wb!.sheets.filter(x => x.path).map(x => (
        <button key={x.name} role="tab" aria-selected={x === s.sheet} className={x.hidden ? 'hid' : ''} title={x.hidden ? '숨겨진 시트' : x.name} onClick={() => showSheet(x)}>
          {x.name}{x.hidden && ' (숨김)'}
        </button>
      ))}
    </div>
  )
}

function Welcome() {
  const [v, setV] = useState('')
  useEffect(() => { void api.version().then(setV) }, [])
  return (
    <main className="welcome">
      <h1>EXformula</h1>
      <p>엑셀 수식의 구조와 계산 과정을 눈으로 확인하고, 잘못된 곳을 찾아 바로 고칩니다.</p>
      <div className="acts">
        <button className="primary" onClick={() => void openFile()}>통합 문서 열기</button>
        <button onClick={() => void openSample()}>예제로 둘러보기</button>
        <button onClick={() => void newFile()}>빈 문서에서 수식 작성</button>
      </div>
      <small>.xlsx, .xlsm 파일을 창에 끌어다 놓아도 됩니다. 파일은 이 컴퓨터 안에서만 처리됩니다. {v && `버전 ${v}`}</small>
    </main>
  )
}
