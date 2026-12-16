import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const N = createRequire(import.meta.url)('../web/naver.js');

test('가격 해석', () => {
  assert.equal(N.parsePrice('12억 5,000'), 125000);
  assert.equal(N.parsePrice('9억'), 90000);
  assert.equal(N.parsePrice('8,500'), 8500);
  assert.equal(N.parsePrice(33000), 33000);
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

test('평형별 요약', () => {
  const list = N.articleList({ result: { moreDataYn: 'N', list: [
    { tradTpCd: 'A1', tradTpNm: '매매', hanPrc: '25억', spc1: '109', spc2: '84.8' },
    { tradTpCd: 'A1', tradTpNm: '매매', hanPrc: '26억 5,000', spc1: '109', spc2: '84.8' },
    { tradTpCd: 'B1', tradTpNm: '전세', hanPrc: '12억', spc1: '109', spc2: '84.8' },
    { tradTpCd: 'B2', tradTpNm: '월세', hanPrc: '1억', spc1: '79', spc2: '59.9' },
    { tradTpCd: 'A1', tradTpNm: '매매', hanPrc: '19억', spc1: '79', spc2: '59.9' },
  ] } });
  const s = N.summarize(list);
  assert.equal(s.length, 2);
  assert.equal(s[0].label, '24평 · 전용 60㎡');
  assert.equal(s[0].jeonse.range, '-');
  assert.equal(s[1].sale.range, '25억~26.5억');
  assert.equal(s[1].sale.n, 2);
  assert.equal(s[1].jeonse.range, '12억');
});

test('제목 정리', () => {
  assert.equal(N.cleanTitle('잠실엘스 : 네이버페이 부동산'), '잠실엘스');
  assert.equal(N.cleanTitle('헬리오시티 - 네이버 부동산'), '헬리오시티');
});
