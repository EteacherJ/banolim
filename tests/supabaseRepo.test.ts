import { test } from 'node:test';
import assert from 'node:assert/strict';
import { __setRoomRepositoryForTest, getRoomRepository } from '../server/roomRepository';

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

function withFakeFetch(
  responder: (c: Captured) => { status: number; json: unknown },
  run: (calls: Captured[]) => Promise<void>
) {
  const calls: Captured[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const c: Captured = {
      url: String(input),
      method: init?.method || 'GET',
      headers: (init?.headers as Record<string, string>) || {},
      body: init?.body as string | undefined,
    };
    calls.push(c);
    const r = responder(c);
    return new Response(JSON.stringify(r.json), { status: r.status });
  }) as typeof fetch;
  return run(calls).finally(() => {
    globalThis.fetch = original;
  });
}

test('Supabase 신형 secret 키는 apikey 헤더로만 전송되고, CAS 갱신은 version 조건을 붙인다', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co/';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_testkey';
  __setRoomRepositoryForTest(null);
  const repo = getRoomRepository();
  assert.equal(repo.kind, 'supabase');

  await withFakeFetch(
    (c) => (c.method === 'PATCH' ? { status: 200, json: [] } : { status: 200, json: 'ok' }),
    async (calls) => {
      const ok = await repo.updateIfVersion('SCT_x', 3, { version: 4 });
      assert.equal(ok, false); // 0행 갱신 → 충돌로 판단
      assert.match(calls[0].url, /class_rooms\?room_id=eq\.SCT_x&version=eq\.3$/);
      assert.equal(calls[0].headers.apikey, 'sb_secret_testkey');
      assert.equal(calls[0].headers.Authorization, undefined);

      const gate = await repo.beginAuth('SCT_x', 'teacher');
      assert.equal(gate, 'ok');
      assert.match(calls[1].url, /\/rest\/v1\/rpc\/class_rooms_begin_auth$/);
    }
  );
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  __setRoomRepositoryForTest(null);
});

test('DB 오류 원문은 사용자 응답에 노출되지 않는다', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'eyJhbGciOiJIUzI1NiJ9.e30.sig';
  __setRoomRepositoryForTest(null);
  const repo = getRoomRepository();
  const originalError = console.error;
  console.error = () => undefined;
  await withFakeFetch(
    () => ({ status: 500, json: { message: 'relation "class_rooms" secret detail' } }),
    async (calls) => {
      await assert.rejects(repo.get('SCT_y'), (err: Error) => {
        assert.ok(!err.message.includes('secret detail'));
        return true;
      });
      assert.equal(calls[0].headers.Authorization, 'Bearer eyJhbGciOiJIUzI1NiJ9.e30.sig');
    }
  );
  console.error = originalError;
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  __setRoomRepositoryForTest(null);
});

test('Supabase: 방 코드 찾기는 room_id만 읽고 만료된 방은 제외한다 (학생 자료 미조회)', async () => {
  process.env.SUPABASE_URL = 'https://example.supabase.co/';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_testkey';
  __setRoomRepositoryForTest(null);
  const repo = getRoomRepository();
  await withFakeFetch(
    () => ({ status: 200, json: [{ room_id: 'SC1_a' }, { room_id: 'SC1_b' }] }),
    async (calls) => {
      const ids = await repo.listActiveRoomIds();
      assert.deepEqual(ids, ['SC1_a', 'SC1_b']);
      assert.equal(calls[0].method, 'GET');
      assert.match(calls[0].url, /select=room_id&expires_at=gt\./);
      assert.ok(!calls[0].url.includes('payload_enc'));
    }
  );
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SECRET_KEY;
  __setRoomRepositoryForTest(null);
});
