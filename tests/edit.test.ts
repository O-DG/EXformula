import { describe, expect, it } from 'vitest'
import { CATALOG } from '../src/core/catalog'
import * as ed from '../src/core/edit'
import { OPERATORS, fnHelp } from '../src/core/help'
import { HOLE, children, parse, type Node } from '../src/core/parser'
import { blankXlsx } from '../src/core/sample'
import { isErr } from '../src/core/values'
import { loadXlsx } from '../src/core/xlsx'

/** 수식에서 n번째로 나오는 조각의 위치 */
const at = (t: string, s: string, n = 0) => { let i = -1; for (let k = 0; k <= n; k++) i = t.indexOf(s, i + 1); if (i < 0) throw new Error(s); return { start: i, end: i + s.length } }
const fn = (name: string): ed.Item => ({ kind: 'fn', name }), op = (o: string): ed.Item => ({ kind: 'op', op: o }), tx = (text: string): ed.Item => ({ kind: 'text', text })
const pick = (e: ed.Edited) => e.text.slice(e.node.start, e.node.end)

describe('구조 편집', () => {
  it('빈 수식에서 만들어 간다', () => {
    let e = ed.put('=□', { start: 1, end: 2 }, fn('SUMIF'))
    expect(e.text).toBe('=SUMIF(□,□)')
    e = ed.put(e.text, at(e.text, '□'), tx('A1:A9'))
    expect(e.text).toBe('=SUMIF(A1:A9,□)')
    e = ed.put(e.text, at(e.text, '□'), tx('">=10"'))
    e = ed.append(e.text, at(e.text, 'SUMIF(A1:A9,">=10")'), 'B1:B9')
    expect(e.text).toBe('=SUMIF(A1:A9,">=10",B1:B9)')
    expect(pick(e)).toBe('B1:B9')
  })
  it('중간에 함수와 연산자를 끼운다', () => {
    expect(ed.wrap('=A1/B1+C1', at('=A1/B1+C1', 'A1/B1'), fn('IFERROR')).text).toBe('=IFERROR(A1/B1,"")+C1')
    expect(ed.wrap('=SUM(A1:A9)', at('=SUM(A1:A9)', 'A1:A9'), fn('FILTER')).text).toBe('=SUM(FILTER(A1:A9,□))')
    expect(ed.wrap('=A1>5', at('=A1>5', 'A1>5'), fn('IF')).text).toBe('=IF(A1>5,□,□)')
    expect(ed.wrap('=A1', at('=A1', 'A1'), fn('IF')).text).toBe('=IF(□,A1,□)')
    expect(ed.wrap('=A1*B1', at('=A1*B1', 'A1'), op('+')).text).toBe('=(A1+□)*B1')
    expect(ed.wrap('=A1+B1', at('=A1+B1', 'B1'), op('*')).text).toBe('=A1+B1*□')
    expect(ed.wrap('=A1+B1', at('=A1+B1', 'A1+B1'), op('*')).text).toBe('=(A1+B1)*□')
    expect(ed.wrap('=A1+B1', at('=A1+B1', 'A1+B1'), op('%')).text).toBe('=(A1+B1)%')
  })
  it('바꿀 때 계산 순서를 지킨다', () => {
    expect(ed.replace('=1-2', at('=1-2', '2'), '3-4').text).toBe('=1-(3-4)')
    expect(ed.replace('=(A1+B1)*C1', at('=(A1+B1)*C1', 'A1+B1'), 'D1').text).toBe('=D1*C1')
    expect(ed.replace('=SUM(A1,B1)', at('=SUM(A1,B1)', 'A1'), '(C1,D1)').text).toBe('=SUM((C1,D1),B1)')
    expect(() => ed.replace('=A1', at('=A1', 'A1'), '1+')).toThrow('뒤에 값이')
    expect(ed.changeOperator('=A1+B1+C1*2', at('=A1+B1+C1*2', 'A1+B1+C1*2'), '*').text).toBe('=A1*B1*(C1*2)')
    expect(ed.changeOperator('=(A1+B1)*C1', { start: 1, end: 11 }, '-').text).toBe('=A1+B1-C1')
  })
  it('지우기와 벗기기', () => {
    expect(ed.remove('=A1+B1+C1', at('=A1+B1+C1', 'B1')).text).toBe('=A1+C1')
    expect(ed.remove('=(A1+B1)*C1', at('=(A1+B1)*C1', 'B1')).text).toBe('=A1*C1')
    expect(ed.remove('=SUM(A1,B1,C1)', at('=SUM(A1,B1,C1)', 'A1')).text).toBe('=SUM(B1,C1)')
    expect(ed.remove('=SUM(A1,B1,C1)', at('=SUM(A1,B1,C1)', 'C1')).text).toBe('=SUM(A1,B1)')
    expect(ed.remove('=IF(A1,B1,C1)', at('=IF(A1,B1,C1)', 'A1')).text).toBe('=IF(□,B1,C1)')
    expect(ed.remove('=IF(A1,B1,C1)', at('=IF(A1,B1,C1)', 'C1')).text).toBe('=IF(A1,B1)')
    expect(ed.remove('=SUMIFS(A1:A2,B1:B2,1,C1:C2,2)', at('=SUMIFS(A1:A2,B1:B2,1,C1:C2,2)', 'C1:C2')).text).toBe('=SUMIFS(A1:A2,B1:B2,1,□,2)')
    expect(ed.remove('=A1', at('=A1', 'A1')).text).toBe('=□')
    expect(ed.unwrap('=IFERROR(A1/B1,0)*2', at('=IFERROR(A1/B1,0)*2', 'IFERROR(A1/B1,0)')).text).toBe('=A1/B1*2')
  })
  it('끌어서 옮기기, 바꾸기, 복사하기', () => {
    const f = '=IF(A1>5,B1,SUM(C1,D1))'
    expect(ed.move(f, at(f, 'B1'), at(f, 'SUM(C1,D1)'), 'node')!.text).toBe('=IF(A1>5,SUM(C1,D1),B1)')
    expect(ed.move(f, at(f, 'SUM(C1,D1)'), at(f, 'B1'), 'node')!.text).toBe('=IF(A1>5,SUM(C1,D1),B1)')
    expect(ed.move(f, at(f, 'D1'), at(f, 'SUM(C1,D1)'), 'node')!.text).toBe('=IF(A1>5,B1,D1)')
    expect(ed.move(f, at(f, 'SUM(C1,D1)'), at(f, 'D1'), 'node')).toBeNull()
    expect(ed.move(f, at(f, 'B1'), at(f, 'SUM(C1,D1)'), 'arg')!.text).toBe('=IF(A1>5,□,SUM(C1,D1,B1))')
    expect(ed.move(f, at(f, 'B1'), at(f, 'C1'), 'node', true)!.text).toBe('=IF(A1>5,B1,SUM(B1,D1))')
    expect(ed.move('=SUM(A1,B1,C1)', at('=SUM(A1,B1,C1)', 'A1'), at('=SUM(A1,B1,C1)', 'SUM(A1,B1,C1)'), 'arg')!.text).toBe('=SUM(B1,C1,A1)')
    expect(ed.move('=SUM(A1,B1)+□', at('=SUM(A1,B1)+□', 'B1'), at('=SUM(A1,B1)+□', '□'), 'node')!.text).toBe('=SUM(A1)+B1')
    expect(ed.move('=A1-(B1-C1)', at('=A1-(B1-C1)', 'A1'), at('=A1-(B1-C1)', 'B1-C1'), 'node')!.text).toBe('=B1-C1-A1')
  })
  it('인수 추가와 함수 바꾸기', () => {
    expect(ed.append('=SUMIFS(A1:A2,B1:B2,1)', at('=SUMIFS(A1:A2,B1:B2,1)', 'SUMIFS(A1:A2,B1:B2,1)')).text).toBe('=SUMIFS(A1:A2,B1:B2,1,□,□)')
    expect(ed.append('=A1+B1', { start: 1, end: 6 }).text).toBe('=A1+B1+□')
    expect(ed.insertBefore('=SUM(A1,B1)', at('=SUM(A1,B1)', 'B1')).text).toBe('=SUM(A1,□,B1)')
    expect(ed.insertBefore('=A1+B1', at('=A1+B1', 'B1')).text).toBe('=A1+□+B1')
    expect(ed.changeFunction('=SUM(A1:A9)', at('=SUM(A1:A9)', 'SUM(A1:A9)'), 'AVERAGE').text).toBe('=AVERAGE(A1:A9)')
    expect(ed.changeFunction('=SUM(A1:A9)', at('=SUM(A1:A9)', 'SUM(A1:A9)'), 'COUNTIF').text).toBe('=COUNTIF(A1:A9,□)')
  })
  it('어떤 노드에 어떤 연산을 해도 해석 가능한 수식이 남고, 선택 위치가 노드와 일치한다', () => {
    const forms = ['=IF(AND(A1>=1,B1<>""),-A1^2+(B1-C1)*3%,VLOOKUP(A1,$D$1:$E$9,2,FALSE)&" 원")', '=SUM((A1,B1),{1,2;3,4},C1:C3)/COUNT(A1#)', '=LET(x,A1*2,IFERROR(x/B1,))', "='내 시트'!A1-(B1-(C1-D1))", '=SUMIFS(표[금액],표[지역],"서울")', '=□+SUM(□)']
    const items = [fn('ROUND'), fn('IF'), fn('PI'), fn('SUMIFS'), op('-'), op('^'), op('&'), op('%'), op('>='), tx('A1+B1'), tx('-5')]
    let n = 0
    for (const f of forms) {
      const nodes: Node[] = []
      const go = (x: Node) => { if (x.type !== 'paren') nodes.push(x); if (x.type !== 'array') children(x).forEach(go) }
      go(parse(f, true))
      const check = (label: string, run: () => ed.Edited | null) => {
        const e = run()
        if (!e) return
        n++
        const ast = parse(e.text, true)
        expect(ed.pathTo(ast, e.node), `${label}: ${f} → ${e.text} [${pick(e)}]`).not.toBeNull()
      }
      for (const x of nodes) {
        if (f.includes('LET') && x.type === 'name') continue // 이름 정의 자리는 이름만 쓸 수 있다
        for (const i of items) { check('넣기', () => ed.put(f, x, i)); check('감싸기', () => ed.wrap(f, x, i)) }
        check('지우기', () => ed.remove(f, x)); check('벗기기', () => ed.unwrap(f, x))
        if (ed.canAppend(x)) check('추가', () => ed.append(f, x, 'Z1-1'))
        if (ed.canInsertBefore(f, x)) check('앞에 추가', () => ed.insertBefore(f, x))
        for (const y of nodes) for (const c of [false, true]) {
          check('옮기기', () => ed.move(f, x, y, 'node', c))
          if (ed.canAppend(y)) check('인수로 옮기기', () => ed.move(f, x, y, 'arg', c))
        }
      }
    }
    expect(n).toBeGreaterThan(1500)
  })
  it('빈 칸이 남은 수식은 셀에 저장되지 않는다', () => {
    const wb = loadXlsx(blankXlsx()), e = { sheet: wb.sheets[0], row: 0, col: 0, input: `=1+${HOLE}` }
    expect(() => wb.edit([e])).toThrow('빈 칸')
    expect(() => wb.preview(e)).not.toThrow()
    expect(() => wb.edit([{ ...e, input: '="□"' }])).not.toThrow()
  })
})

describe('도움말', () => {
  it('모든 함수의 인수에 설명이 있다', () => {
    const miss = [...CATALOG.keys()].flatMap(n => { const h = fnHelp(n)!; return [...h.args.filter(a => !a.text).map(a => `${n}.${a.name}`), ...(h.example ? [] : [n + ' 예제'])] })
    expect(miss).toEqual([])
  })
  it('모든 예제가 그 함수를 쓰고, 실제로 계산된다', () => {
    const wb = loadXlsx(blankXlsx()), bad: string[] = []
    // 빈 시트에서는 오류가 정상인 예제
    const expected = new Set(['AVERAGEIF', 'AVERAGEIFS', 'RANK', 'RANK.EQ', 'RANK.AVG', 'NA', 'ANCHORARRAY', 'FORMULATEXT'])
    for (const [name, ex] of [...[...CATALOG.keys()].map(n => [n, fnHelp(n)!.example]), ...Object.entries(OPERATORS).map(([k, o]) => [k, o.example])]) {
      if (!ex) continue
      const r = wb.evaluator({ sheet: wb.sheets[0], row: 0, col: 9 }, true).run(parse(ex))
      if (!r.known || (isErr(r.value) && !expected.has(name))) bad.push(`${name}: ${ex} → ${r.value}`)
      if (/^[A-Z]/.test(name) && name !== 'ANCHORARRAY' && name !== 'SINGLE' && !ex.includes(name + '(')) bad.push(`${name}: 함수가 없는 예제`)
    }
    expect(bad).toEqual([])
  })
  it('새로 넣는 함수는 모두 올바른 틀로 만들어진다', () => {
    for (const n of CATALOG.keys()) { expect(() => parse('=' + ed.callText(n), true), n).not.toThrow(); expect(() => parse('=' + ed.callText(n, 'A1'), true), n).not.toThrow() }
  })
})
