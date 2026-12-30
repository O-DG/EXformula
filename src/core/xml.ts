export interface XmlEl { name: string; attrs: Record<string, string>; children: XmlEl[]; text: string }

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const unesc = (s: string) => (s.includes('&') ? s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m)) : s)
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
export function attrs(s: string): Record<string, string> {
  const o: Record<string, string> = {}
  for (const m of s.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) o[m[1]] = unesc(m[2] ?? m[3])
  return o
}
const local = (n: string) => n.slice(n.indexOf(':') + 1)

/** 통합 문서의 작은 부속 XML을 읽기 위한 간단한 파서. 요소 이름의 접두어는 버린다. */
export function parseXml(src: string): XmlEl {
  const root: XmlEl = { name: '', attrs: {}, children: [], text: '' }
  const stack = [root]
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:"[^"]*"|'[^']*'|[^>"'])*?)(\/?)>|([^<]+)/g
  for (const m of src.matchAll(re)) {
    const top = stack[stack.length - 1]
    if (m[1] !== undefined) top.text += m[1]
    else if (m[2]) { if (stack.length > 1) stack.pop() }
    else if (m[3]) {
      const el: XmlEl = { name: local(m[3]), attrs: attrs(m[4]), children: [], text: '' }
      top.children.push(el)
      if (!m[5]) stack.push(el)
    } else if (m[6]) top.text += unesc(m[6])
  }
  return root.children[0] ?? root
}
export const child = (e: XmlEl | undefined, name: string) => e?.children.find(c => c.name === name)
export const kids = (e: XmlEl | undefined, name: string) => e?.children.filter(c => c.name === name) ?? []

/** Excel 문자열의 _x000D_ 표기 */
export const unescX = (s: string) => (s.includes('_x') ? s.replace(/_x([0-9A-Fa-f]{4})_/g, (_, h) => String.fromCharCode(parseInt(h, 16))) : s)
export const escX = (s: string) => esc(s.replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_').replace(/[\x00-\x08\x0b\x0c\x0d\x0e-\x1f]/g, c => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`))
