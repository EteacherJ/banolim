import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  analyzeClassAssignmentPlan,
  checkRateLimit,
  PlanAnalyzerError,
} from './server/planAnalyzer.js';
import { NeisSchoolError, searchElementarySchools } from './server/neisSchools.js';
import { getSetupStatus } from './server/setupStatus.js';
import {
  CLEAR_SITE_DATA_HEADER,
  handleWorkspaceRequest,
} from './server/httpHandlers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (iframe-compatible for preview & Vercel)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com; font-src 'self' data: https://cdn.jsdelivr.net https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self' https://open.neis.go.kr; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
      );
    }
    next();
  });

  // Vercel 함수 요청 한도와 동일하게 4.5MB로 제한 (PDF 3MB 이하)
  app.use('/api', express.json({ limit: '4.5mb' }));

  app.get('/api/health', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, setup: await getSetupStatus() });
  });

  // NEIS Elementary School search proxy endpoint (compatible with Vercel /api/schools)
  app.get('/api/schools', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(`schools:${clientIp}`)) {
      res.status(429).json({ error: '검색 요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    try {
      const result = await searchElementarySchools(q);
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof NeisSchoolError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: '초등학교 검색 중 서버 오류가 발생했습니다.' });
    }
  });

  // 담임교사 공동작업 방 API (Vercel /api/workspace 와 동일한 처리기 사용)
  app.all('/api/workspace', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const query: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.query)) {
      if (typeof v === 'string') query[k] = v.slice(0, 200);
    }
    const result = await handleWorkspaceRequest({
      method: req.method,
      query,
      headers: req.headers,
      body: req.body,
      clientIp: req.ip || req.socket.remoteAddress || 'unknown',
    });
    res.status(result.status).json(result.body);
  });

  // 브라우저 로컬 데이터 완전 삭제 (Clear-Site-Data)
  app.post('/api/wipe', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Clear-Site-Data', CLEAR_SITE_DATA_HEADER);
    res.json({ wiped: true });
  });

  app.post('/api/analyze-plan', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(clientIp)) {
      res.status(429).json({
        error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
      });
      return;
    }

    try {
      const result = await analyzeClassAssignmentPlan(req.body ?? {});
      res.status(200).json({ plan: result });
    } catch (err) {
      if (err instanceof PlanAnalyzerError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      const message =
        err instanceof Error ? err.message : '계획 분석 중 서버 오류가 발생했습니다.';
      // Never leak API keys or stack traces in error responses
      const sanitized = message.replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[REDACTED]');
      res.status(500).json({
        error: `반편성 계획 분석에 실패했습니다: ${sanitized}`,
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
