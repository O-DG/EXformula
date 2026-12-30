import { Evaluator, needsArray, type DataSource } from './evaluate'
import { FUNCTIONS } from './functions'
import { VOLATILE } from './catalog'
import { ParseError, parse, refRect, walk, type Node } from './parser'
import { MAX_ROW, cellKey, inRect, type Rect } from './refs'
import { Arr, E, Ref, XlError, isErr, parseDateText, parseNumberText, type Scalar } from './values'

export interface CellState {
  value: Scalar
  /** 화면 표기 수식. '='로 시작한다 */
  formula?: string
  /** 배열 수식이 차지하는 범위 */
  arrayRef?: Rect
  /** 동적 배열 수식 */
  dynamic?: boolean
  /** 다른 배열 수식의 결과가 들어 있는 셀이면 그 수식의 위치 */
  spillOf?: number
  /** 앱이 계산하지 못해 값이 최신이 아닐 수 있음 */
  stale?: string
}
export interface Cell extends CellState {
  row: number; col: number; sheet: Sheet; style: number
  /** 공유 수식 그룹 번호 */
  si?: string
  /** 데이터 표({=TABLE()}) 등 편집할 수 없는 수식 */
  locked?: boolean
  /** 파일에 계산값이 저장되어 있었는지 */
  cached?: boolean
  ast?: Node | null; error?: ParseError; deps?: Dep[]; dynamicDeps?: boolean
}
export interface Dep extends Rect { sheet: Sheet; node: Node }

export class Sheet {
  cells = new Map<number, Cell>()
  maxRow = 0; maxCol = 0
  widths = new Map<number, number>()
  hiddenRows = new Set<number>()
  merges: Rect[] = []
  /** 저장 이후 바뀐 셀의 원래 상태 */
  touched = new Map<number, CellState | null>()
  constructor(public name: string, public path: string, public hidden = false) {}
  get(row: number, col: number) { return this.cells.get(cellKey(row, col)) }
}
export interface Table { name: string; sheet: Sheet; rect: Rect; columns: string[]; header: number; totals: number }
export interface DefinedName { name: string; formula: string; sheet?: Sheet; ast: Node | null }
export interface Edit { sheet: Sheet; row: number; col: number; input: string }
interface RangeDep { rect: Rect; cells: Set<Cell> }
/** 열별로 나눠 두어 셀마다 모든 범위를 훑지 않게 한다. 폭이 넓은 범위는 wide에 둔다. */
type DepIndex = Map<Sheet, { cells: Map<number, Set<Cell>>; byCol: Map<number, RangeDep[]>; wide: RangeDep[] }>
type Txn = Map<Cell, { before: CellState | null; after: CellState | null }>

const EMPTY: CellState = { value: null }
const stateOf = (c: CellState): CellState => ({ value: c.value, formula: c.formula, arrayRef: c.arrayRef, dynamic: c.dynamic, spillOf: c.spillOf, stale: c.stale })

export class Workbook implements DataSource {
  sheets: Sheet[] = []
  names: DefinedName[] = []
  tables: Table[] = []
  files: Record<string, Uint8Array> = {}
  /** 스타일 번호 → 표시 형식 */
  formats: (string | number)[] = []
  date1904 = false
  manualCalc = false
  iterate = false
  hasMacros = false
  undoStack: Txn[] = []
  redoStack: Txn[] = []
  version = 0
  circular = new Set<Cell>()
  private savedAt: Txn | undefined
  private byName = new Map<string, Sheet>()
  private index: DepIndex | null = null
  private txn: Txn | null = null
  private boundsCache: { rows: number; cols: number } | null = null

  // ── DataSource ──
  findSheet(name: string): Sheet | undefined {
    if (this.byName.size !== this.sheets.length) this.byName = new Map(this.sheets.map(s => [s.name.toLowerCase(), s]))
    return this.byName.get(name.toLowerCase())
  }
  sheetName(name: string) { return this.findSheet(name)?.name ?? null }
  value(sheet: string, row: number, col: number): Scalar { return this.findSheet(sheet)?.get(row, col)?.value ?? null }
  stale(sheet: string, row: number, col: number) { return !!this.findSheet(sheet)?.get(row, col)?.stale }
  bounds() {
    return (this.boundsCache ??= this.sheets.reduce((b, s) => ({ rows: Math.max(b.rows, s.maxRow + 1), cols: Math.max(b.cols, s.maxCol + 1) }), { rows: 1, cols: 1 }))
  }
  formulaAt(sheet: string, row: number, col: number) { return this.findSheet(sheet)?.get(row, col)?.formula }
  rowHidden(sheet: string, row: number) { return !!this.findSheet(sheet)?.hiddenRows.has(row) }
  spillRect(sheet: string, row: number, col: number) { return this.findSheet(sheet)?.get(row, col)?.arrayRef ?? null }
  findName(name: string, sheet: string): DefinedName | undefined {
    const k = name.toLowerCase(), hit = this.names.filter(n => n.name.toLowerCase() === k)
    return hit.find(n => n.sheet?.name === sheet) ?? hit.find(n => !n.sheet)
  }
  definedName(name: string, sheet: string): Node | XlError | null {
    const n = this.findName(name, sheet)
    if (n) return n.ast ?? E.REF
    const t = this.tables.find(t => t.name.toLowerCase() === name.toLowerCase())
    return t ? { type: 'struct', table: t.name, spec: '[]', start: 0, end: 0 } : null
  }
  struct(table: string, spec: string, sheet: string, row: number, col: number): Ref | XlError {
    const t = table
      ? this.tables.find(t => t.name.toLowerCase() === table.toLowerCase())
      : this.tables.find(t => t.sheet.name === sheet && inRect(t.rect, row, col))
    if (!t) return E.REF
    let s = spec.slice(1, -1).trim(), thisRow = false
    if (s[0] === '@') { thisRow = true; s = s.slice(1) }
    const un = (x: string) => x.replace(/'(.)/g, '$1').trim()
    const parts: string[] = [], items = new Set<string>()
    let span = false
    if (s.startsWith('[')) {
      let last = 0
      for (const m of s.matchAll(/\[((?:'.|[^\]'])*)\]/g)) {
        if (/^#/.test(m[1])) items.add(m[1].toLowerCase())
        else { if (parts.length && /:/.test(s.slice(last, m.index))) span = true; parts.push(un(m[1])) }
        last = m.index! + m[0].length
      }
    } else if (/^#/.test(s)) items.add(s.toLowerCase())
    else if (s) parts.push(un(s))
    let { r1, r2, c1, c2 } = t.rect
    const top = r1 + t.header, bottom = r2 - t.totals
    if (thisRow || items.has('#this row')) { if (sheet !== t.sheet.name || row < top || row > bottom) return E.VALUE; r1 = r2 = row }
    else if (items.has('#all')) { /* 전체 */ }
    else if (items.has('#headers')) { if (!t.header) return E.REF; if (items.has('#data')) r2 = bottom; else r2 = r1 }
    else if (items.has('#totals')) { if (!t.totals) return E.REF; r1 = items.has('#data') ? top : r2 }
    else { r1 = top; r2 = bottom }
    if (parts.length) {
      const ix = parts.map(p => t.columns.findIndex(c => c.toLowerCase() === p.toLowerCase()))
      if (ix.some(i => i < 0) || (parts.length > 1 && !span)) return E.REF
      c2 = c1 + Math.max(...ix); c1 = c1 + Math.min(...ix)
    }
    return new Ref(t.sheet.name, r1, c1, r2, c2)
  }

  // ── 셀 ──
  put(sheet: Sheet, row: number, col: number, s: Partial<Cell>): Cell {
    const c: Cell = { value: null, row, col, sheet, style: 0, ...s }
    sheet.cells.set(cellKey(row, col), c)
    this.grow(sheet, row, col)
    return c
  }
  private grow(s: Sheet, row: number, col: number) {
    if (row > s.maxRow || col > s.maxCol) { s.maxRow = Math.max(s.maxRow, row); s.maxCol = Math.max(s.maxCol, col); this.boundsCache = null }
  }
  *formulas(): Generator<Cell> { for (const s of this.sheets) for (const c of s.cells.values()) if (c.formula) yield c }

  ast(c: Cell): Node | null {
    if (c.ast === undefined) {
      c.ast = null; c.error = undefined
      if (c.formula && !c.locked) try { c.ast = parse(c.formula) } catch (e) { if (e instanceof ParseError) c.error = e; else throw e }
    }
    return c.ast
  }
  deps(c: Cell): Dep[] {
    if (!c.deps) {
      const ast = this.ast(c), r = ast ? this.depsOf(ast, c.sheet, c.row, c.col) : { deps: [], dynamic: false }
      c.deps = r.deps; c.dynamicDeps = r.dynamic
    }
    return c.deps
  }
  /** 수식이 직접 참조하는 영역. 이름과 표 참조도 실제 영역으로 푼다. */
  depsOf(ast: Node, sheet: Sheet, row: number, col: number): { deps: Dep[]; dynamic: boolean } {
    const deps: Dep[] = []
    let dynamic = false
    const visit = (root: Node, home: Sheet, owner: Node | null, depth: number) => walk(root, n => {
      const node = owner ?? n
      if (n.type === 'ref') {
        const s = n.book !== undefined ? undefined : n.sheet === undefined ? home : this.findSheet(n.sheet)
        if (s) deps.push({ sheet: s, node, ...refRect(n) })
      } else if (n.type === 'struct') {
        const r = this.struct(n.table, n.spec, sheet.name, row, col)
        if (r instanceof Ref) deps.push({ sheet: this.findSheet(r.sheet)!, node, r1: r.r1, c1: r.c1, r2: r.r2, c2: r.c2 })
      } else if (n.type === 'name') {
        const d = this.definedName(n.name, n.sheet ?? sheet.name)
        if (d && !isErr(d) && depth < 10) visit(d, home, node, depth + 1)
      } else if (n.type === 'func' && (n.name === 'OFFSET' || n.name === 'INDIRECT')) dynamic = true
    })
    visit(ast, sheet, null, 0)
    return { deps, dynamic }
  }

  // ── 의존 관계 ──
  private getIndex() {
    if (this.index) return this.index
    const ix: DepIndex = new Map(this.sheets.map(s => [s, { cells: new Map(), byCol: new Map(), wide: [] }]))
    const seen = new Map<string, Set<Cell>>()
    for (const c of this.formulas()) for (const d of this.deps(c)) {
      const t = ix.get(d.sheet)!
      if (d.r1 === d.r2 && d.c1 === d.c2) {
        const k = cellKey(d.r1, d.c1), set = t.cells.get(k)
        if (set) set.add(c); else t.cells.set(k, new Set([c]))
      } else {
        const k = `${this.sheets.indexOf(d.sheet)}|${d.r1}|${d.c1}|${d.r2}|${d.c2}`
        let set = seen.get(k)
        if (!set) {
          seen.set(k, (set = new Set()))
          const e = { rect: d, cells: set }
          if (d.c2 - d.c1 > 60) t.wide.push(e)
          else for (let col = d.c1; col <= d.c2; col++) { const l = t.byCol.get(col); if (l) l.push(e); else t.byCol.set(col, [e]) }
        }
        set.add(c)
      }
    }
    return (this.index = ix)
  }
  dependents(c: { sheet: Sheet; row: number; col: number; arrayRef?: Rect }): Set<Cell> {
    const out = new Set<Cell>(), t = this.getIndex().get(c.sheet)
    if (!t) return out
    const a = c.arrayRef ?? { r1: c.row, c1: c.col, r2: c.row, c2: c.col }
    for (let r = a.r1; r <= a.r2; r++) for (let k = a.c1; k <= a.c2; k++) t.cells.get(cellKey(r, k))?.forEach(x => out.add(x))
    const hit = (l: RangeDep[]) => { for (const { rect: q, cells } of l) if (q.r1 <= a.r2 && q.r2 >= a.r1 && q.c1 <= a.c2 && q.c2 >= a.c1) cells.forEach(x => out.add(x)) }
    hit(t.wide)
    for (let k = a.c1; k <= a.c2; k++) { const l = t.byCol.get(k); if (l) hit(l) }
    return out
  }
  /** 순환 참조에 실제로 포함된 셀 묶음 */
  findCycles(): Cell[][] {
    const all = [...this.formulas()], out = new Map<Cell, Cell[]>(), deg = new Map<Cell, number>()
    for (const c of all) deg.set(c, 0)
    for (const c of all) { const d = [...this.dependents(c)]; out.set(c, d); for (const x of d) deg.set(x, deg.get(x)! + 1) }
    const q = all.filter(c => !deg.get(c))
    for (let i = 0; i < q.length; i++) { for (const x of out.get(q[i])!) { const n = deg.get(x)! - 1; deg.set(x, n); if (!n) q.push(x) } deg.delete(q[i]) }
    // 남은 셀에서 강한 연결 요소를 구한다 (반복형 Tarjan)
    const idx = new Map<Cell, number>(), low = new Map<Cell, number>(), on = new Set<Cell>(), st: Cell[] = [], res: Cell[][] = []
    for (const root of deg.keys()) {
      if (idx.has(root)) continue
      const work: { c: Cell; i: number }[] = [{ c: root, i: 0 }]
      while (work.length) {
        const f = work[work.length - 1], c = f.c
        if (f.i === 0 && !idx.has(c)) { idx.set(c, idx.size); low.set(c, idx.get(c)!); st.push(c); on.add(c) }
        const next = out.get(c)!
        let pushed = false
        while (f.i < next.length) {
          const x = next[f.i++]
          if (!deg.has(x)) continue
          if (!idx.has(x)) { work.push({ c: x, i: 0 }); pushed = true; break }
          if (on.has(x)) low.set(c, Math.min(low.get(c)!, idx.get(x)!))
        }
        if (pushed) continue
        work.pop()
        if (work.length) { const p = work[work.length - 1].c; low.set(p, Math.min(low.get(p)!, low.get(c)!)) }
        if (low.get(c) === idx.get(c)) {
          const comp: Cell[] = []
          let x: Cell
          do { x = st.pop()!; on.delete(x); comp.push(x) } while (x !== c)
          if (comp.length > 1 || out.get(c)!.includes(c)) res.push(comp)
        }
      }
    }
    return res
  }

  // ── 계산 ──
  evaluator(c: { sheet: Sheet; row: number; col: number }, arrayMode: boolean) { return new Evaluator(this, c.sheet.name, c.row, c.col, arrayMode) }

  private touch(c: Cell) {
    const k = cellKey(c.row, c.col)
    if (this.txn && !this.txn.has(c)) this.txn.set(c, { before: stateOf(c), after: null })
    if (this.txn && !c.sheet.touched.has(k)) c.sheet.touched.set(k, stateOf(c))
  }
  private at(sheet: Sheet, row: number, col: number): Cell {
    const c = sheet.get(row, col)
    if (c) return c
    const n = this.put(sheet, row, col, {})
    if (this.txn) { this.txn.set(n, { before: stateOf(EMPTY), after: null }); if (!sheet.touched.has(cellKey(row, col))) sheet.touched.set(cellKey(row, col), null) }
    return n
  }
  private setFormulaDirty(c: Cell) { c.ast = undefined; c.deps = undefined; c.error = undefined; this.index = null }

  private clearSpill(c: Cell) {
    if (!c.arrayRef) return
    const k0 = cellKey(c.row, c.col)
    for (let r = c.arrayRef.r1; r <= c.arrayRef.r2; r++) for (let k = c.arrayRef.c1; k <= c.arrayRef.c2; k++) {
      const x = c.sheet.get(r, k)
      if (x && x !== c && x.spillOf === k0) { this.touch(x); x.value = null; x.spillOf = undefined; x.stale = undefined }
    }
  }
  private calc(c: Cell) {
    const ast = this.ast(c)
    this.touch(c)
    if (!ast) { c.stale = c.locked ? '데이터 표' : '해석할 수 없는 수식'; return }
    const ev = this.evaluator(c, !!(c.dynamic || c.arrayRef))
    const { value, known } = ev.run(ast)
    if (!known) { c.stale = [...ev.unsupported].join(', ') || '계산하지 못한 셀을 참조함'; return }
    c.stale = undefined
    if (!c.dynamic && !c.arrayRef) { c.value = value instanceof Arr ? value.rows[0]?.[0] ?? E.CALC : value; return }
    const a = value instanceof Arr ? value : new Arr([[value]])
    if (c.dynamic) {
      this.clearSpill(c)
      const rect: Rect = { r1: c.row, c1: c.col, r2: Math.min(MAX_ROW - 1, c.row + a.h - 1), c2: c.col + a.w - 1 }
      let blocked = false
      for (let r = rect.r1; r <= rect.r2 && !blocked; r++) for (let k = rect.c1; k <= rect.c2; k++) {
        const x = c.sheet.get(r, k)
        if (x && x !== c && (x.formula || x.value !== null)) { blocked = true; break }
      }
      if (blocked) { c.arrayRef = { r1: c.row, c1: c.col, r2: c.row, c2: c.col }; c.value = new XlError('#SPILL!'); return }
      c.arrayRef = rect
    }
    const q = c.arrayRef!, k0 = cellKey(c.row, c.col)
    for (let r = q.r1; r <= q.r2; r++) for (let k = q.c1; k <= q.c2; k++) {
      const v = a.rows[a.h === 1 ? 0 : r - q.r1]?.[a.w === 1 ? 0 : k - q.c1], val = v === undefined ? E.NA : v ?? 0
      if (r === c.row && k === c.col) { c.value = val; continue }
      const x = this.at(c.sheet, r, k)
      this.touch(x); x.value = val; x.spillOf = k0
    }
  }
  /** seeds와 그 영향을 받는 수식을 의존 순서대로 다시 계산한다. 계산한 셀 수를 돌려준다. allow를 주면 해당 셀만 계산한다. */
  recalc(seeds: Iterable<Cell>, allow: (c: Cell) => boolean = () => true): number {
    const start = new Set(seeds), dirty = new Set<Cell>(), edges = new Map<Cell, Set<Cell>>()
    for (const c of this.formulas()) { this.deps(c); if (c.dynamicDeps && !start.has(c) && allow(c)) dirty.add(c) }
    for (const c of start) if (c.formula) dirty.add(c)
    const queue = new Set<Cell>([...start, ...dirty])
    for (const c of queue) {
      const d = new Set([...this.dependents(c)].filter(allow))
      edges.set(c, d)
      for (const x of d) { dirty.add(x); queue.add(x) }
    }
    const deg = new Map<Cell, number>()
    for (const c of dirty) deg.set(c, 0)
    for (const c of dirty) for (const x of edges.get(c) ?? []) deg.set(x, deg.get(x)! + 1)
    const order = [...dirty].filter(c => !deg.get(c)), late = order.filter(c => c.dynamicDeps)
    // INDIRECT·OFFSET은 실제 의존 셀을 미리 알 수 없으므로 가능한 한 뒤에 계산한다
    const run = order.filter(c => !c.dynamicDeps)
    let i = 0, l = 0
    while (i < run.length || l < late.length) {
      const c = i < run.length ? run[i++] : late[l++]
      const spilled = c.arrayRef
      this.calc(c); deg.delete(c); this.circular.delete(c)
      for (const x of edges.get(c) ?? []) { const n = deg.get(x)! - 1; deg.set(x, n); if (!n) (x.dynamicDeps ? late : run).push(x) }
      // 동적 배열의 크기가 커져 새로 덮은 셀을 참조하는 수식
      if (c.arrayRef && c.arrayRef !== spilled) for (const x of this.dependents(c)) if (!dirty.has(x) && x !== c && allow(x)) { dirty.add(x); deg.set(x, 0); edges.set(x, this.dependents(x)); for (const y of edges.get(x)!) if (deg.has(y)) deg.set(y, deg.get(y)! + 1); run.push(x) }
    }
    for (const c of deg.keys()) { this.touch(c); this.circular.add(c); if (!this.iterate) c.value = 0; else c.stale = '반복 계산' }
    return dirty.size
  }

  // ── 편집 ──
  /** 문자열 입력을 셀 상태로 바꾼다. 수식이면 문법 오류를 던진다. */
  private interpret(e: Edit, cur: Cell | undefined, holes = false): CellState {
    const t = e.input
    if (t.startsWith('=') && t.length > 1) {
      const ast = parse(t, holes)
      const multi = (n: Node) => { const d = this.depsOf(n, e.sheet, e.row, e.col).deps[0]; return !!d && (d.r1 !== d.r2 || d.c1 !== d.c2) }
      if (cur?.arrayRef && !cur.dynamic) return { value: null, formula: t, arrayRef: cur.arrayRef }
      return { value: null, formula: t, dynamic: needsArray(ast, multi) || topRange(ast, multi) || undefined }
    }
    if (t === '') return { value: null }
    if (t[0] === "'") return { value: t.slice(1) }
    if (/^(true|false)$/i.test(t)) return { value: /^t/i.test(t) }
    if (/^#(REF!|N\/A|DIV\/0!|NAME\?|NULL!|NUM!|VALUE!)$/i.test(t)) return { value: new XlError(t.toUpperCase()) }
    const n = parseNumberText(t)
    if (n !== null) return { value: n }
    const f = String(this.formats[cur?.style ?? 0] ?? ''), d = /[ymdhs]/i.test(f.replace(/"[^"]*"|\[[^\]]*\]/g, '')) ? parseDateText(t.trim()) : null
    return { value: d ?? t }
  }
  /** 입력했을 때의 셀 상태를 문서에 반영하지 않고 미리 본다 */
  preview(e: Edit): CellState { return this.interpret(e, e.sheet.get(e.row, e.col), true) }
  /** 편집할 수 없으면 이유를 돌려준다 */
  editBlock(sheet: Sheet, row: number, col: number): string | null {
    const c = sheet.get(row, col)
    if (c?.locked) return '데이터 표의 결과 셀은 이 도구에서 편집할 수 없습니다.'
    if (c?.spillOf !== undefined) {
      const o = sheet.cells.get(c.spillOf)
      return `배열 수식 결과의 일부입니다. 수식이 있는 ${o ? '첫 셀' : '셀'}을 편집하세요.`
    }
    return null
  }
  edit(edits: Edit[]): number {
    const plan = edits.map(e => {
      const why = this.editBlock(e.sheet, e.row, e.col)
      if (why) throw new Error(why)
      const cur = e.sheet.get(e.row, e.col)
      return { e, next: this.interpret(e, cur) }
    })
    this.txn = new Map()
    try {
      const seeds: Cell[] = []
      for (const { e, next } of plan) {
        const c = this.at(e.sheet, e.row, e.col)
        this.touch(c)
        if (c.arrayRef && !(next.arrayRef && !c.dynamic)) this.clearSpill(c)
        this.circular.delete(c)
        const keep = next.formula && c.formula ? c.value : next.value // 계산하지 못하면 이전 값을 남겨 둔다
        Object.assign(c, { formula: undefined, arrayRef: undefined, dynamic: undefined, stale: undefined, spillOf: undefined }, next, { value: keep })
        this.setFormulaDirty(c)
        seeds.push(c)
      }
      // 막혀 있던 동적 배열이 풀렸거나 새 값이 가로막은 경우도 다시 계산한다
      for (const c of this.formulas()) if (c.dynamic && isErr(c.value) && c.value.code === '#SPILL!') seeds.push(c)
      const n = this.recalc(seeds)
      for (const [c, s] of this.txn) s.after = stateOf(c)
      this.undoStack.push(this.txn); if (this.undoStack.length > 200) this.undoStack.shift()
      this.redoStack = []
      return n
    } finally { this.txn = null; this.version++ }
  }
  private apply(t: Txn, key: 'before' | 'after') {
    for (const [c, s] of t) {
      const k = cellKey(c.row, c.col)
      if (!c.sheet.touched.has(k)) c.sheet.touched.set(k, stateOf(c))
      const f = c.formula
      Object.assign(c, s[key])
      if (c.formula !== f) this.setFormulaDirty(c)
    }
    this.circular = new Set(this.findCycles().flat())
    this.version++
  }
  undo(): Cell | null { const t = this.undoStack.pop(); if (!t) return null; this.apply(t, 'before'); this.redoStack.push(t); return t.keys().next().value ?? null }
  redo(): Cell | null { const t = this.redoStack.pop(); if (!t) return null; this.apply(t, 'after'); this.undoStack.push(t); return t.keys().next().value ?? null }
  get dirty() { return this.undoStack[this.undoStack.length - 1] !== this.savedAt }
  markSaved() { this.savedAt = this.undoStack[this.undoStack.length - 1]; for (const s of this.sheets) s.touched.clear() }
  /** 이번 세션에서 바뀐 수식·입력 목록 */
  changes(): { cell: Cell; before: CellState | null }[] {
    const first = new Map<Cell, CellState | null>()
    for (const t of this.undoStack) for (const [c, s] of t) if (!first.has(c)) first.set(c, s.before)
    return [...first].filter(([c, b]) => (b?.formula ?? null) !== (c.formula ?? null) || (!c.formula && c.spillOf === undefined && b?.spillOf === undefined && b?.value !== c.value)).map(([cell, before]) => ({ cell, before }))
  }

  isVolatile(ast: Node) { let v = false; walk(ast, n => { if (n.type === 'func' && VOLATILE.has(n.name)) v = true }); return v }
  isSupported(name: string) { return FUNCTIONS.has(name) }
}

/** 결과 자체가 여러 셀인 수식 (=A1:A3) */
function topRange(n: Node, multi: (n: Node) => boolean): boolean {
  if (n.type === 'paren') return topRange(n.arg, multi)
  if (n.type === 'ref') return n.kind !== 'cell'
  if (n.type === 'array') return n.rows.length > 1 || n.rows[0].length > 1
  return (n.type === 'name' || n.type === 'struct') && multi(n)
}
