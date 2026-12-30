import { useEffect, useState } from 'react'
import * as ed from '../core/edit'
import { OPERATORS } from '../core/help'
import { isHole } from '../core/parser'
import { rectName } from '../core/refs'
import { Arr, Ref, isErr, toText, type Scalar } from '../core/values'
import { cycle } from './Editor'
import { ErrorHelp, FnHelp, OpHelp, REF_HELP } from './Help'
import { PICK_OPS } from './Palette'
import { edit, goto, set, show, startPoint, useStore, type Analysis } from './store'
import { resolved, type V } from './Tree'

export function Inspector({ v, a, parent, insert, pick }: { v: V | null; a: Analysis; parent: { name: string; arg: number } | null; insert: (i: ed.Item) => void; pick: (mode: 'wrap' | 'fn') => void }) {
  const s = useStore(), n = v?.n, src = n ? a.text.slice(n.start, n.end) : '', [val, setVal] = useState(src)
  useEffect(() => setVal(src), [src, n?.start])
  if (s.help) return (
    <div className="inspect">
      <div className="ihead row"><button className="primary" onClick={() => insert({ kind: 'fn', name: s.help! })}>선택한 곳에 {s.help} 넣기</button><button onClick={() => set({ help: null })}>도움말 닫기</button></div>
      <FnHelp name={s.help} />
    </div>
  )
  if (!v || !n) return <div className="inspect dim">항목을 클릭하면 내용을 고치고 도움말을 볼 수 있습니다. 두 번 클릭하면 바로 입력하고, 끌어다 놓으면 자리를 바꿉니다(Ctrl은 복사). 연결선의 +는 중간에 함수를 넣습니다.</div>
  const at = { start: n.start, end: n.end }, res = resolved(a, n), ref = a.trace.get(n), missing = n.type === 'missing'
  const change = (t: string) => { if (t.trim() && t !== src) edit(() => ed.replace(a.text, at, t)) }
  const bang = src.lastIndexOf('!') + 1
  return (
    <div className="inspect">
      <div className="iedit">
        <div className="ihead"><b>{missing ? (isHole(n) ? '채워야 하는 빈 칸' : '생략한 인수') : v.kind === 'op' ? `${v.label} ${v.note}` : src.length > 60 ? src.slice(0, 60) + '…' : src}</b>
          {ref instanceof Ref && <button className="link" onClick={() => goto(s.wb!.findSheet(ref.sheet)!, ref.r1, ref.c1)}>{ref.sheet}!{rectName(ref)}(으)로 이동</button>}</div>
        {!missing && (res instanceof Arr ? <ArrTable v={res} /> : !v.kind.startsWith('const') && a.trace.size > 0 && <div>값 <b className={isErr(res as Scalar) ? 'errtxt' : ''}>{src.includes('□') ? '빈 칸을 채우면 계산됩니다' : res === undefined ? '조건에 해당하지 않아 계산하지 않음' : show(res, 300)}</b></div>)}
        <form onSubmit={e => { e.preventDefault(); change(val) }}>
          <input value={val === '□' ? '' : val} spellCheck={false} aria-label="이 부분의 수식" placeholder={'값, 셀 주소, 수식'} onChange={e => setVal(e.target.value)} />
          <button disabled={val === src || !val.trim()}>{missing ? '채우기' : '바꾸기'}</button>
        </form>
        <div className="row">
          {n.type === 'binary' && PICK_OPS.includes(n.op) && <select aria-label="연산자 바꾸기" value={n.op} onChange={e => { const o = e.target.value; edit(() => ed.changeOperator(a.text, at, o)) }}>{PICK_OPS.filter(o => o !== '%').map(o => <option key={o} value={o}>{o} {OPERATORS[o].name}</option>)}</select>}
          {n.type === 'func' && <button onClick={() => pick('fn')}>함수 바꾸기</button>}
          {(missing || n.type === 'ref') && <button onClick={() => { startPoint(a.text, at) }}>시트에서 선택</button>}
          {n.type === 'ref' && <button title={REF_HELP} onClick={() => change(src.slice(0, bang) + cycle(src.slice(bang)))}>$ 고정 전환</button>}
          {!missing && <button onClick={() => pick('wrap')}>함수로 감싸기</button>}
          {(n.type === 'func' && n.args.length > 0 || n.type === 'binary' || n.type === 'unary' || n.type === 'postfix') && <button title="안쪽의 식 하나만 남깁니다" onClick={() => edit(() => ed.unwrap(a.text, at))}>벗기기</button>}
          {ed.canAppend(n) && <button onClick={() => edit(() => ed.append(a.text, at), true)}>{n.type === 'func' ? '인수 추가' : '항 추가'}</button>}
          {v.id !== '0' && ed.canInsertBefore(a.text, at) && <button onClick={() => edit(() => ed.insertBefore(a.text, at), true)}>앞에 추가</button>}
          {!isHole(n) && !(missing) && <button title="Delete" onClick={() => edit(() => ed.remove(a.text, at))}>삭제</button>}
        </div>
      </div>
      <div className="ihelp">
        {isErr(res as Scalar) && <ErrorHelp code={(res as { code: string }).code} />}
        {n.type === 'func' ? <FnHelp name={n.name} />
          : v.kind === 'op' && 'op' in n ? <OpHelp op={n.op} />
          : parent ? <FnHelp name={parent.name} arg={parent.arg} />
          : n.type === 'ref' ? <div className="help"><p>{REF_HELP}</p></div> : null}
      </div>
    </div>
  )
}

function ArrTable({ v }: { v: Arr }) {
  const R = 6, C = 6
  return (
    <div className="arr"><table><tbody>{v.rows.slice(0, R).map((r, i) => <tr key={i}>{r.slice(0, C).map((x, j) => <td key={j} className={isErr(x) ? 'errtxt' : typeof x === 'number' ? 'n' : ''}>{x === null ? <i>빈 셀</i> : String(toText(x))}</td>)}</tr>)}</tbody></table>
      <small>{v.h}행 {v.w}열{(v.h > R || v.w > C) && ' 중 일부'}</small></div>
  )
}
