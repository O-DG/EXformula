const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')

const EXT = /\.(xlsx|xlsm|xltx|xltm)$/i
/** 화면 쪽에서 임의의 경로에 접근하지 못하도록, 사용자가 직접 고른 파일만 허용한다 */
const allowed = new Set()
const allow = p => { allowed.add(path.resolve(p).toLowerCase()); return p }
const isAllowed = p => typeof p === 'string' && allowed.has(path.resolve(p).toLowerCase())

let win = null
let dirty = false
let closing = false
const fileArg = argv => argv.slice(1).find(a => !a.startsWith('-') && EXT.test(a))
let pending = fileArg(process.argv)

const load = async p => ({ path: p, name: path.basename(p), bytes: await fs.readFile(p), mtime: (await fs.stat(p)).mtimeMs })
const reason = e => ({
  EBUSY: '다른 프로그램(Excel 등)에서 사용 중인 파일입니다. 닫은 뒤 다시 시도하세요.',
  EPERM: '파일에 쓸 권한이 없거나 Excel에서 열려 있습니다. 닫은 뒤 다시 시도하세요.',
  EACCES: '파일에 접근할 권한이 없습니다.', ENOENT: '파일을 찾을 수 없습니다.', ENOSPC: '디스크 공간이 부족합니다.',
}[e.code] ?? e.message)

/** 쓰는 도중 문제가 생겨도 원본이 깨지지 않도록 임시 파일에 쓴 뒤 바꾼다 */
async function writeSafe(p, bytes) {
  const tmp = path.join(path.dirname(p), `~exf-${process.pid}-${Date.now()}.tmp`)
  try {
    await fs.writeFile(tmp, bytes)
    await fs.rename(tmp, p)
  } catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e }
  return (await fs.stat(p)).mtimeMs
}

ipcMain.handle('open', async () => {
  const r = await dialog.showOpenDialog(win, { title: '통합 문서 열기', properties: ['openFile'], filters: [{ name: 'Excel 통합 문서', extensions: ['xlsx', 'xlsm', 'xltx', 'xltm'] }] })
  if (r.canceled || !r.filePaths[0]) return null
  try { return await load(allow(r.filePaths[0])) } catch (e) { return { error: reason(e) } }
})
ipcMain.handle('initial', async () => {
  const p = pending
  pending = undefined
  if (!p) return null
  try { return await load(allow(path.resolve(p))) } catch (e) { return { error: reason(e) } }
})
ipcMain.handle('dropped', async (_e, p) => {
  if (!EXT.test(p)) return { error: '.xlsx 또는 .xlsm 파일만 열 수 있습니다.' }
  try { return await load(allow(p)) } catch (e) { return { error: reason(e) } }
})
ipcMain.handle('save', async (_e, p, bytes, mtime, force) => {
  if (!isAllowed(p)) return { error: '허용되지 않은 경로입니다.' }
  try {
    const st = await fs.stat(p).catch(() => null)
    if (st && !force && Math.abs(st.mtimeMs - mtime) > 1) {
      const r = await dialog.showMessageBox(win, { type: 'warning', title: 'EXformula', message: '파일을 연 뒤 다른 프로그램이 이 파일을 바꿨습니다.', detail: '덮어쓰면 그 변경 내용이 사라집니다.', buttons: ['덮어쓰기', '취소'], defaultId: 1, cancelId: 1 })
      if (r.response === 1) return { cancelled: true }
    }
    return { path: p, name: path.basename(p), mtime: await writeSafe(p, bytes) }
  } catch (e) { return { error: reason(e) } }
})
ipcMain.handle('saveAs', async (_e, name, bytes, label, ext) => {
  const r = await dialog.showSaveDialog(win, { title: '다른 이름으로 저장', defaultPath: name, filters: [{ name: label, extensions: [ext] }] })
  if (r.canceled || !r.filePath) return { cancelled: true }
  try { return { path: allow(r.filePath), name: path.basename(r.filePath), mtime: await writeSafe(r.filePath, bytes) } } catch (e) { return { error: reason(e) } }
})
const askUnsaved = async () => {
  const r = await dialog.showMessageBox(win, { type: 'question', title: 'EXformula', message: '저장하지 않은 변경 내용이 있습니다.', buttons: ['저장', '저장 안 함', '취소'], defaultId: 0, cancelId: 2, noLink: true })
  return ['save', 'discard', 'cancel'][r.response]
}
ipcMain.handle('askUnsaved', askUnsaved)
ipcMain.on('dirty', (_e, v) => { dirty = !!v })
ipcMain.on('closeNow', () => { closing = true; win?.close() })
ipcMain.handle('version', () => app.getVersion())

function create() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 960, minHeight: 620, show: false, title: 'EXformula', backgroundColor: '#f5f6f5',
    icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' } })
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.on('close', async e => {
    if (closing || !dirty) return
    e.preventDefault()
    const a = await askUnsaved()
    if (a === 'discard') { closing = true; win.close() } else if (a === 'save') win.webContents.send('saveAndClose')
  })
  win.on('closed', () => { win = null })
  win.loadFile(path.join(__dirname, '../dist/index.html'))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (_e, argv) => {
    const p = fileArg(argv)
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
    if (p) { pending = p; win.webContents.send('openPending') }
  })
  app.whenReady().then(() => { Menu.setApplicationMenu(null); create() })
  app.on('window-all-closed', () => app.quit())
}
