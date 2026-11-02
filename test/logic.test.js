/* 판정 규칙 고정 — node test/logic.test.js
 * 화면이 아니라 「어느 열이 어디로 가는가」와 「값이 어디서 왔는가」가 틀리면 안 되는 도구다.
 * 예제 파일은 SheetJS 로 실제 xlsx 를 쓰고 다시 읽어서 — 올린 파일과 같은 길로 — 검사한다. */
'use strict';
var T = require('../js/engine.js');
var XLSX = require('../lib/xlsx.full.min.js');
var passed = 0, failed = 0;
function ok(c, label, detail) { if (c) passed++; else { failed++; console.log('  X ' + label + (detail ? '\n      ' + detail : '')); } }
function eq(g, w, label) { ok(JSON.stringify(g) === JSON.stringify(w), label, '기대: ' + JSON.stringify(w) + '  실제: ' + JSON.stringify(g)); }

// 실제 xlsx 로 쓰고 다시 읽는다 — 병합 정보가 파일을 거쳐도 살아 있는지까지 본다
function roundtrip(sheet) {
  var ws = XLSX.utils.aoa_to_sheet(sheet.aoa); ws['!merges'] = sheet.merges;
  var wb = { SheetNames: [sheet.name], Sheets: {} }; wb.Sheets[sheet.name] = ws;
  var back = XLSX.read(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', cellDates: true });
  return T.gridFromSheet(back.Sheets[sheet.name]);
}
var S = T.sample(), tg = T.defaultTargets();
function table(fi, si) { var g = roundtrip(S[fi].sheets[si]); return T.extractTable(g.grid, { merges: g.merges }); }
function out(fi, si, map) { var t = table(fi, si); return T.buildOutput(t, map || T.suggest(t, tg), tg, { file: S[fi].name, sheet: S[fi].sheets[si].name }); }

/* ---- 값 모양 ---- */
eq(T.toNumber('1,250'), 1250, '쉼표 숫자');
eq(T.toNumber('7,800원'), 7800, '원 붙은 숫자');
eq(T.toNumber('(1,200)'), -1200, '회계식 음수');
eq(T.toNumber('협의'), null, '글자는 숫자가 아님');
eq(T.fmtDate(T.toDate('2026.12.05')), '2026-12-05', '점 날짜');
eq(T.fmtDate(T.toDate('26.11.20')), '2026-11-20', '두 자리 연도');
eq(T.fmtDate(T.toDate('2026년 11월 27일')), '2026-11-27', '한글 날짜');
eq(T.fmtDate(T.toDate(46361)), '2026-12-05', '엑셀 일련번호');
eq(T.toDate('2026-02-30'), null, '없는 날짜는 거른다');
eq(T.kindOf('HB-2201-A'), 'code', '영문+숫자 = 코드');
eq(T.kindOf('유압 호스'), 'text', '글자');

/* ---- 이름 유사도 ---- */
eq(T.norm('단가(원)'), '단가', '괄호 안 단위는 이름 비교에서 뺀다');
eq(T.norm("Q'ty"), 'qty', '구두점 제거');
eq(T.nameScore('Part No.', '품번').score, 0.92, '같은 뜻 낱말 표: Part No. = 품번');
ok(T.nameScore('자재명/사양', '품명').score >= 0.7, '이름 일부가 겹치면 0.7 이상');
eq(T.nameScore('No', '비고').score < 0.45, true, '짧은 이름(No)이 note 안에 들었다고 비고로 잡지 않는다');

/* ---- 병합 채우기 ---- */
var f = T.fillMerges([['A', ''], ['', '']], [{ s: { r: 0, c: 0 }, e: { r: 1, c: 1 } }]);
eq(f.grid, [['A', 'A'], ['A', 'A']], '병합 범위 전체에 왼쪽 위 값을 채운다');
eq(Object.keys(f.filled).length, 3, '채운 칸 3개를 기록한다(원래 칸은 제외)');

/* ---- 가람정밀 견적서: 제목·정보 줄·두 줄 머리글·합계 줄 ---- */
var A = table(0, 0);
eq(A.header, { start: 3, count: 2, found: true, manual: false }, '머리글은 4~5행 두 줄(정보 줄을 머리글로 오인하지 않음)');
eq(A.title, '견 적 서', '제목');
eq(A.meta, [{ key: '업체명', value: '가람정밀(주)' }, { key: '견적일', value: '2026-10-28' }], '머리글 위 「항목 : 값」');
eq(A.columns.map(function (c) { return c.name; }), ['No', '품번', '품명', '규격 재질', '규격 치수', '수량', '단가(원)', '금액(원)'], '가로 병합 머리글은 「규격 재질」처럼 합친다');
eq(A.rows.length, 5, '데이터 5줄');
eq(A.skipped.map(function (s) { return s.reason; }), ['합계 줄', '값이 한 칸뿐인 줄(제목·메모로 보임)'], '합계·메모 줄은 버리고 사유를 남긴다');
var mA = T.suggest(A, tg);
eq(mA['공급업체'].src, 'm:업체명', '공급업체는 문서 정보 「업체명」에서');
eq(mA['단가'].src, 'c:단가(원)', '단가(원) → 단가');
eq(mA['비고'].src, '', '맞는 열이 없으면 비운다');
var oA = T.buildOutput(A, mA, tg, { file: S[0].name, sheet: '견적서' });
eq(oA.rows[0].marks['공급업체'], 'meta', '문서 정보에서 온 값은 meta 표시');
eq(oA.issues.map(function (i) { return i.row + ':' + i.target; }), ['9:금액'], '금액 ≠ 수량×단가 인 줄(9행)을 짚는다');

/* ---- 한빛유압: 세로 병합(Vendor) · 영문 머리글 ---- */
var oB = out(1, 0);
eq(oB.rows.map(function (r) { return r.values['공급업체']; }), ['한빛유압', '한빛유압', '한빛유압', '동해실링', '동해실링'], '세로 병합된 공급업체를 모든 줄에 채운다');
eq(oB.rows.map(function (r) { return r.marks['공급업체']; }), ['doc', 'merge', 'merge', 'doc', 'merge'], '채운 값은 merge, 원래 칸은 doc');
eq(oB.rows[0].values['금액'], 7700000, '금액 열이 없으면 수량×단가로 계산');
eq(oB.rows[0].marks['금액'], 'calc', '계산한 값은 calc 표시');
var B2 = table(1, 1);
eq(B2.header.count, 2, '단위 줄 (EA)(원) 은 머리글에 붙인다');
eq(B2.columns[2].name, "Q'ty (EA)", '단위가 이름 뒤에 붙는다');
eq(T.suggest(B2, tg)['수량'].src, "c:Q'ty (EA)", '단위가 붙어도 수량으로 짝짓는다');

/* ---- 새솔산업: 글자로 적힌 숫자·날짜, 빈 필수 값, 읽을 수 없는 값 ---- */
var oC = out(2, 0);
eq(oC.rows[0].values['수량'], 1250, '「1,250」 → 1250');
eq(oC.rows[0].marks['수량'], 'conv', '형식을 바꾼 값은 conv 표시');
eq(oC.rows.map(function (r) { return r.values['납기']; }), ['2026-12-05', '2026-12-05', '2026-11-20', '2026-11-27'], '날짜 표기 세 가지를 한 모양으로');
eq(oC.issues.map(function (i) { return i.row + ':' + i.target; }), ['4:수량', '5:단가'], '빈 필수 수량 · 「협의」 단가를 짚는다');
eq(oC.rows[3].values['단가'], '협의', '읽지 못한 값은 지우지 않고 원래 글자로 둔다');

/* ---- 다섯 시트 모두 핵심 열 짝짓기 ---- */
var all = [[0, 0], [0, 1], [1, 0], [1, 1], [2, 0]].map(function (p) { return T.suggest(table(p[0], p[1]), tg); });
ok(all.every(function (m) { return m['품번'].src && m['품명'].src && m['수량'].src; }), '예제 5개 시트 모두 필수 열(품번·품명·수량)을 찾는다');

/* ---- 머리글을 사람이 정하면 그대로 ---- */
var g0 = roundtrip(S[0].sheets[0]);
var man = T.extractTable(g0.grid, { merges: g0.merges, header: { start: 3, count: 1 } });
eq(man.header.manual, true, '사람이 정한 머리글 표시');
eq([man.rows.length, man.skipped[0].reason], [5, '머리글 반복'], '머리글을 한 줄로 정하면 둘째 머리글 줄은 「머리글 반복」으로 버린다');

/* ---- 목표 양식 엑셀 ---- */
eq(T.targetsFromGrid([['품번 *', '수량', '입고일'], ['코드', '숫자', '날짜']]),
  [{ name: '품번', type: 'code', required: true }, { name: '수량', type: 'number', required: false }, { name: '입고일', type: 'date', required: false }], '양식: 이름·필수(*)·형식 줄');
eq(T.targetsFromGrid([['품명', '단가'], ['볼트', 120]]).map(function (t) { return t.type; }), ['text', 'number'], '형식 줄이 없으면 예시 값 모양으로');

/* ---- 규칙 저장·재사용 ---- */
var B1 = table(1, 0), mB = T.suggest(B1, tg);
mB['비고'] = { src: 'c:Lead Time', by: 'user' };              // 사람이 고친 짝
var rule = T.makeRule('한빛유압 목록', B1, mB, tg);
var hit = T.matchRule([rule], B2);
ok(hit && hit.rule === rule, '같은 업체의 다른 시트(열 이름 같음)에 규칙이 맞는다');
eq(T.applyRule(rule, B2, tg)['비고'].src, 'c:Lead Time', '사람이 고친 짝이 규칙으로 다시 쓰인다');
eq(T.matchRule([rule], table(2, 0)), null, '양식이 다른 파일에는 규칙을 쓰지 않는다');
eq(T.validRules(JSON.stringify({ rules: [rule, { name: 'x' }] })).length, 1, '불러온 JSON 에서 모양이 맞는 규칙만 받는다');

/* ---- PDF 좌표 → 표 ---- */
function it(s, x, y, w) { return { str: s, transform: [10, 0, 0, 10, x, y], width: w }; }
var items = [
  it('부품 단가표', 200, 780, 60),
  it('품번', 50, 740, 20), it('품명', 150, 740, 20), it('수량', 300, 740, 20), it('단가', 400, 740, 20),
  it('AX-100', 50, 720, 34), it('기어', 150, 720, 20), it('펌프', 172, 720, 20), it('12', 305, 720, 10), it('15,000', 392, 720, 30),
  it('AX-200', 50, 701, 34), it('실린더', 150, 701, 30), it('3', 310, 701.5, 5), it('128,000', 390, 701, 35)
];
var pg = T.pdfItemsToGrid(items);
eq(pg[1], ['품번', '품명', '수량', '단가'], 'PDF 머리글 줄');
eq(pg[2], ['AX-100', '기어 펌프', '12', '15,000'], '가까운 글자는 한 칸으로 붙이고, 오른쪽 정렬 숫자도 제 열에');
eq(pg[3][2], '3', 'y 가 조금 어긋나도 같은 줄');
var pt = T.extractTable(pg, {});
eq([pt.title, pt.rows.length, T.suggest(pt, tg)['단가'].src], ['부품 단가표', 2, 'c:단가'], 'PDF 표도 같은 짝짓기로');

/* ---- 내보내기 ---- */
var sh = T.exportSheets([oB], tg);
eq(Object.keys(sh), ['정리결과', '값출처', '확인할것', '짝짓기'], '엑셀 시트 4장');
eq(sh['정리결과'].length, 6, '머리글 + 5줄');
eq(sh['값출처'][2][7], '병합 채움', '값출처 시트에 출처 이름');
eq(T.toCSV([['a', 'b,c'], ['따옴표"', '줄\n바꿈']]), 'a,"b,c"\r\n"따옴표""","줄\n바꿈"', 'CSV 따옴표 처리');
eq(T.csvToGrid('품번,수량\r\n"A,1",3\n'), [['품번', '수량'], ['A,1', '3']], 'CSV 읽기');

/* ---- AI 답 검사 ---- */
var ar = T.parseAiReply('설명\n```json\n{"품번": {"src": "c:Part No.", "why": "번호"}, "규격": {"src": "c:없는열"}}\n```', B1, tg);
eq(ar.map['품번'].src, 'c:Part No.', 'AI 답의 짝을 읽는다');
eq([ar.map['규격'].src, ar.dropped.length], ['', 1], '표에 없는 열을 말하면 버린다');
eq(ar.map['품번'].by, 'ai', 'AI 제안은 ai 로 표시(검토 필요)');
ok(T.aiPrompt(B1, tg).user.indexOf('3850000') >= 0 && T.aiPrompt(B1, tg).user.indexOf('BSK-12') < 0, 'AI 에는 열마다 예시 3개만 보낸다');

console.log('\n규칙 통과 ' + passed + ' · 실패 ' + failed);
process.exit(failed ? 1 : 0);
