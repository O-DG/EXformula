import type { ReactNode } from 'react'
import { tokenize } from '../core/parser'
import { refColors } from './store'

/** 구문 강조한 수식. mark는 선택한 부분, bad는 오류 위치 */
export function Code({ text, mark, bad }: { text: string; mark?: { start: number; end: number } | null; bad?: number }) {
  if (!text.startsWith('=')) return <>{text}</>
  const colors = new Map(refColors(text).map(c => [c.start, c.color])), out: ReactNode[] = [<span key="eq" className="t-op">=</span>]
  let i = 1
  for (const t of tokenize(text, true)) {
    if (t.start > i) out.push(text.slice(i, t.start))
    const cls = t.kind === 'ref' && colors.has(t.start) ? `t-ref c${colors.get(t.start)}` : `t-${t.kind}`
    const m = mark && t.start >= mark.start && t.end <= mark.end
    out.push(<span key={t.start} className={cls + (m ? ' mark' : '') + (bad !== undefined && bad >= t.start && bad < t.end ? ' bad' : '')}>{t.text}</span>)
    i = t.end
  }
  if (bad !== undefined && bad >= text.length) out.push(<span key="end" className="bad">{' '}</span>)
  return <>{out}{text.slice(i)}</>
}
