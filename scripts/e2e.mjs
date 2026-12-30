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
const watch = q => { q.on('pageerror', e => errors.push(e.message)); q.on('console', m => { if (m.type() === 'error') errors.push(m.text()) }) }
watch(p)
const shot = async n => { if (shots) await p.screenshot({ path: join(shots, n + '.png') }) }
const step = async (name, f) => { await f(); console.log('통과:', name) }
const box = () => p.locator('.code textarea'), tab = n => p.getByRole('tab', { name: n }).click()
const goto = async a => { await p.locator('.addr').click(); await p.locator('.addr').fill(a); await p.keyboard.press('Enter') }
const status = () => p.locator('.status').innerText()
const idle = async () => { await p.waitForTimeout(700); await p.getByRole('button', { name: '다시 검증' }).waitFor() }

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
    await p.locator('.node', { hasText: 'SUM' }).first().click()
    await p.getByRole('button', { name: 'ROUND로 감싸기' }).click()
    assert.equal(await box().inputValue(), '=ROUND(SUM(F2:F4),0)')
    await p.keyboard.press('Enter')
    await tab(/변경 내역/); assert.ok((await p.locator('.chg').innerText()).includes('ROUND')); await shot('7-changes')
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
