import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { getSetupStatus } from '../server/setupStatus';

const saved = { ...process.env };
const original = globalThis.fetch;
afterEach(() => {
  process.env = { ...saved };
  globalThis.fetch = original;
});

function prodEnv(extra: Record<string, string>) {
  process.env.VERCEL = '1';
  delete process.env.DATA_ENCRYPTION_KEY;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  Object.assign(process.env, extra);
}

test('환경 변수가 없으면 무엇이 빠졌는지 알려준다 (값은 노출 안 함)', async () => {
  prodEnv({});
  const s = await getSetupStatus();
  assert.equal(s.ready, false);
  assert.ok(s.items.find((i) => i.key === 'encryption')!.hint!.includes('DATA_ENCRYPTION_KEY'));
  assert.ok(s.items.find((i) => i.key === 'supabase_env')!.hint!.includes('SUPABASE_URL'));
});

test('publishable 키를 넣으면 secret 키로 바꾸라고 안내한다', async () => {
  prodEnv({
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    SUPABASE_URL: 'https://abc.supabase.co',
    SUPABASE_SECRET_KEY: 'sb_publishable_xxx',
  });
  const s = await getSetupStatus();
  assert.equal(s.items.find((i) => i.key === 'encryption')!.ok, true);
  assert.match(s.items.find((i) => i.key === 'supabase_env')!.hint!, /secret/);
  assert.ok(!JSON.stringify(s).includes('sb_publishable_xxx'));
});

test('테이블이 없으면 schema.sql 실행을 안내하고, 모두 준비되면 ready', async () => {
  prodEnv({
    DATA_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    SUPABASE_URL: 'https://abc.supabase.co/',
    SUPABASE_SECRET_KEY: 'sb_secret_xxx',
  });
  globalThis.fetch = (async () =>
    new Response('{"code":"PGRST205"}', { status: 404 })) as typeof fetch;
  let s = await getSetupStatus();
  assert.match(s.items.find((i) => i.key === 'supabase_db')!.hint!, /schema\.sql/);

  globalThis.fetch = (async () => new Response('[]', { status: 200 })) as typeof fetch;
  s = await getSetupStatus();
  assert.equal(s.ready, true);
});

test('암호화 키 형식이 틀리면(따옴표 포함 등) 알려준다', async () => {
  prodEnv({ DATA_ENCRYPTION_KEY: '"abc"' }); // 따옴표는 제거 후 검사
  const s = await getSetupStatus();
  assert.match(s.items.find((i) => i.key === 'encryption')!.hint!, /형식/);
});
