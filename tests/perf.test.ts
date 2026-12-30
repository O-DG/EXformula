import { expect, it } from 'vitest'
import { lint } from '../src/core/lint'
import { buildXlsx, loadXlsx, saveXlsx } from '../src/core/xlsx'

it('수식 6만 개 문서를 실용적인 시간 안에 처리한다', async () => {
  const cells: Record<string, number | { f: string }> = {}
  const N = 15000
  for (let r = 1; r <= N; r++) {
    cells['A' + r] = r % 97; cells['B' + r] = r % 13
    cells['C' + r] = { f: `=A${r}*B${r}+$A$1` }
    cells['D' + r] = { f: `=IF(C${r}>100,ROUND(C${r}*1.1,0),SUM(A${r}:B${r}))` }
    cells['E' + r] = { f: `=VLOOKUP(A${r},$A$1:$B$200,2,FALSE)` }
    cells['F' + r] = r <= 3000 ? { f: `=SUM($A$1:A${r})` } : { f: `=F${r - 1}+A${r}` }
  }
  const t: Record<string, number> = {}
  let s = performance.now()
  const lap = (k: string) => { t[k] = Math.round(performance.now() - s); s = performance.now() }
  const bytes = buildXlsx([{ name: 'S', cells }]); lap('생성')
  const wb = loadXlsx(bytes); lap('열기+전체 계산')
  await lint(wb); lap('검증')
  wb.edit([{ sheet: wb.sheets[0], row: 0, col: 0, input: '7' }]); lap('편집 재계산')
  saveXlsx(wb); lap('저장')
  console.log(t)
  process.stderr.write(JSON.stringify(t) + '\n')
  expect(t['검증']).toBeLessThan(30000)
}, 120000)
