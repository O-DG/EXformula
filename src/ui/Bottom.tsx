import { useMemo, useState } from 'react'
import { cellsLabel, type Issue, type Severity } from '../core/lint'
import { rectName } from '../core/refs'
import { Icon } from './Icon'
import { apply, cellInput, goto, runLint, set, useStore } from './store'
import type { CellState } from '../core/workbook'
import { toText } from '../core/values'

const SEV: [Severity, string][] = [['error', '오류'], ['warning', '경고'], ['info', '참고']]

export function Bottom() {
  const s = useStore(), wb = s.wb!
  const [off, setOff] = useState<Set<Severity>>(new Set()), [q, setQ] = useState(''), [open, setOpen] = useState<Issue | null>(null), [here, setHere] = useState(false)
  const changes = useMemo(() => wb.changes(), [wb, s.tick])
  const list = useMemo(() => {
    const k = q.trim().toLowerCase()
    return s.issues.filter(i => !off.has(i.rule.severity) && (!here || i.cells.some(c => c.sheet === s.sheet)) && (!k || `${i.rule.title} ${i.message} ${i.cells[0].formula ?? ''} ${i.cells[0].sheet.name} ${cellsLabel(i.cells, 99)}`.toLowerCase().includes(k)))
  }, [s.issues, off, q, here, s.sheet])
  const visit = (i: Issue) => { const c = i.cells.find(c => c.sheet === s.sheet && c.row === s.sel.row && c.col === s.sel.col); const n = c ? i.cells[(i.cells.indexOf(c) + 1) % i.cells.length] : i.cells[0]; goto(n.sheet, n.row, n.col, n === i.cells[0] ? i.span ?? null : null); setOpen(i) }
  return (
    <div className="bottom">
      <div className="tabs">
        <div role="tablist" aria-label="검토">
          <button role="tab" aria-selected={s.bottom === 'issues'} onClick={() => set({ bottom: 'issues' })}>검증 결과 {s.issues.length > 0 && s.issues.length}</button>
          <button role="tab" aria-selected={s.bottom === 'changes'} onClick={() => set({ bottom: 'changes' })}>변경 내역 {changes.length > 0 && changes.length}</button>
        </div>
        {s.bottom === 'issues' && <div className="filters">
          {SEV.map(([k, label]) => <button key={k} className={'chip ' + k} aria-pressed={!off.has(k)} onClick={() => setOff(o => { const n = new Set(o); if (!n.delete(k)) n.add(k); return n })}><Icon name={k} size={13} />{label} {s.issues.filter(i => i.rule.severity === k).length}</button>)}
          <label><input type="checkbox" checked={here} onChange={e => setHere(e.target.checked)} />현재 시트만</label>
          <input type="search" placeholder="검색" aria-label="검증 결과 검색" value={q} onChange={e => setQ(e.target.value)} />
          <button onClick={() => runLint(0)} disabled={s.linting !== null}>{s.linting !== null ? `검증 중 ${Math.round(s.linting * 100)}%` : '다시 검증'}</button>
        </div>}
      </div>
      <div className="blist">
        {s.bottom === 'changes' ? (changes.length ? <table className="chg"><thead><tr><th>위치</th><th>이전</th><th>이후</th><th /></tr></thead><tbody>
          {changes.map(({ cell: c, before: b }) => <tr key={c.sheet.name + c.row + ',' + c.col}>
            <td><button className="link" onClick={() => goto(c.sheet, c.row, c.col)}>{c.sheet.name}!{rectName({ r1: c.row, c1: c.col, r2: c.row, c2: c.col })}</button></td>
            <td><code>{str(b)}</code></td><td><code>{cellInput(c) || '(빈 셀)'}</code></td>
            <td><button onClick={() => apply([{ sheet: c.sheet, row: c.row, col: c.col, input: b?.formula ?? (b?.value === null || !b ? '' : typeof b.value === 'string' ? (/^[=']/.test(b.value) || !isNaN(Number(b.value)) ? "'" + b.value : b.value) : String(toText(b.value))) }], '되돌렸습니다.')}>되돌리기</button></td>
          </tr>)}</tbody></table> : <p className="none">아직 바꾼 셀이 없습니다.</p>)
        : list.length ? <ul>{list.slice(0, 500).map((i, k) => (
          <li key={k} className={open === i ? 'on' : ''}>
            <button className="issue" onClick={() => visit(i)}>
              <span className={'ic ' + i.rule.severity} title={SEV.find(x => x[0] === i.rule.severity)![1]}><Icon name={i.rule.severity} /></span>
              <span className="where">{i.cells[0].sheet.name}!{cellsLabel(i.cells, 2)}</span>
              <span className="what"><b>{i.rule.title}</b> {i.message}{i.cells.length > 1 && <em> 같은 수식 {i.cells.length}개</em>}</span>
            </button>
            {i.fix && <button className="fix" onClick={() => { apply(i.fix!.edits, `${i.fix!.edits.length}개 셀을 고쳤습니다. Ctrl+Z로 되돌릴 수 있습니다.`) }}>{i.fix.label}{i.fix.edits.length > 1 && ` (${i.fix.edits.length})`}</button>}
            {open === i && <p className="why">{i.rule.why}{i.cells.length > 1 && ' 다시 클릭하면 다음 셀로 이동합니다.'}</p>}
          </li>
        ))}{list.length > 500 && <li className="none">처음 500건만 표시합니다. 전체 목록은 보고서로 내보내세요.</li>}</ul>
        : <p className="none">{s.linting !== null ? '수식을 검증하고 있습니다…' : s.issues.length ? '조건에 맞는 항목이 없습니다.' : '발견된 문제가 없습니다.'}</p>}
      </div>
    </div>
  )
}
const str = (b: CellState | null) => b?.formula ?? (b?.value === null || !b ? '(빈 셀)' : String(toText(b.value)))
