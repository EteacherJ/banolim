/**
 * 배포 설정 점검: 환경 변수·Supabase 연결·테이블 준비 상태를 확인합니다.
 * 비밀 값 자체는 절대 응답에 포함하지 않습니다.
 */

export interface SetupItem {
  key: 'encryption' | 'supabase_env' | 'supabase_db';
  label: string;
  ok: boolean;
  hint?: string;
}

export interface SetupStatus {
  ready: boolean;
  mode: 'production' | 'local-dev';
  items: SetupItem[];
}

function checkEncryptionKey(): SetupItem {
  const raw = (process.env.DATA_ENCRYPTION_KEY || '').trim().replace(/^['"]|['"]$/g, '').trim();
  const label = '학생 데이터 암호화 키 (DATA_ENCRYPTION_KEY)';
  if (!raw) {
    return { key: 'encryption', label, ok: false, hint: 'Vercel 환경 변수에 DATA_ENCRYPTION_KEY가 없습니다.' };
  }
  const isHex = /^[0-9a-fA-F]{64}$/.test(raw);
  let isB64 = false;
  try {
    isB64 = Buffer.from(raw, 'base64').length === 32 && /^[A-Za-z0-9+/]{43}=$/.test(raw);
  } catch {
    isB64 = false;
  }
  if (!isHex && !isB64) {
    return {
      key: 'encryption',
      label,
      ok: false,
      hint: '값 형식이 올바르지 않습니다. 44자(끝이 =) 키를 앞뒤 공백·따옴표 없이 붙여넣으세요.',
    };
  }
  return { key: 'encryption', label, ok: true };
}

async function checkSupabase(): Promise<SetupItem[]> {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
  const envLabel = 'Supabase 연결 정보 (SUPABASE_URL, SUPABASE_SECRET_KEY)';
  const dbLabel = 'Supabase 테이블 준비 (schema.sql 실행)';

  if (!url || !key) {
    const missing = [!url && 'SUPABASE_URL', !key && 'SUPABASE_SECRET_KEY'].filter(Boolean).join(', ');
    return [
      { key: 'supabase_env', label: envLabel, ok: false, hint: `Vercel 환경 변수에 ${missing}가 없습니다.` },
      { key: 'supabase_db', label: dbLabel, ok: false, hint: '연결 정보를 먼저 등록해 주세요.' },
    ];
  }
  if (!/^https:\/\/[^/]+$/.test(url)) {
    return [
      {
        key: 'supabase_env',
        label: envLabel,
        ok: false,
        hint: 'SUPABASE_URL은 https://xxxx.supabase.co 형태여야 합니다. (뒤에 /rest/v1 등을 붙이지 마세요)',
      },
      { key: 'supabase_db', label: dbLabel, ok: false, hint: '연결 정보를 먼저 바로잡아 주세요.' },
    ];
  }
  if (/[^\x21-\x7e]/.test(key)) {
    return [
      {
        key: 'supabase_env',
        label: envLabel,
        ok: false,
        hint: 'SUPABASE_SECRET_KEY에 가려진 문자(•)나 공백이 들어 있습니다. 화면의 글자를 드래그해 복사하지 말고, 키 오른쪽의 복사 버튼으로 복사해 다시 붙여넣어 주세요.',
      },
      { key: 'supabase_db', label: dbLabel, ok: false, hint: '키를 먼저 바로잡아 주세요.' },
    ];
  }
  if (key.startsWith('sb_publishable_')) {
    return [
      {
        key: 'supabase_env',
        label: envLabel,
        ok: false,
        hint: 'publishable(공개) 키가 들어가 있습니다. Supabase > Project Settings > API Keys의 secret 키(sb_secret_...)를 넣어 주세요.',
      },
      { key: 'supabase_db', label: dbLabel, ok: false, hint: '키를 먼저 바로잡아 주세요.' },
    ];
  }

  const headers: Record<string, string> = { apikey: key, 'Content-Type': 'application/json' };
  if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(`${url}/rest/v1/class_rooms?select=room_id&limit=1`, {
      headers,
      signal: controller.signal,
      cache: 'no-store',
    });
    if (res.ok) {
      // 잠금 함수까지 있는지 확인 (존재하지 않는 방에 대한 무해한 호출)
      const rpc = await fetch(`${url}/rest/v1/rpc/class_rooms_auth_success`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ p_room_id: '__setup_check__', p_kind: 'teacher' }),
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!rpc.ok) {
        return [
          { key: 'supabase_env', label: envLabel, ok: true },
          {
            key: 'supabase_db',
            label: dbLabel,
            ok: false,
            hint: '테이블은 있지만 잠금 함수가 없습니다. supabase/schema.sql 전체를 SQL Editor에서 다시 실행해 주세요.',
          },
        ];
      }
      return [
        { key: 'supabase_env', label: envLabel, ok: true },
        { key: 'supabase_db', label: dbLabel, ok: true },
      ];
    }
    const text = await res.text().catch(() => '');
    if (res.headers.get('x-sb-error-code') === 'UNAUTHORIZED_INVALID_API_KEY' || /INVALID_API_KEY|Invalid API key/i.test(text)) {
      return [
        {
          key: 'supabase_env',
          label: envLabel,
          ok: false,
          hint: `Supabase가 "잘못된 키"라고 응답했습니다. 키 일부만 복사됐거나 다른 프로젝트의 키일 수 있습니다. Supabase > Project Settings > API Keys의 secret 키 옆 복사 버튼으로 다시 복사해 Vercel의 SUPABASE_SECRET_KEY를 수정한 뒤 Redeploy 해 주세요. (현재 값: ${key.startsWith('sb_secret_') ? 'sb_secret_로 시작' : 'sb_secret_로 시작하지 않음'})`,
        },
        { key: 'supabase_db', label: dbLabel, ok: false, hint: '키를 먼저 바로잡아 주세요.' },
      ];
    }
    if (res.status === 401 || res.status === 403) {
      return [
        {
          key: 'supabase_env',
          label: envLabel,
          ok: false,
          hint: 'Supabase가 키를 거부했습니다. anon/publishable 키가 아니라 secret(service_role) 키인지, 다른 프로젝트의 키가 아닌지 확인해 주세요.',
        },
        { key: 'supabase_db', label: dbLabel, ok: false, hint: '키를 먼저 바로잡아 주세요.' },
      ];
    }
    if (res.status === 404 || /PGRST205|42P01|class_rooms/.test(text)) {
      return [
        { key: 'supabase_env', label: envLabel, ok: true },
        {
          key: 'supabase_db',
          label: dbLabel,
          ok: false,
          hint: 'class_rooms 테이블이 없습니다. Supabase > SQL Editor에서 supabase/schema.sql 전체를 붙여넣고 Run 해 주세요.',
        },
      ];
    }
    return [
      { key: 'supabase_env', label: envLabel, ok: false, hint: `Supabase 응답 오류(${res.status})입니다.` },
      { key: 'supabase_db', label: dbLabel, ok: false },
    ];
  } catch {
    return [
      {
        key: 'supabase_env',
        label: envLabel,
        ok: false,
        hint: 'Supabase 주소에 연결하지 못했습니다. SUPABASE_URL 철자와 프로젝트가 일시정지(Paused) 상태인지 확인해 주세요.',
      },
      { key: 'supabase_db', label: dbLabel, ok: false },
    ];
  } finally {
    clearTimeout(timer);
  }
}

export async function getSetupStatus(): Promise<SetupStatus> {
  const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
  const hasSupabaseEnv = Boolean(process.env.SUPABASE_URL?.trim());
  if (!isProd && !hasSupabaseEnv) {
    // 로컬 개발: 임시 키 + 메모리 저장소로 동작
    return { ready: true, mode: 'local-dev', items: [] };
  }
  const items = [checkEncryptionKey(), ...(await checkSupabase())];
  return { ready: items.every((i) => i.ok), mode: 'production', items };
}
