/**
 * 실제 Excel과의 대조 검사. Excel이 필요하므로 평소에는 건너뛴다.
 * 실행: pwsh scripts/excel-compare.ps1
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { closeEnough } from '../src/core/lint'
import { addr, cellKey } from '../src/core/refs'
import { Arr, toText, type Scalar } from '../src/core/values'
import { buildXlsx, loadXlsx, saveXlsx } from '../src/core/xlsx'
import { DATA, SCALAR, SPILL } from './formulas'

const dir = process.env.EXCEL_COMPARE_DIR
describe.runIf(dir)('Excel 대조', () => {
  it.runIf(dir && !existsSync(join(dir, 'excel.xlsx')))('비교용 파일 생성', () => {
    const wb = loadXlsx(buildXlsx([DATA, { name: 'T', cells: {} }, { name: 'S', cells: {} }]))
    const [, t, s] = wb.sheets
    wb.edit(SCALAR.map((input, i) => ({ sheet: t, row: i, col: 1, input })))
    wb.edit(SPILL.map((input, i) => ({ sheet: s, row: i * 10, col: 1, input })))
    writeFileSync(join(dir!, 'ours.xlsx'), saveXlsx(wb).bytes)
    const vals: Record<string, string> = {}
    for (const sh of [t, s]) for (const c of sh.cells.values()) vals[`${sh.name}!${addr(c.row, c.col)}`] = c.stale ? `STALE ${c.stale}` : String(toText(c.value))
    writeFileSync(join(dir!, 'ours.json'), JSON.stringify(vals, null, 1))
  })
  it.runIf(dir && existsSync(join(dir, 'excel.xlsx')))('Excel이 다시 계산한 값과 같다', () => {
    const wb = loadXlsx(readFileSync(join(dir!, 'excel.xlsx'))), bad: string[] = []
    let n = 0
    for (const c of wb.formulas()) {
      const ast = wb.ast(c)
      if (!ast) { bad.push(`${c.sheet.name}!${addr(c.row, c.col)} ${c.formula} 해석 실패: ${c.error?.message}`); continue }
      const ev = wb.evaluator(c, !!(c.dynamic || c.arrayRef)), r = ev.run(ast)
      const cmp = (row: number, col: number, v: Scalar) => {
        n++
        const x = c.sheet.cells.get(cellKey(row, col))?.value ?? null
        if (!r.known || !closeEnough(v, x)) bad.push(`${c.sheet.name}!${addr(row, col)} ${c.formula}\n    Excel=${toText(x)} 앱=${toText(v)}${r.known ? '' : ` 미지원: ${[...ev.unsupported]}`}`)
      }
      if (c.arrayRef) { const a = r.value instanceof Arr ? r.value : new Arr([[r.value]]); for (let i = 0; i <= c.arrayRef.r2 - c.arrayRef.r1; i++) for (let j = 0; j <= c.arrayRef.c2 - c.arrayRef.c1; j++) cmp(c.row + i, c.col + j, a.rows[i]?.[j] ?? null) }
      else cmp(c.row, c.col, r.value as Scalar)
    }
    console.log(`비교한 값 ${n}개, 불일치 ${bad.length}개\n${bad.join('\n')}`)
    expect(n).toBeGreaterThan(SCALAR.length)
    expect(bad).toEqual([])
  })
})
