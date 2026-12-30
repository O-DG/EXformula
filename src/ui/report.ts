import { cellsLabel, type Issue } from '../core/lint'
import { rectName } from '../core/refs'
import { toText } from '../core/values'
import type { Workbook } from '../core/workbook'
import { esc } from '../core/xml'

const SEV = { error: '오류', warning: '경고', info: '참고' }

export function reportCsv(issues: Issue[]): string {
  // 셀 값이 수식으로 실행되지 않도록 앞에 작은따옴표를 붙인다
  const q = (s: string) => `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`
  const rows = issues.flatMap(i => i.cells.map(c => [SEV[i.rule.severity], i.rule.title, c.sheet.name, rectName({ r1: c.row, c1: c.col, r2: c.row, c2: c.col }), i.message, c.formula ?? '', String(toText(c.value))]))
  return [['심각도', '항목', '시트', '셀', '내용', '수식', '값'], ...rows].map(r => r.map(q).join(',')).join('\r\n')
}

export function reportHtml(wb: Workbook, name: string, issues: Issue[]): string {
  const n = (s: string) => issues.filter(i => i.rule.severity === s).length, total = [...wb.formulas()].length, ch = wb.changes()
  const sheets = wb.sheets.filter(s => s.path).map(s => `<tr><td>${esc(s.name)}</td><td class="n">${[...s.cells.values()].filter(c => c.formula).length}</td><td class="n">${issues.filter(i => i.cells[0].sheet === s).length}</td></tr>`).join('')
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${esc(name)} 수식 검증 보고서</title><style>
body{font:14px/1.6 "맑은 고딕",sans-serif;color:#1c211e;max-width:1100px;margin:40px auto;padding:0 24px}h1{font-size:22px;color:#0b4a33}h2{font-size:16px;margin-top:32px}
table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #d9dedb;padding:8px 10px;text-align:left;vertical-align:top}th{background:#dbe9e1;color:#0b4a33}
code{font-family:Consolas,monospace;font-size:12.5px;word-break:break-all}.n{text-align:right}.error{color:#b3261e}.warning{color:#8a5300}.info{color:#3b5b8c}small{color:#5d6762}
@media print{body{margin:0}tr{break-inside:avoid}}</style>
<h1>수식 검증 보고서</h1><p>${esc(name)}<br><small>${new Date().toLocaleString('ko-KR')} · EXformula</small></p>
<p>수식 ${total.toLocaleString()}개 · 오류 ${n('error')}건 · 경고 ${n('warning')}건 · 참고 ${n('info')}건</p>
<h2>시트별 현황</h2><table><tr><th>시트</th><th class="n">수식</th><th class="n">발견 항목</th></tr>${sheets}</table>
<h2>발견 항목</h2>${issues.length ? `<table><tr><th>심각도</th><th>위치</th><th>내용</th><th>수식</th></tr>${issues.map(i => `<tr><td class="${i.rule.severity}">${SEV[i.rule.severity]}</td><td>${esc(i.cells[0].sheet.name)}<br>${esc(cellsLabel(i.cells, 6))}</td><td><b>${esc(i.rule.title)}</b><br>${esc(i.message)}<br><small>${esc(i.rule.why)}</small></td><td><code>${esc(i.cells[0].formula ?? String(toText(i.cells[0].value)))}</code></td></tr>`).join('')}</table>` : '<p>발견된 문제가 없습니다.</p>'}
${ch.length ? `<h2>이번 작업에서 바꾼 셀</h2><table><tr><th>위치</th><th>이전</th><th>이후</th></tr>${ch.map(({ cell: c, before: b }) => `<tr><td>${esc(c.sheet.name)} ${rectName({ r1: c.row, c1: c.col, r2: c.row, c2: c.col })}</td><td><code>${esc(b?.formula ?? String(toText(b?.value ?? null)))}</code></td><td><code>${esc(c.formula ?? String(toText(c.value)))}</code></td></tr>`).join('')}</table>` : ''}</html>`
}
