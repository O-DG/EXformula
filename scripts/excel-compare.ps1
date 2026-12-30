# 자체 계산 엔진과 xlsx 저장 결과를 실제 Excel로 검증한다. Excel이 설치된 Windows에서 실행한다.
param([string]$Dir = (Join-Path ([IO.Path]::GetTempPath()) 'exformula-compare'))
$ErrorActionPreference = 'Stop'
if (Test-Path $Dir) { Remove-Item (Join-Path $Dir '*.xlsx'), (Join-Path $Dir '*.json') -ErrorAction SilentlyContinue } else { New-Item -ItemType Directory $Dir | Out-Null }
$env:EXCEL_COMPARE_DIR = (Resolve-Path $Dir).Path
Set-Location (Split-Path $PSScriptRoot)
npx vitest run tests/excel.test.ts
if (-not (Test-Path "$env:EXCEL_COMPARE_DIR\ours.xlsx")) { throw '비교용 파일을 만들지 못했습니다.' }
$xl = New-Object -ComObject Excel.Application
try {
  $xl.DisplayAlerts = $false
  $wb = $xl.Workbooks.Open("$env:EXCEL_COMPARE_DIR\ours.xlsx", 0, $false)
  $xl.CalculateFull()
  $wb.SaveAs("$env:EXCEL_COMPARE_DIR\excel.xlsx", 51)
  $wb.Close($false)
} finally { $xl.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($xl) }
npx vitest run tests/excel.test.ts
exit $LASTEXITCODE
