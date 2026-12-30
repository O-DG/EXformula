import { CATALOG } from './catalog'

const parseTable = (s: string) => new Map(s.trim().split('\n').map(l => { const i = l.indexOf('|'); return [l.slice(0, i), l.slice(i + 1)] as const }))

/** 인수 이름별 설명. 함수마다 뜻이 다르면 '함수.인수'로 따로 적는다. */
const ARGS = parseTable(`
숫자|계산할 숫자, 숫자가 든 셀 또는 범위입니다.
조건범위|조건을 검사할 셀 범위입니다. 집계할 범위와 크기가 같아야 합니다.
조건|찾을 조건입니다. "서울", ">=100", "김*"처럼 쓰고, 셀과 비교할 때는 ">="&A1처럼 이어 붙입니다.
IF.조건|TRUE 또는 FALSE가 나오는 식입니다. 예: A1>=60
IFS.조건|TRUE 또는 FALSE가 나오는 식입니다. 앞에서부터 차례로 검사합니다. 마지막 조건을 TRUE로 두면 '그 밖의 경우'가 됩니다.
AND.조건|TRUE 또는 FALSE가 나오는 식입니다.
OR.조건|TRUE 또는 FALSE가 나오는 식입니다.
XOR.조건|TRUE 또는 FALSE가 나오는 식입니다.
NOT.조건|뒤집을 논리값이나 비교식입니다.
합계범위|실제로 더할 셀 범위입니다.
SUMIF.합계범위|실제로 더할 셀 범위입니다. 생략하면 조건 범위 자체를 더합니다.
배열|계산할 셀 범위나 배열입니다.
함수번호|1 평균, 2 숫자 개수, 3 값 개수, 4 최대, 5 최소, 6 곱, 9 합계입니다. 집계할 방법을 번호로 고릅니다.
범위|대상 셀 범위입니다.
옵션|무시할 대상입니다. 5 숨긴 행, 6 오류 값, 7 숨긴 행과 오류 값.
k|몇 번째인지 나타내는 숫자입니다. 1이 첫 번째입니다.
PERCENTILE.k|0부터 1 사이의 백분위입니다. 0.9는 상위 10% 지점입니다.
PERCENTILE.INC.k|0부터 1 사이의 백분위입니다. 0.9는 상위 10% 지점입니다.
자릿수|남길 소수 자릿수입니다. 0은 정수, -1은 십의 자리, 2는 소수 둘째 자리까지입니다.
배수|반올림할 단위입니다. 숫자와 부호가 같아야 합니다.
기준값|올리거나 내릴 단위입니다. 100이면 백 단위로 맞춥니다.
모드|음수일 때의 방향입니다. 0이 아니면 반대 방향으로 맞춥니다.
제수|나누는 수입니다. 0이면 #DIV/0!가 됩니다.
피제수|나뉘는 수입니다.
밑|거듭제곱이나 로그의 밑입니다.
지수|몇 번 거듭제곱할지 나타냅니다.
각도|라디안 단위의 각도입니다. 도 단위는 RADIANS로 바꿔 넣습니다.
DEGREES.각도|도로 바꿀 라디안 값입니다.
RADIANS.각도|라디안으로 바꿀 도 단위 값입니다.
x|x 좌표입니다.
y|y 좌표입니다.
전체수|전체 항목의 개수입니다.
선택수|그중에서 고를 개수입니다.
최소|나올 수 있는 가장 작은 수입니다.
최대|나올 수 있는 가장 큰 수입니다.
행수|행의 개수입니다.
열수|열의 개수입니다.
TAKE.행수|가져올 행 수입니다. 음수이면 끝에서부터 가져옵니다.
DROP.행수|뺄 행 수입니다. 음수이면 끝에서부터 뺍니다.
TAKE.열수|가져올 열 수입니다. 음수이면 끝에서부터 가져옵니다.
DROP.열수|뺄 열 수입니다. 음수이면 끝에서부터 뺍니다.
정수여부|TRUE이면 정수, 생략하거나 FALSE이면 소수를 만듭니다.
시작|첫 번째 값입니다. 생략하면 1입니다.
증가|다음 값으로 갈 때 더할 수입니다. 생략하면 1입니다.
값|검사하거나 계산할 값, 셀 또는 범위입니다.
IFS.값|바로 앞의 조건이 참일 때 돌려줄 값입니다.
SWITCH.값|식의 결과와 비교할 값입니다.
CHOOSE.값|번호에 따라 고를 값입니다. 첫 번째 값이 1번입니다.
LET.값|바로 앞의 이름에 담을 값이나 계산식입니다.
IRR.값|시간 순서로 늘어놓은 현금 흐름입니다. 지출은 음수, 수입은 양수이며 둘 다 있어야 합니다.
NPV.값|기간 말마다 생기는 현금 흐름입니다. 지출은 음수, 수입은 양수입니다.
평균범위|실제로 평균을 낼 셀 범위입니다.
AVERAGEIF.평균범위|실제로 평균을 낼 셀 범위입니다. 생략하면 조건 범위 자체의 평균을 냅니다.
최대범위|최댓값을 찾을 셀 범위입니다.
최소범위|최솟값을 찾을 셀 범위입니다.
순서|0이거나 생략하면 큰 값이 1위, 1이면 작은 값이 1위입니다.
SORT.순서|1이면 오름차순, -1이면 내림차순입니다. 생략하면 1입니다.
SORTBY.순서|1이면 오름차순, -1이면 내림차순입니다. 생략하면 1입니다.
사분위|0 최솟값, 1 25%, 2 중앙값, 3 75%, 4 최댓값입니다.
참일때값|조건이 참일 때 돌려줄 값이나 계산식입니다.
거짓일때값|조건이 거짓일 때 돌려줄 값이나 계산식입니다. 생략하면 FALSE가 나옵니다.
오류일때값|오류가 났을 때 대신 보여줄 값입니다. ""이면 빈칸처럼 보입니다.
NA일때값|#N/A일 때 대신 보여줄 값입니다. 다른 오류는 그대로 나옵니다.
식|한 번 계산해서 뒤의 값들과 차례로 비교할 식입니다.
결과|바로 앞의 값과 일치할 때 돌려줄 값입니다.
기본값 또는 값|짝 없이 마지막에 하나만 쓰면 일치하는 값이 없을 때의 기본값이 됩니다.
이름|계산식 안에서 쓸 이름입니다. 셀 주소처럼 보이는 이름은 쓸 수 없습니다.
계산식|앞에서 정한 이름들을 써서 최종 결과를 내는 식입니다. 항상 마지막에 둡니다.
매개변수또는계산식|앞쪽은 매개변수 이름, 마지막은 그 이름을 쓰는 계산식입니다.
람다또는배열|마지막 인수는 각 값에 적용할 LAMBDA입니다. 그 앞에는 함께 처리할 배열을 더 넣을 수 있습니다.
람다|각 단계에 적용할 LAMBDA 함수입니다.
초깃값|누적을 시작할 값입니다. 합계는 0, 곱은 1로 시작합니다.
찾을값|찾으려는 값이나 그 값이 있는 셀입니다.
표범위|찾을 표 전체 범위입니다. 복사해서 쓸 때는 $A$2:$D$20처럼 고정하세요.
VLOOKUP.표범위|찾을 표 전체 범위입니다. 찾을 값은 반드시 이 범위의 첫 열에 있어야 합니다. 복사해서 쓸 때는 $로 고정하세요.
HLOOKUP.표범위|찾을 표 전체 범위입니다. 찾을 값은 반드시 이 범위의 첫 행에 있어야 합니다. 복사해서 쓸 때는 $로 고정하세요.
열번호|범위의 왼쪽부터 센 열 번호입니다. 첫 열이 1입니다.
ADDRESS.열번호|시트 기준 열 번호입니다. A열이 1입니다.
행번호|범위의 위쪽부터 센 행 번호입니다. 첫 행이 1입니다.
ADDRESS.행번호|시트 기준 행 번호입니다.
INDEX.행번호|범위의 위쪽부터 센 행 번호입니다. 0이면 열 전체를 돌려줍니다.
근사일치|FALSE(또는 0)는 정확히 일치, TRUE이거나 생략하면 근사 일치입니다. 보통 FALSE를 씁니다.
찾을범위|값을 찾을 한 줄짜리 범위입니다.
반환범위|돌려줄 값이 있는 범위입니다. 찾을 범위와 길이가 같아야 합니다.
없을때값|찾지 못했을 때 대신 돌려줄 값입니다. 생략하면 오류가 나옵니다.
일치모드|0 정확히, -1 없으면 바로 아래 값, 1 없으면 바로 위 값, 2 와일드카드입니다.
TEXTBEFORE.일치모드|0 대소문자 구분, 1 구분하지 않음입니다.
TEXTAFTER.일치모드|0 대소문자 구분, 1 구분하지 않음입니다.
TEXTSPLIT.일치모드|0 대소문자 구분, 1 구분하지 않음입니다.
검색모드|1 앞에서부터, -1 뒤에서부터 찾습니다.
결과범위|돌려줄 값이 있는 범위입니다. 찾을 범위와 길이가 같아야 합니다.
일치유형|0 정확히 일치, 1이거나 생략하면 오름차순 자료에서 근사 일치, -1 내림차순 자료에서 근사 일치입니다. 보통 0을 씁니다.
영역번호|여러 영역을 괄호로 묶었을 때 몇 번째 영역인지 나타냅니다.
번호|몇 번째 값을 고를지 나타내는 숫자입니다.
기준|이동을 시작할 셀이나 범위입니다.
행이동|아래로 이동할 행 수입니다. 음수이면 위로 갑니다.
열이동|오른쪽으로 이동할 열 수입니다. 음수이면 왼쪽으로 갑니다.
높이|돌려줄 참조의 행 수입니다. 생략하면 기준과 같습니다.
너비|돌려줄 참조의 열 수입니다. 생략하면 기준과 같습니다.
참조텍스트|"A1"이나 "매출!B2"처럼 주소를 나타내는 텍스트입니다.
A1형식|TRUE이거나 생략하면 A1 형식, FALSE이면 R1C1 형식입니다.
참조유형|1 $A$1, 2 A$1, 3 $A1, 4 A1 형식으로 만듭니다.
시트이름|주소 앞에 붙일 시트 이름입니다.
참조|대상 셀이나 범위입니다.
ROW.참조|행 번호를 알고 싶은 셀입니다. 생략하면 수식이 있는 셀입니다.
COLUMN.참조|열 번호를 알고 싶은 셀입니다. 생략하면 수식이 있는 셀입니다.
열기준|TRUE이면 행 대신 열을 기준으로 처리합니다.
한번만|TRUE이면 딱 한 번만 나온 값만 돌려줍니다.
정렬기준|몇 번째 열(또는 행)로 정렬할지 나타냅니다. 생략하면 1입니다.
기준배열|정렬 순서를 정할 배열입니다. 정렬할 배열과 길이가 같아야 합니다.
포함조건|행마다 TRUE 또는 FALSE가 나오는 식입니다. 예: B2:B10>=60
무시|0 모두 유지, 1 빈 셀 제외, 2 오류 제외, 3 둘 다 제외합니다.
열우선|TRUE이면 열 방향으로 먼저 읽습니다.
주소|연결할 웹 주소나 파일 경로입니다.
표시이름|셀에 보일 텍스트입니다. 생략하면 주소가 보입니다.
셀|분산 배열 수식이 있는 첫 셀입니다.
텍스트|처리할 텍스트나 텍스트가 든 셀입니다.
글자수|글자 개수입니다. 한글도 한 글자를 1로 셉니다.
시작위치|몇 번째 글자부터 시작할지 나타냅니다. 첫 글자가 1입니다.
찾을텍스트|찾을 텍스트입니다.
대상텍스트|찾을 내용이 들어 있는 텍스트입니다.
바꿀텍스트|대신 넣을 텍스트입니다. ""이면 지웁니다.
몇번째|몇 번째로 나온 것을 처리할지 나타냅니다. 음수를 쓸 수 있는 함수에서는 끝에서부터 셉니다.
SUBSTITUTE.몇번째|몇 번째로 나온 것만 바꿀지 나타냅니다. 생략하면 모두 바꿉니다.
새텍스트|그 자리에 넣을 텍스트입니다.
구분기호|텍스트를 나누거나 이어 붙일 때 쓰는 기호입니다. 예: ","
빈셀무시|TRUE이면 빈 셀을 건너뜁니다.
끝일치|1이면 텍스트의 끝도 구분 기호로 봅니다.
열구분|열로 나눌 기호입니다.
행구분|행으로 나눌 기호입니다.
빈값무시|TRUE이면 연속된 구분 기호 사이의 빈 값을 건너뜁니다.
채울값|모자란 칸에 채울 값입니다. 생략하면 #N/A입니다.
표시형식|"#,##0", "0.0%", "yyyy-mm-dd"처럼 큰따옴표로 묶은 형식입니다.
소수구분|소수점으로 쓰인 문자입니다.
그룹구분|천 단위 구분으로 쓰인 문자입니다.
횟수|반복할 횟수입니다.
년|네 자리 연도입니다.
월|월입니다. 13이면 다음 해 1월, 0이면 지난해 12월로 넘어갑니다.
일|일입니다. 0이면 지난달 말일이 됩니다.
시|시간입니다.
분|분입니다.
초|초입니다.
날짜|날짜가 든 셀이나 DATE로 만든 날짜입니다.
시간|시간이 든 셀이나 시간 값입니다.
유형|한 주의 시작 요일입니다. 1이거나 생략하면 일요일, 2이면 월요일부터입니다.
시작일|시작 날짜입니다.
개월수|이동할 개월 수입니다. 음수이면 이전 달로 갑니다.
종료일|끝 날짜입니다.
단위|"Y" 만 연수, "M" 만 개월수, "D" 일수, "YM" 연수를 뺀 개월, "MD" 개월을 뺀 일수입니다.
날짜텍스트|"2024-01-31"처럼 날짜를 나타내는 텍스트입니다.
휴일|근무일에서 뺄 공휴일 목록 범위입니다.
일수|이동할 근무일 수입니다. 음수이면 이전으로 갑니다.
오류값|종류를 알고 싶은 오류나 그 셀입니다.
이율|한 기간의 이율입니다. 연이율로 매달 갚는다면 12로 나누세요.
기간수|전체 납입 횟수입니다. 매달 3년이면 36입니다.
현재가치|지금의 금액입니다. 대출이라면 빌린 금액입니다.
미래가치|마지막에 남길 금액입니다. 생략하면 0입니다.
FV.현재가치|지금 넣어 두는 금액입니다. 생략하면 0입니다.
NPER.미래가치|마지막에 남길 금액입니다. 생략하면 0입니다.
납입시점|0이거나 생략하면 기간 말, 1이면 기간 초에 냅니다.
회차|알고 싶은 납입 회차입니다. 첫 회가 1입니다.
납입액|매 기간 내는 금액입니다. 나가는 돈은 음수로 씁니다.
추정값|결과를 찾기 시작할 값입니다. 생략하면 10%입니다.
할인율|한 기간의 할인율입니다.
취득원가|자산을 산 금액입니다.
잔존가치|내용연수가 끝난 뒤 남는 가치입니다.
내용연수|자산을 쓰는 기간입니다.
`)

/** 함수별 예제. 화면에서 실제로 계산해 결과를 보여준다. */
const EXAMPLES = parseTable(`
SUM|=SUM(10,20,30)
SUMIF|=SUMIF(B2:B10,"서울",C2:C10)
SUMIFS|=SUMIFS(D2:D10,B2:B10,"서울",C2:C10,">=100")
SUMPRODUCT|=SUMPRODUCT({2,3},{100,200})
SUMSQ|=SUMSQ(3,4)
PRODUCT|=PRODUCT(2,3,4)
SUBTOTAL|=SUBTOTAL(9,C2:C10)
AGGREGATE|=AGGREGATE(9,6,C2:C10)
ABS|=ABS(-7)
SIGN|=SIGN(-7)
ROUND|=ROUND(1234.567,1)
ROUNDUP|=ROUNDUP(12.31,1)
ROUNDDOWN|=ROUNDDOWN(12.39,1)
MROUND|=MROUND(127,50)
CEILING|=CEILING(1230,100)
FLOOR|=FLOOR(1290,100)
CEILING.MATH|=CEILING.MATH(12.1,5)
FLOOR.MATH|=FLOOR.MATH(12.9,5)
INT|=INT(-3.2)
TRUNC|=TRUNC(-3.7)
MOD|=MOD(10,3)
QUOTIENT|=QUOTIENT(10,3)
POWER|=POWER(2,10)
SQRT|=SQRT(16)
EXP|=EXP(1)
LN|=LN(EXP(2))
LOG|=LOG(8,2)
LOG10|=LOG10(1000)
PI|=PI()
SIN|=SIN(RADIANS(30))
COS|=COS(RADIANS(60))
TAN|=TAN(RADIANS(45))
ASIN|=DEGREES(ASIN(0.5))
ACOS|=DEGREES(ACOS(0.5))
ATAN|=DEGREES(ATAN(1))
ATAN2|=DEGREES(ATAN2(1,1))
DEGREES|=DEGREES(PI())
RADIANS|=RADIANS(180)
EVEN|=EVEN(3)
ODD|=ODD(4)
FACT|=FACT(5)
COMBIN|=COMBIN(45,6)
PERMUT|=PERMUT(5,2)
GCD|=GCD(24,36)
LCM|=LCM(4,6)
RAND|=RAND()
RANDBETWEEN|=RANDBETWEEN(1,6)
RANDARRAY|=RANDARRAY(2,2,1,10,TRUE)
SEQUENCE|=SEQUENCE(3,1,10,5)
AVERAGE|=AVERAGE(80,90,100)
AVERAGEA|=AVERAGEA(10,TRUE,4)
AVERAGEIF|=AVERAGEIF(B2:B10,"서울",C2:C10)
AVERAGEIFS|=AVERAGEIFS(D2:D10,B2:B10,"서울",C2:C10,">=100")
COUNT|=COUNT({1,"가",3})
COUNTA|=COUNTA({1,"가",3})
COUNTBLANK|=COUNTBLANK(A2:A10)
COUNTIF|=COUNTIF(C2:C10,">=80")
COUNTIFS|=COUNTIFS(B2:B10,"서울",C2:C10,">=80")
MAX|=MAX(3,9,5)
MIN|=MIN(3,9,5)
MAXIFS|=MAXIFS(D2:D10,B2:B10,"서울")
MINIFS|=MINIFS(D2:D10,B2:B10,"서울")
MEDIAN|=MEDIAN(1,3,100)
MODE|=MODE(1,2,2,3)
MODE.SNGL|=MODE.SNGL(1,2,2,3)
LARGE|=LARGE({70,95,80},2)
SMALL|=SMALL({70,95,80},2)
RANK|=RANK(C2,$C$2:$C$10)
RANK.EQ|=RANK.EQ(C2,$C$2:$C$10)
RANK.AVG|=RANK.AVG(C2,$C$2:$C$10)
PERCENTILE|=PERCENTILE({10,20,30,40},0.5)
PERCENTILE.INC|=PERCENTILE.INC({10,20,30,40},0.5)
QUARTILE|=QUARTILE({10,20,30,40},1)
QUARTILE.INC|=QUARTILE.INC({10,20,30,40},1)
STDEV|=STDEV(2,4,6)
STDEV.S|=STDEV.S(2,4,6)
STDEV.P|=STDEV.P(2,4,6)
STDEVP|=STDEVP(2,4,6)
VAR|=VAR(2,4,6)
VAR.S|=VAR.S(2,4,6)
VAR.P|=VAR.P(2,4,6)
VARP|=VARP(2,4,6)
GEOMEAN|=GEOMEAN(2,8)
CORREL|=CORREL({1,2,3},{2,4,6})
IF|=IF(75>=60,"합격","불합격")
IFS|=IFS(85>=90,"A",85>=80,"B",TRUE,"C")
IFERROR|=IFERROR(10/0,"계산 불가")
IFNA|=IFNA(MATCH("다",{"가","나"},0),"없음")
AND|=AND(5>3,2>1)
OR|=OR(5<3,2>1)
XOR|=XOR(TRUE,FALSE)
NOT|=NOT(5>3)
TRUE|=TRUE()
FALSE|=FALSE()
SWITCH|=SWITCH(2,1,"하나",2,"둘","기타")
LET|=LET(합,10+20,합*1.1)
LAMBDA|=LAMBDA(x,x*2)(5)
MAP|=MAP({1,2,3},LAMBDA(x,x*10))
REDUCE|=REDUCE(0,{1,2,3},LAMBDA(누계,값,누계+값))
SCAN|=SCAN(0,{1,2,3},LAMBDA(누계,값,누계+값))
BYROW|=BYROW({1,2;3,4},LAMBDA(행,SUM(행)))
BYCOL|=BYCOL({1,2;3,4},LAMBDA(열,SUM(열)))
MAKEARRAY|=MAKEARRAY(2,3,LAMBDA(행,열,행*열))
VLOOKUP|=VLOOKUP("나",{"가",10;"나",20},2,FALSE)
HLOOKUP|=HLOOKUP("나",{"가","나";10,20},2,FALSE)
XLOOKUP|=XLOOKUP("나",{"가","나"},{10,20},"없음")
LOOKUP|=LOOKUP(75,{0,60,80},{"C","B","A"})
MATCH|=MATCH("나",{"가","나","다"},0)
XMATCH|=XMATCH("나",{"가","나","다"})
INDEX|=INDEX({10,20;30,40},2,1)
CHOOSE|=CHOOSE(2,"봄","여름","가을","겨울")
OFFSET|=SUM(OFFSET(A1,1,0,3,1))
INDIRECT|=INDIRECT("A"&2)
ADDRESS|=ADDRESS(2,3)
ROW|=ROW(B5)
COLUMN|=COLUMN(C1)
ROWS|=ROWS(A1:A10)
COLUMNS|=COLUMNS(A1:D1)
AREAS|=AREAS((A1:A3,C1:C3))
TRANSPOSE|=TRANSPOSE({1,2,3})
UNIQUE|=UNIQUE({"가";"나";"가"})
SORT|=SORT({3;1;2})
SORTBY|=SORTBY({"가";"나";"다"},{3;1;2})
FILTER|=FILTER({10;20;30},{10;20;30}>=20)
TAKE|=TAKE({1;2;3;4},2)
DROP|=DROP({1;2;3;4},2)
CHOOSECOLS|=CHOOSECOLS({1,2,3;4,5,6},1,3)
CHOOSEROWS|=CHOOSEROWS({1,2;3,4;5,6},1,3)
VSTACK|=VSTACK({1,2},{3,4})
HSTACK|=HSTACK({1;2},{3;4})
TOCOL|=TOCOL({1,2;3,4})
TOROW|=TOROW({1,2;3,4})
HYPERLINK|=HYPERLINK("https://example.com","바로 가기")
ANCHORARRAY|=SUM(A1#)
SINGLE|=@A1:A10
LEFT|=LEFT("서울특별시",2)
RIGHT|=RIGHT("서울특별시",3)
MID|=MID("2024-05-31",6,2)
LEN|=LEN("엑셀 수식")
FIND|=FIND("-","AB-123")
SEARCH|=SEARCH("b","AB-123")
SUBSTITUTE|=SUBSTITUTE("010-1234-5678","-","")
REPLACE|=REPLACE("홍길동",2,1,"*")
TRIM|=TRIM("  엑셀   수식 ")
CLEAN|=CLEAN("줄"&CHAR(10)&"바꿈")
UPPER|=UPPER("excel")
LOWER|=LOWER("EXCEL")
PROPER|=PROPER("kim minsu")
CONCAT|=CONCAT("서울","-","부산")
CONCATENATE|=CONCATENATE("서울","-","부산")
TEXTJOIN|=TEXTJOIN(", ",TRUE,"사과","","배")
TEXTBEFORE|=TEXTBEFORE("user@example.com","@")
TEXTAFTER|=TEXTAFTER("user@example.com","@")
TEXTSPLIT|=TEXTSPLIT("사과,배,감",",")
TEXT|=TEXT(1234567,"#,##0")
VALUE|=VALUE("1,234")
NUMBERVALUE|=NUMBERVALUE("1.234,5",",",".")
REPT|=REPT("★",3)
EXACT|=EXACT("Excel","excel")
CHAR|=CHAR(65)
CODE|=CODE("A")
UNICHAR|=UNICHAR(44032)
UNICODE|=UNICODE("가")
T|=T("텍스트")
TODAY|=TODAY()
NOW|=NOW()
DATE|=TEXT(DATE(2024,5,31),"yyyy-mm-dd")
TIME|=TEXT(TIME(14,30,0),"hh:mm")
YEAR|=YEAR(DATE(2024,5,31))
MONTH|=MONTH(DATE(2024,5,31))
DAY|=DAY(DATE(2024,5,31))
HOUR|=HOUR(TIME(14,30,0))
MINUTE|=MINUTE(TIME(14,30,0))
SECOND|=SECOND(TIME(14,30,15))
WEEKDAY|=WEEKDAY(DATE(2024,5,31),2)
WEEKNUM|=WEEKNUM(DATE(2024,5,31))
ISOWEEKNUM|=ISOWEEKNUM(DATE(2024,5,31))
EDATE|=TEXT(EDATE(DATE(2024,1,31),1),"yyyy-mm-dd")
EOMONTH|=TEXT(EOMONTH(DATE(2024,1,15),0),"yyyy-mm-dd")
DATEDIF|=DATEDIF(DATE(2020,3,1),DATE(2024,5,31),"Y")
DAYS|=DAYS(DATE(2024,5,31),DATE(2024,5,1))
DATEVALUE|=DATEVALUE("2024-05-31")
NETWORKDAYS|=NETWORKDAYS(DATE(2024,5,1),DATE(2024,5,31))
WORKDAY|=TEXT(WORKDAY(DATE(2024,5,31),5),"yyyy-mm-dd")
ISBLANK|=ISBLANK(A1)
ISNUMBER|=ISNUMBER(10)
ISTEXT|=ISTEXT("가")
ISNONTEXT|=ISNONTEXT(10)
ISLOGICAL|=ISLOGICAL(TRUE)
ISERROR|=ISERROR(1/0)
ISERR|=ISERR(1/0)
ISNA|=ISNA(NA())
ISEVEN|=ISEVEN(4)
ISODD|=ISODD(4)
ISREF|=ISREF(A1)
ISFORMULA|=ISFORMULA(A1)
FORMULATEXT|=FORMULATEXT(A1)
NA|=NA()
N|=N(TRUE)
TYPE|=TYPE("가")
ERROR.TYPE|=ERROR.TYPE(1/0)
PMT|=PMT(5%/12,36,10000000)
IPMT|=IPMT(5%/12,1,36,10000000)
PPMT|=PPMT(5%/12,1,36,10000000)
PV|=PV(5%/12,36,-300000)
FV|=FV(3%/12,24,-500000)
NPER|=NPER(5%/12,-300000,10000000)
RATE|=RATE(36,-300000,10000000)
NPV|=NPV(10%,300,420,680)
IRR|=IRR({-1000,300,420,680})
SLN|=SLN(5000000,500000,5)
`)

const NOTES = parseTable(`
IF|결과가 세 가지 이상이면 IF를 겹치기보다 IFS가 읽기 쉽습니다.
IFS|맞는 조건이 하나도 없으면 #N/A가 됩니다. 마지막에 TRUE와 기본값을 넣어 두세요.
IFERROR|모든 오류를 숨기므로 수식의 실수까지 가려질 수 있습니다. 찾기 결과가 없는 경우만 처리하려면 IFNA를 쓰세요.
VLOOKUP|표에 열을 끼워 넣으면 열 번호가 어긋납니다. XLOOKUP이나 INDEX와 MATCH 조합은 영향을 받지 않습니다.
HLOOKUP|표에 행을 끼워 넣으면 행 번호가 어긋납니다. XLOOKUP을 고려하세요.
XLOOKUP|Excel 2021과 Microsoft 365에서 쓸 수 있습니다. 이전 버전에서는 #NAME?이 됩니다.
INDEX|MATCH로 위치를 찾아 행 번호에 넣는 조합을 많이 씁니다.
MATCH|찾지 못하면 #N/A가 됩니다.
SUM|범위 안의 텍스트와 빈 셀은 무시합니다. 텍스트로 저장된 숫자도 빠지니 주의하세요.
SUMIF|텍스트 조건에는 *(여러 글자)와 ?(한 글자)를 쓸 수 있습니다.
SUMIFS|SUMIF와 달리 합계 범위를 맨 앞에 씁니다.
AVERAGE|빈 셀은 빼고 0은 포함합니다. 숫자가 하나도 없으면 #DIV/0!가 됩니다.
AVERAGEIF|조건에 맞는 셀이 없으면 #DIV/0!가 됩니다.
AVERAGEIFS|조건에 맞는 셀이 없으면 #DIV/0!가 됩니다.
COUNT|텍스트까지 세려면 COUNTA를 쓰세요.
OFFSET|시트를 고칠 때마다 다시 계산되어 느려질 수 있습니다. 가능하면 INDEX를 쓰세요.
INDIRECT|주소가 텍스트라서 행을 추가하거나 시트 이름을 바꿔도 따라가지 않습니다.
TODAY|파일을 열 때마다 바뀝니다. 고정된 날짜가 필요하면 값을 직접 입력하세요.
NOW|파일을 열거나 고칠 때마다 바뀝니다.
RAND|고칠 때마다 값이 바뀝니다.
RANDBETWEEN|고칠 때마다 값이 바뀝니다.
FILTER|Excel 2021과 Microsoft 365에서 쓸 수 있습니다. 맞는 행이 없을 때를 대비해 세 번째 인수를 넣어 두세요.
UNIQUE|Excel 2021과 Microsoft 365에서 쓸 수 있습니다.
SORT|Excel 2021과 Microsoft 365에서 쓸 수 있습니다.
LET|같은 계산을 여러 번 쓸 때 수식이 짧아지고 빨라집니다. Excel 2021부터 쓸 수 있습니다.
LAMBDA|Microsoft 365에서 쓸 수 있습니다.
TEXT|결과가 텍스트이므로 더하기 같은 계산에는 쓰지 마세요.
FIND|찾지 못하면 #VALUE!가 됩니다. 대소문자를 구분하지 않으려면 SEARCH를 쓰세요.
SEARCH|찾지 못하면 #VALUE!가 됩니다.
DATEDIF|시작일이 종료일보다 늦으면 #NUM!이 됩니다.
PMT|나가는 돈이라서 결과가 음수입니다.
NPV|첫 투자금이 지금 나간다면 NPV 안에 넣지 말고 밖에서 더하세요.
ROUND|화면 표시만 줄이려면 ROUND 대신 표시 형식을 바꾸세요. ROUND는 실제 값을 바꿉니다.
SUBTOTAL|필터로 숨긴 행과 다른 SUBTOTAL 셀을 빼고 계산합니다.
`)

export interface ArgHelp { name: string; required: boolean; text: string }
export interface FnHelp { syntax: string; desc: string; category: string; args: ArgHelp[]; repeats: boolean; example: string; note?: string }

export function fnHelp(name: string): FnHelp | null {
  const f = CATALOG.get(name)
  if (!f) return null
  return {
    syntax: f.syntax, desc: f.desc, category: f.category, repeats: f.max === 255, example: EXAMPLES.get(name) ?? '', note: NOTES.get(name),
    args: f.args.map(a => {
      const n = a.replace(/[[\]]/g, ''), key = n.replace(/\d+$/, '')
      return { name: n, required: a[0] !== '[', text: ARGS.get(`${name}.${key}`) ?? ARGS.get(key) ?? '' }
    }),
  }
}

export interface OpHelp { name: string; desc: string; example: string }
export const OPERATORS: Record<string, OpHelp> = {
  '+': { name: '더하기', desc: '두 값을 더합니다.', example: '=10+5' },
  '-': { name: '빼기', desc: '앞의 값에서 뒤의 값을 뺍니다. 날짜끼리 빼면 일수가 나옵니다.', example: '=10-5' },
  '*': { name: '곱하기', desc: '두 값을 곱합니다. 더하기·빼기보다 먼저 계산합니다.', example: '=2+3*4' },
  '/': { name: '나누기', desc: '앞의 값을 뒤의 값으로 나눕니다. 0이나 빈 셀로 나누면 #DIV/0!가 됩니다.', example: '=10/4' },
  '^': { name: '거듭제곱', desc: '앞의 값을 뒤의 값만큼 거듭제곱합니다. 곱하기보다 먼저 계산합니다.', example: '=2^3' },
  '&': { name: '이어 붙이기', desc: '두 값을 텍스트로 이어 붙입니다. 숫자의 표시 형식은 사라지므로 필요하면 TEXT를 쓰세요.', example: '="합계: "&100' },
  '=': { name: '같다', desc: '두 값이 같으면 TRUE입니다. 대소문자는 구분하지 않습니다.', example: '="a"="A"' },
  '<>': { name: '같지 않다', desc: '두 값이 다르면 TRUE입니다.', example: '=1<>2' },
  '>': { name: '크다', desc: '앞의 값이 더 크면 TRUE입니다.', example: '=5>3' },
  '<': { name: '작다', desc: '앞의 값이 더 작으면 TRUE입니다.', example: '=5<3' },
  '>=': { name: '크거나 같다', desc: '앞의 값이 크거나 같으면 TRUE입니다.', example: '=5>=5' },
  '<=': { name: '작거나 같다', desc: '앞의 값이 작거나 같으면 TRUE입니다.', example: '=5<=3' },
  '%': { name: '백분율', desc: '값을 100으로 나눕니다.', example: '=15%' },
  ':': { name: '범위', desc: '두 셀 사이의 모든 셀을 가리킵니다.', example: '=ROWS(A1:A10)' },
  ' ': { name: '교집합', desc: '두 범위가 겹치는 셀만 가리킵니다.', example: '=ROW(A1:C3 B2:D4)' },
  ',': { name: '여러 영역', desc: '떨어진 범위를 하나로 묶습니다.', example: '=AREAS((A1:A3,C1:C3))' },
  '#': { name: '분산 범위', desc: '배열 수식의 결과가 펼쳐진 범위 전체를 가리킵니다.', example: '' },
  '@': { name: '암시적 교차', desc: '여러 값 중 수식과 같은 행이나 열의 값 하나만 씁니다.', example: '' },
}

export const ERROR_HELP: Record<string, string> = {
  '#DIV/0!': '0이나 빈 셀로 나누었거나, 평균을 낼 숫자가 없습니다. 나누는 값을 확인하세요.',
  '#N/A': '찾는 값이 목록에 없습니다. 철자, 앞뒤 공백, 숫자와 텍스트의 차이를 확인하세요.',
  '#NAME?': '함수나 이름의 철자가 틀렸거나, 텍스트를 큰따옴표로 묶지 않았습니다.',
  '#REF!': '참조하던 셀이나 시트가 삭제되었거나, 범위를 벗어난 행·열 번호를 썼습니다.',
  '#VALUE!': '숫자가 필요한 곳에 텍스트가 들어갔거나, 범위의 크기가 서로 맞지 않습니다.',
  '#NUM!': '계산할 수 없는 숫자입니다. 음수의 제곱근, 범위를 벗어난 순서, 너무 큰 결과인지 확인하세요.',
  '#NULL!': '공백으로 이은 두 범위가 겹치지 않습니다. 쉼표나 콜론을 빠뜨렸는지 확인하세요.',
  '#SPILL!': '배열 결과가 펼쳐질 자리에 다른 값이 있습니다. 그 셀을 비우세요.',
  '#CALC!': '배열 결과가 비어 있습니다. FILTER라면 없을 때 값을 넣어 주세요.',
}
