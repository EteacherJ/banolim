import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedData } from '../src/data/seedData';
import { __setRoomRepositoryForTest, getRoomRepository } from '../server/roomRepository';
import {
  codeLoginToRoom,
  createWorkspaceRoom,
  getWorkspaceRoom,
  WorkspaceStoreError,
} from '../server/workspaceStore';
import { normalizeRoomCode, roomCodeFor } from '../server/securityCore';
import { handleWorkspaceRequest } from '../server/httpHandlers';

process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
const PW = 'teacher2026';

async function newRoom() {
  const ws = createInitialSeedData();
  ws.config.schoolCode = '7654321';
  ws.config.schoolVerified = true;
  const created = await createWorkspaceRoom({ workspace: ws, adminPassword: PW });
  return { ws, ...created };
}

async function expectStatus(p: Promise<unknown>, status: number) {
  await assert.rejects(p, (err: unknown) => {
    assert.ok(err instanceof WorkspaceStoreError, String(err));
    assert.equal(err.statusCode, status, err.message);
    return true;
  });
}

beforeEach(() => __setRoomRepositoryForTest(null));

test('방 코드는 방마다 고정된 8자리이고, 헷갈리는 입력도 받아 준다', () => {
  const id = 'SC7654321_abcdefghijklmnopqrstuv';
  const code = roomCodeFor(id);
  assert.match(code, /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.equal(roomCodeFor(id), code);
  assert.notEqual(roomCodeFor('SC7654321_abcdefghijklmnopqrstuw'), code);
  assert.equal(normalizeRoomCode(code.toLowerCase().replace('-', ' ')), code);
  assert.equal(normalizeRoomCode('O0IL-ABCD'), '0011-ABCD');
  assert.equal(normalizeRoomCode('1234'), null);
  assert.equal(normalizeRoomCode(42), null);
});

test('이미 있던 방(DB에 아무것도 추가하지 않은 방)도 방 코드 + 인증번호로 들어갈 수 있고 자료는 그대로다', async () => {
  const { roomId, ws } = await newRoom();
  const before = await getRoomRepository().get(roomId);
  const code = roomCodeFor(roomId);
  const auth2 = ws.homerooms.find((h) => h.id === 'class-2')!.authCode;

  const res = await codeLoginToRoom({ roomCode: code, role: 'teacher', authCode: auth2 });
  assert.equal(res.role, 'teacher');
  assert.equal(res.roomId, roomId);
  assert.equal(res.roomCode, code);
  if (res.role === 'teacher') assert.equal(res.homeroomId, 'class-2');

  const after = await getRoomRepository().get(roomId);
  assert.ok(before && after);
  assert.equal(after.payload_enc, before.payload_enc); // 학생 자료 변경 없음
  assert.equal(after.version, before.version);
  assert.equal(after.admin_pw_hash, before.admin_pw_hash);
});

test('관리자는 방 코드 + 관리자 비밀번호로 들어간다', async () => {
  const { roomId, ws } = await newRoom();
  const res = await codeLoginToRoom({ roomCode: roomCodeFor(roomId), role: 'admin', password: PW });
  assert.equal(res.role, 'admin');
  assert.equal(res.roomId, roomId);
  if (res.role === 'admin') {
    assert.ok(res.adminToken);
    assert.equal(res.workspace.students.length, ws.students.length);
  }
});

test('틀린 방 코드·인증번호·비밀번호로는 들어갈 수 없고 방 id도 알려 주지 않는다', async () => {
  const { roomId } = await newRoom();
  const code = roomCodeFor(roomId);
  const wrongCode = code[0] === 'A' ? `B${code.slice(1)}` : `A${code.slice(1)}`;
  await expectStatus(codeLoginToRoom({ roomCode: wrongCode, role: 'teacher', authCode: '123456' }), 404);
  await expectStatus(codeLoginToRoom({ roomCode: 'zz', role: 'teacher', authCode: '123456' }), 400);
  await expectStatus(codeLoginToRoom({ roomCode: code, role: 'teacher', authCode: '000000' }), 401);
  await expectStatus(codeLoginToRoom({ roomCode: code, role: 'admin', password: 'wrongpass1' }), 401);
});

test('방 코드 로그인도 기존 잠금 규칙(연속 5회 실패 시 잠금)을 그대로 따른다', async () => {
  const { roomId, ws } = await newRoom();
  const code = roomCodeFor(roomId);
  const valid = new Set(ws.homerooms.map((h) => h.authCode));
  let wrong = 100000;
  const nextWrong = () => {
    while (valid.has(String(wrong))) wrong += 1;
    return String(wrong++);
  };
  for (let i = 0; i < 5; i += 1) {
    await expectStatus(codeLoginToRoom({ roomCode: code, role: 'teacher', authCode: nextWrong() }), 401);
  }
  const good = ws.homerooms[0].authCode;
  await expectStatus(codeLoginToRoom({ roomCode: code, role: 'teacher', authCode: good }), 429);
});

test('비로그인 방문자에게는 방 코드를 주지 않고, 로그인한 관리자에게만 준다', async () => {
  const { roomId, adminToken, roomCode } = await newRoom();
  assert.equal(roomCode, roomCodeFor(roomId));
  const guest = await getWorkspaceRoom(roomId, null);
  assert.equal(guest.roomCode, undefined);
  const admin = await getWorkspaceRoom(roomId, adminToken);
  assert.equal(admin.roomCode, roomCode);
});

test('HTTP 처리기: action=code-login 경로가 동작하고 roomId 없이 새 방이 만들어지지 않는다', async () => {
  const { roomId } = await newRoom();
  const countBefore = (await getRoomRepository().listActiveRoomIds()).length;
  const res = await handleWorkspaceRequest({
    method: 'POST',
    query: { action: 'code-login' },
    headers: {},
    body: { roomCode: roomCodeFor(roomId), role: 'admin', password: PW },
    clientIp: '10.0.0.9',
  });
  assert.equal(res.status, 200);
  assert.equal((res.body as { roomId: string }).roomId, roomId);
  assert.equal((await getRoomRepository().listActiveRoomIds()).length, countBefore);
});
