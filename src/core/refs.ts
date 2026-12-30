export const MAX_ROW = 1048576
export const MAX_COL = 16384

/** 열 번호(0부터) → 열 문자 */
export function colName(c: number): string {
  let s = ''
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

/** 열 문자 → 열 번호(0부터) */
export function colIndex(s: string): number {
  let n = 0
  for (const ch of s.toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64
  return n - 1
}

export const addr = (row: number, col: number) => colName(col) + (row + 1)
export const cellKey = (row: number, col: number) => row * MAX_COL + col
export const keyRow = (k: number) => Math.floor(k / MAX_COL)
export const keyCol = (k: number) => k % MAX_COL

export interface Rect { r1: number; c1: number; r2: number; c2: number }

export function parseAddr(s: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})$/.exec(s)
  if (!m) return null
  const row = +m[2] - 1, col = colIndex(m[1])
  return row >= 0 && row < MAX_ROW && col < MAX_COL ? { row, col } : null
}

export function parseRect(s: string): Rect | null {
  const [a, b] = s.split(':')
  const p = parseAddr(a), q = b ? parseAddr(b) : p
  if (!p || !q) return null
  return {
    r1: Math.min(p.row, q.row), c1: Math.min(p.col, q.col),
    r2: Math.max(p.row, q.row), c2: Math.max(p.col, q.col),
  }
}

export const rectName = (r: Rect): string => {
  if (r.r1 === 0 && r.r2 === MAX_ROW - 1) return `${colName(r.c1)}:${colName(r.c2)}`
  if (r.c1 === 0 && r.c2 === MAX_COL - 1) return `${r.r1 + 1}:${r.r2 + 1}`
  return r.r1 === r.r2 && r.c1 === r.c2 ? addr(r.r1, r.c1) : `${addr(r.r1, r.c1)}:${addr(r.r2, r.c2)}`
}

export const inRect = (r: Rect, row: number, col: number) => row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2

export function quoteSheet(name: string): string {
  const plain = /^[\p{L}_][\p{L}\p{N}_.]*$/u.test(name) && !/^[A-Za-z]{1,3}\d+$/.test(name) && !/^[Rr]\d*([Cc]\d*)?$|^[Cc]\d*$/.test(name)
  return plain ? name : `'${name.replace(/'/g, "''")}'`
}
