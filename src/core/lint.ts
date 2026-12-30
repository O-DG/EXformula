import { CATALOG, EXCEL_ONLY, VOLATILE } from './catalog'
import { Evaluator } from './evaluate'
import { children, refRect, relativeKey, shiftFormula, walk, type Node } from './parser'
import { MAX_COL, MAX_ROW, addr, cellKey, rectName } from './refs'
import { Arr, Ref, compare, isErr, parseNumberText, toText, type Scalar } from './values'
import type { Cell, Edit, Sheet, Workbook } from './workbook'

export type Severity = 'error' | 'warning' | 'info'
export interface Rule { id: string; severity: Severity; title: string; why: string }
export interface Issue {
  rule: Rule
  cells: Cell[]
  message: string
  /** 문제가 되는 수식 안의 위치 (첫 셀 기준) */
  span?: { start: number; end: number }
  fix?: { label: string; edits: Edit[] }
}

const RULES = {
  'error-value': ['error', '오류 값', '수식 결과가 오류이면 이 셀을 참조하는 다른 계산도 함께 틀어집니다.'],
  'broken-ref': ['error', '끊어진 참조', '행·열·시트가 삭제되어 원래 가리키던 셀을 잃어버렸습니다.'],
  syntax: ['error', '해석할 수 없는 수식', '수식 문법을 해석하지 못해 검사하지 못했습니다.'],
  circular: ['error', '순환 참조', '수식이 돌고 돌아 자기 자신을 참조하므로 올바른 값을 계산할 수 없습니다.'],
  'unknown-name': ['error', '알 수 없는 이름', '함수나 이름의 철자가 틀렸거나 정의가 삭제되었습니다.'],
  'arg-count': ['error', '인수 개수 오류', '함수가 요구하는 인수의 개수와 맞지 않습니다.'],
  mismatch: ['warning', '저장된 값과 재계산 값이 다름', '파일에 저장된 결과가 현재 입력값으로 다시 계산한 결과와 다릅니다. 재계산하지 않고 저장했을 수 있습니다.'],
  inconsistent: ['warning', '주변과 다른 수식', '양옆이나 위아래 수식은 같은 규칙인데 이 셀만 다릅니다. 복사하거나 고치는 과정의 실수일 수 있습니다.'],
  overwritten: ['warning', '수식 자리에 직접 입력한 값', '주변은 모두 수식인데 이 셀만 값이 직접 입력되어 있어 입력이 바뀌어도 갱신되지 않습니다.'],
  'range-gap': ['warning', '범위에서 빠진 인접 셀', '집계 범위 바로 옆에 이어지는 숫자가 있습니다. 행이나 열을 추가한 뒤 범위를 늘리지 않았을 수 있습니다.'],
  'double-count': ['warning', '중복 집계', '같은 셀이 한 합계에 두 번 이상 들어갑니다.'],
  'approx-match': ['warning', '근사 일치 찾기', '일치 유형을 생략하면 근사값을 찾습니다. 자료가 정렬되어 있지 않으면 엉뚱한 값이 나옵니다.'],
  'text-number': ['warning', '텍스트로 저장된 숫자', '숫자처럼 보이지만 텍스트라서 SUM 같은 집계에서 제외됩니다.'],
  'hidden-error': ['warning', '가려진 오류', 'IFERROR/IFNA가 실제 오류를 숨기고 있습니다. 원인이 예상한 것인지 확인하세요.'],
  'manual-calc': ['warning', '수동 계산 모드', '이 파일은 수동 계산으로 설정되어 있어 값이 최신이 아닐 수 있습니다.'],
  hardcoded: ['info', '수식 안의 상수', '세율이나 단가 같은 값을 수식에 직접 쓰면 바뀔 때 모든 수식을 고쳐야 합니다. 별도 셀로 빼는 것이 안전합니다.'],
  'blank-ref': ['info', '빈 셀 참조', '참조하는 셀이 비어 있어 0이나 빈 텍스트로 계산됩니다.'],
  volatile: ['info', '항상 다시 계산하는 함수', '파일을 열거나 셀을 고칠 때마다 다시 계산되어 느려지고, 결과가 열 때마다 달라질 수 있습니다.'],
  external: ['info', '외부 통합 문서 참조', '다른 파일에 의존하므로 파일이 이동하거나 바뀌면 값이 갱신되지 않습니다.'],
  complex: ['info', '복잡한 수식', '중첩이 깊거나 길어서 검토하기 어렵습니다. 중간 계산을 별도 셀로 나누는 것을 고려하세요.'],
  unverified: ['info', '재계산하지 못한 수식', '이 도구가 아직 계산하지 못하는 함수나 참조가 있어 저장된 값을 검증하지 못했습니다.'],
} satisfies Record<string, [Severity, string, string]>
export type RuleId = keyof typeof RULES
export const rule = (id: RuleId): Rule => ({ id, severity: RULES[id][0] as Severity, title: RULES[id][1], why: RULES[id][2] })
export const ALL_RULES = (Object.keys(RULES) as RuleId[]).map(rule)

const AGG = new Set(['SUM', 'AVERAGE', 'MAX', 'MIN', 'COUNT', 'COUNTA', 'PRODUCT', 'MEDIAN', 'STDEV', 'STDEV.S', 'STDEV.P', 'SUBTOTAL'])
/** 단위 환산 등 상수로 써도 자연스러운 값 */
const COMMON = new Set([0, 1, 2, 10, 100, 1000, 10000, 1e6, 1e8, 12, 24, 60, 365, 7, 30, 360, 3600, 86400])

export const closeEnough = (a: Scalar, b: Scalar): boolean => {
  if (isErr(a) || isErr(b)) return isErr(a) && isErr(b) && a.code === b.code
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= Math.max(1e-9, Math.max(Math.abs(a), Math.abs(b)) * 1e-9)
  if (a === null || b === null) return compare(a, b) === 0
  return a === b
}

export function ifDepth(n: Node): number {
  const d = Math.max(0, ...children(n).map(ifDepth))
  return d + (n.type === 'func' && n.name === 'IF' ? 1 : 0)
}
export function formulaStats(ast: Node) {
  let nodes = 0, funcs = 0
  const depth = (n: Node): number => { nodes++; if (n.type === 'func') funcs++; return (n.type === 'func' ? 1 : 0) + Math.max(0, ...children(n).map(depth)) }
  const d = depth(ast)
  return { nodes, funcs, depth: d }
}

/** 통합 문서 전체를 검사한다. 오래 걸릴 수 있어 중간중간 화면에 제어를 넘긴다. */
export async function lint(wb: Workbook, progress?: (ratio: number) => void, cancelled?: () => boolean): Promise<Issue[]> {
  const raw = new Map<string, Issue>()
  const keys = new Map<Cell, string>()
  const relKey = (c: Cell) => { let k = keys.get(c); if (k === undefined) keys.set(c, (k = relativeKey(c.formula!, c.row, c.col))); return k }
  /** 같은 규칙·같은 패턴의 셀은 하나로 묶는다 */
  const add = (id: RuleId, c: Cell, message: string, opt: { span?: Issue['span']; group?: string; fix?: Issue['fix'] } = {}) => {
    const g = `${id}|${c.sheet.name}|${opt.group ?? (c.formula ? relKey(c) : addr(c.row, c.col))}`
    const cur = raw.get(g)
    if (!cur) raw.set(g, { rule: rule(id), cells: [c], message, span: opt.span, fix: opt.fix })
    else {
      if (!cur.cells.includes(c)) cur.cells.push(c)
      if (cur.fix && opt.fix) cur.fix.edits.push(...opt.fix.edits)
    }
  }

  const all = [...wb.formulas()], arrCache = new Map<string, Arr>()
  let slice = performance.now()
  for (let i = 0; i < all.length; i++) {
    if (performance.now() - slice > 40) {
      progress?.(i / all.length)
      await new Promise(r => setTimeout(r))
      if (cancelled?.()) return []
      slice = performance.now()
    }
    checkCell(all[i])
  }
  if (cancelled?.()) return []
  for (const comp of wb.findCycles()) {
    const path = comp.slice(0, 6).map(c => (c.sheet === comp[0].sheet ? '' : c.sheet.name + '!') + addr(c.row, c.col)).join(', ')
    for (const c of comp) add('circular', c, comp.length > 1 ? `서로 순환 참조하는 셀 ${comp.length}개: ${path}${comp.length > 6 ? ' …' : ''}` : '수식이 자기 자신을 참조합니다.', { group: 'cycle' + path })
  }
  for (const s of wb.sheets) checkNeighbours(s)
  if (wb.manualCalc) { const c = all[0]; if (c) add('manual-calc', c, '파일의 계산 방식이 [수동]입니다. Excel에서 F9를 눌러 다시 계산한 뒤 저장하세요.', { group: 'manual' }) }

  const order: Record<Severity, number> = { error: 0, warning: 1, info: 2 }
  return [...raw.values()].sort((a, b) => order[a.rule.severity] - order[b.rule.severity] || ALL_RULES.findIndex(r => r.id === a.rule.id) - ALL_RULES.findIndex(r => r.id === b.rule.id))

  function checkCell(c: Cell) {
    if (c.locked) return
    const ast = wb.ast(c)
    if (!ast) { add('syntax', c, c.error?.message ?? '수식을 해석하지 못했습니다.', { span: c.error && { start: c.error.pos, end: c.error.pos + 1 } }); return }
    const src = c.formula!
    let broken = false, unknown = false
    const locals = new Set<string>()
    walk(ast, n => { if (n.type === 'func' && (n.name === 'LET' || n.name === 'LAMBDA')) n.args.slice(0, -1).forEach((a, i) => { if (a.type === 'name' && (n.name === 'LAMBDA' || i % 2 === 0)) locals.add(a.name.toLowerCase()) }) })

    walk(ast, (n, parent) => {
      const span = { start: n.start, end: n.end }
      switch (n.type) {
        case 'error':
          if (n.value === '#REF!') { broken = true; add('broken-ref', c, '수식 안에 #REF!가 있습니다.', { span }) }
          break
        case 'ref':
          if (n.book !== undefined) { add('external', c, `외부 파일을 참조합니다: ${src.slice(n.start, n.end)}`, { span }); break }
          if (n.sheet !== undefined && !wb.findSheet(n.sheet)) { broken = true; add('broken-ref', c, `'${n.sheet}' 시트가 없습니다.`, { span }); break }
          if (n.kind === 'cell') {
            const s = n.sheet === undefined ? c.sheet : wb.findSheet(n.sheet)!, t = s.get(n.a.row, n.a.col)
            const guarded = parent?.type === 'func' && /^(ISBLANK|COUNTA|COUNTBLANK|IF|ROW|COLUMN|OFFSET|ADDRESS|CELL|LEN|TRIM)$/.test(parent.name)
            const cmpBlank = parent?.type === 'binary' && /[=<>]/.test(parent.op) && [parent.left, parent.right].some(x => x.type === 'string' && x.value === '')
            if ((!t || (t.value === null && !t.formula)) && !guarded && !cmpBlank) add('blank-ref', c, `비어 있는 셀을 참조합니다: ${src.slice(n.start, n.end)}`, { span })
            if (parent?.type === 'binary' && /[-+*/]/.test(parent.op) && t && typeof t.value === 'string' && !t.formula && parseNumberText(t.value) !== null)
              add('text-number', t, `${addr(t.row, t.col)}의 "${t.value}"은(는) 텍스트로 저장된 숫자입니다.`, { fix: textFix(t) })
          }
          break
        case 'name':
          if (locals.has(n.name.toLowerCase())) break
          if (n.book !== undefined) add('external', c, `외부 파일의 이름을 참조합니다: ${n.name}`, { span })
          else if (wb.definedName(n.name, n.sheet ?? c.sheet.name) === null) { unknown = true; add('unknown-name', c, `정의되지 않은 이름입니다: ${n.name}`, { span }) }
          break
        case 'number':
          if (parent?.type === 'binary' && /^[-+*/^]$/.test(parent.op) && !COMMON.has(n.value) && !(parent.op === '^')) add('hardcoded', c, `상수 ${src.slice(n.start, n.end)}이(가) 수식에 직접 들어 있습니다.`, { span })
          else if (parent?.type === 'postfix' && parent.op === '%') add('hardcoded', c, `상수 ${src.slice(parent.start, parent.end)}이(가) 수식에 직접 들어 있습니다.`, { span: { start: parent.start, end: parent.end } })
          break
        case 'func': {
          const info = CATALOG.get(n.name), nameSpan = { start: n.start, end: n.start + n.name.length }
          if (!info && !EXCEL_ONLY.has(n.name) && !locals.has(n.name.toLowerCase()) && wb.definedName(n.name, c.sheet.name) === null && !n.name.includes('!')) {
            if (!wb.hasMacros) { unknown = true; add('unknown-name', c, `Excel에 없는 함수입니다: ${n.name}`, { span: nameSpan }) }
            break
          }
          if (info) {
            const k = n.args.length
            if (k < info.min || k > info.max) add('arg-count', c, `${n.name}에는 인수가 ${info.min === info.max ? info.min : info.max === 255 ? `${info.min}개 이상` : `${info.min}~${info.max}`}${info.max === 255 ? '' : '개'} 필요한데 ${k}개입니다. 형식: ${info.syntax}`, { span })
          }
          if (VOLATILE.has(n.name)) add('volatile', c, `${n.name}은(는) 항상 다시 계산되는 함수입니다.`, { span: nameSpan })
          if ((n.name === 'VLOOKUP' || n.name === 'HLOOKUP') && n.args.length === 3) add('approx-match', c, `${n.name}의 네 번째 인수를 생략해 근사 일치로 찾습니다. 정확히 일치하는 값을 찾으려면 FALSE를 넣으세요.`, { span, fix: { label: 'FALSE 추가', edits: [edit(c, src.slice(0, n.end - 1) + ',FALSE' + src.slice(n.end - 1))] } })
          if (n.name === 'MATCH' && n.args.length === 2) add('approx-match', c, 'MATCH의 세 번째 인수를 생략해 근사 일치로 찾습니다. 정확히 일치하는 값을 찾으려면 0을 넣으세요.', { span, fix: { label: '0 추가', edits: [edit(c, src.slice(0, n.end - 1) + ',0' + src.slice(n.end - 1))] } })
          if (AGG.has(n.name)) checkAggregate(c, n)
          break
        }
      }
    })

    const st = formulaStats(ast), ifs = ifDepth(ast)
    if (ifs >= 4) add('complex', c, `IF가 ${ifs}단계로 중첩되어 있습니다. IFS나 찾기 표를 쓰면 읽기 쉬워집니다.`)
    else if (st.depth >= 7 || st.nodes >= 60) add('complex', c, `함수 중첩 ${st.depth}단계, 구성 요소 ${st.nodes}개인 수식입니다.`)

    if (isErr(c.value) && !broken && !unknown) {
      const from = wb.deps(c).filter(d => d.r1 === d.r2 && d.c1 === d.c2).map(d => d.sheet.get(d.r1, d.c1)).find(x => x && isErr(x.value))
      add('error-value', c, `결과가 ${c.value.code}입니다.${from ? ` 원인은 ${from.sheet === c.sheet ? '' : from.sheet.name + '!'}${addr(from.row, from.col)}일 수 있습니다.` : ''}`, { group: from ? undefined : relKey(c) + c.value.code })
    }

    // 저장된 입력값으로 이 수식만 다시 계산해 비교한다
    if (wb.circular.has(c)) return
    const ev = new Evaluator(wb, c.sheet.name, c.row, c.col, !!(c.dynamic || c.arrayRef))
    ev.arrCache = arrCache
    ev.trace = new Map()
    const r = ev.run(ast)
    walk(ast, n => {
      if (n.type !== 'func' || (n.name !== 'IFERROR' && n.name !== 'IFNA') || !n.args[0]) return
      const v = ev.trace!.get(n.args[0]), s = v instanceof Ref || v instanceof Arr ? null : v
      if (isErr(s) && ev.unsupported.size === 0) add('hidden-error', c, `${n.name}가 ${s.code} 오류를 숨기고 있습니다: ${src.slice(n.args[0].start, n.args[0].end).slice(0, 80)}`, { span: { start: n.args[0].start, end: n.args[0].end } })
    })
    if (!r.known) {
      if (ev.unsupported.size && !unknown) add('unverified', c, `계산하지 못한 항목: ${[...ev.unsupported].join(', ')}`)
      return
    }
    if (wb.date1904 || wb.isVolatile(ast) || c.stale) return
    const v = r.value instanceof Arr ? r.value.rows[0]?.[0] ?? 0 : r.value
    if (!closeEnough(v, c.value) && !(isErr(c.value) && c.value.code === '#SPILL!')) add('mismatch', c, `저장된 값은 ${toText(c.value)}, 다시 계산한 값은 ${toText(v)}입니다.`)
  }

  function edit(c: Cell, input: string): Edit { return { sheet: c.sheet, row: c.row, col: c.col, input } }
  function textFix(t: Cell) { return { label: '숫자로 바꾸기', edits: [edit(t, String(parseNumberText(t.value as string)))] } }

  function checkAggregate(c: Cell, n: Extract<Node, { type: 'func' }>) {
    const args = n.name === 'SUBTOTAL' ? n.args.slice(1) : n.args
    const areas = args.flatMap(a => (a.type === 'ref' && a.book === undefined && !a.sheetEnd ? [{ a, s: a.sheet === undefined ? c.sheet : wb.findSheet(a.sheet), q: refRect(a) }] : []))
    for (let i = 0; i < areas.length; i++) for (let j = i + 1; j < areas.length; j++) {
      const p = areas[i], q = areas[j]
      if (n.name === 'MAX' || n.name === 'MIN' || p.s !== q.s) continue
      if (p.q.r1 <= q.q.r2 && q.q.r1 <= p.q.r2 && p.q.c1 <= q.q.c2 && q.q.c1 <= p.q.c2) add('double-count', c, `${rectName(p.q)}와 ${rectName(q.q)}가 겹쳐 같은 셀이 두 번 집계됩니다.`, { span: { start: q.a.start, end: q.a.end } })
    }
    for (const { a, s, q } of areas) {
      if (!s || a.kind !== 'area') continue
      const limitR = Math.min(q.r2, s.maxRow), limitC = Math.min(q.c2, s.maxCol)
      if ((limitR - q.r1 + 1) * (limitC - q.c1 + 1) <= 20000)
        for (let r = q.r1; r <= limitR; r++) for (let k = q.c1; k <= limitC; k++) {
          const t = s.cells.get(cellKey(r, k))
          if (t && typeof t.value === 'string' && !t.formula && n.name !== 'COUNTA' && parseNumberText(t.value) !== null)
            add('text-number', t, `${rectName({ r1: r, c1: k, r2: r, c2: k })}의 "${t.value}"은(는) 텍스트로 저장된 숫자라서 ${n.name} 집계에서 빠집니다.`, { fix: textFix(t) })
        }
      if (s !== c.sheet || q.r2 >= MAX_ROW - 1 || q.c2 >= MAX_COL - 1) continue
      const numAt = (r: number, k: number) => { const t = r >= 0 && k >= 0 ? s.get(r, k) : undefined; return t && t !== c && typeof t.value === 'number' ? t : undefined }
      const vertical = q.c1 === q.c2 && q.r2 > q.r1, horizontal = q.r1 === q.r2 && q.c2 > q.c1
      // 끝 쪽에 이어지는 숫자가 있고, 범위의 마지막 셀과 성격(수식 여부)이 같을 때만 알린다
      const cand = vertical ? { t: numAt(q.r2 + 1, q.c1), last: s.get(q.r2, q.c1), grow: { ...q, r2: q.r2 + 1 } } : horizontal ? { t: numAt(q.r1, q.c2 + 1), last: s.get(q.r1, q.c2), grow: { ...q, c2: q.c2 + 1 } } : null
      const before = vertical ? { t: numAt(q.r1 - 1, q.c1), last: s.get(q.r1, q.c1), grow: { ...q, r1: q.r1 - 1 } } : horizontal ? { t: numAt(q.r1, q.c1 - 1), last: s.get(q.r1, q.c1), grow: { ...q, c1: q.c1 - 1 } } : null
      const abs = a.a.rowAbs || a.a.colAbs || a.b.rowAbs || a.b.colAbs
      for (const x of [cand, before]) {
        if (!x?.t || abs || !x.last || typeof x.last.value !== 'number' || !!x.t.formula !== !!x.last.formula) continue
        const head = x === before && Number.isInteger(x.t.value) && (x.t.value as number) >= 1990 && (x.t.value as number) <= 2100 // 연도 머리글
        if (head || (x.t.formula && relKey(x.t) !== relKey(x.last))) continue
        const label = rectName(x.grow)
        add('range-gap', c, `${n.name} 범위 ${rectName(q)} 바로 옆의 ${addr(x.t.row, x.t.col)}(${toText(x.t.value)})이(가) 빠져 있습니다.`, { span: { start: a.start, end: a.end }, fix: { label: `${label}(으)로 확장`, edits: [edit(c, c.formula!.slice(0, a.addrStart) + label + c.formula!.slice(a.end))] } })
      }
    }
  }

  function checkNeighbours(s: Sheet) {
    const f = (r: number, k: number) => { const c = r >= 0 && k >= 0 ? s.get(r, k) : undefined; return c?.formula && !c.arrayRef && !c.locked ? c : undefined }
    for (const c of [...s.cells.values()]) {
      if (c.spillOf !== undefined || c.arrayRef || c.locked) continue
      if (!c.formula && typeof c.value !== 'number') continue
      const mine = c.formula ? relKey(c) : null
      for (const [dr, dc, where] of [[1, 0, '위아래'], [0, 1, '양옆']] as const) {
        const a = f(c.row - dr, c.col - dc), b = f(c.row + dr, c.col + dc)
        if (!a || !b) continue
        const k = relKey(a)
        if (k !== relKey(b) || k === mine) continue
        // 이웃이 한 쌍뿐이면 우연일 수 있으므로 한쪽으로 하나 더 이어지는지 본다
        const a2 = f(c.row - 2 * dr, c.col - 2 * dc), b2 = f(c.row + 2 * dr, c.col + 2 * dc)
        if (!(a2 && relKey(a2) === k) && !(b2 && relKey(b2) === k)) continue
        // 반대 방향으로는 일관된 수식이면 의도된 구조다 (합계 행 등)
        const p = f(c.row - dc, c.col - dr), q = f(c.row + dc, c.col + dr)
        if (mine && ((p && relKey(p) === mine) || (q && relKey(q) === mine))) continue
        const want = shiftFormula(a.formula!, dr, dc)
        const fix = { label: '주변 수식으로 맞추기', edits: [edit(c, want)] }
        if (mine) add('inconsistent', c, `${where} 수식과 다릅니다. 예상 수식: ${want.slice(0, 100)}`, { fix, group: addr(c.row, c.col) })
        else add('overwritten', c, `${where}는 수식인데 값 ${toText(c.value)}이(가) 직접 입력되어 있습니다. 예상 수식: ${want.slice(0, 100)}`, { fix, group: addr(c.row, c.col) })
        break
      }
    }
  }
}

/** 셀 묶음을 'D5:D9, F3'처럼 요약한다 */
export function cellsLabel(cells: Cell[], max = 3): string {
  const byCol = [...cells].sort((a, b) => a.col - b.col || a.row - b.row), runs: { r1: number; r2: number; c: number }[] = []
  for (const c of byCol) { const l = runs[runs.length - 1]; if (l && l.c === c.col && l.r2 === c.row - 1) l.r2 = c.row; else runs.push({ r1: c.row, r2: c.row, c: c.col }) }
  const s = runs.slice(0, max).map(r => rectName({ r1: r.r1, c1: r.c, r2: r.r2, c2: r.c })).join(', ')
  return runs.length > max ? `${s} 외 ${runs.length - max}곳` : s
}
