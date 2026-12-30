export interface FileData { path: string; name: string; bytes: Uint8Array; mtime: number }
export interface Saved { path?: string; name?: string; mtime?: number; error?: string; cancelled?: boolean }
export interface Api {
  open(): Promise<FileData | { error: string } | null>
  initial(): Promise<FileData | { error: string } | null>
  dropped(f: File): Promise<FileData | { error: string }>
  save(path: string, bytes: Uint8Array, mtime: number): Promise<Saved>
  saveAs(name: string, bytes: Uint8Array, label: string, ext: string): Promise<Saved>
  askUnsaved(): Promise<'save' | 'discard' | 'cancel'>
  setDirty(v: boolean): void
  closeNow(): void
  version(): Promise<string>
  onOpenPending(cb: () => void): void
  onSaveAndClose(cb: () => void): void
}

/** 브라우저에서 개발할 때 쓰는 대체 구현 */
const browser: Api = {
  open: () => new Promise(res => {
    const i = document.createElement('input')
    i.type = 'file'; i.accept = '.xlsx,.xlsm'
    i.onchange = async () => { const f = i.files?.[0]; res(f ? await browser.dropped(f) : null) }
    i.click()
  }),
  initial: async () => null,
  dropped: async f => ({ path: '', name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), mtime: 0 }),
  save: (_p, b) => browser.saveAs('문서.xlsx', b, '', 'xlsx'),
  saveAs: async (name, bytes) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([bytes as BlobPart])); a.download = name; a.click()
    return { path: '', name, mtime: 0 }
  },
  askUnsaved: async () => 'discard', setDirty() {}, closeNow() {}, version: async () => 'dev', onOpenPending() {}, onSaveAndClose() {},
}
export const api: Api = (window as unknown as { api?: Api }).api ?? browser
