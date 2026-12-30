/** 설치 파일에 함께 넣는 라이브러리의 라이선스 고지(THIRD-PARTY-NOTICES.txt)를 만든다. */
import { readFileSync, writeFileSync } from 'node:fs'

const dir = new URL('../node_modules/', import.meta.url)
const out = ['react', 'react-dom', 'scheduler', 'fflate', 'ssf'].map(n => {
  const p = JSON.parse(readFileSync(new URL(n + '/package.json', dir), 'utf8'))
  return `${'='.repeat(72)}\n${n} ${p.version} (${p.license})\n${'='.repeat(72)}\n\n${readFileSync(new URL(n + '/LICENSE', dir), 'utf8').replace(/\r\n/g, '\n').trim()}\n`
})
writeFileSync(new URL('../THIRD-PARTY-NOTICES.txt', import.meta.url), 'EXformula에 포함된 라이브러리의 라이선스입니다.\nElectron과 Chromium의 라이선스는 설치 폴더의 LICENSE.electron.txt, LICENSES.chromium.html에 있습니다.\n\n' + out.join('\n'))
