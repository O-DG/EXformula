import { formatFormula, tokenize } from '../core/parser'
import { Code } from './Code'
import { DepGraph } from './DepGraph'
import { Steps } from './Steps'
import { Tree } from './Tree'
import { analyze, set, setDraft, toast, useStore, type Tab } from './store'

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
          : !a.ast ? <div className="empty">{a.error ? <><b>수식을 해석할 수 없습니다.</b><p>{a.error.message}</p></> : <p>수식이 있는 셀을 선택하면 여기에 표시됩니다.</p>}</div>
          : s.tab === 'tree' ? <Tree a={a} ast={a.ast} />
          : s.tab === 'steps' ? <Steps a={a} ast={a.ast} />
          : <Formatted text={a.text} />}
      </div>
    </>
  )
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
