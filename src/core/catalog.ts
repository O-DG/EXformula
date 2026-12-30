/**
 * 함수 안내 자료. 형식: 이름|분류|인수|설명
 * 인수는 쉼표로 구분하고 [ ]는 생략 가능, 끝의 ...는 앞 인수(또는 / 로 묶은 묶음)를 반복할 수 있다는 뜻이다.
 */
const RAW = `
SUM|수학|숫자1,[숫자2],...|인수의 합계를 구합니다.
SUMIF|수학|조건범위,조건,[합계범위]|조건에 맞는 셀의 합계를 구합니다.
SUMIFS|수학|합계범위,조건범위1,조건1,[조건범위2],[조건2],...|여러 조건에 모두 맞는 셀의 합계를 구합니다.
SUMPRODUCT|수학|배열1,[배열2],...|배열의 대응하는 요소끼리 곱해서 합계를 구합니다.
SUMSQ|수학|숫자1,[숫자2],...|인수 제곱의 합을 구합니다.
PRODUCT|수학|숫자1,[숫자2],...|인수를 모두 곱합니다.
SUBTOTAL|수학|함수번호,범위1,[범위2],...|목록이나 데이터베이스의 부분합을 구합니다.
AGGREGATE|수학|함수번호,옵션,배열,[k],...|오류나 숨긴 행을 무시하고 집계합니다.
ABS|수학|숫자|절댓값을 구합니다.
SIGN|수학|숫자|부호를 1, 0, -1로 나타냅니다.
ROUND|수학|숫자,자릿수|지정한 자릿수로 반올림합니다.
ROUNDUP|수학|숫자,자릿수|0에서 먼 방향으로 올림합니다.
ROUNDDOWN|수학|숫자,자릿수|0에 가까운 방향으로 내림합니다.
MROUND|수학|숫자,배수|지정한 배수로 반올림합니다.
CEILING|수학|숫자,기준값|기준값의 배수로 올림합니다.
FLOOR|수학|숫자,기준값|기준값의 배수로 내림합니다.
CEILING.MATH|수학|숫자,[기준값],[모드]|기준값의 배수로 올림합니다.
FLOOR.MATH|수학|숫자,[기준값],[모드]|기준값의 배수로 내림합니다.
INT|수학|숫자|가장 가까운 아래 정수로 내림합니다.
TRUNC|수학|숫자,[자릿수]|소수점 아래를 버립니다.
MOD|수학|숫자,제수|나눗셈의 나머지를 구합니다.
QUOTIENT|수학|피제수,제수|나눗셈 몫의 정수 부분을 구합니다.
POWER|수학|밑,지수|거듭제곱을 구합니다.
SQRT|수학|숫자|양의 제곱근을 구합니다.
EXP|수학|숫자|e의 거듭제곱을 구합니다.
LN|수학|숫자|자연로그를 구합니다.
LOG|수학|숫자,[밑]|지정한 밑의 로그를 구합니다.
LOG10|수학|숫자|상용로그를 구합니다.
PI|수학||원주율을 돌려줍니다.
SIN|수학|각도|사인 값을 구합니다.
COS|수학|각도|코사인 값을 구합니다.
TAN|수학|각도|탄젠트 값을 구합니다.
ASIN|수학|숫자|아크사인 값을 구합니다.
ACOS|수학|숫자|아크코사인 값을 구합니다.
ATAN|수학|숫자|아크탄젠트 값을 구합니다.
ATAN2|수학|x,y|x, y 좌표의 아크탄젠트 값을 구합니다.
DEGREES|수학|각도|라디안을 도로 바꿉니다.
RADIANS|수학|각도|도를 라디안으로 바꿉니다.
EVEN|수학|숫자|가장 가까운 짝수로 올림합니다.
ODD|수학|숫자|가장 가까운 홀수로 올림합니다.
FACT|수학|숫자|계승을 구합니다.
COMBIN|수학|전체수,선택수|조합의 수를 구합니다.
PERMUT|통계|전체수,선택수|순열의 수를 구합니다.
GCD|수학|숫자1,[숫자2],...|최대공약수를 구합니다.
LCM|수학|숫자1,[숫자2],...|최소공배수를 구합니다.
RAND|수학||0 이상 1 미만의 난수를 돌려줍니다.
RANDBETWEEN|수학|최소,최대|두 수 사이의 임의의 정수를 돌려줍니다.
RANDARRAY|수학|[행수],[열수],[최소],[최대],[정수여부]|난수 배열을 만듭니다.
SEQUENCE|수학|행수,[열수],[시작],[증가]|연속된 숫자 배열을 만듭니다.
AVERAGE|통계|숫자1,[숫자2],...|평균을 구합니다.
AVERAGEA|통계|값1,[값2],...|텍스트와 논리값을 포함해 평균을 구합니다.
AVERAGEIF|통계|조건범위,조건,[평균범위]|조건에 맞는 셀의 평균을 구합니다.
AVERAGEIFS|통계|평균범위,조건범위1,조건1,[조건범위2],[조건2],...|여러 조건에 모두 맞는 셀의 평균을 구합니다.
COUNT|통계|값1,[값2],...|숫자가 들어 있는 셀의 개수를 셉니다.
COUNTA|통계|값1,[값2],...|비어 있지 않은 셀의 개수를 셉니다.
COUNTBLANK|통계|범위|빈 셀의 개수를 셉니다.
COUNTIF|통계|범위,조건|조건에 맞는 셀의 개수를 셉니다.
COUNTIFS|통계|범위1,조건1,[범위2],[조건2],...|여러 조건에 모두 맞는 셀의 개수를 셉니다.
MAX|통계|숫자1,[숫자2],...|최댓값을 구합니다.
MIN|통계|숫자1,[숫자2],...|최솟값을 구합니다.
MAXIFS|통계|최대범위,조건범위1,조건1,[조건범위2],[조건2],...|조건에 맞는 셀의 최댓값을 구합니다.
MINIFS|통계|최소범위,조건범위1,조건1,[조건범위2],[조건2],...|조건에 맞는 셀의 최솟값을 구합니다.
MEDIAN|통계|숫자1,[숫자2],...|중앙값을 구합니다.
MODE|통계|숫자1,[숫자2],...|최빈값을 구합니다.
MODE.SNGL|통계|숫자1,[숫자2],...|최빈값을 구합니다.
LARGE|통계|배열,k|k번째로 큰 값을 구합니다.
SMALL|통계|배열,k|k번째로 작은 값을 구합니다.
RANK|통계|숫자,범위,[순서]|순위를 구합니다.
RANK.EQ|통계|숫자,범위,[순서]|순위를 구합니다.
RANK.AVG|통계|숫자,범위,[순서]|동률이면 평균 순위를 구합니다.
PERCENTILE|통계|배열,k|백분위수를 구합니다.
PERCENTILE.INC|통계|배열,k|백분위수를 구합니다.
QUARTILE|통계|배열,사분위|사분위수를 구합니다.
QUARTILE.INC|통계|배열,사분위|사분위수를 구합니다.
STDEV|통계|숫자1,[숫자2],...|표본 표준 편차를 구합니다.
STDEV.S|통계|숫자1,[숫자2],...|표본 표준 편차를 구합니다.
STDEV.P|통계|숫자1,[숫자2],...|모집단 표준 편차를 구합니다.
STDEVP|통계|숫자1,[숫자2],...|모집단 표준 편차를 구합니다.
VAR|통계|숫자1,[숫자2],...|표본 분산을 구합니다.
VAR.S|통계|숫자1,[숫자2],...|표본 분산을 구합니다.
VAR.P|통계|숫자1,[숫자2],...|모집단 분산을 구합니다.
VARP|통계|숫자1,[숫자2],...|모집단 분산을 구합니다.
GEOMEAN|통계|숫자1,[숫자2],...|기하 평균을 구합니다.
CORREL|통계|배열1,배열2|상관 계수를 구합니다.
IF|논리|조건,참일때값,[거짓일때값]|조건의 참/거짓에 따라 다른 값을 돌려줍니다.
IFS|논리|조건1,값1,[조건2],[값2],...|처음으로 참인 조건의 값을 돌려줍니다.
IFERROR|논리|값,오류일때값|값이 오류이면 지정한 값을 돌려줍니다.
IFNA|논리|값,NA일때값|값이 #N/A이면 지정한 값을 돌려줍니다.
AND|논리|조건1,[조건2],...|모든 조건이 참이면 TRUE입니다.
OR|논리|조건1,[조건2],...|하나라도 참이면 TRUE입니다.
XOR|논리|조건1,[조건2],...|참인 조건이 홀수 개이면 TRUE입니다.
NOT|논리|조건|논리값을 뒤집습니다.
TRUE|논리||TRUE를 돌려줍니다.
FALSE|논리||FALSE를 돌려줍니다.
SWITCH|논리|식,값1,결과1,[기본값 또는 값2],[결과2],...|식과 일치하는 값의 결과를 돌려줍니다.
LET|논리|이름1,값1,계산식,...|중간 계산에 이름을 붙여 재사용합니다.
LAMBDA|논리|매개변수또는계산식,...|사용자 정의 함수를 만듭니다.
MAP|논리|배열1,람다또는배열2,...|배열의 각 값에 LAMBDA를 적용합니다.
REDUCE|논리|초깃값,배열,람다|배열을 하나의 값으로 누적합니다.
SCAN|논리|초깃값,배열,람다|누적 과정의 중간값을 배열로 돌려줍니다.
BYROW|논리|배열,람다|각 행에 LAMBDA를 적용합니다.
BYCOL|논리|배열,람다|각 열에 LAMBDA를 적용합니다.
MAKEARRAY|논리|행수,열수,람다|LAMBDA로 배열을 만듭니다.
VLOOKUP|찾기|찾을값,표범위,열번호,[근사일치]|표의 첫 열에서 값을 찾아 같은 행의 값을 돌려줍니다.
HLOOKUP|찾기|찾을값,표범위,행번호,[근사일치]|표의 첫 행에서 값을 찾아 같은 열의 값을 돌려줍니다.
XLOOKUP|찾기|찾을값,찾을범위,반환범위,[없을때값],[일치모드],[검색모드]|범위에서 값을 찾아 대응하는 값을 돌려줍니다.
LOOKUP|찾기|찾을값,찾을범위,[결과범위]|정렬된 범위에서 근사값을 찾습니다.
MATCH|찾기|찾을값,찾을범위,[일치유형]|값의 상대 위치를 구합니다.
XMATCH|찾기|찾을값,찾을범위,[일치모드],[검색모드]|값의 상대 위치를 구합니다.
INDEX|찾기|범위,행번호,[열번호],[영역번호]|범위에서 지정한 위치의 값을 돌려줍니다.
CHOOSE|찾기|번호,값1,[값2],...|번호에 해당하는 값을 고릅니다.
OFFSET|찾기|기준,행이동,열이동,[높이],[너비]|기준에서 이동한 위치의 참조를 돌려줍니다.
INDIRECT|찾기|참조텍스트,[A1형식]|텍스트로 된 주소를 참조로 바꿉니다.
ADDRESS|찾기|행번호,열번호,[참조유형],[A1형식],[시트이름]|셀 주소를 텍스트로 만듭니다.
ROW|찾기|[참조]|행 번호를 구합니다.
COLUMN|찾기|[참조]|열 번호를 구합니다.
ROWS|찾기|배열|행의 개수를 구합니다.
COLUMNS|찾기|배열|열의 개수를 구합니다.
AREAS|찾기|참조|참조에 있는 영역의 수를 구합니다.
TRANSPOSE|찾기|배열|행과 열을 바꿉니다.
UNIQUE|찾기|배열,[열기준],[한번만]|중복을 없앤 목록을 돌려줍니다.
SORT|찾기|배열,[정렬기준],[순서],[열기준]|배열을 정렬합니다.
SORTBY|찾기|배열,기준배열1,[순서1],...|다른 배열을 기준으로 정렬합니다.
FILTER|찾기|배열,포함조건,[없을때값]|조건에 맞는 행이나 열만 돌려줍니다.
TAKE|찾기|배열,행수,[열수]|배열의 처음이나 끝에서 가져옵니다.
DROP|찾기|배열,행수,[열수]|배열의 처음이나 끝을 뺍니다.
CHOOSECOLS|찾기|배열,열번호1,[열번호2],...|지정한 열만 돌려줍니다.
CHOOSEROWS|찾기|배열,행번호1,[행번호2],...|지정한 행만 돌려줍니다.
VSTACK|찾기|배열1,[배열2],...|배열을 세로로 이어 붙입니다.
HSTACK|찾기|배열1,[배열2],...|배열을 가로로 이어 붙입니다.
TOCOL|찾기|배열,[무시],[열우선]|배열을 한 열로 폅니다.
TOROW|찾기|배열,[무시],[열우선]|배열을 한 행으로 폅니다.
HYPERLINK|찾기|주소,[표시이름]|하이퍼링크를 만듭니다.
ANCHORARRAY|찾기|셀|분산 범위 전체를 참조합니다(A1#).
SINGLE|찾기|값|암시적 교차로 한 값만 가져옵니다(@).
LEFT|텍스트|텍스트,[글자수]|왼쪽에서 글자를 가져옵니다.
RIGHT|텍스트|텍스트,[글자수]|오른쪽에서 글자를 가져옵니다.
MID|텍스트|텍스트,시작위치,글자수|중간에서 글자를 가져옵니다.
LEN|텍스트|텍스트|글자 수를 구합니다.
FIND|텍스트|찾을텍스트,대상텍스트,[시작위치]|대소문자를 구분해 위치를 찾습니다.
SEARCH|텍스트|찾을텍스트,대상텍스트,[시작위치]|대소문자 구분 없이 위치를 찾습니다.
SUBSTITUTE|텍스트|텍스트,찾을텍스트,바꿀텍스트,[몇번째]|텍스트를 찾아 바꿉니다.
REPLACE|텍스트|텍스트,시작위치,글자수,새텍스트|위치를 지정해 바꿉니다.
TRIM|텍스트|텍스트|불필요한 공백을 없앱니다.
CLEAN|텍스트|텍스트|인쇄할 수 없는 문자를 없앱니다.
UPPER|텍스트|텍스트|대문자로 바꿉니다.
LOWER|텍스트|텍스트|소문자로 바꿉니다.
PROPER|텍스트|텍스트|단어의 첫 글자를 대문자로 바꿉니다.
CONCAT|텍스트|텍스트1,[텍스트2],...|텍스트를 이어 붙입니다.
CONCATENATE|텍스트|텍스트1,[텍스트2],...|텍스트를 이어 붙입니다.
TEXTJOIN|텍스트|구분기호,빈셀무시,텍스트1,[텍스트2],...|구분 기호로 텍스트를 이어 붙입니다.
TEXTBEFORE|텍스트|텍스트,구분기호,[몇번째],[일치모드],[끝일치],[없을때값]|구분 기호 앞의 텍스트를 가져옵니다.
TEXTAFTER|텍스트|텍스트,구분기호,[몇번째],[일치모드],[끝일치],[없을때값]|구분 기호 뒤의 텍스트를 가져옵니다.
TEXTSPLIT|텍스트|텍스트,열구분,[행구분],[빈값무시],[일치모드],[채울값]|구분 기호로 텍스트를 나눕니다.
TEXT|텍스트|값,표시형식|표시 형식을 적용해 텍스트로 바꿉니다.
VALUE|텍스트|텍스트|텍스트를 숫자로 바꿉니다.
NUMBERVALUE|텍스트|텍스트,[소수구분],[그룹구분]|지정한 구분 기호로 숫자로 바꿉니다.
REPT|텍스트|텍스트,횟수|텍스트를 반복합니다.
EXACT|텍스트|텍스트1,텍스트2|대소문자까지 같은지 비교합니다.
CHAR|텍스트|숫자|코드에 해당하는 문자를 돌려줍니다.
CODE|텍스트|텍스트|첫 글자의 코드를 돌려줍니다.
UNICHAR|텍스트|숫자|유니코드 문자를 돌려줍니다.
UNICODE|텍스트|텍스트|첫 글자의 유니코드 값을 돌려줍니다.
T|텍스트|값|텍스트이면 그대로 돌려줍니다.
TODAY|날짜||오늘 날짜를 돌려줍니다.
NOW|날짜||현재 날짜와 시간을 돌려줍니다.
DATE|날짜|년,월,일|날짜를 만듭니다.
TIME|날짜|시,분,초|시간을 만듭니다.
YEAR|날짜|날짜|연도를 구합니다.
MONTH|날짜|날짜|월을 구합니다.
DAY|날짜|날짜|일을 구합니다.
HOUR|날짜|시간|시를 구합니다.
MINUTE|날짜|시간|분을 구합니다.
SECOND|날짜|시간|초를 구합니다.
WEEKDAY|날짜|날짜,[유형]|요일을 숫자로 구합니다.
WEEKNUM|날짜|날짜,[유형]|연중 몇 번째 주인지 구합니다.
ISOWEEKNUM|날짜|날짜|ISO 주 번호를 구합니다.
EDATE|날짜|시작일,개월수|몇 개월 전후의 날짜를 구합니다.
EOMONTH|날짜|시작일,개월수|몇 개월 전후의 월말을 구합니다.
DATEDIF|날짜|시작일,종료일,단위|두 날짜 사이의 기간을 구합니다.
DAYS|날짜|종료일,시작일|두 날짜 사이의 일수를 구합니다.
DATEVALUE|날짜|날짜텍스트|텍스트를 날짜로 바꿉니다.
NETWORKDAYS|날짜|시작일,종료일,[휴일]|평일 수를 구합니다.
WORKDAY|날짜|시작일,일수,[휴일]|평일 기준으로 이동한 날짜를 구합니다.
ISBLANK|정보|값|빈 셀이면 TRUE입니다.
ISNUMBER|정보|값|숫자이면 TRUE입니다.
ISTEXT|정보|값|텍스트이면 TRUE입니다.
ISNONTEXT|정보|값|텍스트가 아니면 TRUE입니다.
ISLOGICAL|정보|값|논리값이면 TRUE입니다.
ISERROR|정보|값|오류이면 TRUE입니다.
ISERR|정보|값|#N/A를 뺀 오류이면 TRUE입니다.
ISNA|정보|값|#N/A이면 TRUE입니다.
ISEVEN|정보|숫자|짝수이면 TRUE입니다.
ISODD|정보|숫자|홀수이면 TRUE입니다.
ISREF|정보|값|참조이면 TRUE입니다.
ISFORMULA|정보|참조|수식이 있는 셀이면 TRUE입니다.
FORMULATEXT|찾기|참조|셀의 수식을 텍스트로 돌려줍니다.
NA|정보||#N/A 오류를 돌려줍니다.
N|정보|값|숫자로 바꿉니다.
TYPE|정보|값|값의 종류를 숫자로 돌려줍니다.
ERROR.TYPE|정보|오류값|오류 종류를 숫자로 돌려줍니다.
PMT|재무|이율,기간수,현재가치,[미래가치],[납입시점]|정기 납입액을 구합니다.
IPMT|재무|이율,회차,기간수,현재가치,[미래가치],[납입시점]|특정 회차의 이자를 구합니다.
PPMT|재무|이율,회차,기간수,현재가치,[미래가치],[납입시점]|특정 회차의 원금 상환액을 구합니다.
PV|재무|이율,기간수,납입액,[미래가치],[납입시점]|현재 가치를 구합니다.
FV|재무|이율,기간수,납입액,[현재가치],[납입시점]|미래 가치를 구합니다.
NPER|재무|이율,납입액,현재가치,[미래가치],[납입시점]|납입 기간 수를 구합니다.
RATE|재무|기간수,납입액,현재가치,[미래가치],[납입시점],[추정값]|기간당 이율을 구합니다.
NPV|재무|할인율,값1,[값2],...|순 현재 가치를 구합니다.
IRR|재무|값,[추정값]|내부 수익률을 구합니다.
SLN|재무|취득원가,잔존가치,내용연수|정액법 감가상각액을 구합니다.
`

export interface FnInfo { name: string; category: string; args: string[]; min: number; max: number; desc: string; syntax: string }

export const CATALOG = new Map<string, FnInfo>()
for (const line of RAW.trim().split('\n')) {
  const [name, category, a, desc] = line.split('|')
  const args = a ? a.split(',') : []
  const more = args[args.length - 1] === '...'
  if (more) args.pop()
  CATALOG.set(name, {
    name, category, args, desc,
    min: args.filter(x => !x.startsWith('[')).length,
    max: more ? 255 : args.length,
    syntax: `${name}(${args.join(', ')}${more ? ', …' : ''})`,
  })
}
// 최소 인수 개수가 안내 표기와 다른 함수
CATALOG.get('LAMBDA')!.min = 1
CATALOG.get('MAP')!.min = 2
CATALOG.get('INDEX')!.min = 2
CATALOG.get('TAKE')!.min = CATALOG.get('DROP')!.min = 2

export function argLabel(fn: string, i: number): string {
  const info = CATALOG.get(fn)
  if (!info) return `인수 ${i + 1}`
  const clean = (s: string) => s.replace(/[[\]]/g, '')
  if (i < info.args.length) return clean(info.args[i])
  const last = clean(info.args[info.args.length - 1] ?? '인수')
  return `${last.replace(/\d+$/, '')} (${i + 1}번째)`
}

/** 앱이 계산하지는 못하지만 Excel에 실제로 있는 함수. '알 수 없는 함수'로 잘못 알리지 않기 위한 목록이다. */
export const EXCEL_ONLY = new Set(`ACCRINT ACCRINTM ACOSH ACOT ACOTH AMORDEGRC AMORLINC ARABIC ARRAYTOTEXT ASC ASINH ATANH AVEDEV BAHTTEXT BASE BESSELI BESSELJ BESSELK BESSELY BETADIST BETA.DIST BETAINV BETA.INV BIN2DEC BIN2HEX BIN2OCT BINOMDIST BINOM.DIST BINOM.DIST.RANGE BINOM.INV BITAND BITLSHIFT BITOR BITRSHIFT BITXOR CALL CEILING.PRECISE CELL CHIDIST CHIINV CHITEST CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST COMBINA COMPLEX CONFIDENCE CONFIDENCE.NORM CONFIDENCE.T CONVERT COSH COT COTH COUPDAYBS COUPDAYS COUPDAYSNC COUPNCD COUPNUM COUPPCD COVAR COVARIANCE.P COVARIANCE.S CRITBINOM CSC CSCH CUBEKPIMEMBER CUBEMEMBER CUBEMEMBERPROPERTY CUBERANKEDMEMBER CUBESET CUBESETCOUNT CUBEVALUE CUMIPMT CUMPRINC DAVERAGE DAYS360 DB DBCS DCOUNT DCOUNTA DDB DEC2BIN DEC2HEX DEC2OCT DECIMAL DELTA DEVSQ DGET DISC DMAX DMIN DOLLAR DOLLARDE DOLLARFR DPRODUCT DSTDEV DSTDEVP DSUM DURATION DVAR DVARP EFFECT ENCODEURL ERF ERF.PRECISE ERFC ERFC.PRECISE EUROCONVERT EXPAND EXPONDIST EXPON.DIST FACTDOUBLE FDIST FINV FTEST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FIELDVALUE FILTERXML FINDB FISHER FISHERINV FIXED FLOOR.PRECISE FORECAST FORECAST.ETS FORECAST.ETS.CONFINT FORECAST.ETS.SEASONALITY FORECAST.ETS.STAT FORECAST.LINEAR FREQUENCY FVSCHEDULE GAMMA GAMMADIST GAMMA.DIST GAMMAINV GAMMA.INV GAMMALN GAMMALN.PRECISE GAUSS GESTEP GETPIVOTDATA GROUPBY GROWTH HARMEAN HEX2BIN HEX2DEC HEX2OCT HYPGEOMDIST HYPGEOM.DIST IMABS IMAGE IMAGINARY IMARGUMENT IMCONJUGATE IMCOS IMCOSH IMCOT IMCSC IMCSCH IMDIV IMEXP IMLN IMLOG10 IMLOG2 IMPOWER IMPRODUCT IMREAL IMSEC IMSECH IMSIN IMSINH IMSQRT IMSUB IMSUM IMTAN INFO INTERCEPT INTRATE ISO.CEILING ISOMITTED ISPMT JIS KURT LEFTB LENB LINEST LOGEST LOGINV LOGNORMDIST LOGNORM.DIST LOGNORM.INV MAXA MDETERM MDURATION MIDB MINA MINVERSE MIRR MMULT MODE.MULT MULTINOMIAL MUNIT NEGBINOMDIST NEGBINOM.DIST NETWORKDAYS.INTL NOMINAL NORMDIST NORM.DIST NORMINV NORM.INV NORMSDIST NORM.S.DIST NORMSINV NORM.S.INV OCT2BIN OCT2DEC OCT2HEX ODDFPRICE ODDFYIELD ODDLPRICE ODDLYIELD PDURATION PEARSON PERCENTILE.EXC PERCENTRANK PERCENTRANK.EXC PERCENTRANK.INC PERCENTOF PERMUTATIONA PHI PHONETIC PIVOTBY POISSON POISSON.DIST PRICE PRICEDISC PRICEMAT PROB PY QUARTILE.EXC RECEIVED REGEXEXTRACT REGEXREPLACE REGEXTEST REGISTER.ID REPLACEB RIGHTB ROMAN RRI RSQ RTD SEARCHB SEC SECH SERIESSUM SHEET SHEETS SINH SKEW SKEW.P SLOPE SQL.REQUEST SQRTPI STANDARDIZE STDEVA STDEVPA STEYX STOCKHISTORY SUMX2MY2 SUMX2PY2 SUMXMY2 SYD TANH TBILLEQ TBILLPRICE TBILLYIELD TDIST TINV TTEST T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TIMEVALUE TRANSLATE DETECTLANGUAGE TREND TRIMMEAN TRIMRANGE USDOLLAR VALUETOTEXT VARA VARPA VDB WEBSERVICE WEIBULL WEIBULL.DIST WON WORKDAY.INTL WRAPCOLS WRAPROWS XIRR XNPV YEARFRAC YEN YIELD YIELDDISC YIELDMAT ZTEST Z.TEST COPILOT`.split(' '))

/** 파일에 저장할 때 _xlfn. 접두어가 필요한 함수 */
export const XLFN = new Set(`ACOT ACOTH AGGREGATE ANCHORARRAY ARABIC ARRAYTOTEXT BASE BETA.DIST BETA.INV BINOM.DIST BINOM.DIST.RANGE BINOM.INV BITAND BITLSHIFT BITOR BITRSHIFT BITXOR BYCOL BYROW CEILING.MATH CEILING.PRECISE CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST CHOOSECOLS CHOOSEROWS COMBINA CONCAT CONFIDENCE.NORM CONFIDENCE.T COT COTH COVARIANCE.P COVARIANCE.S CSC CSCH DAYS DECIMAL DROP ENCODEURL ERF.PRECISE ERFC.PRECISE EXPAND EXPON.DIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FIELDVALUE FILTERXML FLOOR.MATH FLOOR.PRECISE FORECAST.ETS FORECAST.ETS.CONFINT FORECAST.ETS.SEASONALITY FORECAST.ETS.STAT FORECAST.LINEAR FORMULATEXT GAMMA GAMMA.DIST GAMMA.INV GAMMALN.PRECISE GAUSS GROUPBY HSTACK HYPGEOM.DIST IFNA IFS IMAGE IMCOSH IMCOT IMCSC IMCSCH IMSEC IMSECH IMSINH IMTAN ISFORMULA ISOMITTED ISOWEEKNUM LAMBDA LET LOGNORM.DIST LOGNORM.INV MAKEARRAY MAP MAXIFS MINIFS MODE.MULT MODE.SNGL MUNIT NEGBINOM.DIST NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NUMBERVALUE PDURATION PERCENTILE.EXC PERCENTILE.INC PERCENTOF PERCENTRANK.EXC PERCENTRANK.INC PERMUTATIONA PHI PIVOTBY POISSON.DIST QUARTILE.EXC QUARTILE.INC RANDARRAY RANK.AVG RANK.EQ REDUCE REGEXEXTRACT REGEXREPLACE REGEXTEST RRI SCAN SEC SECH SEQUENCE SHEET SHEETS SINGLE SKEW.P SORTBY STDEV.P STDEV.S STOCKHISTORY SWITCH T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TAKE TEXTAFTER TEXTBEFORE TEXTJOIN TEXTSPLIT TOCOL TOROW TRANSLATE TRIMRANGE UNICHAR UNICODE UNIQUE VALUETOTEXT VAR.P VAR.S VSTACK WEBSERVICE WEIBULL.DIST WRAPCOLS WRAPROWS XLOOKUP XMATCH XOR Z.TEST`.split(' '))
export const XLWS = new Set(['FILTER', 'SORT', 'PY'])

export const VOLATILE = new Set(['NOW', 'TODAY', 'RAND', 'RANDBETWEEN', 'RANDARRAY', 'OFFSET', 'INDIRECT', 'CELL', 'INFO'])
