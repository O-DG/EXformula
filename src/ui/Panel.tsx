import { useRef } from 'react'
import { FnHelp } from './Help'
import { formatFormula, hasHole, tokenize, type Node } from '../core/parser'
import { Code } from './Code'
import { DepGraph } from './DepGraph'
import { Steps } from './Steps'
import { Tree } from './Tree'
import { analyze, editCell, editPos, homeSheet, set, setDraft, toast, treeText, useStore, type Analysis, type Tab } from './store'

const TABS: [Tab, string][] = [['tree', '구조'], ['steps', '계산 단계'], ['graph', '참조 관계'], ['format', '정리해서 보기']]

export function Panel() {
  const s = useStore(), a = analyze(s)
  return (
    <>
      <div className="tabs" role="tablist" aria-label="수식 보기 방식">
        {TABS.map(([id, label]) => <button key={id} role="tab" aria-selected={s.tab === id} onClick={() => set({ tab: id })}>{label}</button>)}
      </div>
      <div className="pane">
        {s.tab === 'graph' ? <DepGraph />
          : s.tab === 'tree' ? <TreePane />
          : !a.ast ? <div className="empty">{a.error ? <><b>수식을 해석할 수 없습니다.</b><p>{a.error.message}</p></> : <p>수식이 있는 셀을 선택하면 여기에 표시됩니다.</p>}</div>
          : s.tab === 'steps' ? hasHole(a.ast) ? <div className="empty"><p>구조 탭에서 빈 칸을 채우면 계산 단계가 표시됩니다.</p></div> : <Steps a={a} ast={a.ast} />
          : <Formatted text={a.text} />}
      </div>
    </>
  )
}

function TreePane() {
  const s = useStore(), text = treeText(s), a = analyze(s, text), pos = editPos(s), key = `${homeSheet(s)?.name}!${pos.row},${pos.col}`
  const last = useRef<{ key: string; a: Analysis; ast: Node } | null>(null), cell = editCell(s)
  if (cell?.spillOf !== undefined && s.draft === null) return <div className="empty"><p>배열 수식의 결과 셀입니다. 수식이 있는 첫 셀에서 편집하세요.</p></div>
  if (a.ast) { last.current = { key, a, ast: a.ast }; return <Tree a={a} ast={a.ast} /> }
  // 수식란에서 입력하는 도중에는 마지막으로 해석한 구조를 남겨 둔다
  const l = last.current?.key === key ? last.current : null, msg = a.error?.message ?? '수식을 해석할 수 없습니다.'
  return l ? <Tree a={l.a} ast={l.ast} frozen={msg} /> : <div className="empty"><b>수식을 해석할 수 없습니다.</b><p>{msg}</p>{s.help && <FnHelp name={s.help} />}</div>
}

function Formatted({ text }: { text: string }) {
  const s = useStore(), f = formatFormula(text), oneLine = squeeze(text)
  const put = (t: string) => { setDraft(t, t.length, true) }
  return (
    <div className="formatted">
      <div className="row">
        <button onClick={() => { void navigator.clipboard.writeText(f).then(() => toast('복사했습니다.')) }}>복사</button>
        <button disabled={f === text} onClick={() => put(f)}>이 줄바꿈을 수식에 적용</button>
        <button disabled={oneLine === text} onClick={() => put(oneLine)}>한 줄로 합치기</button>
      </div>
      <pre><Code text={f} mark={s.node && f === text ? s.node : null} /></pre>
    </div>
  )
}
/** 교집합 연산자로 쓰인 공백은 남기고 줄바꿈과 들여쓰기를 없앤다 */
function squeeze(text: string): string {
  const t = tokenize(text, true)
  return '=' + t.map((x, i) => {
    if (x.kind !== 'ws') return x.text
    const p = t[i - 1], n = t[i + 1], operand = (k?: string) => k === 'ref' || k === 'name' || k === 'struct' || k === 'func'
    return p && n && (operand(p.kind) || p.text === ')') && operand(n.kind) ? ' ' : ''
  }).join('')
}
