import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  analyzeClassAssignmentPlan,
  checkRateLimit,
  PlanAnalyzerError,
} from './server/planAnalyzer';
import { buildGitHubPackage } from './server/githubPackager';
import {
  authenticateTeacherInRoom,
  createWorkspaceRoom,
  extractBearerToken,
  getWorkspaceRoom,
  updateWorkspaceRoom,
  WorkspaceStoreError,
} from './server/workspaceStore';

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
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Allow up to 15mb JSON payload strictly for base64 PDF upload (validated <= 10MB decoded)
  app.use('/api', express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  // Collaborative multi-teacher workspace room endpoints (compatible with Vercel /api/workspace)
  app.post('/api/workspace', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(`ws-create:${clientIp}`)) {
      res.status(429).json({ error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }

    const roomId = typeof req.query.roomId === 'string' ? req.query.roomId : '';
    const action = typeof req.query.action === 'string' ? req.query.action : '';

    try {
      if (roomId && action === 'auth') {
        const result = authenticateTeacherInRoom(
          roomId,
          (req.body as { authCode?: unknown } | undefined)?.authCode
        );
        res.status(200).json(result);
        return;
      }
      const created = createWorkspaceRoom(req.body);
      res.status(201).json(created);
    } catch (err) {
      if (err instanceof WorkspaceStoreError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: '공동작업 방 생성 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/workspace', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(`ws-get:${clientIp}`)) {
      res.status(429).json({ error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }
    const roomId = typeof req.query.roomId === 'string' ? req.query.roomId : '';
    const bearer = extractBearerToken(req.headers.authorization);
    try {
      const result = getWorkspaceRoom(roomId, bearer);
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof WorkspaceStoreError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: '공동작업 방 조회 중 오류가 발생했습니다.' });
    }
  });

  app.put('/api/workspace', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(`ws-put:${clientIp}`)) {
      res.status(429).json({ error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' });
      return;
    }
    const roomId = typeof req.query.roomId === 'string' ? req.query.roomId : '';
    const bearer = extractBearerToken(req.headers.authorization);
    try {
      const result = updateWorkspaceRoom(roomId, bearer, req.body);
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof WorkspaceStoreError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      res.status(500).json({ error: '공동작업 방 저장 중 오류가 발생했습니다.' });
    }
  });

  app.get('/api/github-package/manifest', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(`gh-manifest:${clientIp}`)) {
      res.status(429).json({
        error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
      });
      return;
    }

    try {
      const { manifest } = buildGitHubPackage(__dirname);
      res.status(200).json({ manifest });
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const safeMsg = rawMsg.startsWith('보안 검사 실패:')
        ? rawMsg
        : 'GitHub 패키지 목록을 불러오지 못했습니다.';
      res.status(500).json({ error: safeMsg });
    }
  });

  app.get('/api/github-package/download', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkRateLimit(`gh-download:${clientIp}`)) {
      res.status(429).json({
        error: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
      });
      return;
    }

    try {
      const { zipBuffer, manifest } = buildGitHubPackage(__dirname);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${manifest.archiveFileName}"`
      );
      res.setHeader('Content-Length', String(zipBuffer.length));
      res.status(200).send(zipBuffer);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      const safeMsg = rawMsg.startsWith('보안 검사 실패:')
        ? rawMsg
        : 'GitHub 배포용 ZIP 생성 중 오류가 발생했습니다.';
      res.status(500).json({ error: safeMsg });
    }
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
