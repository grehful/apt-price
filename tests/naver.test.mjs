import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const N = createRequire(import.meta.url)('../web/naver.js');

test('가격 해석', () => {
  assert.equal(N.parsePrice('12억 5,000'), 125000);
  assert.equal(N.parsePrice('9억'), 90000);
  assert.equal(N.parsePrice('8,500'), 8500);
  assert.equal(N.parsePrice(33000), 33000);
  assert.equal(N.parsePrice(1250000000), 125000);
  assert.equal(N.parsePrice('협의'), null);
  assert.equal(N.fmt(125000), '12.5억');
  assert.equal(N.fmt(8500), '8,500만');
});

test('단지 번호 찾기', () => {
  assert.equal(N.findComplexId('https://m.land.naver.com/complex/info/22627?ptpNo=1', ''), '22627');
  assert.equal(N.findComplexId('https://new.land.naver.com/complexes/22627?ms=1', ''), '22627');
  assert.equal(N.findComplexId('https://fin.land.naver.com/complexes/1234', ''), '1234');
  assert.equal(N.findComplexId('https://m.land.naver.com/search/result/x', '<a href="/complex/info/555">'), '555');
  assert.equal(N.findComplexId('https://m.land.naver.com/', 'nothing'), null);
});

test('여러 응답 모양에서 매물 찾기', () => {
  const mland = { result: { moreDataYn: 'N', list: [
    { atclNo: '1', tradTpCd: 'A1', tradTpNm: '매매', hanPrc: '25억', spc1: '109', spc2: '84.8' },
    { atclNo: '2', tradTpCd: 'B1', tradTpNm: '전세', hanPrc: '12억', spc1: '109', spc2: '84.8' },
  ] } };
  const newland = { articleList: [
    { articleNo: '3', tradeTypeName: '매매', dealOrWarrantPrc: '19억', area1: 79, area2: 59 },
    { articleNo: '4', tradeTypeName: '월세', dealOrWarrantPrc: '1억', area1: 79, area2: 59 },
  ] };
  const fin = { isSuccess: true, result: { list: [
    { representativeArticleInfo: { articleNumber: '5', tradeType: 'A1', priceInfo: { dealPrice: 2200000000 }, spaceInfo: { supplySpace: 101, exclusiveSpace: 75.9 } } },
  ] } };
  assert.equal(N.extract(mland).length, 2);
  assert.equal(N.extract(newland).length, 2);
  const f = N.extract(fin);
  assert.equal(f.length, 1);
  assert.deepEqual([f[0].trade, f[0].price, f[0].ex], ['매매', 220000, 75.9]);
});

test('유사평형 묶음과 요약', () => {
  assert.equal(N.bandOf({ ex: 59.9 }), 25);
  assert.equal(N.bandOf({ ex: 74 }), 30);
  assert.equal(N.bandOf({ ex: 84.9 }), 33);
  assert.equal(N.bandOf({ ex: 130 }), null);
  assert.equal(N.bandOf({ ex: 52 }), null);
  assert.equal(N.bandOf({ ex: 55 }), 25);
  assert.equal(N.bandOf({ ex: 90 }), 33);
  assert.equal(N.bandOf({ ex: 95 }), null);
  assert.equal(N.bandOf({ ex: null, sup: 109 }), 33);
  const arts = [
    { trade: '매매', price: 250000, ex: 84.8 }, { trade: '매매', price: 265000, ex: 84.9 },
    { trade: '전세', price: 120000, ex: 84.8 }, { trade: '매매', price: 190000, ex: 59.9 },
  ];
  const s = N.summarize(arts, [33, 25]);
  assert.deepEqual(s.map(r => r.py), [25, 33]);
  assert.equal(s[1].sale.range, '25억~26.5억');
  assert.equal(s[1].areas, '전용 85㎡');
  assert.equal(s[1].jeonse.n, 1);
  assert.equal(s[0].jeonse.range, '-');
});

test('제목 정리', () => {
  assert.equal(N.cleanTitle('잠실엘스 : 네이버페이 부동산'), '잠실엘스');
  assert.equal(N.cleanTitle('헬리오시티 - 네이버 부동산'), '헬리오시티');
});

test('실거래 찾기', () => {
  const newland = { areaNo: 1, exclusiveArea: 84.9, realPriceOnMonthList: [{ tradeBaseYear: 2026, realPriceList: [
    { tradeType: 'A1', tradeYear: '2026', tradeMonth: 11, tradeDate: '03', dealPrice: 250000, floor: 12 },
    { tradeType: 'B1', tradeYear: '2026', tradeMonth: 10, tradeDate: '21', leasePrice: 120000, floor: 3 },
  ] }] };
  const d = N.extractDeals(newland, 'https://new.land.naver.com/api/complexes/1/prices/real?tradeType=A1');
  assert.equal(d.length, 2);
  assert.deepEqual([d[0].trade, d[0].price, d[0].ex, new Date(d[0].t).toISOString().slice(0, 10)], ['매매', 250000, 84.9, '2026-11-03']);
  assert.deepEqual([d[1].trade, d[1].price], ['전세', 120000]);
  const m = N.extractDeals({ list: [{ dealYmd: '20260905', dealAmount: '19억 5,000', spc2: '59.9' }] }, '');
  assert.equal(m[0].price, 195000);
  assert.equal(N.extractDeals({ result: { list: [{ atclNo: '1', tradTpNm: '매매', hanPrc: '9억', cfmYmd: '20261201', spc2: 59 }] } }, '').length, 0);
});

test('호가 기록', () => {
  const s = N.snapshot([{ trade: '매매', price: 100, ex: 84 }, { trade: '매매', price: 300, ex: 84 }, { trade: '전세', price: 50, ex: 84 }], [33, 25]);
  assert.deepEqual(s, [{ py: 33, s: 200, j: 50 }]);
});

test('층 구분', () => {
  const a = N.extract({ list: [
    { atclNo: '1', tradTpNm: '매매', hanPrc: '25억', spc2: '84', flrInfo: '12/25' },
    { atclNo: '2', tradTpNm: '매매', hanPrc: '24억', spc2: '84', flrInfo: '저/25' },
    { atclNo: '3', tradTpNm: '매매', hanPrc: '26억', spc2: '84', flrInfo: '22/25' },
    { articleNo: '4', tradeTypeName: '매매', dealOrWarrantPrc: '25억', area2: 84, floorInfo: { targetFloor: 10, totalFloor: 20 } },
  ] });
  assert.deepEqual(a.map(x => x.lv), ['mid', 'low', 'high', 'mid']);
});

test('보유세 계산 (2026 기준)', () => {
  // 기사 예: 공시가 39.24억 1주택 → 종부세 과표 16.344억, 산출세액 약 1524만원
  const t = N.holdingTax(3924e6, true);
  const tb2 = (3924e6 - 12e8) * 0.6;
  assert.equal(Math.round(tb2), 1634400000);
  // 재산세: 과표 = 39.24억 × 45% = 17.658억 → 57만 + (17.658억-3억)×0.4% = 6,433,200
  // + 도시지역분 2,472,120 + 지방교육세 1,286,640
  assert.equal(t.prop, Math.round((6433200 + 2472120 + 1286640) / 1000) * 1000);
  assert.ok(t.jong > 1.2e7 && t.jong < 1.9e7, String(t.jong));
  // 9억 이하 1주택: 특례세율, 종부세 없음
  const s = N.holdingTax(5e8, true);
  assert.equal(s.jong, 0);
  // 과표 5억×44%=2.2억 → 12만 + 0.7억×0.2% = 26만, 도시 30.8만, 교육 5.2만
  assert.equal(s.prop, 260000 + 308000 + 52000);
});

test('중층 기준 보유세', () => {
  const arts = [
    { trade: '매매', price: 250000, ex: 84, lv: 'mid' }, { trade: '매매', price: 240000, ex: 84, lv: 'low' },
    { trade: '매매', price: 260000, ex: 84, lv: 'mid' }, { trade: '전세', price: 120000, ex: 84, lv: 'mid' },
  ];
  const r = N.midFloorTax(arts, 33, true);
  assert.equal(r.price, 255000);
  assert.equal(r.n, 2);
  assert.equal(r.midOnly, true);
  assert.equal(r.gongsi, Math.round(25.5e8 * 0.69 / 1e6) * 1e6);
  assert.equal(N.midFloorTax(arts, 25, true), null);
});

test('네이버 공시가격·보유세 값 읽기', () => {
  assert.equal(N.money('17억 2,500만원'), 172500);
  assert.equal(N.money('406만원', true), 406);
  assert.equal(N.money('4,060,000원', true), 406);
  assert.equal(N.money(1725000000), 172500);
  assert.equal(N.money(4060000, true), 406);
  const t = N.extractTax({ result: { exclusiveArea: 84.9, publicPrice: 1725000000, tax: { propertyTax: 4060000, comprehensiveRealEstateTax: 1250000, totalHoldingTax: 5310000 } } });
  assert.equal(t.length, 2);
  assert.deepEqual([t[0].gongsi, t[0].ex], [172500, 84.9]);
  assert.deepEqual([t[1].prop, t[1].jong, t[1].total, t[1].ex], [406, 125, 531, 84.9]);
  assert.equal(N.extractTax({ list: [{ articleNo: 1, dealPrice: 5 }] }).length, 0);
});

test('평형 번호', () => {
  const t = N.extractPyeongTypes({ result: [
    { pyeongTypeNumber: 1, pyeongName: '79A', spaceInfo: { supplySpace: 79.3, exclusiveSpace: 59.9 } },
    { pyeongTypeNumber: 2, pyeongName: '84B', exclusiveArea: 84.9, supplyArea: 112 },
    { pyeongTypeNumber: 3, exclusiveArea: 84.7, supplyArea: 109 },
    { pyeongTypeNumber: 4, exclusiveArea: 119.9 },
  ] });
  assert.equal(t.length, 4);
  assert.deepEqual(N.pyeongNumbers(t, [33]), [2, 3]);
  assert.deepEqual(N.pyeongNumbers(t, [25, 33]), [1, 2, 3]);
  assert.deepEqual(N.pyeongNumbers(t, [30]), []);
});

test('유사평형 묶음(pyeongGroups)에서 평형 번호', () => {
  // 여러 가지 있을 법한 모양
  const a = N.extractPyeongGroups([
    { groupName: '84㎡', exclusiveSpace: '84.99', pyeongTypeNumbers: [2, 3, 4] },
    { groupName: '59㎡', exclusiveSpace: 59.9, pyeongTypeNumbers: [1] },
  ]);
  assert.deepEqual(N.pyeongNumbers(a, [33]), [2, 3, 4]);
  const b = N.extractPyeongGroups([
    { name: '109㎡', pyeongs: [{ number: 5, name: '109A', space: { supply: 109.5, exclusive: 84.99 } }, { number: 6, name: '110H', space: { supply: 110.2, exclusive: 84.99 } }] },
    { name: '79㎡', pyeongs: [{ number: 1, space: { supply: 79.2, exclusive: 59.96 } }] },
  ]);
  assert.deepEqual(N.pyeongNumbers(b, [33]), [5, 6]);
  assert.deepEqual(N.pyeongNumbers(b, [25]), [1]);
  const c = N.extractPyeongGroups({ isSuccess: true, result: [{ pyeongNo: 7, exclusiveArea: 76.5 }] });
  assert.deepEqual(N.pyeongNumbers(c, [30]), [7]);
});

test('유사면적 그룹 대표 번호 (실제 네이버 응답 모양)', () => {
  const j = { isSuccess: true, result: [
    { representativePyeongName: '12평', representativePyeongNumber: 1, pyeongTypes: [{ number: 1, name: '42A', supplyArea: 42.28, exclusiveArea: 27.68 }, { number: 3, supplyArea: 42.52, exclusiveArea: 27.68 }] },
    { representativePyeongName: '24평', representativePyeongNumber: 5, pyeongTypes: [{ number: 4, supplyArea: 82.1, exclusiveArea: 59.99 }, { number: 5, supplyArea: 82.32, exclusiveArea: 59.99 }] },
    { representativePyeongName: '33평', representativePyeongNumber: 10, pyeongTypes: [{ number: 10, supplyArea: 109.2, exclusiveArea: 84.99 }, { number: 18, supplyArea: 109.2, exclusiveArea: 84.99 }] },
    { representativePyeongName: '41평', representativePyeongNumber: 21, pyeongTypes: [{ number: 21, supplyArea: 136.4, exclusiveArea: 124.22 }] },
  ] };
  const g = N.extractGroups(j);
  assert.equal(g.length, 4);
  assert.deepEqual(N.repNumbers(g, [33]), [10]);
  assert.deepEqual(N.repNumbers(g, [25, 33]), [5, 10]);
  assert.deepEqual(N.repNumbers(g, [40]), [21]);
  assert.deepEqual(N.repNumbers(g, [30]), []);
  assert.equal(N.bandOf({ ex: 114.9 }), 40);
  assert.equal(N.bandOf({ ex: 99 }), null);
});

test('평형 번호 이어 붙이기와 전세 보존', () => {
  const g = N.extractGroups({ result: [
    { representativePyeongName: '24평', representativePyeongNumber: 5, pyeongTypes: [{ number: 4, exclusiveArea: 59.99 }, { number: 5, exclusiveArea: 59.99 }] },
    { representativePyeongName: '33평', representativePyeongNumber: 10, pyeongTypes: [{ number: 10, exclusiveArea: 84.99 }, { number: 18, exclusiveArea: 84.99 }, { number: 15, exclusiveArea: 84.99 }] },
  ] });
  assert.equal(N.groupTypeNumbers(g, [33]).join('-'), '10-18-15');
  assert.equal(N.groupTypeNumbers(g, [25, 33]).join('-'), '4-5-10-18-15');
  const old = [{ key: 'a', trade: '매매', price: 1 }, { key: 'b', trade: '전세', price: 2 }];
  const m = N.mergeArts(old, [{ key: 'c', trade: '매매', price: 3 }]);
  assert.deepEqual(m.map(x => x.key), ['c', 'b']);
});

test('새 네이버 매물의 층·동', () => {
  const a = N.extract({ result: { list: [{ representativeArticleInfo: { articleNumber: '1', dongName: '246', tradeType: 'A1', priceInfo: { dealPrice: 3300000000 },
    spaceInfo: { supplySpace: 109.2, exclusiveSpace: 84.99 }, articleDetail: { direction: 'ES', floorInfo: '12/33' }, verificationInfo: { exposureStartDate: '2026-12-16' } } }] } });
  assert.equal(a.length, 1);
  assert.deepEqual([a[0].lv, a[0].fl, a[0].dong, a[0].price], ['mid', '12/33', '246', 330000]);
  assert.equal(new Date(a[0].rt).toISOString().slice(0, 10), '2026-12-16');
});

test('한 평형만 받아도 다른 평형은 남는다', () => {
  const old = [
    { key: 'a', trade: '매매', price: 240000, ex: 59.9 },  // 25평 매매
    { key: 'b', trade: '매매', price: 280000, ex: 74.9 },  // 30평 매매
    { key: 'c', trade: '전세', price: 120000, ex: 59.9 },  // 25평 전세
  ];
  const m = N.mergeArts(old, [{ key: 'd', trade: '매매', price: 238000, ex: 59.9 }]);
  assert.deepEqual(m.map(x => x.key).sort(), ['b', 'c', 'd']);
});

test('화면 글자에서 실거래 읽기', () => {
  const d = N.parseDealRows(['2026.11.03 25억 5,000 12층', '26.10.21 매매 24억 7층', '2026.09.01 전세 12억 3층', '2026.09.02 월세 1억/200', '단지 소개 2026.01.01'], { trade: '매매', ex: 84.99 });
  assert.equal(d.length, 3);
  assert.deepEqual([d[0].price, d[0].floor, d[0].trade, d[0].ex], [255000, '12', '매매', 84.99]);
  assert.equal(new Date(d[1].t).toISOString().slice(0, 10), '2026-10-21');
  assert.equal(d[2].trade, '전세');
  assert.equal(N.parseDealRows(['2026.12.01 33억 12층'])[0].price, 330000);
  assert.equal(N.parseDealRows(['2026.12.01 32억 5000 3층'])[0].price, 325000);
});

test('실거래 줄이 평으로 나올 때', () => {
  const [a] = N.parseDealRows(['2026.11.03 34평 33억 5,000 12층'], { trade: '매매', ex: 84.9 });
  assert.equal(a.price, 335000); assert.equal(a.floor, '12'); assert.equal(a.ex, null);
  assert.equal(N.bandOf(a), 33);
  const [b] = N.parseDealRows(['2026.11.03 25평 24억 3층']);
  assert.equal(b.price, 240000); assert.equal(b.pyv, 25);
});

test('평형은 공급평(네이버 OO평) 기준: 29평→30, 32평→33', () => {
  assert.equal(N.bandOf({ ex: 63, sup: 29 * 3.3058 }), 30);
  assert.equal(N.bandOf({ ex: 76.9, sup: 32 * 3.3058 }), 33);
  assert.equal(N.bandOf({ ex: 84.9, sup: 34 * 3.3058 }), 33);
  assert.equal(N.bandOf({ ex: 114.9, sup: 45 * 3.3058 }), 40);
  assert.equal(N.bandOf({ ex: 76.9 }), 30); // 공급면적을 모를 때만 전용으로
  const G = [{ rep: 1, types: [{ no: 1, ex: 63, sup: 95.9 }] }, { rep: 2, types: [{ no: 2, ex: 76.9, sup: 105.8 }] }];
  assert.deepEqual(N.groupTypeNumbers(G, [30]), [1]);
  assert.deepEqual(N.groupTypeNumbers(G, [33]), [2]);
});
