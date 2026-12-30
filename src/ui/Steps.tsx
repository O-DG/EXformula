import { useMemo } from 'react'
import { children, replaceSpans, type Node } from '../core/parser'
import { isErr, type Scalar, type Value } from '../core/values'
import { set, show, useStore, type Analysis } from './store'
import { resolved } from './Tree'

const LEAF = new Set(['number', 'string', 'bool', 'missing', 'error'])

export function Steps({ a, ast }: { a: Analysis; ast: Node }) {
  const s = useStore()
  const { rows, skipped } = useMemo(() => {
    const rows: { n: Node; before: string; v: Value }[] = []
    let skipped = 0
    const short = (c: Node) => { const v = resolved(a, c); return v === undefined ? a.text.slice(c.start, c.end) : show(v, 28) }
    const go = (n: Node) => {
      if (LEAF.has(n.type) || n.type === 'array') return
      if (!a.trace.has(n)) { skipped++; return }
      children(n).forEach(go)
      if (n.type === 'paren' || n.type === 'ref' || n.type === 'name' || n.type === 'struct') return
      const before = replaceSpans(a.text, children(n).filter(c => c.type !== 'missing').map(c => ({ start: c.start, end: c.end, text: short(c) })))
      // 바꾼 뒤의 길이를 따라 이 노드에 해당하는 부분만 잘라낸다
      const tail = a.text.length - n.end
      rows.push({ n, before: before.slice(n.start, before.length - tail), v: resolved(a, n)! })
    }
    go(ast)
    return { rows, skipped }
  }, [a, ast])
  if (!rows.length) return <div className="empty"><p>계산 단계가 없는 단순한 수식입니다. 결과: <b>{show(a.value)}</b></p></div>
  return (
    <div className="steps">
      <table>
        <thead><tr><th>순서</th><th>수식의 부분</th><th>값을 넣은 식</th><th>결과</th></tr></thead>
        <tbody>{rows.map(({ n, before, v }, i) => {
          const on = s.node?.start === n.start && s.node.end === n.end
          return (
            <tr key={i} className={on ? 'on' : ''} tabIndex={0} onClick={() => set({ node: on ? null : { start: n.start, end: n.end } })} onKeyDown={e => { if (e.key === 'Enter') set({ node: { start: n.start, end: n.end } }) }}>
              <td>{i + 1}</td><td><code>{a.text.slice(n.start, n.end)}</code></td><td><code>{before}</code></td>
              <td><b className={isErr(v as Scalar) ? 'errtxt' : ''}>{show(v, 60)}</b></td>
            </tr>
          )
        })}</tbody>
      </table>
      {skipped > 0 && <p className="dim">조건에 해당하지 않아 계산하지 않은 부분이 {skipped}곳 있습니다. 구조 보기에서 흐리게 표시됩니다.</p>}
      {!a.known && <p className="warnmsg">일부를 계산하지 못했습니다: {a.why}</p>}
    </div>
  )
}
