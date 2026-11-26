import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNeisSchoolResponse, buildNeisSchoolUrl } from '../src/utils/neisParse';
import { searchElementarySchools } from '../server/neisSchools';

const OK_BODY = {
  schoolInfo: [
    { head: [{ list_total_count: 2 }, { RESULT: { CODE: 'INFO-000', MESSAGE: '정상 처리되었습니다.' } }] },
    {
      row: [
        { ATPT_OFCDC_SC_CODE: 'J10', ATPT_OFCDC_SC_NM: '경기도교육청', SD_SCHUL_CODE: '7000001', SCHUL_NM: '가나초등학교', SCHUL_KND_SC_NM: '초등학교', ORG_RDNMA: '경기도 어딘가로 1', ORG_RDNDA: '(가나동)' },
        { ATPT_OFCDC_SC_CODE: 'J10', ATPT_OFCDC_SC_NM: '경기도교육청', SD_SCHUL_CODE: '7000002', SCHUL_NM: '가나중학교', SCHUL_KND_SC_NM: '중학교' },
      ],
    },
  ],
};

test('나이스 정상 응답에서 초등학교만 추려낸다', () => {
  const r = parseNeisSchoolResponse(OK_BODY);
  assert.equal(r.resultCode, 'INFO-000');
  assert.equal(r.schools.length, 1);
  assert.equal(r.schools[0].schoolCode, '7000001');
  assert.equal(r.schools[0].roadAddress, '경기도 어딘가로 1 (가나동)');
});

test('결과 없음(INFO-200)과 오류(ERROR)를 구분한다', () => {
  assert.equal(parseNeisSchoolResponse({ RESULT: { CODE: 'INFO-200', MESSAGE: '없음' } }).resultCode, 'INFO-200');
  assert.equal(parseNeisSchoolResponse({ RESULT: { CODE: 'ERROR-290', MESSAGE: '키 오류' } }).resultCode, 'ERROR-290');
  assert.equal(parseNeisSchoolResponse(null).schools.length, 0);
});

test('검색 URL에 학교명이 안전하게 인코딩된다', () => {
  const url = new URL(buildNeisSchoolUrl('새말&KEY=x'));
  assert.equal(url.hostname, 'open.neis.go.kr');
  assert.equal(url.searchParams.get('SCHUL_NM'), '새말&KEY=x');
  assert.equal(url.searchParams.get('KEY'), null);
});

test('서버: 인증키 오류면 키 없이 다시 조회하고, 연결 실패면 unavailable', async () => {
  const original = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (input: string | URL) => {
    const u = String(input);
    seen.push(u);
    const body = u.includes('KEY=') ? { RESULT: { CODE: 'ERROR-290' } } : OK_BODY;
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  const warn = console.warn;
  console.warn = () => undefined;
  process.env.NEIS_API_KEY = 'badkey';
  try {
    const r = await searchElementarySchools('가나');
    assert.equal(r.source, 'neis');
    assert.equal(r.schools.length, 1);
    assert.equal(seen.length, 2);

    globalThis.fetch = (async () => {
      throw new Error('network');
    }) as typeof fetch;
    const r2 = await searchElementarySchools('가나');
    assert.equal(r2.source, 'unavailable');
  } finally {
    globalThis.fetch = original;
    console.warn = warn;
    delete process.env.NEIS_API_KEY;
  }
});
