import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { XLFN, XLWS } from './catalog'
import { parse, replaceSpans, shiftFormula, tokenize, walk } from './parser'
import { addr, cellKey, colIndex, keyCol, keyRow, parseRect, rectName } from './refs'
import { XlError, isErr, parseDateText, type Scalar } from './values'
import { Sheet, Workbook, type Cell, type CellState } from './workbook'
import { attrs, child, esc, escX, kids, parseXml, unesc, unescX, type XmlEl } from './xml'

// ── 수식 표기 변환 ────────────────────────────────────
/** 파일 안의 표기(_xlfn.XLOOKUP 등) → 화면 표기 */
export function fromFile(f: string): string {
  const s = f.includes('_xl') ? f.replace(/"(?:[^"]|"")*"|'(?:[^']|'')*'|_xlfn\.|_xlws\.|_xlpm\.|_xludf\./g, m => (m[0] === '_' ? '' : m)) : f
  // 같은 행 참조는 Excel 화면처럼 표[@열]로 줄여 보여준다. 저장할 때 toFile이 되돌린다
  return '=' + (s.includes('[#This Row]') ? s.replace(/"(?:[^"]|"")*"|\[\[#This Row\],\[([\p{L}\p{N}_]+)\]\]/gu, (m, c) => (c ? `[@${c}]` : m)) : s)
}
/** 화면 표기 → 파일 안의 표기 */
export function toFile(src: string, ctx: { dynamic?: boolean; table?: string } = {}): string {
  const spans: { start: number; end: number; text: string }[] = []
  let ast
  try { ast = parse(src) } catch { return src.slice(1) }
  const params = new Set<string>()
  walk(ast, n => {
    if (n.type !== 'func') return
    n.args.forEach((a, i) => {
      if (a.type === 'name' && i < n.args.length - 1 && ((n.name === 'LET' && i % 2 === 0) || n.name === 'LAMBDA')) params.add(a.name.toUpperCase())
    })
  })
  for (const t of tokenize(src)) {
    const up = t.text.toUpperCase()
    if (t.kind === 'func') spans.push({ start: t.start, end: t.end, text: params.has(up) ? `_xlpm.${t.text}` : XLWS.has(up) ? `_xlfn._xlws.${up}` : XLFN.has(up) ? `_xlfn.${up}` : up.includes('!') ? t.text : up })
    else if (t.kind === 'name' && params.has(up)) spans.push({ start: t.start, end: t.end, text: `_xlpm.${t.text}` })
    else if (t.kind === 'struct') {
      const m = /^([^[]*)\[@(.*)\]$/s.exec(t.text)
      if (m) {
        const table = m[1] || ctx.table || '', col = m[2].trim()
        spans.push({ start: t.start, end: t.end, text: `${table}[[#This Row]${col ? ',' + (col[0] === '[' ? col : `[${col}]`) : ''}]` })
      }
    }
  }
  walk(ast, n => {
    if (n.type === 'postfix' && n.op === '#') spans.push({ start: n.start, end: n.start, text: '_xlfn.ANCHORARRAY(' }, { start: n.end - 1, end: n.end, text: ')' })
    if (n.type === 'unary' && n.op === '@') {
      spans.push({ start: n.start, end: n.start + 1, text: ctx.dynamic ? '_xlfn.SINGLE(' : '' })
      if (ctx.dynamic) spans.push({ start: n.end, end: n.end, text: ')' })
    }
  })
  return replaceSpans(src, spans).slice(1)
}

// ── 시트 XML 훑기 ─────────────────────────────────────
interface RawCell { start: number; end: number; row: number; col: number; attr: string; inner: string }
interface RawRow { start: number; end: number; row: number; attr: string; innerStart: number; innerEnd: number; selfClose: boolean }

function* scanRows(xml: string, from: number, to: number): Generator<RawRow> {
  const re = /<((?:\w+:)?)row\b([^>]*?)(\/?)>/g
  re.lastIndex = from
  let prev = -1, m: RegExpExecArray | null
  while ((m = re.exec(xml)) && m.index < to) {
    const r = /(?:^|\s)r\s*=\s*["'](\d+)["']/.exec(m[2]), row = r ? +r[1] - 1 : prev + 1
    prev = row
    const innerStart = m.index + m[0].length
    if (m[3]) { yield { start: m.index, end: innerStart, row, attr: m[2], innerStart, innerEnd: innerStart, selfClose: true }; continue }
    const close = `</${m[1]}row>`, e = xml.indexOf(close, innerStart)
    if (e < 0) throw new Error('시트 XML이 손상되었습니다.')
    yield { start: m.index, end: e + close.length, row, attr: m[2], innerStart, innerEnd: e, selfClose: false }
    re.lastIndex = e + close.length
  }
}
function* scanCells(xml: string, r: RawRow): Generator<RawCell> {
  const re = /<((?:\w+:)?)c\b([^>]*?)(\/?)>/g
  re.lastIndex = r.innerStart
  let prev = -1, m: RegExpExecArray | null
  while ((m = re.exec(xml)) && m.index < r.innerEnd) {
    const a = /(?:^|\s)r\s*=\s*["']([A-Z]+)\d+["']/.exec(m[2]), col = a ? colIndex(a[1]) : prev + 1
    prev = col
    const s = m.index + m[0].length
    if (m[3]) { yield { start: m.index, end: s, row: r.row, col, attr: m[2], inner: '' }; continue }
    const close = `</${m[1]}c>`, e = xml.indexOf(close, s)
    if (e < 0) throw new Error('시트 XML이 손상되었습니다.')
    yield { start: m.index, end: e + close.length, row: r.row, col, attr: m[2], inner: xml.slice(s, e) }
    re.lastIndex = e + close.length
  }
}
function sheetData(xml: string): { from: number; to: number; prefix: string; empty: boolean; start: number; end: number } {
  const m = /<((?:\w+:)?)sheetData\b[^>]*?(\/?)>/.exec(xml)
  if (!m) throw new Error('워크시트 형식이 아닙니다.')
  const from = m.index + m[0].length
  if (m[2]) return { from, to: from, prefix: m[1], empty: true, start: m.index, end: from }
  const to = xml.indexOf(`</${m[1]}sheetData>`, from)
  return { from, to, prefix: m[1], empty: false, start: m.index, end: to + `</${m[1]}sheetData>`.length }
}
const elem = (inner: string, name: string): { attr: string; text: string; raw: string } | null => {
  const m = new RegExp(`<((?:\\w+:)?)${name}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</\\1${name}>)`).exec(inner)
  return m ? { attr: m[2], text: m[3] ?? '', raw: m[0] } : null
}

// ── 읽기 ──────────────────────────────────────────────
const richText = (si: XmlEl): string => unescX(si.children.map(c => (c.name === 't' ? c.text : c.name === 'r' ? child(c, 't')?.text ?? '' : '')).join(''))
function resolvePath(base: string, target: string): string {
  if (target[0] === '/') return target.slice(1)
  const parts = base.split('/').slice(0, -1)
  for (const p of target.split('/')) if (p === '..') parts.pop(); else if (p !== '.') parts.push(p)
  return parts.join('/')
}
const relsPath = (p: string) => p === '' ? '_rels/.rels' : p.replace(/([^/]+)$/, '_rels/$1.rels')
const read = (files: Record<string, Uint8Array>, p: string) => {
  const f = files[p] ?? files[Object.keys(files).find(k => k.toLowerCase() === p.toLowerCase()) ?? '']
  return f ? strFromU8(f).replace(/^\uFEFF/, '') : undefined
}
function rels(files: Record<string, Uint8Array>, p: string) {
  const x = read(files, relsPath(p))
  return new Map(kids(x ? parseXml(x) : undefined, 'Relationship').map(r => [r.attrs.Id, { type: r.attrs.Type?.split('/').pop() ?? '', path: r.attrs.TargetMode === 'External' ? r.attrs.Target : resolvePath(p, r.attrs.Target) }]))
}

export function loadXlsx(bytes: Uint8Array): Workbook {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('암호로 보호되었거나 예전 형식(.xls)인 파일입니다. Excel에서 암호를 풀거나 .xlsx로 저장한 뒤 열어 주세요.')
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('Excel 통합 문서(.xlsx, .xlsm)가 아닙니다.')
  let files: Record<string, Uint8Array>
  try { files = unzipSync(bytes) } catch { throw new Error('파일이 손상되어 열 수 없습니다.') }
  const wb = new Workbook()
  wb.files = files
  const root = [...rels(files, '').values()].find(r => r.type === 'officeDocument')?.path ?? 'xl/workbook.xml'
  const wbXml = read(files, root)
  if (!wbXml) throw new Error(files['xl/workbook.bin'] ? '.xlsb 형식은 지원하지 않습니다. .xlsx로 저장한 뒤 열어 주세요.' : 'Excel 통합 문서가 아닙니다.')
  const w = parseXml(wbXml), wr = rels(files, root)
  const on = (v?: string) => v === '1' || v === 'true'
  wb.date1904 = on(child(w, 'workbookPr')?.attrs.date1904)
  wb.manualCalc = child(w, 'calcPr')?.attrs.calcMode === 'manual'
  wb.iterate = on(child(w, 'calcPr')?.attrs.iterate)
  wb.hasMacros = Object.keys(files).some(f => /vbaProject\.bin$/i.test(f))

  const find = (type: string) => [...wr.values()].find(r => r.type === type)?.path
  const sstXml = find('sharedStrings') && read(files, find('sharedStrings')!)
  const sst = sstXml ? kids(parseXml(sstXml), 'si').map(richText) : []
  const stXml = find('styles') && read(files, find('styles')!)
  if (stXml) {
    const st = parseXml(stXml), custom = new Map(kids(child(st, 'numFmts'), 'numFmt').map(n => [n.attrs.numFmtId, n.attrs.formatCode]))
    wb.formats = kids(child(st, 'cellXfs'), 'xf').map(x => {
      const id = x.attrs.numFmtId ?? '0', c = custom.get(id)
      if (c !== undefined) return c
      if (id === '14' || (+id >= 27 && +id <= 31) || (+id >= 50 && +id <= 58) || id === '36') return 'yyyy-mm-dd'
      if (id === '22') return 'yyyy-mm-dd hh:mm'
      if (+id >= 32 && +id <= 35) return 'h:mm:ss'
      return +id
    })
  }
  for (const s of kids(child(w, 'sheets'), 'sheet')) {
    const id = Object.entries(s.attrs).find(([k]) => /(^|:)id$/.test(k) && k !== 'sheetId')?.[1], rel = id ? wr.get(id) : undefined
    if (!rel || rel.type !== 'worksheet') { wb.sheets.push(new Sheet(s.attrs.name, '', true)); continue }
    const sheet = new Sheet(s.attrs.name, rel.path, s.attrs.state === 'hidden' || s.attrs.state === 'veryHidden')
    wb.sheets.push(sheet)
    readSheet(wb, sheet, read(files, rel.path) ?? '<sheetData/>', sst)
    for (const r of rels(files, rel.path).values()) if (r.type === 'table') {
      const x = read(files, r.path)
      if (!x) continue
      const t = parseXml(x), rect = parseRect(t.attrs.ref)
      if (rect) wb.tables.push({ name: t.attrs.displayName ?? t.attrs.name, sheet, rect, header: +(t.attrs.headerRowCount ?? 1), totals: +(t.attrs.totalsRowCount ?? 0), columns: kids(child(t, 'tableColumns'), 'tableColumn').map(c => unescX(c.attrs.name)) })
    }
  }
  for (const d of kids(child(w, 'definedNames'), 'definedName')) {
    if (d.attrs.name.startsWith('_xlnm.')) continue
    const formula = fromFile(d.text), ls = d.attrs.localSheetId
    let ast = null
    try { ast = parse(formula) } catch { /* 해석할 수 없는 이름은 #REF!로 처리 */ }
    wb.names.push({ name: d.attrs.name, formula, sheet: ls === undefined ? undefined : wb.sheets[+ls], ast })
  }
  if (!wb.sheets.some(s => s.path)) throw new Error('워크시트가 없는 파일입니다.')
  const todo = [...wb.formulas()].filter(c => !c.cached && !c.locked)
  if (todo.length) wb.recalc(todo, c => !c.cached) // 저장된 값은 그대로 두어야 재계산 값과 비교할 수 있다
  return wb
}

function readSheet(wb: Workbook, sheet: Sheet, xml: string, sst: string[]) {
  const sd = sheetData(xml), head = xml.slice(0, sd.start), tail = xml.slice(sd.end)
  for (const m of head.matchAll(/<(?:\w+:)?col\s([^>]*)>/g)) {
    const a = attrs(m[1]), width = a.hidden === '1' ? 0 : +a.width
    if (Number.isFinite(width)) for (let c = +a.min - 1; c < Math.min(+a.max, +a.min + 500); c++) sheet.widths.set(c, width)
  }
  for (const m of tail.matchAll(/<(?:\w+:)?mergeCell\s[^>]*ref="([^"]+)"/g)) { const r = parseRect(m[1]); if (r) sheet.merges.push(r) }
  const shared = new Map<string, { formula: string; row: number; col: number }>()
  const arrays: Cell[] = []
  for (const r of scanRows(xml, sd.from, sd.to)) {
    if (/\shidden\s*=\s*["'](1|true)["']/.test(r.attr)) sheet.hiddenRows.add(r.row)
    for (const c of scanCells(xml, r)) {
      const a = attrs(c.attr), v = elem(c.inner, 'v'), f = elem(c.inner, 'f')
      const cell: Cell = { row: c.row, col: c.col, sheet, style: +(a.s ?? 0), value: null, cached: !!v }
      const raw = v ? unesc(v.text) : ''
      if (a.t === 'inlineStr') { const is = elem(c.inner, 'is'); cell.value = is ? richText(parseXml(`<is>${is.text}</is>`)) : ''; cell.cached = true }
      else if (v) switch (a.t) {
        case 's': cell.value = sst[+raw] ?? ''; break
        case 'str': cell.value = unescX(raw); break
        case 'b': cell.value = raw.trim() === '1'; break
        case 'e': cell.value = new XlError(raw.trim()); break
        case 'd': cell.value = parseDateText(raw.replace('T', ' ').replace(/Z$|\.\d+$/, '')) ?? raw; break
        default: cell.value = raw.trim() === '' ? null : Number(raw)
      }
      if (f) {
        const fa = attrs(f.attr), body = unesc(f.text)
        if (fa.t === 'shared') {
          cell.si = fa.si
          const g = shared.get(fa.si)
          if (body) { cell.formula = fromFile(body); shared.set(fa.si, { formula: cell.formula, row: c.row, col: c.col }) }
          else if (g) cell.formula = shiftFormula(g.formula, c.row - g.row, c.col - g.col)
        } else if (fa.t === 'dataTable') { cell.formula = `=TABLE(${fa.r1 ?? ''}${fa.r2 ? ',' + fa.r2 : ''})`; cell.locked = true }
        else if (body) {
          cell.formula = fromFile(body)
          if (fa.t === 'array') { cell.arrayRef = parseRect(fa.ref ?? addr(c.row, c.col)) ?? undefined; if (a.cm) cell.dynamic = true; arrays.push(cell) }
        }
      }
      if (cell.value === null && !cell.formula && !a.s) continue
      sheet.cells.set(cellKey(c.row, c.col), cell)
      if (cell.value !== null || cell.formula) { sheet.maxRow = Math.max(sheet.maxRow, c.row); sheet.maxCol = Math.max(sheet.maxCol, c.col) }
    }
  }
  for (const a of arrays) for (let r = a.arrayRef!.r1; r <= a.arrayRef!.r2; r++) for (let c = a.arrayRef!.c1; c <= a.arrayRef!.c2; c++) {
    if (r === a.row && c === a.col) continue
    const x = sheet.get(r, c)
    if (x && !x.formula) x.spillOf = cellKey(a.row, a.col)
    else if (!x) wb.put(sheet, r, c, { spillOf: cellKey(a.row, a.col) })
  }
}

// ── 쓰기 ──────────────────────────────────────────────
const FILE_ERRORS = new Set(['#REF!', '#N/A', '#DIV/0!', '#NAME?', '#NULL!', '#NUM!', '#VALUE!'])
function valueXml(p: string, v: Scalar, formula: boolean): { t: string; xml: string } {
  if (v === null) return { t: '', xml: '' }
  if (typeof v === 'number') return { t: '', xml: `<${p}v>${v}</${p}v>` }
  if (typeof v === 'boolean') return { t: 'b', xml: `<${p}v>${v ? 1 : 0}</${p}v>` }
  if (isErr(v)) return { t: 'e', xml: `<${p}v>${FILE_ERRORS.has(v.code) ? v.code : '#VALUE!'}</${p}v>` }
  if (formula) return { t: 'str', xml: `<${p}v>${escX(v)}</${p}v>` }
  return { t: 'inlineStr', xml: `<${p}is><${p}t xml:space="preserve">${escX(v)}</${p}t></${p}is>` }
}

function patchSheet(xml: string, changes: Map<number, { cell: Cell; full: boolean }>, cm: number, wb: Workbook): string {
  const sd = sheetData(xml), p = sd.prefix
  const build = (ch: { cell: Cell; full: boolean }, raw?: RawCell): string => {
    const c = ch.cell, a = raw ? attrs(raw.attr) : {}
    const old = raw && elem(raw.inner, 'f')
    let f = ''
    if (!ch.full && old) f = old.raw
    else if (c.formula) {
      const table = wb.tables.find(t => t.sheet === c.sheet && c.row >= t.rect.r1 && c.row <= t.rect.r2 && c.col >= t.rect.c1 && c.col <= t.rect.c2)?.name
      const body = esc(toFile(c.formula, { dynamic: c.dynamic, table }))
      f = c.dynamic || c.arrayRef ? `<${p}f t="array" ref="${rectName(c.arrayRef ?? { r1: c.row, c1: c.col, r2: c.row, c2: c.col })}">${body}</${p}f>` : `<${p}f>${body}</${p}f>`
    }
    const v = c.stale ? { t: '', xml: '' } : valueXml(p, c.value, !!f)
    const at: string[] = [`r="${addr(c.row, c.col)}"`]
    const s = a.s ?? (c.style ? String(c.style) : undefined)
    if (s) at.push(`s="${s}"`)
    if (v.t) at.push(`t="${v.t}"`)
    if (!ch.full && a.cm) at.push(`cm="${a.cm}"`)
    else if (ch.full && c.dynamic) at.push(`cm="${cm}"`)
    if (a.ph) at.push(`ph="${a.ph}"`)
    return f || v.xml ? `<${p}c ${at.join(' ')}>${f}${v.xml}</${p}c>` : s ? `<${p}c ${at.join(' ')}/>` : ''
  }
  const byRow = new Map<number, Map<number, { cell: Cell; full: boolean }>>()
  for (const [k, ch] of changes) { const r = keyRow(k); if (!byRow.has(r)) byRow.set(r, new Map()); byRow.get(r)!.set(keyCol(k), ch) }
  const rowNums = [...byRow.keys()].sort((a, b) => a - b)
  const newRow = (r: number) => { const s = [...byRow.get(r)!].sort((a, b) => a[0] - b[0]).map(([, ch]) => build(ch)).join(''); return s ? `<${p}row r="${r + 1}">${s}</${p}row>` : '' }
  let out = '', pos = sd.from, ri = 0
  if (!sd.empty) for (const r of scanRows(xml, sd.from, sd.to)) {
    out += xml.slice(pos, r.start)
    while (ri < rowNums.length && rowNums[ri] < r.row) out += newRow(rowNums[ri++])
    if (rowNums[ri] !== r.row) { out += xml.slice(r.start, r.end); pos = r.end; continue }
    ri++
    const cols = [...byRow.get(r.row)!].sort((a, b) => a[0] - b[0])
    let ci = 0, inner = '', q = r.innerStart
    for (const c of scanCells(xml, r)) {
      inner += xml.slice(q, c.start)
      while (ci < cols.length && cols[ci][0] < c.col) inner += build(cols[ci++][1])
      if (ci < cols.length && cols[ci][0] === c.col) inner += build(cols[ci++][1], c)
      else inner += xml.slice(c.start, c.end)
      q = c.end
    }
    const rest = xml.slice(q, r.innerEnd)
    while (ci < cols.length) inner += build(cols[ci++][1])
    // spans는 최적화용 힌트라서 새 열이 추가되면 틀릴 수 있으므로 뺀다. r이 생략된 행에는 번호를 적는다
    let ra = r.attr.replace(/\sspans\s*=\s*("[^"]*"|'[^']*')/, '')
    if (!/(?:^|\s)r\s*=/.test(ra)) ra = ` r="${r.row + 1}"` + ra
    out += `<${p}row${ra}>${inner}${rest}</${p}row>`
    pos = r.end
  }
  out += xml.slice(pos, sd.to)
  while (ri < rowNums.length) out += newRow(rowNums[ri++])
  let head = xml.slice(0, sd.start)
  const s = [...changes.values()][0]?.cell.sheet
  if (s) head = head.replace(/(<(?:\w+:)?dimension\s+ref=")([^"]+)"/, (m, a, ref) => { const d = parseRect(ref); return d ? `${a}${rectName({ r1: d.r1, c1: d.c1, r2: Math.max(d.r2, s.maxRow), c2: Math.max(d.c2, s.maxCol) })}"` : m })
  return `${head}<${p}sheetData>${out}</${p}sheetData>${xml.slice(sd.end)}`
}

const META_NS = 'http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray'
/** 동적 배열 수식에 필요한 메타데이터를 준비하고 cm 번호를 돌려준다 */
function ensureDynamicMeta(files: Record<string, Uint8Array>, wbPath: string): number {
  const rel = [...rels(files, wbPath).values()].find(r => r.type === 'sheetMetadata')
  const cur = rel && read(files, rel.path)
  if (cur) {
    const m = parseXml(cur), types = kids(child(m, 'metadataTypes'), 'metadataType')
    const t = types.findIndex(x => x.attrs.name === 'XLDAPR') + 1
    const i = kids(child(m, 'cellMetadata'), 'bk').findIndex(b => child(b, 'rc')?.attrs.t === String(t))
    if (t && i >= 0) return i + 1
    throw new Error('이 파일의 메타데이터 구조에는 새 동적 배열 수식을 추가할 수 없습니다.')
  }
  const path = wbPath.replace(/[^/]+$/, 'metadata.xml')
  files[path] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="${META_NS}"><metadataTypes count="1"><metadataType name="XLDAPR" minSupportedVersion="120000" copy="1" pasteAll="1" pasteValues="1" merge="1" splitFirst="1" rowColShift="1" clearFormats="1" clearComments="1" assign="1" coerce="1" cellMeta="1"/></metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="1"><bk><rc t="1" v="0"/></bk></cellMetadata></metadata>`)
  addPart(files, wbPath, path, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheetMetadata+xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sheetMetadata')
  return 1
}
function addPart(files: Record<string, Uint8Array>, wbPath: string, path: string, type: string, rel: string) {
  const ct = read(files, '[Content_Types].xml')!, rp = relsPath(wbPath), r = read(files, rp)!
  const cp = /<\/(\w+:)?Types>/.exec(ct)?.[1] ?? '', rpfx = /<\/(\w+:)?Relationships>/.exec(r)?.[1] ?? ''
  let n = 1
  while (r.includes(`"rIdEx${n}"`)) n++
  files['[Content_Types].xml'] = strToU8(ct.replace(/<\/(\w+:)?Types>/, m => `<${cp}Override PartName="/${path}" ContentType="${type}"/>${m}`))
  files[rp] = strToU8(r.replace(/<\/(\w+:)?Relationships>/, m => `<${rpfx}Relationship Id="rIdEx${n}" Type="${rel}" Target="/${path}"/>${m}`))
}
/** 수식 구성이 바뀌면 calcChain이 맞지 않으므로 없애고, 열 때 전체를 다시 계산하게 한다 */
function resetCalc(files: Record<string, Uint8Array>, wbPath: string) {
  const rp = relsPath(wbPath), r = read(files, rp)
  for (const x of rels(files, wbPath).values()) if (x.type === 'calcChain') {
    delete files[x.path]
    files['[Content_Types].xml'] = strToU8(read(files, '[Content_Types].xml')!.replace(/<(?:\w+:)?Override\b[^>]*calcChain[^>]*\/>/g, ''))
    files[rp] = strToU8(r!.replace(/<(?:\w+:)?Relationship\b[^>]*relationships\/calcChain"[^>]*\/>/g, ''))
  }
  let w = read(files, wbPath)!
  if (/<(?:\w+:)?calcPr\b/.test(w)) w = w.replace(/<((?:\w+:)?)calcPr\b([^>]*?)(\/?)>/, (_, p, a, s) => `<${p}calcPr${a.replace(/\sfullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${s}>`)
  else {
    // 스키마 순서: … definedNames, calcPr, … 이므로 definedNames나 externalReferences, sheets 뒤에 넣는다
    const p = /<(\w+:)?workbook\b/.exec(w)?.[1] ?? ''
    for (const tag of ['definedNames', 'externalReferences', 'functionGroups', 'sheets']) {
      const close = `</${p}${tag}>`, i = w.indexOf(close)
      if (i >= 0) { w = w.slice(0, i + close.length) + `<${p}calcPr calcId="191029" fullCalcOnLoad="1"/>` + w.slice(i + close.length); break }
    }
  }
  files[wbPath] = strToU8(w)
}

const same = (a: Scalar, b: Scalar) => a === b || (isErr(a) && isErr(b) && a.code === b.code)
const sameRef = (a: CellState | null, b: CellState) => JSON.stringify(a?.arrayRef) === JSON.stringify(b.arrayRef)

/** 바뀐 셀만 원본에 반영한 파일을 만든다. 성공하면 commit()으로 기준 상태를 갱신한다. */
export function saveXlsx(wb: Workbook): { bytes: Uint8Array; commit: () => void } {
  const files = { ...wb.files }
  const wbPath = [...rels(files, '').values()].find(r => r.type === 'officeDocument')?.path ?? 'xl/workbook.xml'
  let cm = 0, any = false
  const regrouped: Cell[] = []
  for (const s of wb.sheets) {
    const ch = new Map<number, { cell: Cell; full: boolean }>(), groups = new Set<string>()
    for (const [k, o] of s.touched) {
      const c = s.cells.get(k)
      if (!c) continue
      const f = (o?.formula ?? null) !== (c.formula ?? null) || !sameRef(o, c) || !!o?.dynamic !== !!c.dynamic
      if (!f && same(o?.value ?? null, c.value) && o?.stale === c.stale) continue
      ch.set(k, { cell: c, full: f })
      if (f && c.si !== undefined) groups.add(c.si)
    }
    if (!ch.size) continue
    any = true
    if (groups.size) for (const [k, c] of s.cells) if (c.si !== undefined && groups.has(c.si)) { ch.set(k, { cell: c, full: true }); regrouped.push(c) }
    if (!cm && [...ch.values()].some(x => x.full && x.cell.dynamic && x.cell.formula)) cm = ensureDynamicMeta(files, wbPath)
    files[s.path] = strToU8(patchSheet(read(files, s.path)!, ch, cm, wb))
  }
  if (any) resetCalc(files, wbPath)
  const order: Record<string, Uint8Array> = {}
  if (files['[Content_Types].xml']) order['[Content_Types].xml'] = files['[Content_Types].xml']
  Object.assign(order, files)
  return {
    bytes: zipSync(order, { level: 6 }),
    commit: () => { wb.files = files; for (const c of regrouped) c.si = undefined; wb.markSaved() },
  }
}

// ── 새 통합 문서 ──────────────────────────────────────
export interface NewSheet { name: string; cells: Record<string, string | number | boolean | { f: string; v?: number | string; s?: number } | { v: number | string; s: number }>; widths?: number[] }
/** 스타일: 0 일반, 1 #,##0, 2 0.0%, 3 날짜, 4 굵게 */
export function buildXlsx(sheets: NewSheet[], names: Record<string, string> = {}): Uint8Array {
  const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const H = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
  const f: Record<string, Uint8Array> = {}
  f['[Content_Types].xml'] = strToU8(`${H}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`).join('')}</Types>`)
  f['_rels/.rels'] = strToU8(`${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  const dn = Object.entries(names).map(([k, v]) => `<definedName name="${esc(k)}">${esc(v)}</definedName>`).join('')
  f['xl/workbook.xml'] = strToU8(`${H}<workbook xmlns="${NS}" xmlns:r="${REL}"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>${dn ? `<definedNames>${dn}</definedNames>` : ''}<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`)
  f['xl/_rels/workbook.xml.rels'] = strToU8(`${H}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`)
  const xf = (n: number, font = 0) => `<xf numFmtId="${n}" fontId="${font}" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>`
  f['xl/styles.xml'] = strToU8(`${H}<styleSheet xmlns="${NS}"><numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts><fonts count="2"><font><sz val="11"/><name val="맑은 고딕"/></font><font><b/><sz val="11"/><name val="맑은 고딕"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">${xf(0)}${xf(3)}${xf(164)}${xf(14)}${xf(0, 1)}</cellXfs></styleSheet>`)
  sheets.forEach((s, i) => {
    const rows = new Map<number, [number, string][]>()
    for (const [a, c] of Object.entries(s.cells)) {
      const r = parseRect(a)!, o = typeof c === 'object' ? c : { v: c, s: 0 }
      const val = 'f' in o && o.v === undefined ? { t: '', xml: '' } : valueXml('', o.v as Scalar, 'f' in o)
      const x = `<c r="${a}"${o.s ? ` s="${o.s}"` : ''}${val.t ? ` t="${val.t}"` : ''}>${'f' in o ? `<f>${esc(toFile(o.f))}</f>` : ''}${val.xml}</c>`
      if (!rows.has(r.r1)) rows.set(r.r1, [])
      rows.get(r.r1)!.push([r.c1, x])
    }
    const body = [...rows].sort((a, b) => a[0] - b[0]).map(([r, cs]) => `<row r="${r + 1}">${cs.sort((a, b) => a[0] - b[0]).map(c => c[1]).join('')}</row>`).join('')
    const cols = s.widths?.length ? `<cols>${s.widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''
    f[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(`${H}<worksheet xmlns="${NS}">${cols}<sheetData>${body}</sheetData></worksheet>`)
  })
  return zipSync(f)
}
