import { useSyncExternalStore } from 'react'
import type { Item, Span } from '../core/edit'

/** 끌고 있는 것: 목록의 항목이나 시트의 참조(item), 또는 트리의 노드(node) */
export interface Payload { label: string; item?: Item; node?: Span }
export interface Drag extends Payload { x: number; y: number; over: string | null; copy: boolean }

let drag: Drag | null = null
const subs = new Set<() => void>()
const put = (d: Drag | null) => { drag = d; subs.forEach(f => f()) }
export const useDrag = () => useSyncExternalStore(f => (subs.add(f), () => subs.delete(f)), () => drag)
/** 트리가 등록하는 처리기. target은 data-drop 값 */
export const dropRef: { drop: (p: Payload, target: string, copy: boolean) => void; accepts: (p: Payload, target: string) => boolean } = { drop() {}, accepts: () => false }

/** SVG 요소에는 HTML5 끌어 놓기가 동작하지 않아 포인터 이벤트로 직접 처리한다 */
export function startDrag(e: { clientX: number; clientY: number; button?: number }, p: Payload, now = false) {
  if (!now && e.button) return // 이동 중에 시작하면 button은 -1이다
  const x0 = e.clientX, y0 = e.clientY
  const locate = (ev: { clientX: number; clientY: number; ctrlKey?: boolean }): Drag => {
    const el = document.elementFromPoint(ev.clientX, ev.clientY), t = el?.closest('[data-drop]')?.getAttribute('data-drop') ?? null
    return { ...p, x: ev.clientX, y: ev.clientY, over: t && dropRef.accepts(p, t) ? t : null, copy: !!ev.ctrlKey }
  }
  const move = (ev: PointerEvent) => {
    if (!drag && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return
    ev.preventDefault()
    document.getSelection()?.removeAllRanges()
    put(locate(ev))
    const box = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.treebox')
    if (box) {
      const r = box.getBoundingClientRect(), near = (v: number, a: number, b: number) => (v < a + 30 ? -14 : v > b - 30 ? 14 : 0)
      box.scrollBy(near(ev.clientX, r.left, r.right), near(ev.clientY, r.top, r.bottom))
    }
  }
  const end = (d: Drag | null) => {
    window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', stop); window.removeEventListener('keydown', key, true)
    put(null)
    if (!d) return
    // 놓은 자리에서 이어서 발생하는 클릭은 무시한다
    const eat = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault() }
    window.addEventListener('click', eat, true)
    setTimeout(() => window.removeEventListener('click', eat, true))
  }
  const up = (ev: PointerEvent) => { const d = drag && locate(ev); end(d); if (d?.over) dropRef.drop(p, d.over, d.copy) }
  const stop = () => end(null)
  const key = (k: KeyboardEvent) => {
    if (!drag) return
    if (k.key === 'Escape') { k.stopPropagation(); k.preventDefault(); end(drag) }
  }
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', stop); window.addEventListener('keydown', key, true)
  if (now) put(locate(e))
}
