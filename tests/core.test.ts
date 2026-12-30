import { readFileSync, writeFileSync } from 'node:fs'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { lint } from '../src/core/lint'
import { formatFormula, parse, relativeKey, shiftFormula } from '../src/core/parser'
import { parseAddr } from '../src/core/refs'
import { blankXlsx, sampleXlsx } from '../src/core/sample'
import { isErr, toText } from '../src/core/values'
import type { Workbook } from '../src/core/workbook'
import { buildXlsx, fromFile, loadXlsx, saveXlsx, toFile } from '../src/core/xlsx'

const rich = () => loadXlsx(readFileSync(new URL('./fixtures/rich.xlsx', import.meta.url)))
const at = (wb: Workbook, a: string, s = 0) => { const p = parseAddr(a)!; return wb.sheets[s].get(p.row, p.col) }
const val = (wb: Workbook, a: string, s = 0) => { const v = at(wb, a, s)?.value ?? null; return isErr(v) ? v.code : v }
const set = (wb: Workbook, o: Record<string, string>, s = 0) => wb.edit(Object.entries(o).map(([a, input]) => ({ sheet: wb.sheets[s], ...parseAddr(a)!, input })))
const reload = (wb: Workbook) => { const s = saveXlsx(wb); s.commit(); return loadXlsx(s.bytes) }
const blank = () => loadXlsx(blankXlsx())
const sheetXml = (wb: Workbook, i = 0) => new TextDecoder().decode(wb.files[wb.sheets[i].path])

describe('파서', () => {
  it.each([
    ['=SUM(A1', '괄호가 닫히지'], ['=1+', '뒤에 값이'], ['=A1)', '짝이 맞지'], ['="abc', '큰따옴표'], ['=SUM(A1;B1)', '쉼표'],
    ['=', '비어'], ['=*2', '앞에 값이'], ['=SUM(A1 2)', '연산자가 필요'], ['={1,2;3}', '열 개수'],
  ])('%s → 이해할 수 있는 오류', (f, msg) => expect(() => parse(f)).toThrow(msg))
  it.each(["='내 시트'!$A$1:B2", '=[1]Sheet1!A1+[Book.xlsx]S!B2', '=표[[#This Row],[a]]', '=@A:A', '=A1#', '=LET(가,1,가+1)', '=매출!H2', '=LOG10(5)', '=A:A', '=$1:$2', '=-A1%', '=Sheet1:Sheet3!A1', "='It''s'!A1", '=IF(,,)'])('%s 해석', f => expect(parse(f)).toBeTruthy())
  it('복사 이동과 상대 표기', () => {
    expect(shiftFormula('=A1+$B$1+C$2+SUM(A:A)&"A1"', 2, 1)).toBe('=B3+$B$1+D$2+SUM(B:B)&"A1"')
    expect(shiftFormula('=A1', -1, 0)).toBe('=#REF!')
    expect(relativeKey('=A1*$B$1', 0, 1)).toBe(relativeKey('=A2 * $B$1', 1, 1))
  })
  it('정리한 수식은 같은 구조다', () => {
    const f = '=IF(AND(A1>100,B1<200),VLOOKUP("a  b",Sheet2!$A$1:$C$100,3,FALSE),IF(C1="",0,SUM(A1:A10)*1.1+MAX(B1:B10)))', g = formatFormula(f)
    expect(g).toContain('\n')
    expect(relativeKey(g, 0, 0)).toBe(relativeKey(f, 0, 0))
  })
  it('파일 표기 변환', () => {
    expect(fromFile('_xlfn.XLOOKUP(A1,B:B,C:C)&"_xlfn."')).toBe('=XLOOKUP(A1,B:B,C:C)&"_xlfn."')
    expect(toFile('=let(x,1,x+sort(A1#))')).toBe('_xlfn.LET(_xlpm.x,1,_xlpm.x+_xlfn._xlws.SORT(_xlfn.ANCHORARRAY(A1)))')
    expect(toFile('=[@수량]*2', { table: '판매' })).toBe('판매[[#This Row],[수량]]*2')
  })
})

describe('편집과 재계산', () => {
  it('연쇄 재계산, 실행 취소, 다시 실행', () => {
    const wb = blank()
    set(wb, { A1: '2', A2: '=A1*3', A3: '=SUM(A1:A2)' })
    expect(val(wb, 'A3')).toBe(8)
    set(wb, { A1: '10' })
    expect(val(wb, 'A3')).toBe(40)
    wb.undo(); expect(val(wb, 'A3')).toBe(8)
    wb.undo(); expect(val(wb, 'A3')).toBe(null)
    wb.redo(); wb.redo(); expect(val(wb, 'A3')).toBe(40)
  })
  it('잘못된 수식은 거부하고 문서를 바꾸지 않는다', () => {
    const wb = blank()
    set(wb, { A1: '1' })
    expect(() => set(wb, { A1: '=SUM(' })).toThrow()
    expect(val(wb, 'A1')).toBe(1)
  })
  it('순환 참조를 찾고 풀리면 해제한다', () => {
    const wb = blank()
    set(wb, { A1: '=B1', B1: '=C1', C1: '=A1', D1: '=A1+1' })
    expect(wb.findCycles().map(c => c.length)).toEqual([3])
    set(wb, { C1: '5' })
    expect(wb.findCycles()).toEqual([])
    expect([val(wb, 'A1'), val(wb, 'D1')]).toEqual([5, 6])
  })
  it('아주 긴 연쇄에서도 스택이 넘치지 않는다', () => {
    const cells: Record<string, string | number | { f: string }> = { A1: 1 }
    for (let i = 2; i <= 20000; i++) cells['A' + i] = { f: `=A${i - 1}+1` }
    const wb = loadXlsx(buildXlsx([{ name: 'S', cells }]))
    expect(val(wb, 'A20000')).toBe(20000)
    set(wb, { A1: '5' })
    expect(val(wb, 'A20000')).toBe(20004)
  })
  it('동적 배열: 늘어나고 줄어들고 막힌다', () => {
    const wb = blank()
    set(wb, { A1: '3', B1: '=SEQUENCE(A1)', C1: '=SUM(B1#)', D1: '=SUM(B1:B9)' })
    expect([val(wb, 'B3'), val(wb, 'C1'), val(wb, 'D1')]).toEqual([3, 6, 6])
    set(wb, { A1: '5' }); expect([val(wb, 'B5'), val(wb, 'C1'), val(wb, 'D1')]).toEqual([5, 15, 15])
    set(wb, { A1: '2' }); expect([val(wb, 'B3'), val(wb, 'C1'), val(wb, 'D1')]).toEqual([null, 3, 3])
    expect(() => set(wb, { B2: '1' })).toThrow('배열')
    set(wb, { B4: 'x' }); set(wb, { A1: '4' }); expect(val(wb, 'B1')).toBe('#SPILL!')
    set(wb, { B4: '' }); expect(val(wb, 'B4')).toBe(4)
  })
  it('계산할 수 없는 함수는 값을 지어내지 않고 최신이 아님을 표시한다', () => {
    const wb = blank()
    set(wb, { A1: '=BESSELI(1,1)', A2: '=A1+1', A3: '=IFERROR(A1,0)' })
    expect([at(wb, 'A1')!.stale, at(wb, 'A2')!.stale, at(wb, 'A3')!.stale].every(Boolean)).toBe(true)
    expect(at(reload(wb), 'A1')!.formula).toBe('=BESSELI(1,1)')
  })
  it('INDIRECT/OFFSET 의존 셀도 갱신한다', () => {
    const wb = blank()
    set(wb, { A1: '1', A2: '=A1*2', B1: '=INDIRECT("A2")', B2: '=SUM(OFFSET(A1,0,0,2,1))' })
    set(wb, { A1: '4' })
    expect([val(wb, 'B1'), val(wb, 'B2')]).toEqual([8, 12])
  })
})

describe('파일 입출력', () => {
  it('실제 Excel 파일을 읽는다', () => {
    const wb = rich()
    expect(wb.sheets.map(s => s.name)).toEqual(['원본 자료', "It's 2"])
    expect(at(wb, 'F5')!.formula).toBe('=B5*C5+$B$2')
    expect(at(wb, 'H2')!.dynamic).toBe(true)
    expect(at(wb, 'D2')!.formula).toBe('=판매[@수량]*판매[@단가]')
    expect(toFile(at(wb, 'D2')!.formula!)).toBe('판매[[#This Row],[수량]]*판매[[#This Row],[단가]]')
    expect(at(wb, 'I2')!.formula).toBe('=SUM(ANCHORARRAY(H2)="품목1")')
    expect(at(wb, 'J4')!.formula).toBe('=LET(합,SUM(판매[금액]),합/2)')
    expect(at(wb, 'G3')!.spillOf).toBeDefined()
  })
  it('재계산 결과가 Excel의 저장값과 모두 같다', async () => {
    const bad = (await lint(rich())).filter(i => ['mismatch', 'unverified', 'syntax'].includes(i.rule.id))
    expect(bad.map(b => b.message)).toEqual([])
  })
  it('바꾸지 않은 부분은 그대로 보존한다', () => {
    const wb = rich(), before = unzipSync(readFileSync(new URL('./fixtures/rich.xlsx', import.meta.url)))
    set(wb, { F5: '=B5*C5' })
    const out = saveXlsx(wb), after = unzipSync(out.bytes)
    const changed = Object.keys(before).filter(k => !after[k] || Buffer.compare(Buffer.from(before[k]), Buffer.from(after[k])) !== 0).sort()
    expect(changed).toEqual(['[Content_Types].xml', 'xl/_rels/workbook.xml.rels', 'xl/calcChain.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml', 'xl/worksheets/sheet2.xml'])
    const re = loadXlsx(out.bytes)
    expect(at(re, 'F5')!.formula).toBe('=B5*C5')
    for (let r = 2; r <= 11; r++) if (r !== 5) expect(at(re, 'F' + r)!.formula).toBe(`=B${r}*C${r}+$B$2`)
    expect(at(re, 'F5')!.style).toBe(at(wb, 'F5')!.style)
    expect(val(re, 'A2', 1)).toBe(val(wb, 'A2', 1))
    if (process.env.EXCEL_COMPARE_DIR) {
      set(wb, { L2: '=FILTER(B2:B11,B2:B11>20)', L20: '=[@수량]', N5: '텍스트 <&> 값', D3: '=[@수량]*2', G2: '=B2:B4*3', H2: '=UNIQUE(판매[수량])' })
      writeFileSync(process.env.EXCEL_COMPARE_DIR + '/rich-edited.xlsx', saveXlsx(wb).bytes)
    }
  })
  it('편집하지 않고 저장하면 시트 XML이 같다', () => {
    const wb = rich(), x = sheetXml(wb)
    expect(sheetXml(reload(wb))).toBe(x)
  })
  it('특수 문자와 여러 자료형을 되읽는다', () => {
    const wb = blank()
    set(wb, { C3: ' <a> & "b" ', A1: 'TRUE', B2: '=1/0', D4: '="줄\n바꿈"&"_x000D_"', E1: '1e-7', Z30: '=C3&"!"' })
    const re = reload(wb)
    for (const a of ['C3', 'A1', 'B2', 'D4', 'E1', 'Z30']) expect(val(re, a)).toBe(val(wb, a))
  })
  it('저장 후 실행 취소한 뒤 다시 저장해도 맞는다', () => {
    const wb = rich()
    set(wb, { F5: '=1' }); saveXlsx(wb).commit()
    expect(wb.dirty).toBe(false)
    wb.undo(); expect(wb.dirty).toBe(true)
    const re = reload(wb)
    expect([at(re, 'F5')!.formula, val(re, 'F5')]).toEqual(['=B5*C5+$B$2', 7506])
  })
  it('지원하지 않는 파일은 이유를 알려준다', () => {
    expect(() => loadXlsx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow('.xls')
    expect(() => loadXlsx(new TextEncoder().encode('hello'))).toThrow('통합 문서')
  })
})

describe('검증 규칙', () => {
  const find = async (o: Record<string, string>) => { const wb = blank(); set(wb, o); return (await lint(wb)).map(i => i.rule.id) }
  it('예제 문서에서 심어 둔 문제를 모두 찾는다', async () => {
    const wb = loadXlsx(sampleXlsx()), issues = await lint(wb), ids = new Set(issues.map(i => i.rule.id))
    for (const id of ['error-value', 'circular', 'mismatch', 'inconsistent', 'overwritten', 'range-gap', 'approx-match', 'text-number', 'hidden-error', 'hardcoded']) expect(ids, id).toContain(id)
    expect(issues.find(i => i.rule.id === 'range-gap')!.cells.map(c => c.col)).toEqual([5])
  })
  it('빠른 수정을 적용하면 문제가 사라진다', async () => {
    const wb = loadXlsx(sampleXlsx())
    for (const id of ['inconsistent', 'overwritten', 'range-gap', 'approx-match', 'text-number']) {
      const i = (await lint(wb)).find(x => x.rule.id === id)!
      expect(i.fix, id).toBeDefined()
      wb.edit(i.fix!.edits)
      expect((await lint(wb)).some(x => x.rule.id === id), id).toBe(false)
    }
    expect(toText(at(wb, 'F10')!.value)).toBe(String([2, 3, 4, 5, 6, 7, 8, 9].reduce((s, r) => s + (at(wb, 'F' + r)!.value as number), 0)))
  })
  it('정상적인 표에서는 경고하지 않는다', async () => {
    const o: Record<string, string> = {}
    for (let r = 1; r <= 6; r++) { o['A' + r] = String(r * 10); o['B' + r] = '3'; o['C' + r] = `=A${r}*B${r}` }
    o.C7 = '=SUM(C1:C6)'; o.A7 = '=SUM(A1:A6)'; o.D7 = '=IFERROR(C7/A7,0)'
    expect(await find(o)).toEqual([])
  })
  it('개별 규칙', async () => {
    expect(await find({ A1: '=SUMM(1)' })).toEqual(['unknown-name'])
    expect(await find({ A1: '=ROUND(1.5)' })).toContain('arg-count')
    expect(await find({ A1: '=없는시트!A1' })).toEqual(['broken-ref'])
    expect(await find({ A1: '1', A2: '2', A3: '=SUM(A1:A2,A2)' })).toEqual(['double-count'])
    expect(await find({ A1: '=NOW()' })).toEqual(['volatile'])
    expect(await find({ B1: '=A1+1' })).toEqual(['blank-ref'])
  })
})
