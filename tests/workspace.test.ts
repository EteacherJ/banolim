import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createInitialSeedData } from '../src/data/seedData';
import { __setRoomRepositoryForTest, getRoomRepository } from '../server/roomRepository';
import {
  adminLoginToRoom,
  authenticateTeacherInRoom,
  createWorkspaceRoom,
  deleteWorkspaceRoom,
  getWorkspaceRoom,
  setWorkspaceTemporaryRetention,
  updateWorkspaceRoom,
  WorkspaceStoreError,
} from '../server/workspaceStore';
import { handleWorkspaceRequest } from '../server/httpHandlers';

process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
const PW = 'teacher2026';

function seed() {
  const data = createInitialSeedData();
  data.config.schoolCode = '7654321';
  data.config.schoolVerified = true;
  return data;
}

async function newRoom() {
  const ws = seed();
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

beforeEach(() => {
  __setRoomRepositoryForTest(null); // 새 메모리 저장소
});

test('약한 관리자 비밀번호로는 방을 만들 수 없다', async () => {
  await expectStatus(createWorkspaceRoom({ workspace: seed(), adminPassword: '1234' }), 400);
});

test('DB에는 학생 데이터가 암호문으로만 저장된다', async () => {
  const { roomId, ws } = await newRoom();
  const row = await getRoomRepository().get(roomId);
  assert.ok(row);
  const someName = ws.students[0].name;
  assert.ok(!row.payload_enc.includes(someName));
  assert.ok(!row.payload_enc.includes('adhd'));
  assert.ok(row.admin_pw_hash.startsWith('scrypt.'));
  assert.ok(!row.admin_pw_hash.includes(PW));
});

test('비로그인 방문자는 학생 명단·인증번호를 받지 못한다', async () => {
  const { roomId } = await newRoom();
  const guest = await getWorkspaceRoom(roomId, null);
  assert.equal(guest.role, 'guest');
  assert.equal(guest.workspace.students.length, 0);
  assert.ok(guest.workspace.homerooms.every((h) => h.authCode === ''));
});

test('담임은 자기 반 학생만 전체 정보를 받고, 다른 반은 이름 수준만 받는다', async () => {
  const { roomId, ws } = await newRoom();
  const code2 = ws.homerooms.find((h) => h.id === 'class-2')!.authCode;
  const auth = await authenticateTeacherInRoom(roomId, code2);
  assert.equal(auth.homeroomId, 'class-2');
  const view = await getWorkspaceRoom(roomId, auth.teacherToken);
  assert.equal(view.role, 'teacher');
  const others = view.workspace.students.filter((s) => s.homeroomId !== 'class-2');
  assert.ok(others.length > 0);
  for (const s of others) {
    assert.equal(s.learning, 0);
    assert.equal(s.traits.adhd || s.traits.violence || s.traits.specialClass, false);
    assert.equal(s.note, '');
    assert.equal(s.relations.length, 0);
  }
  const ownOriginal = ws.students.filter((s) => s.homeroomId === 'class-2');
  const ownView = view.workspace.students.filter((s) => s.homeroomId === 'class-2');
  assert.equal(ownView.length, ownOriginal.length);
  // 다른 반 인증번호는 비공개
  assert.ok(view.workspace.homerooms.filter((h) => h.id !== 'class-2').every((h) => h.authCode === ''));
});

test('인증번호 5회 연속 오류 시 잠기고, 누적 30회면 관리자 재발급 전까지 차단된다', async () => {
  const { roomId, ws } = await newRoom();
  const used = new Set(ws.homerooms.map((h) => h.authCode));
  let wrong = 100000;
  const nextWrong = () => {
    while (used.has(String(wrong))) wrong++;
    return String(wrong++);
  };
  for (let i = 0; i < 5; i++) await expectStatus(authenticateTeacherInRoom(roomId, nextWrong()), 401);
  // 잠금 중에는 올바른 번호도 거부
  await expectStatus(authenticateTeacherInRoom(roomId, ws.homerooms[0].authCode), 429);

  const repo = getRoomRepository();
  await repo.patch(roomId, { auth_fail_total: 30, auth_locked_until: null });
  await expectStatus(authenticateTeacherInRoom(roomId, ws.homerooms[0].authCode), 423);

  // 관리자가 인증번호를 재발급하면 차단 해제
  const admin = await adminLoginToRoom(roomId, PW);
  assert.equal(admin.authLock.hardLocked, true);
  const newHomerooms = ws.homerooms.map((h, i) => ({ ...h, authCode: String(200000 + i) }));
  await updateWorkspaceRoom(roomId, admin.adminToken, {
    baseVersion: admin.version,
    config: ws.config,
    homerooms: newHomerooms,
    students: ws.students,
  });
  const ok = await authenticateTeacherInRoom(roomId, '200000');
  assert.equal(ok.homeroomId, ws.homerooms[0].id);
});

test('동시에 여러 번 틀려도 실패 횟수가 모두 기록된다 (병렬 대입 방지)', async () => {
  const { roomId } = await newRoom();
  const attempts = Array.from({ length: 12 }, (_, i) => String(900000 + i));
  const results = await Promise.allSettled(attempts.map((c) => authenticateTeacherInRoom(roomId, c)));
  const rejected = results.filter((r) => r.status === 'rejected').length;
  assert.equal(rejected, 12);
  const row = await getRoomRepository().get(roomId);
  assert.ok(row!.auth_fail_total >= 5);
  assert.ok(row!.auth_locked_until);
});

test('담임은 다른 반을 수정할 수 없고, 자기 반 저장은 반영된다', async () => {
  const { roomId, ws } = await newRoom();
  const auth = await authenticateTeacherInRoom(roomId, ws.homerooms[0].authCode);
  await expectStatus(
    updateWorkspaceRoom(roomId, auth.teacherToken, {
      homeroomId: 'class-2',
      homeroomStudents: [],
    }),
    403
  );

  // 다른 반 학생 ID를 자기 반으로 바꿔치기하려는 시도는 무시됨
  const victim = ws.students.find((s) => s.homeroomId === 'class-3')!;
  const own = ws.students.filter((s) => s.homeroomId === 'class-1');
  const edited = own.map((s, i) => (i === 0 ? { ...s, note: '수정됨' } : s));
  await updateWorkspaceRoom(roomId, auth.teacherToken, {
    homeroomId: 'class-1',
    homeroomStudents: [...edited, { ...victim, homeroomId: 'class-1', name: '탈취' }],
    homeroomStatus: 'submitted',
  });
  const admin = await adminLoginToRoom(roomId, PW);
  const all = admin.workspace.students;
  assert.equal(all.find((s) => s.id === own[0].id)!.note, '수정됨');
  const victimAfter = all.filter((s) => s.id === victim.id);
  assert.equal(victimAfter.length, 1);
  assert.equal(victimAfter[0].homeroomId, 'class-3');
  assert.equal(victimAfter[0].name, victim.name);
  assert.equal(admin.workspace.homerooms.find((h) => h.id === 'class-1')!.status, 'submitted');
});

test('다른 반 학생과의 분리 조건은 상대 학생에게도 대칭으로 추가·삭제된다', async () => {
  const { roomId, ws } = await newRoom();
  const auth = await authenticateTeacherInRoom(roomId, ws.homerooms[0].authCode);
  const own = ws.students.filter((s) => s.homeroomId === 'class-1').map((s) => ({ ...s, relations: [] }));
  const target = ws.students.find((s) => s.homeroomId === 'class-4')!;
  const withRel = own.map((s, i) =>
    i === 0
      ? {
          ...s,
          relations: [
            { id: 'rel-x', type: 'violence_sep' as const, targetName: target.name, targetStudentId: target.id },
          ],
        }
      : s
  );
  await updateWorkspaceRoom(roomId, auth.teacherToken, { homeroomId: 'class-1', homeroomStudents: withRel });
  let admin = await adminLoginToRoom(roomId, PW);
  let t = admin.workspace.students.find((s) => s.id === target.id)!;
  assert.ok(t.relations.some((r) => r.id === 'rel-x-mirror' && r.targetStudentId === own[0].id));

  await updateWorkspaceRoom(roomId, auth.teacherToken, { homeroomId: 'class-1', homeroomStudents: own });
  admin = await adminLoginToRoom(roomId, PW);
  t = admin.workspace.students.find((s) => s.id === target.id)!;
  assert.ok(!t.relations.some((r) => r.id === 'rel-x-mirror'));
});

test('관리자 화면이 오래된 상태로 저장해도 그 사이 담임 입력이 지워지지 않는다', async () => {
  const { roomId, ws, adminToken, version } = await newRoom();
  const auth = await authenticateTeacherInRoom(roomId, ws.homerooms[1].authCode);
  const own = ws.students
    .filter((s) => s.homeroomId === 'class-2')
    .map((s) => ({ ...s, note: '담임 최신 입력' }));
  await updateWorkspaceRoom(roomId, auth.teacherToken, { homeroomId: 'class-2', homeroomStudents: own });

  // 관리자는 version 1 기준의 오래된 데이터로 저장
  const res = await updateWorkspaceRoom(roomId, adminToken, {
    baseVersion: version,
    config: ws.config,
    homerooms: ws.homerooms,
    students: ws.students,
  });
  assert.equal(res.mergedFromOthers, true);
  const kept = res.workspace.students.filter((s) => s.homeroomId === 'class-2');
  assert.ok(kept.every((s) => s.note === '담임 최신 입력'));
});

test('인증번호가 재발급되면 기존 담임 세션은 즉시 무효가 된다', async () => {
  const { roomId, ws, adminToken, version } = await newRoom();
  const auth = await authenticateTeacherInRoom(roomId, ws.homerooms[0].authCode);
  await updateWorkspaceRoom(roomId, adminToken, {
    baseVersion: version,
    config: ws.config,
    homerooms: ws.homerooms.map((h, i) => (i === 0 ? { ...h, authCode: '555555' } : h)),
    students: ws.students,
  });
  await expectStatus(getWorkspaceRoom(roomId, auth.teacherToken), 401);
});

test('관리자 비밀번호 확인 및 다른 방 토큰 거부', async () => {
  const a = await newRoom();
  const b = await newRoom();
  await expectStatus(adminLoginToRoom(a.roomId, 'wrongpass1'), 401);
  const ok = await adminLoginToRoom(a.roomId, PW);
  assert.ok(ok.adminToken);
  await expectStatus(getWorkspaceRoom(b.roomId, ok.adminToken), 401);
  await expectStatus(deleteWorkspaceRoom(b.roomId, ok.adminToken), 403);
});

test('위조·변조된 토큰은 거부된다', async () => {
  const { roomId, adminToken } = await newRoom();
  const parts = adminToken.split('.');
  const forged = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;
  await expectStatus(getWorkspaceRoom(roomId, forged), 401);
});

test('담임은 방을 삭제할 수 없고, 관리자 삭제 후에는 완전히 사라진다', async () => {
  const { roomId, ws, adminToken } = await newRoom();
  const auth = await authenticateTeacherInRoom(roomId, ws.homerooms[0].authCode);
  await expectStatus(deleteWorkspaceRoom(roomId, auth.teacherToken), 403);
  await deleteWorkspaceRoom(roomId, adminToken);
  assert.equal(await getRoomRepository().get(roomId), null);
  await expectStatus(getWorkspaceRoom(roomId, null), 404);
});

test('24시간 임시 보관 후에는 자동으로 접근 불가·삭제된다', async () => {
  const { roomId, adminToken } = await newRoom();
  const { expiresAt } = await setWorkspaceTemporaryRetention(roomId, adminToken, 24);
  assert.ok(Date.parse(expiresAt) > Date.now());
  await getRoomRepository().patch(roomId, { expires_at: new Date(Date.now() - 1000).toISOString() });
  await expectStatus(getWorkspaceRoom(roomId, adminToken), 404);
  assert.equal(await getRoomRepository().get(roomId), null);
});

test('방을 새로 만들면 이전 방 데이터는 서버에서 삭제된다', async () => {
  const first = await newRoom();
  const second = await createWorkspaceRoom({
    workspace: seed(),
    adminPassword: PW,
    replaceRoomId: first.roomId,
    replaceToken: first.adminToken,
  });
  assert.notEqual(second.roomId, first.roomId);
  assert.equal(await getRoomRepository().get(first.roomId), null);
});

test('HTTP: 다른 사이트에서 보낸 변경 요청은 거부된다', async () => {
  const res = await handleWorkspaceRequest({
    method: 'POST',
    query: {},
    headers: { 'sec-fetch-site': 'cross-site' },
    body: {},
    clientIp: 'test-cross',
  });
  assert.equal(res.status, 403);
});

test('HTTP: 잘못된 방 코드 형식은 400', async () => {
  const res = await handleWorkspaceRequest({
    method: 'GET',
    query: { roomId: '../etc/passwd' },
    headers: {},
    body: undefined,
    clientIp: 'test-bad',
  });
  assert.equal(res.status, 400);
});
