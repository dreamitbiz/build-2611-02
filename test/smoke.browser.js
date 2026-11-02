/* 브라우저에 실제로 띄워 화면이 그려지는지 본다 — node test/smoke.browser.js
 * 규칙 테스트가 다 통과해도 app.js 오타 하나면 빈 화면이 된다. playwright 가 없으면 건너뛴다.
 * PDF 는 pdf.js 를 동적으로 불러오는 길(워커 주소·cmaps)이 깨지기 쉬워서, 작은 PDF 를 즉석에서 만들어 올려 본다. */
'use strict';
var http = require('http'), fs = require('fs'), path = require('path');
var chromium;
try { chromium = require('playwright').chromium; }
catch (e) { console.log('playwright 가 없어 화면 연기 테스트를 건너뜁니다.'); process.exit(0); }
var ROOT = path.join(__dirname, '..');
var MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.bcmap': 'application/octet-stream' };
var srv = http.createServer(function (q, s) {
  var p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  fs.readFile(p, function (e, b) { if (e) { s.writeHead(404); return s.end(); } s.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); s.end(b); });
});

// 글자 좌표만 있는 표 한 장짜리 PDF (Helvetica, 영문) — 가짜 데이터
function makePdf() {
  var rows = [['Part No', 'Description', 'Qty', 'Unit Price'], ['AX-100', 'Gear Pump', '12', '15000'], ['AX-200', 'Cylinder', '3', '128000']];
  var xs = [50, 160, 330, 420], y = 700, ops = 'BT /F1 11 Tf\n';
  rows.forEach(function (r, i) { r.forEach(function (s, k) { ops += '1 0 0 1 ' + xs[k] + ' ' + (y - i * 20) + ' Tm (' + s + ') Tj\n'; }); });
  ops += 'ET';
  var objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length ' + ops.length + ' >>\nstream\n' + ops + '\nendstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ];
  var out = '%PDF-1.4\n', off = [];
  objs.forEach(function (o, i) { off.push(out.length); out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; });
  var x = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + off.map(function (n) { return ('000000000' + n).slice(-10) + ' 00000 n \n'; }).join('');
  out += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
  return Buffer.from(out, 'latin1');
}

var passed = 0, failed = 0;
function ok(c, label, d) { if (c) passed++; else { failed++; console.log('  X ' + label + (d ? '  ' + d : '')); } }
srv.listen(0, async function () {
  var base = 'http://127.0.0.1:' + srv.address().port + '/';
  var br = await chromium.launch(); var pg = await br.newPage({ viewport: { width: 1280, height: 900 } });
  var errs = []; pg.on('pageerror', function (e) { errs.push(e.message); });
  try {
    await pg.goto(base);
    ok(await pg.$$eval('#targets tr', function (t) { return t.length; }) === 10, '기본 목표 열 10개');
    await pg.click('#btn-sample');
    await pg.waitForSelector('#tables button', { timeout: 5000 });
    ok(await pg.$$eval('#tables button', function (t) { return t.length; }) === 5, '예제 표 5개(시트 5장)');
    ok(await pg.isVisible('#s-map'), '짝짓기 영역이 열린다');
    ok(await pg.$$eval('#preview tr.hd', function (t) { return t.length; }) === 2, '견적서 머리글 두 줄 표시');
    ok(await pg.$$eval('#preview td.mf', function (t) { return t.length; }) > 0, '병합 채움 칸 표시');
    var vendor = await pg.$eval('#maptable select[data-map="7"]', function (s) { return s.value; });
    ok(vendor === 'm:업체명', '공급업체 ← 문서 정보 업체명 제안', vendor);
    ok(/가람정밀/.test(await pg.textContent('#maptable')), '미리보기에 변환된 값');
    await pg.click('#btn-confirm');
    ok(await pg.isVisible('#s-result'), '확정하면 결과가 열린다');
    ok(/9행/.test(await pg.textContent('#result-issues')), '금액 불일치(9행)가 확인할 것에 뜬다');
    // 두 번째 표에서 사람이 하나 고친다
    await pg.click('#tables button[data-t="2"]');
    await pg.selectOption('#maptable select[data-map="9"]', "c:Lead Time");
    ok(/사람이 고름/.test(await pg.textContent('#maptable')), '사람이 고친 짝 표시');
    await pg.click('#btn-confirm-all');
    var rows = await pg.$$eval('#result-table tbody tr', function (t) { return t.length; });
    ok(rows === 20, '모두 확정 → 5개 표 20줄', rows);
    ok(await pg.$$eval('#result-table .mk.merge', function (t) { return t.length; }) > 0, '결과에 병합 채움 표시');
    ok(await pg.$$eval('#result-table .mk.calc', function (t) { return t.length; }) > 0, '결과에 계산 표시');
    ok(await pg.$$eval('#rules li .x', function (t) { return t.length; }) === 5, '확정한 표마다 규칙 저장');
    var dl = await Promise.all([pg.waitForEvent('download'), pg.click('#btn-xlsx')]);
    ok(/\.xlsx$/.test(dl[0].suggestedFilename()), '엑셀 내려받기', dl[0].suggestedFilename());
    var dl2 = await Promise.all([pg.waitForEvent('download'), pg.click('#btn-csv')]);
    ok(/\.csv$/.test(dl2[0].suggestedFilename()), 'CSV 내려받기');
    // 같은 예제를 다시 올리면 저장한 규칙을 쓴다
    await pg.click('#btn-clear-files');
    await pg.click('#btn-sample');
    ok(/저장한 규칙을 5개 표/.test(await pg.textContent('#file-status')), '다시 올리면 저장 규칙 재사용');
    await pg.click('#tables button[data-t="2"]');
    ok(await pg.$eval('#maptable select[data-map="9"]', function (s) { return s.value; }) === 'c:Lead Time', '사람이 고친 짝이 그대로 돌아온다');
    // AI 키 없이 누르면 안내만
    await pg.click('#btn-ai');
    ok(/키가 없습니다/.test(await pg.textContent('#map-status')), 'AI 키가 없으면 안내만 하고 규칙 기반 유지');
    // PDF
    await pg.click('#btn-clear-files');
    await pg.setInputFiles('#file', { name: 'parts.pdf', mimeType: 'application/pdf', buffer: makePdf() });
    await pg.waitForSelector('#tables button', { timeout: 10000 });
    var price = await pg.$eval('#maptable select[data-map="5"]', function (s) { return s.value; });
    ok(price === 'c:Unit Price', 'PDF 표에서 단가 열을 찾는다', price);
    ok(/Gear Pump/.test(await pg.textContent('#maptable')), 'PDF 글자가 칸으로 들어온다');
    // 좁은 화면 가로 넘침
    await pg.setViewportSize({ width: 360, height: 800 });
    var over = await pg.evaluate(function () { return document.documentElement.scrollWidth - document.documentElement.clientWidth; });
    ok(over <= 0, '360px 에서 가로 넘침 없음', over);
    await pg.goto(base + 'guide.html');
    ok(/짝짓기/.test(await pg.textContent('main')), '사용법 페이지');
  } catch (e) { failed++; console.log('  X 예외: ' + e.message); }
  ok(!errs.length, '페이지 오류 없음', errs.join(' | '));
  await br.close(); srv.close();
  console.log('\n화면 통과 ' + passed + ' · 실패 ' + failed);
  process.exit(failed ? 1 : 0);
});
