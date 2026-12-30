import { useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { show } from '../core/evaluate'
import { formatValue } from '../core/functions'
import { lint, type Issue } from '../core/lint'
import { firstHole, pathTo, type Edited, type Span } from '../core/edit'
import { HOLE, ParseError, parse, shiftFormula, tokenize, type Node } from '../core/parser'
import { quoteSheet, rectName, type Rect } from '../core/refs'
import { blankXlsx, sampleXlsx } from '../core/sample'
import { isErr, toText, type Value } from '../core/values'
import type { Cell, Edit, Sheet, Workbook } from '../core/workbook'
import { loadXlsx, saveXlsx } from '../core/xlsx'
import { reportCsv, reportHtml } from './report'
import { api, type FileData } from './api'

export type Tab = 'tree' | 'steps' | 'graph' | 'format'
export interface Sel { row: number; col: number; row2: number; col2: number }
export interface Analysis {
  text: string
  ast: Node | null
  error: ParseError | null
  trace: Map<Node, Value>
  value: Value | undefined
  known: boolean
  why: string
}
interface State {
  wb: Workbook | null
  file: { path: string; name: string; mtime: number; fresh: boolean } | null
  sheet: Sheet | null
  sel: Sel
  /** 편집 중인 내용. null이면 셀의 현재 내용을 보여준다 */
  draft: string | null
  caret: number
  /** 시트를 클릭해 넣은 참조의 위치 */
  point: { start: number; end: number } | null
  /** 편집을 시작한 시트 (다른 시트를 보며 참조를 고를 수 있다) */
  home: Sheet | null
  node: { start: number; end: number } | null
  /** 도움말을 보고 있는 함수 */
  help: string | null
  tab: Tab
  bottom: 'issues' | 'changes'
  issues: Issue[]
  linting: number | null
  busy: string | null
  toast: { text: string; error?: boolean; id: number } | null
  highlight: boolean
  theme: 'light' | 'dark'
  tick: number
}

let state: State = {
  wb: null, file: null, sheet: null, sel: { row: 0, col: 0, row2: 0, col2: 0 }, draft: null, caret: 0, point: null, home: null, node: null, help: null,
  tab: 'tree', bottom: 'issues', issues: [], linting: null, busy: null, toast: null, highlight: true,
  theme: (localStorage.getItem('theme') as 'light' | 'dark') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'), tick: 0,
}
const subs = new Set<() => void>()
export const get = () => state
export const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach(f => f()) }
export const useStore = () => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), get)

export const editorRef: { current: HTMLTextAreaElement | null } = { current: null }
export const gridRef: { current: HTMLDivElement | null } = { current: null }

let toastId = 0
export function toast(text: string, error = false) {
  const id = ++toastId
  set({ toast: { text, error, id } })
  setTimeout(() => { if (state.toast?.id === id) set({ toast: null }) }, error ? 7000 : 3000)
}

// ── 표시 ──
export function cellInput(c: Cell | undefined): string {
  if (!c) return ''
  if (c.formula) return c.formula
  if (typeof c.value === 'string' && /^[=']/.test(c.value)) return "'" + c.value
  return c.value === null ? '' : String(toText(c.value))
}
export function cellText(wb: Workbook, c: Cell | undefined): string {
  if (!c || c.value === null) return ''
  const v = c.value
  if (isErr(v)) return v.code
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  const f = wb.formats[c.style] ?? 0
  if (typeof v === 'string' && (f === 0 || f === 'General')) return v
  if (typeof v === 'number' && (f === 0 || f === 'General')) return String(Number(v.toPrecision(10)))
  try { return formatValue(v, typeof f === 'number' ? BUILTIN[f] ?? 'General' : f) } catch { return String(toText(v)) }
}
const BUILTIN: Record<number, string> = {
  1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 11: '0.00E+00', 12: '# ?/?', 13: '# ??/??', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy',
  18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 37: '#,##0;(#,##0)', 38: '#,##0;(#,##0)', 39: '#,##0.00;(#,##0.00)', 40: '#,##0.00;(#,##0.00)',
  41: '#,##0;-#,##0;"-";@', 42: '"₩"#,##0;-"₩"#,##0;"-";@', 43: '#,##0.00;-#,##0.00;"-";@', 44: '"₩"#,##0.00', 45: 'mm:ss', 46: '[h]:mm:ss', 47: 'mm:ss.0', 48: '##0.0E+0', 49: '@',
}
export const homeSheet = (s: State) => s.home ?? s.sheet
export const editCell = (s: State) => homeSheet(s)?.get(editPos(s).row, editPos(s).col)
let homePos = { row: 0, col: 0 }
/** 편집 대상 셀. 편집 중 다른 셀을 클릭해도 바뀌지 않는다 */
export const editPos = (s: State) => (s.draft !== null ? homePos : { row: s.sel.row, col: s.sel.col })
export const currentText = (s: State) => s.draft ?? cellInput(editCell(s))
/** 구조 편집의 바탕이 되는 수식. 빈 셀은 빈 칸 하나, 값이 든 셀은 그 값에서 시작한다 */
export function treeText(s: State): string {
  const t = currentText(s)
  if (t.startsWith('=')) return t.trim() === '=' ? '=' + HOLE : t
  if (t === '') return '=' + HOLE
  const v = s.draft === null ? editCell(s)?.value : t
  return typeof v === 'string' ? `="${v.replace(/"/g, '""')}"` : '=' + t
}

/** 현재 수식을 해석하고 단계별 값을 계산한다 */
let memo: { key: string; tick: number; sheet: Sheet | null; r: Analysis } | null = null
export function analyze(s: State, text = currentText(s)): Analysis {
  const sheet = homeSheet(s), pos = editPos(s), key = `${pos.row},${pos.col},${text}`
  if (memo && memo.key === key && memo.tick === s.tick && memo.sheet === sheet) return memo.r
  const r: Analysis = { text, ast: null, error: null, trace: new Map(), value: undefined, known: true, why: '' }
  if (text.startsWith('=') && text.length > 1 && s.wb && sheet) {
    const c = sheet.get(pos.row, pos.col)
    try {
      r.ast = parse(text, true)
      if (!c?.locked) {
        const mode = s.draft === null ? c : s.wb.preview({ sheet, ...pos, input: text })
        const ev = s.wb.evaluator({ sheet, ...pos }, !!(mode?.dynamic || mode?.arrayRef))
        ev.trace = r.trace
        const out = ev.run(r.ast)
        r.value = out.value; r.known = out.known
        r.why = [...ev.unsupported].join(', ') || (ev.sawStale ? '계산하지 못한 셀을 참조함' : '')
      }
    } catch (e) { if (e instanceof ParseError) r.error = e; else throw e }
  }
  memo = { key, tick: s.tick, sheet, r }
  return r
}

// ── 파일 ──
async function install(load: () => Uint8Array, file: State['file']) {
  set({ busy: '문서를 여는 중…' })
  await new Promise(r => setTimeout(r, 30))
  try {
    const wb = loadXlsx(load())
    const sheet = wb.sheets.find(s => !s.hidden && s.path) ?? wb.sheets.find(s => s.path)!
    set({ wb, file, sheet, sel: { row: 0, col: 0, row2: 0, col2: 0 }, draft: null, point: null, home: null, node: null, issues: [], busy: null, tick: state.tick + 1 })
    api.setDirty(false)
    const first = [...sheet.cells.values()].find(c => c.formula)
    if (first) select(first.row, first.col)
    runLint(0)
  } catch (e) { set({ busy: null }); toast((e as Error).message, true) }
}
async function guard(): Promise<boolean> {
  if (!state.wb?.dirty) return true
  const a = await api.askUnsaved()
  return a === 'discard' || (a === 'save' && (await save()))
}
async function accept(p: Promise<FileData | { error: string } | null>) {
  const f = await p
  if (!f) return
  if ('error' in f) { toast(f.error, true); return }
  await install(() => new Uint8Array(f.bytes), { path: f.path, name: f.name, mtime: f.mtime, fresh: false })
}
export const openFile = async () => { if (await guard()) await accept(api.open()) }
export const dropFile = async (f: File) => { if (await guard()) await accept(api.dropped(f)) }
export const openPending = async () => { if (await guard()) await accept(api.initial()) }
export const openSample = async () => { if (await guard()) await install(sampleXlsx, { path: '', name: '예제.xlsx', mtime: 0, fresh: true }) }
export const newFile = async () => { if (await guard()) await install(blankXlsx, { path: '', name: '새 문서.xlsx', mtime: 0, fresh: true }) }

export async function save(as = false): Promise<boolean> {
  const { wb, file } = state
  if (!wb || !file) return false
  if (state.draft !== null && !commit()) return false
  try {
    const { bytes, commit: done } = saveXlsx(wb), ext = /\.(\w+)$/.exec(file.name)?.[1] ?? 'xlsx'
    const r = as || !file.path ? await api.saveAs(file.name, bytes, 'Excel 통합 문서', ext) : await api.save(file.path, bytes, file.mtime)
    if (r.cancelled) return false
    if (r.error) { toast(r.error, true); return false }
    done()
    set({ file: { path: r.path ?? '', name: r.name ?? file.name, mtime: r.mtime ?? 0, fresh: false }, tick: state.tick + 1 })
    api.setDirty(false)
    toast('저장했습니다.')
    return true
  } catch (e) { toast((e as Error).message, true); return false }
}
export async function exportReport(kind: 'html' | 'csv') {
  const { wb, file, issues } = state
  if (!wb || !file) return
  const text = kind === 'html' ? reportHtml(wb, file.name, issues) : '\uFEFF' + reportCsv(issues)
  const r = await api.saveAs(`${file.name.replace(/\.\w+$/, '')} 검증 보고서.${kind}`, new TextEncoder().encode(text), kind === 'html' ? 'HTML 문서' : 'CSV 파일', kind)
  if (r.error) toast(r.error, true)
  else if (!r.cancelled) toast('보고서를 저장했습니다.')
}

// ── 검증 ──
let lintRun = 0
export function runLint(delay = 500) {
  const run = ++lintRun
  setTimeout(async () => {
    if (run !== lintRun || !state.wb) return
    const wb = state.wb
    set({ linting: 0 })
    try {
      const issues = await lint(wb, p => { if (run === lintRun) set({ linting: p }) }, () => run !== lintRun)
      if (run === lintRun) set({ issues, linting: null })
    } catch (e) { if (run === lintRun) { set({ linting: null }); toast('검증 중 오류가 발생했습니다: ' + (e as Error).message, true) } }
  }, delay)
}

// ── 선택과 편집 ──
export function select(row: number, col: number, extend = false) {
  const { sheet, wb, sel } = state
  if (!sheet || !wb) return
  if (extend) { set({ sel: { ...sel, row2: row, col2: col } }); return }
  set({ sel: { row, col, row2: row, col2: col }, node: null })
}
export const selRect = (s: Sel): Rect => ({ r1: Math.min(s.row, s.row2), c1: Math.min(s.col, s.col2), r2: Math.max(s.row, s.row2), c2: Math.max(s.col, s.col2) })
export function goto(sheet: Sheet, row: number, col: number, node: State['node'] = null) {
  if (state.draft !== null && !commit()) return
  set({ sheet, sel: { row, col, row2: row, col2: col }, node })
}
export function showSheet(sheet: Sheet) {
  if (state.draft !== null) { set({ sheet, sel: { row: 0, col: 0, row2: 0, col2: 0 } }); return }
  set({ sheet, sel: { row: 0, col: 0, row2: 0, col2: 0 }, node: null })
}
/** 편집하는 동안의 실행 취소 기록. 연달아 입력한 글자는 하나로 묶는다 */
let hist: { text: string; node: State['node']; kind: string; at: number }[] = [], hi = 0
function record(text: string, node: State['node'], kind: string) {
  const top = hist[hi], now = Date.now()
  if (top?.text === text) return
  if (hi > 0 && top.kind === kind && kind !== 'tree' && now - top.at < 800) { hist[hi] = { text, node, kind, at: now }; hist.length = hi + 1; return }
  hist.length = hi + 1
  hist.push({ text, node, kind, at: now }); hi++
}
export const canUndoDraft = (redo: boolean) => state.draft !== null && (redo ? hi < hist.length - 1 : hi > 0)
export function undoDraft(redo = false) {
  if (!canUndoDraft(redo)) return
  const h = hist[(hi += redo ? 1 : -1)]
  set({ draft: h.text, node: h.node, caret: h.text.length, point: null })
}
export function setDraft(text: string, caret = text.length, focus = false, node: State['node'] = null, kind = 'type') {
  if (!state.wb || !state.sheet) return
  if (state.draft === null) {
    const why = state.wb.editBlock(state.sheet, state.sel.row, state.sel.col)
    if (why) { toast(why, true); return }
    homePos = { row: state.sel.row, col: state.sel.col }
    hist = [{ text: cellInput(state.sheet.get(homePos.row, homePos.col)), node: null, kind: 'start', at: 0 }]; hi = 0
  }
  record(text, node, kind)
  set({ draft: text, caret, home: state.home ?? state.sheet, point: null, node })
  if (focus) focusEditor(caret)
}
/** 다음 키 입력이 들어오기 전에 끝나도록 화면 갱신과 포커스 이동을 바로 처리한다 */
export function focusEditor(caret?: number) {
  flushSync(() => {})
  const e = editorRef.current
  if (!e) return
  e.focus()
  if (caret !== undefined) { const p = state.point; e.setSelectionRange(caret, caret); if (state.point !== p) set({ point: p }) }
}
export function cancel() {
  if (state.draft === null) return
  const h = state.home
  set({ draft: null, point: null, home: null, node: null, help: null, sheet: h ?? state.sheet, sel: { ...homePos, row2: homePos.row, col2: homePos.col } })
  gridRef.current?.focus()
}
export function apply(edits: Edit[], msg?: string): boolean {
  const { wb } = state
  if (!wb || !edits.length) return false
  try { wb.edit(edits) } catch (e) {
    toast((e as Error).message, true)
    return false
  }
  set({ tick: state.tick + 1 })
  api.setDirty(wb.dirty)
  runLint()
  if (msg) toast(msg)
  return true
}
/** 끝에 빠진 닫는 괄호를 Excel처럼 채운다. 그래도 해석되지 않으면 원문을 그대로 둔다 */
function closeParens(text: string): string {
  let depth = 0
  for (const t of tokenize(text, true)) if (t.text === '(') depth++; else if (t.text === ')') depth--
  if (!text.startsWith('=') || depth <= 0) return text
  const fixed = text.trimEnd() + ')'.repeat(depth)
  try { parse(fixed); return fixed } catch { return text }
}
export function commit(dr = 0, dc = 0): boolean {
  const { home } = state
  if (state.draft === null || !home) return true
  const draft = closeParens(state.draft)
  const same = draft === cellInput(home.get(homePos.row, homePos.col))
  if (!same) {
    if (draft.startsWith('=') && draft.length > 1) try { parse(draft) } catch (e) {
      const p = e as ParseError
      toast(p.message, true); set({ sheet: home, node: draft[p.pos] === HOLE ? { start: p.pos, end: p.pos + 1 } : null }); focusEditor(p.pos)
      return false
    }
    if (!apply([{ sheet: home, ...homePos, input: draft }])) return false
  }
  if (state.toast?.error) set({ toast: null })
  const row = Math.max(0, homePos.row + dr), col = Math.max(0, homePos.col + dc)
  set({ draft: null, point: null, home: null, node: null, sheet: home, sel: { row, col, row2: row, col2: col } })
  return true
}
export function undo(redo = false) {
  const { wb } = state
  if (!wb || state.draft !== null) return
  const c = redo ? wb.redo() : wb.undo()
  if (!c) return
  set({ tick: state.tick + 1, sheet: c.sheet, sel: { row: c.row, col: c.col, row2: c.row, col2: c.col }, node: null })
  api.setDirty(wb.dirty); runLint()
}
/** 트리에서 노드를 고른다. 편집 중에 빈 칸이나 참조를 고르면 시트를 클릭해 바로 채울 수 있다 */
export function selectNode(text: string, n: Node, off = false) {
  const span = { start: n.start, end: n.end }
  if (n.type === 'missing' && state.draft === null) { setDraft(text, n.end, false, span, 'tree'); if (state.draft === null) return }
  const arm = state.draft !== null && !off && (n.type === 'missing' || n.type === 'ref')
  set({ node: off ? null : span, help: null, point: arm ? span : null, ...(arm ? { caret: n.end } : {}) })
}
export function startPoint(text: string, span: Span) {
  setDraft(text, span.end, false, span, 'tree')
  if (state.draft === null) return
  set({ point: span }); toast('시트에서 셀을 클릭하거나 끌어서 범위를 고르세요.')
}
/** 구조 편집 결과를 편집 중인 수식에 반영한다. seek이면 바뀐 부분의 첫 빈 칸으로 이동한다 */
export function edit(f: () => Edited | null, seek = false): boolean {
  try {
    const e = f()
    if (!e) return false
    const ast = parse(e.text, true), path = pathTo(ast, e.node), n = (seek && path && firstHole(path[path.length - 1])) || path?.[path.length - 1] || ast
    setDraft(e.text, n.end, false, { start: n.start, end: n.end }, 'tree')
    if (state.draft !== e.text) return false
    selectNode(e.text, n)
    return true
  } catch (err) { toast((err as Error).message, true); return false }
}
/** 시트에서 트리로 끌고 나갈 때, 시트를 누르며 넣었던 참조를 되돌린다 */
export interface Snap { view: Pick<State, 'draft' | 'node' | 'caret' | 'point'>; hist: typeof hist; hi: number }
export const snap = (): Snap => ({ view: { draft: state.draft, node: state.node, caret: state.caret, point: state.point }, hist: [...hist], hi })
export function restore(p: Snap) { hist = p.hist; hi = p.hi; set(p.view) }
export const refFor = (r: Rect) => (state.sheet === (state.home ?? state.sheet) ? '' : quoteSheet(state.sheet!.name) + '!') + rectName(r)

/** 편집 중 시트를 클릭하면 참조를 넣을 수 있는 위치인지 */
export function canPoint(): boolean {
  const { draft, caret, point } = state
  if (draft === null || !draft.startsWith('=')) return false
  return !!point || /[=(,+\-*/^&<>:{\s]$/.test(draft.slice(0, caret))
}
export function pointTo(r: Rect) {
  const { draft, caret, point, sheet, home } = state
  if (draft === null || !sheet) return
  const at = point ?? { start: caret, end: caret }
  const ref = (sheet === home ? '' : quoteSheet(sheet.name) + '!') + rectName(r), end = at.start + ref.length
  const text = draft.slice(0, at.start) + ref + draft.slice(at.end), span = { start: at.start, end }
  record(text, span, 'point')
  set({ draft: text, caret: end, point: span, node: span })
  focusEditor(end)
}

// ── 복사/붙여넣기/채우기 ──
let clip: { text: string; row: number; col: number; cells: { dr: number; dc: number; input: string }[]; h: number; w: number } | null = null
export function copy(): string {
  const { sheet, sel, wb } = state
  if (!sheet || !wb) return ''
  const q = selRect(sel), cells = [], lines: string[] = []
  for (let r = q.r1; r <= q.r2; r++) {
    const line: string[] = []
    for (let c = q.c1; c <= q.c2; c++) { const x = sheet.get(r, c); cells.push({ dr: r - q.r1, dc: c - q.c1, input: x?.spillOf !== undefined ? String(toText(x.value)) : cellInput(x) }); line.push(cellText(wb, x)) }
    lines.push(line.join('\t'))
  }
  clip = { text: lines.join('\n'), row: q.r1, col: q.c1, cells, h: q.r2 - q.r1 + 1, w: q.c2 - q.c1 + 1 }
  return clip.text
}
export function paste(text: string) {
  const { sheet, sel } = state
  if (!sheet) return
  const q = selRect(sel), t = text.replace(/\r\n/g, '\n').replace(/\n$/, '')
  if (clip && clip.text === t) {
    const edits: Edit[] = [], k = clip
    const H = Math.max(1, Math.floor((q.r2 - q.r1 + 1) / k.h)), W = Math.max(1, Math.floor((q.c2 - q.c1 + 1) / k.w))
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) for (const c of k.cells) {
      const row = q.r1 + i * k.h + c.dr, col = q.c1 + j * k.w + c.dc
      edits.push({ sheet, row, col, input: c.input.startsWith('=') ? shiftFormula(c.input, row - k.row - c.dr, col - k.col - c.dc) : c.input })
    }
    apply(edits)
  } else apply(t.startsWith('=') ? [{ sheet, row: q.r1, col: q.c1, input: t }] : t.split('\n').flatMap((l, r) => l.split('\t').map((input, c) => ({ sheet, row: q.r1 + r, col: q.c1 + c, input }))))
}
/** 선택 영역의 첫 행(열)을 아래(오른쪽)로 채운다 */
export function fill(right: boolean) {
  const { sheet, sel } = state
  if (!sheet) return
  const q = selRect(sel), edits: Edit[] = []
  for (let r = q.r1; r <= q.r2; r++) for (let c = q.c1; c <= q.c2; c++) {
    const from = right ? sheet.get(r, q.c1) : sheet.get(q.r1, c), dr = right ? 0 : r - q.r1, dc = right ? c - q.c1 : 0
    if (!dr && !dc) continue
    const input = cellInput(from)
    edits.push({ sheet, row: r, col: c, input: input.startsWith('=') ? shiftFormula(input, dr, dc) : input })
  }
  if (edits.length) apply(edits, `${edits.length}개 셀을 채웠습니다.`)
  else toast('채울 범위를 먼저 선택하세요.')
}
export function clearCells() {
  const { sheet, sel } = state
  if (!sheet) return
  const q = selRect(sel)
  apply([...sheet.cells.values()].filter(c => c.row >= q.r1 && c.row <= q.r2 && c.col >= q.c1 && c.col <= q.c2 && c.spillOf === undefined && (c.formula || c.value !== null)).map(c => ({ sheet, row: c.row, col: c.col, input: '' })))
}

export const REF_COLORS = 6
/** 수식 안 참조마다 색 번호를 정한다. 같은 주소는 같은 색 */
export function refColors(text: string): { start: number; end: number; color: number; sheet?: string; rect: Rect }[] {
  if (!text.startsWith('=')) return []
  const seen = new Map<string, number>()
  return tokenize(text, true).flatMap(t => {
    if (!t.ref || t.ref.book !== undefined) return []
    const n = t.ref, rect = { r1: Math.min(n.a.row, n.b.row), c1: Math.min(n.a.col, n.b.col), r2: Math.max(n.a.row, n.b.row), c2: Math.max(n.a.col, n.b.col) }
    const k = (n.sheet ?? '') + '!' + rectName(rect)
    if (!seen.has(k)) seen.set(k, seen.size % REF_COLORS)
    return [{ start: t.start, end: t.end, color: seen.get(k)!, sheet: n.sheet, rect }]
  })
}
export { show }
