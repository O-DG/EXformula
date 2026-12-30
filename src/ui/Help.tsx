import { ERROR_HELP, OPERATORS, fnHelp } from '../core/help'
import { parse } from '../core/parser'
import { CATALOG, EXCEL_ONLY, VOLATILE } from '../core/catalog'
import { isErr } from '../core/values'
import { Code } from './Code'
import { get, show } from './store'

/** 시트 자료를 쓰는 예제는 지금 문서의 값으로 계산하면 혼란스러우므로 결과를 보여주지 않는다 */
function Example({ text }: { text: string }) {
  const wb = get().wb
  let out = ''
  if (wb && !/[A-Z]\$?\d/.test(text.replace(/"[^"]*"/g, '')) && !VOLATILE.has(/^=([A-Z.]+)/.exec(text)?.[1] ?? '')) {
    const r = wb.evaluator({ sheet: wb.sheets[0], row: 0, col: 0 }, true).run(parse(text))
    if (r.known) out = isErr(r.value) ? r.value.code : show(r.value, 60)
  }
  return <p className="ex"><span className="dim">예</span> <code><Code text={text} /></code>{out && <> → <b>{out}</b></>}</p>
}

export function FnHelp({ name, arg }: { name: string; arg?: number }) {
  const h = fnHelp(name)
  if (!h) return <div className="help"><b>{name}</b><p>{EXCEL_ONLY.has(name) ? 'Excel에 있는 함수이지만 이 도구에는 설명과 계산 기능이 없습니다. 수식은 그대로 저장됩니다.' : '알 수 없는 함수입니다. 철자를 확인하세요.'}</p></div>
  const cur = arg === undefined ? -1 : Math.min(arg, h.args.length - 1)
  return (
    <div className="help">
      <p><b className="mono">{h.syntax}</b></p>
      <p>{h.desc}</p>
      {h.args.length > 0 && <dl>{h.args.map((a, i) => <div key={i} className={i === cur ? 'cur' : ''}><dt>{a.name}{!a.required && <small> 생략 가능</small>}</dt><dd>{a.text}</dd></div>)}</dl>}
      {h.repeats && <p className="dim">마지막 인수는 필요한 만큼 이어서 넣을 수 있습니다.</p>}
      {h.example && <Example text={h.example} />}
      {h.note && <p className="note"><b>알아두기</b> {h.note}</p>}
    </div>
  )
}
export function OpHelp({ op }: { op: string }) {
  const h = OPERATORS[op]
  if (!h) return null
  return <div className="help"><p><b className="mono">{op === ' ' ? '(공백)' : op}</b> {h.name}</p><p>{h.desc}</p>{h.example && <Example text={h.example} />}</div>
}
export const ErrorHelp = ({ code }: { code: string }) => (ERROR_HELP[code] ? <p className="errhelp"><b>{code}</b> {ERROR_HELP[code]}</p> : null)
export const REF_HELP = '$를 붙이면 수식을 복사해도 그 행이나 열이 바뀌지 않습니다. $A$1은 모두 고정, A$1은 행만, $A1은 열만 고정합니다.'
export const known = (n: string) => CATALOG.has(n)
