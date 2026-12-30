import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const LOGS_DIR = path.join(DATA_DIR, 'logs');
export const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
export const WEB_DIST = path.join(ROOT, 'web-dist');
export const PANEL_PORT = Number(process.env.PANEL_PORT) || 4400;

fs.mkdirSync(LOGS_DIR, { recursive: true });

const DEFAULT_AUTH = {
  // Заполняется в data/config.json: кому разрешён вход и через какой SMTP отправлять коды
  allowedEmails: [],
  smtp: {
    host: 'smtp.yandex.ru',
    port: 465,
    secure: true,
    user: '',
    pass: '',
    from: '',
  },
  sessionDays: 30,
};

function mergeAuth(auth) {
  const a = auth && typeof auth === 'object' ? auth : {};
  return {
    ...DEFAULT_AUTH,
    ...a,
    allowedEmails: Array.isArray(a.allowedEmails) && a.allowedEmails.length ? a.allowedEmails : DEFAULT_AUTH.allowedEmails,
    smtp: { ...DEFAULT_AUTH.smtp, ...(a.smtp && typeof a.smtp === 'object' ? a.smtp : {}) },
  };
}

function defaultConfig() {
  return {
    token: crypto.randomBytes(12).toString('hex').replace(/(.{4})/g, '$1-').replace(/-$/, ''),
    auth: mergeAuth({}),
    projects: [],
  };
}

export const PUBLIC_PORTS = [8443, 10000];

function migratePublic(projects) {
  let changed = false;
  for (const p of projects) {
    if (typeof p.publicEnabled !== 'boolean') {
      p.publicEnabled = true;
      changed = true;
    }
    if (p.publicPort === undefined) p.publicPort = null;
    if (p.publicEnabled && !p.publicPort) {
      const free = PUBLIC_PORTS.find((pt) => !projects.some((x) => x !== p && x.publicEnabled && Number(x.publicPort) === pt));
      if (free) {
        p.publicPort = free;
        changed = true;
      }
    }
  }
  return changed;
}

export function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) {
    const cfg = defaultConfig();
    cfg.projects = seedProjects();
    saveConfig(cfg);
    return cfg;
  }
  try {
    const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    if (!cfg.token) cfg.token = defaultConfig().token;
    cfg.auth = mergeAuth(cfg.auth);
    if (!Array.isArray(cfg.projects)) cfg.projects = [];
    if (migratePublic(cfg.projects)) saveConfig(cfg);
    return cfg;
  } catch (e) {
    console.error('Не удалось прочитать config.json:', e.message);
    const cfg = defaultConfig();
    cfg.projects = seedProjects();
    saveConfig(cfg);
    return cfg;
  }
}

export function saveConfig(cfg) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = CONFIG_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2), 'utf8');
  fs.renameSync(tmp, CONFIG_FILE);
}

export function newId() {
  return crypto.randomBytes(4).toString('hex');
}

// При первом запуске подставляем известные проекты, если папки существуют.
function seedProjects() {
  const projectsRoot = path.resolve(ROOT, '..');
  const seeds = [
    {
      name: 'Рифма',
      folder: 'rhyme',
      port: 5173,
      command: 'npm run dev -- --port {port} --strictPort',
      publicEnabled: true,
      publicPort: 8443,
    },
    {
      name: 'Поэтическая среда',
      folder: 'magnumopus_sundbox',
      port: 5174,
      command: 'npm start',
      publicEnabled: true,
      publicPort: 10000,
    },
  ];
  const result = [];
  for (const s of seeds) {
    const p = path.join(projectsRoot, s.folder);
    if (!fs.existsSync(p)) continue;
    result.push({
      id: newId(),
      name: s.name,
      path: p,
      command: s.command,
      port: s.port,
      url: '',
      env: {},
      publicEnabled: true,
      publicPort: 8443,
      createdAt: Date.now(),
    });
  }
  return result;
}
