/** 실제 앱을 띄워 주요 흐름을 확인한다. EXF_EXE를 주면 설치된 실행 파일을 검사한다. SHOTS를 주면 화면을 저장한다. */
import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { _electron } from 'playwright-core'

const tmp = mkdtempSync(join(tmpdir(), 'exf-e2e-')), file = join(tmp, '판매 자료.xlsx'), shots = process.env.SHOTS
if (shots) mkdirSync(shots, { recursive: true })
copyFileSync(new URL('../tests/fixtures/rich.xlsx', import.meta.url), file)
const exe = process.env.EXF_EXE, launch = extra => _electron.launch(exe
  ? { executablePath: exe, args: [`--user-data-dir=${join(tmp, 'profile')}`, ...extra] }
  : { executablePath: createRequire(import.meta.url)('electron'), args: ['.', `--user-data-dir=${join(tmp, 'profile')}`, ...extra] })

const errors = []
let app = await launch([]), p = await app.firstWindow()
const watch = q => { q.setDefaultTimeout(8000); q.on('pageerror', e => errors.push(e.message)); q.on('console', m => { if (m.type() === 'error') errors.push(m.text()) }) }
watch(p)
const shot = async n => { if (shots) await p.screenshot({ path: join(shots, n + '.png') }) }
const step = async (name, f) => { await f(); console.log('통과:', name) }
const box = () => p.locator('.code textarea'), tab = n => p.getByRole('tab', { name: n }).click()
const goto = async a => { await p.locator('.addr').click(); await p.locator('.addr').fill(a); await p.keyboard.press('Enter') }
const status = () => p.locator('.status').innerText()
const idle = async () => { await p.waitForTimeout(700); await p.getByRole('button', { name: '다시 검증' }).waitFor() }

const text = () => box().inputValue()
const node = (t, exact) => p.locator('.node').filter({ has: p.locator('.lb', { hasText: exact ? new RegExp('^' + t + '$') : t }) }).last()
const pal = n => p.locator('.palette li button', { hasText: new RegExp('^' + n.replace('.', '\\.') + '$') })
const center = async l => { await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
const drag = async (from, to) => {
  const a = await center(from), b = await center(to)
  await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x + 8, a.y + 4, { steps: 2 }); await p.mouse.move(b.x, b.y, { steps: 8 }); await p.mouse.up()
}
const cell = async (c, row) => { const g = await p.locator('.grid').boundingBox(), h = await p.locator('.ch', { hasText: new RegExp('^' + c + '$') }).boundingBox(); return { x: h.x + 20, y: g.y + 24 * row + 12 } }

try {
  await step('시작 화면', async () => { await p.getByRole('heading', { name: 'EXformula' }).waitFor(); await shot('0-welcome') })
  await step('예제 열기와 검증', async () => {
    await p.getByRole('button', { name: '예제로 둘러보기' }).click()
    await idle()
    const t = await p.locator('.blist').innerText()
    for (const k of ['순환 참조', '주변과 다른 수식', '범위에서 빠진 인접 셀', '텍스트로 저장된 숫자']) assert.ok(t.includes(k), k)
  })
  await step('구조 보기: 실행되지 않은 분기 표시', async () => {
    await goto('G4')
    assert.ok(await p.locator('.node.off').count() > 0)
    await p.locator('.node', { hasText: 'IF' }).first().click()
    assert.ok((await p.locator('.inspect').innerText()).includes('IF(조건'))
    await shot('1-tree')
  })
  await step('계산 단계와 참조 관계', async () => {
    await tab('계산 단계'); assert.ok(await p.locator('.steps tbody tr').count() >= 2); await shot('2-steps')
    await tab('참조 관계'); assert.ok(await p.locator('.gbox').count() > 3); await shot('3-graph')
    await tab('정리해서 보기'); assert.ok((await p.locator('.formatted pre').innerText()).includes('\n')); await shot('4-format')
    await tab('구조')
  })
  await step('빠른 수정과 실행 취소', async () => {
    const li = p.locator('.blist li', { hasText: '범위에서 빠진' })
    await li.locator('.fix').click()
    await idle()
    assert.equal(await li.count(), 0)
    await goto('F10'); assert.equal(await box().inputValue(), '=SUM(F2:F9)')
    await p.locator('.grid').focus(); await p.keyboard.press('Control+z')
    await goto('F10'); assert.equal(await box().inputValue(), '=SUM(F2:F8)')
  })
  await step('자동 완성, 오류 안내, 시트 클릭으로 참조 입력', async () => {
    await goto('K2')
    await p.locator('.grid').focus()
    await p.keyboard.type('=su'); await p.locator('.hints li').first().waitFor(); await shot('5-hints')
    await p.keyboard.press('Tab'); assert.equal(await box().inputValue(), '=SUM(')
    const g = await p.locator('.grid').boundingBox()
    await p.mouse.move(g.x + 52 + 30, g.y + 24 + 24 * 1 + 10)
    const f2 = await p.locator('.ch', { hasText: /^F$/ }).boundingBox()
    await p.mouse.move(f2.x + 20, g.y + 24 + 24 + 10); await p.mouse.down(); await p.mouse.move(f2.x + 20, g.y + 24 + 72 + 10, { steps: 4 }); await p.mouse.up()
    assert.equal(await box().inputValue(), '=SUM(F2:F4')
    await p.keyboard.type('+'); await p.keyboard.press('Enter')
    assert.ok((await status()).includes('값이 필요'), await status()); await shot('6-error')
    await p.keyboard.press('Backspace'); await p.keyboard.press('Enter')
    await goto('K2'); assert.equal(await box().inputValue(), '=SUM(F2:F4)'); assert.ok((await status()).includes('22230000'), await status())
  })
  await step('부분 수정: 트리에서 고른 부분만 바꾸기', async () => {
    await node('SUM').click()
    await p.getByRole('button', { name: '함수로 감싸기', exact: true }).click()
    await p.locator('.picker input').fill('round'); await p.keyboard.press('Enter')
    assert.equal(await box().inputValue(), '=ROUND(SUM(F2:F4),0)')
    await p.locator('.treebox').focus(); await p.keyboard.press('Control+Enter')
    await tab(/변경 내역/); assert.ok((await p.locator('.chg').innerText()).includes('ROUND')); await shot('7-changes')
  })
  await step('빈 셀에서 마우스만으로 수식 만들기', async () => {
    await goto('K4')
    assert.equal(await p.locator('.node').count(), 1)
    await drag(pal('IF'), p.locator('.node').first())
    assert.equal(await text(), '=IF(□,□,□)')
    // 연산자를 빈 칸에 놓고, 시트에서 셀을 끌어온다
    await drag(p.locator('.treebar .ops button', { hasText: /^>$/ }), p.locator('.node.k-slot').first())
    assert.equal(await text(), '=IF(□>□,□,□)')
    await shot('10-build')
    const c = await cell('F', 2), t = await center(p.locator('.node.k-slot').first())
    await p.mouse.move(c.x, c.y); await p.mouse.down()
    await p.mouse.move(t.x, t.y, { steps: 12 }); await shot('11-drag'); await p.mouse.up()
    assert.equal(await text(), '=IF(F2>□,□,□)')
    // 빈 칸을 클릭하고 직접 입력한다
    for (const v of ['5000000', '"큼"', '"작음"']) { await p.locator('.node.k-slot').first().click(); await p.locator('.picker input').fill(v); await p.keyboard.press('Enter') }
    assert.equal(await text(), '=IF(F2>5000000,"큼","작음")')
  })
  await step('자리 바꾸기, 중간에 끼우기, 삭제, 편집 중 실행 취소', async () => {
    await drag(node('"큼"'), node('"작음"'))
    assert.equal(await text(), '=IF(F2>5000000,"작음","큼")')
    await p.keyboard.press('Control+z'); assert.equal(await text(), '=IF(F2>5000000,"큼","작음")')
    await p.keyboard.press('Control+y'); assert.equal(await text(), '=IF(F2>5000000,"작음","큼")')
    await p.keyboard.press('Control+z')
    // 연결선의 +: F2와 비교 사이에 ROUND
    await drag(pal('ROUND'), p.locator('[data-drop="w:0.0.0"]'))
    assert.equal(await text(), '=IF(ROUND(F2,0)>5000000,"큼","작음")')
    await p.locator('[data-drop="w:0"]').click(); await p.locator('.picker input').fill('iferror'); await p.keyboard.press('Enter')
    assert.equal(await text(), '=IFERROR(IF(ROUND(F2,0)>5000000,"큼","작음"),"")')
    await shot('12-edit')
    const a = await center(node('"작음"')); await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x + 20, a.y + 20, { steps: 4 })
    const d = await center(p.locator('.trash')); await p.mouse.move(d.x, d.y, { steps: 6 }); await p.mouse.up()
    assert.equal(await text(), '=IFERROR(IF(ROUND(F2,0)>5000000,"큼"),"")')
    // Esc는 끌기만 취소하고 편집은 유지한다
    const b = await center(node('"큼"')); await p.mouse.move(b.x, b.y); await p.mouse.down(); await p.mouse.move(b.x + 30, b.y + 30, { steps: 4 }); await p.keyboard.press('Escape'); await p.mouse.up()
    assert.equal(await text(), '=IFERROR(IF(ROUND(F2,0)>5000000,"큼"),"")')
    await p.locator('.treebox').focus(); await p.keyboard.press('Control+Enter')
    await goto('K4'); assert.equal(await text(), '=IFERROR(IF(ROUND(F2,0)>5000000,"큼"),"")')
  })
  await step('두 번 클릭해 고치기, 인수 추가, 빈 칸이 남으면 적용하지 않기', async () => {
    await goto('K5'); await p.locator('.grid').focus(); await p.keyboard.type('=SUM(F2:F4)'); await p.keyboard.press('Control+Enter').catch(() => {})
    await goto('K5')
    await node('F2:F4').dblclick(); await p.locator('.picker input').fill('F2:F5'); await p.keyboard.press('Enter')
    assert.equal(await text(), '=SUM(F2:F5)')
    await p.locator('[data-drop="a:0"]').click()
    assert.equal(await text(), '=SUM(F2:F5,□)')
    await p.locator('.treebox').focus(); await p.keyboard.press('Control+Enter')
    assert.ok((await p.locator('body').innerText()).includes('빈 칸'))
    assert.equal(await text(), '=SUM(F2:F5,□)')
    // 빈 칸을 고른 상태에서 시트의 범위를 끌어 채운다
    await p.locator('.node.k-slot').click(); await p.keyboard.press('Escape')
    const x = await cell('F', 7), y = await cell('F', 8)
    await p.mouse.move(x.x, x.y); await p.mouse.down(); await p.mouse.move(y.x, y.y, { steps: 4 }); await p.mouse.up()
    assert.equal(await text(), '=SUM(F2:F5,F7:F8)')
    await p.keyboard.press('Enter'); await goto('K5'); assert.equal(await text(), '=SUM(F2:F5,F7:F8)')
  })
  await step('수식란에서 입력하면 구조가 따라온다', async () => {
    await box().click(); await p.keyboard.press('End'); await p.keyboard.type('*')
    await p.locator('.frozen').waitFor(); await shot('13-frozen')
    await p.keyboard.type('2'); await p.locator('.frozen').waitFor({ state: 'detached' })
    assert.ok(await node('2', true).count() > 0)
    await p.keyboard.press('Escape'); assert.equal(await text(), '=SUM(F2:F5,F7:F8)')
  })
  await step('도움말', async () => {
    await p.locator('.pfind input').fill('조건'); assert.ok(await p.locator('.palette li').count() > 3)
    await p.locator('.pfind input').fill('vlook'); await pal('VLOOKUP').click()
    const h = await p.locator('.help').innerText()
    for (const k of ['찾을값', '열번호', '알아두기', '20']) assert.ok(h.includes(k), k)
    await shot('14-help')
    await p.getByRole('button', { name: '도움말 닫기' }).click(); await p.locator('.pfind input').fill('')
    await goto('K6'); await p.locator('.grid').focus(); await p.keyboard.type('=round('); await p.keyboard.press('F1')
    assert.ok((await p.locator('.help').innerText()).includes('자릿수')); await p.keyboard.press('Escape')
  })
  await step('어두운 화면', async () => { await p.getByRole('button', { name: '어두운 화면으로' }).click().catch(() => {}); await tab(/검증 결과/); await goto('H7'); await shot('8-dark'); await p.getByRole('button', { name: '밝은 화면으로' }).click() })
  await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }) })
  await app.close()

  // 명령줄로 받은 실제 파일을 열어 고치고 저장한다
  app = await launch([file]); p = await app.firstWindow(); watch(p)
  await step('파일 열기, 편집, 저장', async () => {
    await p.locator('.grid').waitFor(); await idle()
    assert.ok((await p.title()).startsWith('판매 자료.xlsx'))
    await shot('9-file')
    await goto('F5'); await p.locator('.grid').focus(); await p.keyboard.press('F2')
    await p.keyboard.press('Control+a'); await p.keyboard.type('=B5*C5*2'); await p.keyboard.press('Enter')
    assert.ok((await p.title()).startsWith('●'))
    await p.keyboard.press('Control+s'); await p.getByText('저장했습니다.').waitFor()
    const z = unzipSync(readFileSync(file)), x = strFromU8(z['xl/worksheets/sheet1.xml'])
    assert.ok(x.includes('<f>B5*C5*2</f>')); assert.ok(z['xl/charts/chart1.xml'])
    assert.ok(!(await p.title()).startsWith('●'))
  })
  await app.close()
  assert.deepEqual(errors, [])
  console.log('모든 흐름을 확인했습니다.')
} catch (e) {
  await shot('fail').catch(() => {})
  console.error(e, errors)
  await app.evaluate(({ app }) => app.exit(1)).catch(() => {})
  process.exitCode = 1
}
