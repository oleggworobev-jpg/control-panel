import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { loadConfig, PANEL_PORT, WEB_DIST, PUBLIC_PORTS } from './store.js';
import { ProjectManager } from './processManager.js';
import { detectProject, pickFolder } from './detect.js';
import { createAuth, AuthError } from './auth.js';
import { getTunnelStatus, setFunnel, collectNetworkUrls } from './tunnel.js';

const config = loadConfig();
const manager = new ProjectManager(config);
const auth = createAuth(config);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

const COOKIE_SESSION = 'panel_session';
const COOKIE_TOKEN = 'panel_token';

function isLoopbackAddr(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

// «Локальный» = прямой заход с этого же компьютера на localhost.
// Запросы через Tailscale Funnel/прокси приходят с loopback-адреса, но с заголовками
// X-Forwarded-* и чужим Host — их локальными не считаем.
function isLocal(req) {
  if (!isLoopbackAddr(req.socket.remoteAddress || '')) return false;
  const h = req.headers;
  if (h['x-forwarded-for'] || h['x-forwarded-proto'] || h['forwarded'] || h['tailscale-funnel-request'] || h['x-real-ip']) return false;
  const host = String(h.host || '').toLowerCase().replace(/:\d+$/, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

function isSecure(req) {
  if (req.socket.encrypted) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
  return host.endsWith('.ts.net');
}

function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.socket.remoteAddress || 'unknown';
}

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
  }
  return out;
}

function tokenFromReq(req) {
  const cookies = parseCookies(req.headers.cookie);
  return req.query.token || req.headers['x-panel-token'] || cookies[COOKIE_TOKEN] || '';
}

function tokenValid(candidate) {
  const a = Buffer.from(String(candidate || ''));
  const b = Buffer.from(String(config.token || ''));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

function getAuth(req) {
  if (isLocal(req)) return { authed: true, local: true, method: 'local', email: null, sessionId: null };
  const cookies = parseCookies(req.headers.cookie);
  const sess = auth.getSession(cookies[COOKIE_SESSION]);
  if (sess) return { authed: true, local: false, method: 'session', email: sess.email, sessionId: sess.id };
  if (tokenValid(tokenFromReq(req))) return { authed: true, local: false, method: 'token', email: null, sessionId: null };
  return { authed: false, local: false, method: null, email: null, sessionId: null };
}

function setCookie(res, req, name, value, maxAgeSec) {
  const secure = isSecure(req) ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`);
}

function clearCookie(res, req, name) {
  const secure = isSecure(req) ? '; Secure' : '';
  res.append('Set-Cookie', `${name}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
}

function requireAuth(req, res, next) {
  const ctx = getAuth(req);
  if (ctx.authed) {
    req.auth = ctx;
    return next();
  }
  res.status(401).json({ error: 'Требуется авторизация' });
}

// Защита от CSRF: изменяющие запросы с чужим Origin отклоняем
app.use((req, res, next) => {
  if (!['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const o = new URL(origin);
    const host = String(req.headers.host || '').toLowerCase();
    if (o.host.toLowerCase() !== host) {
      return res.status(403).json({ error: 'Запрос отклонён: недопустимый источник (Origin)' });
    }
  } catch {
    return res.status(403).json({ error: 'Запрос отклонён: некорректный Origin' });
  }
  next();
});

// ---------- auth ----------

app.get('/api/me', (req, res) => {
  const ctx = getAuth(req);
  const loginEmail = auth.allowedEmails()[0] || '';
  res.json({
    authed: ctx.authed,
    local: ctx.local,
    method: ctx.method,
    email: ctx.email,
    loginEmail,
    emailHint: loginEmail ? auth.maskEmail(loginEmail) : '',
    smtpReady: auth.smtpReady(),
  });
});

app.post('/api/login', (req, res) => {
  const { token } = req.body || {};
  if (!tokenValid(token)) return res.status(401).json({ error: 'Неверный токен' });
  setCookie(res, req, COOKIE_TOKEN, config.token, 60 * 60 * 24 * 365);
  res.json({ ok: true });
});

app.post('/api/auth/request-code', async (req, res) => {
  try {
    const result = await auth.requestCode(req.body?.email, clientIp(req));
    res.json(result);
  } catch (e) {
    if (e instanceof AuthError) {
      if (e.retryAfter) res.setHeader('Retry-After', String(e.retryAfter));
      return res.status(e.status).json({ error: e.message, retryAfter: e.retryAfter || undefined });
    }
    console.error(e);
    res.status(500).json({ error: 'Не удалось отправить код' });
  }
});

app.post('/api/auth/verify-code', (req, res) => {
  try {
    const result = auth.verifyCode(req.body?.email, req.body?.code, clientIp(req), req.headers['user-agent']);
    setCookie(res, req, COOKIE_SESSION, result.sessionId, result.maxAgeSec);
    res.json({ ok: true, email: result.email });
  } catch (e) {
    if (e instanceof AuthError) return res.status(e.status).json({ error: e.message });
    console.error(e);
    res.status(500).json({ error: 'Не удалось проверить код' });
  }
});

app.post('/api/auth/logout', (req, res) => {
  const ctx = getAuth(req);
  if (ctx.sessionId) auth.destroySession(ctx.sessionId);
  clearCookie(res, req, COOKIE_SESSION);
  clearCookie(res, req, COOKIE_TOKEN);
  res.json({ ok: true });
});

app.post('/api/auth/test-email', requireAuth, async (req, res) => {
  try {
    const result = await auth.sendTestEmail(req.body?.email);
    res.json(result);
  } catch (e) {
    if (e instanceof AuthError) return res.status(e.status).json({ error: e.message });
    res.status(502).json({ error: e.message || 'Не удалось отправить письмо' });
  }
});

// ---------- snapshot / system ----------

app.get('/api/snapshot', requireAuth, async (req, res) => {
  const net = collectNetworkUrls(PANEL_PORT);
  const tunnel = await getTunnelStatus();
  res.json({
    projects: manager.snapshot(),
    system: {
      cores: os.cpus().length,
      totalMemMB: Math.round(os.totalmem() / 1024 / 1024),
      freeMemMB: Math.round(os.freemem() / 1024 / 1024),
      hostname: os.hostname(),
      platform: process.platform,
      panelPort: PANEL_PORT,
      lanUrls: net.lan.map((u) => u.url),
      lanDetails: net.lan,
      otherUrls: net.other,
      local: req.auth.local,
      email: req.auth.email,
      method: req.auth.method,
      token: req.auth.local ? config.token : undefined,
      tunnel,
    },
  });
});

app.get('/api/tunnel', requireAuth, async (req, res) => {
  res.json(await getTunnelStatus(true));
});

app.post('/api/tunnel/funnel', requireAuth, async (req, res) => {
  try {
    const enabled = !!req.body?.enabled;
    const result = await setFunnel(enabled);
    if (!result.ok) return res.status(400).json({ error: result.error });
    res.json({ ok: true, tunnel: result.status });
  } catch (e) {
    res.status(500).json({ error: e.message || 'Не удалось изменить режим Funnel' });
  }
});

// ---------- SSE ----------

const clients = new Set();

app.get('/api/events', requireAuth, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  const send = (event, data) => {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    } catch {}
  };
  send('snapshot', { projects: manager.snapshot() });
  clients.add(send);
  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {}
  }, 20000);
  req.on('close', () => {
    clearInterval(ping);
    clients.delete(send);
  });
});

function broadcast(event, data) {
  for (const send of clients) send(event, data);
}

manager.on('state', (p) => broadcast('state', p));
manager.on('metrics', (d) => broadcast('metrics', d));
manager.on('log', (d) => broadcast('log', d));
manager.on('reset', (id) => broadcast('reset', { id }));
manager.on('removed', (id) => broadcast('removed', { id }));

// ---------- project actions ----------

app.post('/api/projects', requireAuth, async (req, res) => {
  try {
    const data = validateProject(req.body, null);
    const p = manager.addProject(data);
    res.json(p);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/projects/:id', requireAuth, async (req, res) => {
  try {
    const data = validateProject(req.body, req.params.id);
    res.json(manager.updateProject(req.params.id, data));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/projects/:id', requireAuth, async (req, res) => {
  try {
    await manager.removeProject(req.params.id);
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/projects/:id/start', requireAuth, async (req, res) => {
  try {
    await manager.start(req.params.id);
    res.json(manager.publicProject(manager.getProject(req.params.id)));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/projects/:id/stop', requireAuth, async (req, res) => {
  try {
    await manager.stop(req.params.id);
    res.json(manager.publicProject(manager.getProject(req.params.id)));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/projects/:id/restart', requireAuth, async (req, res) => {
  try {
    await manager.restart(req.params.id);
    res.json(manager.publicProject(manager.getProject(req.params.id)));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/projects/:id/clear-logs', requireAuth, (req, res) => {
  manager.clearLogs(req.params.id);
  res.json({ ok: true });
});

app.post('/api/start-all', requireAuth, async (req, res) => {
  try {
    await manager.startAll();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/stop-all', requireAuth, async (req, res) => {
  try {
    await manager.stopAll();
    res.json({ ok: true });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ---------- detection / dialogs ----------

app.post('/api/detect', requireAuth, async (req, res) => {
  try {
    const result = await detectProject(req.body?.path, manager);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/pick-folder', requireAuth, async (req, res) => {
  if (!req.auth.local) return res.status(403).json({ error: 'Выбор папки доступен только с компьютера, где работает панель' });
  try {
    const folder = await pickFolder();
    res.json({ path: folder });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/qr', requireAuth, async (req, res) => {
  try {
    const url = String(req.query.url || '');
    if (!/^https?:\/\//i.test(url)) return res.status(400).json({ error: 'Некорректный URL' });
    const dataUrl = await QRCode.toDataURL(url, {
      margin: 1,
      width: 320,
      color: { dark: '#0f1012', light: '#ffffff' },
    });
    res.json({ dataUrl });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

function validateProject(body, currentId) {
  const name = String(body?.name || '').trim();
  const projectPath = String(body?.path || '').trim();
  const command = String(body?.command || '').trim();
  const port = Number(body?.port);
  if (!name) throw new Error('Укажите название проекта');
  if (!projectPath) throw new Error('Укажите путь к папке проекта');
  if (!path.isAbsolute(projectPath)) throw new Error('Путь должен быть абсолютным');
  if (!fs.existsSync(projectPath)) throw new Error(`Папка не найдена: ${projectPath}`);
  if (!command) throw new Error('Укажите команду запуска');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Порт должен быть числом от 1 до 65535');
  const dup = config.projects.find((p) => p.id !== currentId && Number(p.port) === port);
  if (dup) throw new Error(`Порт ${port} уже используется проектом «${dup.name}»`);

  const env = {};
  if (body?.env && typeof body.env === 'object') {
    for (const [k, v] of Object.entries(body.env)) {
      if (k && /^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) env[k] = String(v);
    }
  }
  const publicEnabled = body?.publicEnabled === true;
  let publicPort = body?.publicPort ? Number(body.publicPort) : null;
  if (publicEnabled) {
    if (publicPort && !PUBLIC_PORTS.includes(publicPort)) throw new Error('Публичный порт может быть 8443 или 10000');
    if (!publicPort) {
      publicPort =
        PUBLIC_PORTS.find((pt) => !config.projects.some((p) => p.id !== currentId && p.publicEnabled && Number(p.publicPort) === pt)) || null;
    }
    if (!publicPort) throw new Error('Нет свободного публичного порта (доступны 8443 и 10000). Отключите доступ из интернета у другого проекта.');
    const pubDup = config.projects.find((p) => p.id !== currentId && p.publicEnabled && Number(p.publicPort) === publicPort);
    if (pubDup) throw new Error(`Публичный порт ${publicPort} уже занят проектом «${pubDup.name}»`);
  }
  return {
    name,
    path: projectPath,
    command,
    port,
    url: String(body?.url || '').trim(),
    env,
    publicEnabled,
    publicPort,
  };
}

// ---------- static frontend ----------

if (fs.existsSync(WEB_DIST)) {
  app.use(express.static(WEB_DIST, { index: false, maxAge: 0 }));
  app.get(/^(?!\/api\/).*/, (req, res) => {
    res.sendFile(path.join(WEB_DIST, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.type('html').send(
      '<body style="background:#0f1012;color:#e8e8ea;font:16px system-ui;padding:40px"><h2>Панель управления</h2><p>Фронтенд ещё не собран. Выполните <code>npm run build</code> в папке control-panel и перезапустите панель.</p></body>',
    );
  });
}

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err?.message || 'Внутренняя ошибка' });
});

const server = app.listen(PANEL_PORT, '0.0.0.0', async () => {
  manager.startMonitoring();
  const tunnel = await getTunnelStatus(true);
  console.log('');
  console.log('  Панель управления проектами запущена');
  console.log(`  Локально:    http://localhost:${PANEL_PORT}`);
  for (const u of collectNetworkUrls(PANEL_PORT).lan) console.log(`  Wi-Fi сеть:  ${u.url} (${u.iface})`);
  if (tunnel.funnelOn && tunnel.url) console.log(`  Интернет:    ${tunnel.url}`);
  else if (tunnel.installed && tunnel.loggedIn) console.log(`  Tailscale:   ${tunnel.url || tunnel.dnsName} (Funnel выключен — включите в панели кнопкой «Телефон»)`);
  else if (tunnel.installed) console.log(`  Tailscale:   вход не выполнен${tunnel.authUrl ? ' — ' + tunnel.authUrl : ''}`);
  console.log(`  Вход по почте: ${auth.allowedEmails().join(', ')}${auth.smtpReady() ? '' : ' (SMTP не настроен!)'}`);
  console.log(`  Резервный токен: ${config.token}`);
  console.log('');
});

// Если порт уже занят (панель уже запущена), тихо выходим — это нормально для автозапуска.
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`Порт ${PANEL_PORT} уже занят — панель уже запущена. Выход.`);
    process.exit(0);
  }
  console.error(err);
  process.exit(1);
});

async function shutdown() {
  console.log('\nОстановка панели…');
  manager.stopMonitoring();
  try {
    await manager.stopAll();
  } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
