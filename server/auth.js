import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { DATA_DIR } from './store.js';

const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');
const CODE_TTL_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 20 * 1000;
const MAX_REQUESTS_PER_HOUR = 8;
const MAX_REQUESTS_PER_IP_HOUR = 15;
const MAX_VERIFY_ATTEMPTS = 5;
const VERIFY_WINDOW_MS = 15 * 60 * 1000;
const MAX_VERIFY_PER_IP = 20;

export class AuthError extends Error {
  constructor(message, status = 400, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function createAuth(config) {
  const sessions = loadSessions();
  const codes = new Map(); // email -> { hash, expiresAt, attempts }
  const requestLog = new Map(); // key -> number[] (timestamps)
  const verifyLog = new Map();

  function pruneLog(map, windowMs, now) {
    for (const [k, arr] of map) {
      const fresh = arr.filter((t) => now - t < windowMs);
      if (fresh.length) map.set(k, fresh);
      else map.delete(k);
    }
  }

  function checkWindow(map, key, max, windowMs, now) {
    const arr = (map.get(key) || []).filter((t) => now - t < windowMs);
    map.set(key, arr);
    return arr.length < max;
  }

  function pushLog(map, key, now) {
    const arr = map.get(key) || [];
    arr.push(now);
    map.set(key, arr);
  }

  function hashCode(code) {
    return crypto.createHmac('sha256', String(config.token)).update(String(code)).digest('hex');
  }

  function allowedEmails() {
    return (config.auth?.allowedEmails || []).map(normalizeEmail);
  }

  function isAllowed(email) {
    return allowedEmails().includes(normalizeEmail(email));
  }

  function smtpReady() {
    const s = config.auth?.smtp;
    return !!(s && s.host && s.user && s.pass);
  }

  function createTransporter() {
    const s = config.auth.smtp;
    return nodemailer.createTransport({
      host: s.host,
      port: Number(s.port) || 465,
      secure: s.secure !== false,
      auth: { user: s.user, pass: s.pass },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 25000,
    });
  }

  function maskEmail(email) {
    const [name, domain] = normalizeEmail(email).split('@');
    if (!domain) return email;
    const visible = name.slice(0, 2);
    return `${visible}${'•'.repeat(Math.max(2, Math.min(6, name.length - 2)))}@${domain}`;
  }

  async function sendCodeEmail(email, code) {
    const s = config.auth.smtp;
    if (!smtpReady()) throw new AuthError('Отправка писем не настроена: заполните auth.smtp в data/config.json', 503);
    const transporter = createTransporter();
    const fromAddr = s.from || s.user;
    const html = `
<div style="background:#0f1012;padding:32px 16px;font-family:'Segoe UI',Arial,sans-serif">
  <div style="max-width:440px;margin:0 auto;background:#17191c;border:1px solid #2a2e34;border-radius:16px;padding:28px">
    <div style="font-size:13px;color:#8c9199;letter-spacing:0.06em;text-transform:uppercase">Панель управления</div>
    <h1 style="margin:10px 0 6px;font-size:20px;color:#e8e8ea;font-weight:600">Код для входа</h1>
    <p style="margin:0 0 18px;font-size:14px;color:#b6bac1;line-height:1.5">Введите этот код на странице входа. Он действует 10 минут.</p>
    <div style="background:#0f1012;border:1px solid #8e2233;border-radius:12px;padding:18px;text-align:center;font-family:Consolas,monospace;font-size:34px;letter-spacing:10px;color:#f0a0aa;font-weight:700">${code}</div>
    <p style="margin:18px 0 0;font-size:12px;color:#8c9199;line-height:1.5">Если вы не запрашивали код — просто проигнорируйте это письмо. Никому не сообщайте код.</p>
  </div>
</div>`;
    await transporter.sendMail({
      from: `"Панель управления" <${fromAddr}>`,
      to: email,
      subject: `Код входа: ${code}`,
      text: `Код для входа в панель управления: ${code}\nОн действует 10 минут. Если вы не запрашивали код — проигнорируйте письмо.`,
      html,
    });
  }

  async function requestCode(rawEmail, ip) {
    const email = normalizeEmail(rawEmail);
    const now = Date.now();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AuthError('Введите корректный e-mail');
    if (!isAllowed(email)) throw new AuthError('Этот e-mail не разрешён для входа', 403);
    if (!smtpReady()) throw new AuthError('Отправка писем не настроена: заполните auth.smtp в data/config.json', 503);

    const last = codes.get(email);
    if (last && now - (last.sentAt || 0) < RESEND_COOLDOWN_MS) {
      const wait = Math.ceil((RESEND_COOLDOWN_MS - (now - last.sentAt)) / 1000);
      throw new AuthError(`Код уже отправлен. Повторить можно через ${wait} с.`, 429, wait);
    }

    pruneLog(requestLog, 3600 * 1000, now);
    if (!checkWindow(requestLog, `e:${email}`, MAX_REQUESTS_PER_HOUR, 3600 * 1000, now)) {
      throw new AuthError('Слишком много запросов кода. Попробуйте через час.', 429);
    }
    if (!checkWindow(requestLog, `ip:${ip}`, MAX_REQUESTS_PER_IP_HOUR, 3600 * 1000, now)) {
      throw new AuthError('Слишком много запросов с этого адреса. Попробуйте позже.', 429);
    }

    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    try {
      await sendCodeEmail(email, code);
    } catch (e) {
      if (e instanceof AuthError) throw e;
      console.error('Ошибка отправки письма:', e.message);
      throw new AuthError(`Не удалось отправить письмо: ${e.message}`, 502);
    }
    pushLog(requestLog, `e:${email}`, now);
    pushLog(requestLog, `ip:${ip}`, now);
    codes.set(email, { hash: hashCode(code), expiresAt: now + CODE_TTL_MS, attempts: 0, sentAt: now });
    return { ok: true, emailHint: maskEmail(email), expiresInSec: CODE_TTL_MS / 1000 };
  }

  function verifyCode(rawEmail, rawCode, ip, ua) {
    const email = normalizeEmail(rawEmail);
    const code = String(rawCode || '').replace(/\s/g, '');
    const now = Date.now();
    pruneLog(verifyLog, VERIFY_WINDOW_MS, now);
    if (!checkWindow(verifyLog, `ip:${ip}`, MAX_VERIFY_PER_IP, VERIFY_WINDOW_MS, now)) {
      throw new AuthError('Слишком много попыток входа. Попробуйте через 15 минут.', 429);
    }
    pushLog(verifyLog, `ip:${ip}`, now);
    if (!isAllowed(email)) throw new AuthError('Этот e-mail не разрешён для входа', 403);
    if (!/^\d{6}$/.test(code)) throw new AuthError('Введите 6-значный код из письма');
    const rec = codes.get(email);
    if (!rec || now > rec.expiresAt) {
      codes.delete(email);
      throw new AuthError('Код истёк или не запрашивался. Запросите новый.', 400);
    }
    if (rec.attempts >= MAX_VERIFY_ATTEMPTS) {
      codes.delete(email);
      throw new AuthError('Слишком много неверных попыток. Запросите новый код.', 429);
    }
    const a = Buffer.from(hashCode(code), 'hex');
    const b = Buffer.from(rec.hash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      rec.attempts++;
      throw new AuthError('Неверный код. Проверьте письмо и попробуйте ещё раз.', 401);
    }
    codes.delete(email);
    const session = createSession(email, ua);
    return { ok: true, email, ...session };
  }

  function createSession(email, ua) {
    const id = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    const days = Number(config.auth?.sessionDays) || 30;
    const sess = { id, email: normalizeEmail(email), createdAt: now, expiresAt: now + days * 86400_000, ua: String(ua || '').slice(0, 200) };
    sessions.set(id, sess);
    saveSessions();
    return { sessionId: id, maxAgeSec: days * 86400 };
  }

  function getSession(id) {
    if (!id) return null;
    const s = sessions.get(id);
    if (!s) return null;
    if (Date.now() > s.expiresAt) {
      sessions.delete(id);
      saveSessions();
      return null;
    }
    return s;
  }

  function destroySession(id) {
    if (!id) return;
    if (sessions.delete(id)) saveSessions();
  }

  function destroyAllSessions() {
    sessions.clear();
    saveSessions();
  }

  function loadSessions() {
    const map = new Map();
    try {
      if (fs.existsSync(SESSIONS_FILE)) {
        const raw = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf8'));
        const now = Date.now();
        for (const s of Array.isArray(raw) ? raw : []) {
          if (s && s.id && s.expiresAt > now) map.set(s.id, s);
        }
      }
    } catch (e) {
      console.error('Не удалось прочитать sessions.json:', e.message);
    }
    return map;
  }

  function saveSessions() {
    try {
      const tmp = SESSIONS_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify([...sessions.values()], null, 2), 'utf8');
      fs.renameSync(tmp, SESSIONS_FILE);
    } catch (e) {
      console.error('Не удалось сохранить sessions.json:', e.message);
    }
  }

  // Периодическая чистка истёкших сессий
  setInterval(() => {
    const now = Date.now();
    let changed = false;
    for (const [id, s] of sessions) {
      if (now > s.expiresAt) {
        sessions.delete(id);
        changed = true;
      }
    }
    if (changed) saveSessions();
    for (const [email, rec] of codes) if (now > rec.expiresAt + 60_000) codes.delete(email);
  }, 10 * 60 * 1000).unref?.();

  return {
    allowedEmails,
    isAllowed,
    smtpReady,
    requestCode,
    verifyCode,
    createSession,
    getSession,
    destroySession,
    destroyAllSessions,
    maskEmail,
    sendTestEmail: async (to) => {
      const email = normalizeEmail(to) || allowedEmails()[0];
      if (!smtpReady()) throw new AuthError('Отправка писем не настроена: заполните auth.smtp в data/config.json', 503);
      const transporter = createTransporter();
      await transporter.verify();
      await transporter.sendMail({
        from: `"Панель управления" <${config.auth.smtp.from || config.auth.smtp.user}>`,
        to: email,
        subject: 'Панель управления: проверка почты',
        text: 'Почта настроена — коды входа будут приходить на этот адрес.',
      });
      return { ok: true, to: email };
    },
  };
}
