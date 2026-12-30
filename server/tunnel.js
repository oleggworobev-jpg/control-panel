import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { PANEL_PORT } from './store.js';

const IS_WIN = process.platform === 'win32';
const CANDIDATES = [
  IS_WIN ? 'C:\\Program Files\\Tailscale\\tailscale.exe' : '/usr/bin/tailscale',
  IS_WIN ? 'C:\\Program Files (x86)\\Tailscale\\tailscale.exe' : '/usr/local/bin/tailscale',
  'tailscale',
];

let cachedBin;
function findBin() {
  if (cachedBin !== undefined) return cachedBin;
  for (const c of CANDIDATES) {
    if (c === 'tailscale' || fs.existsSync(c)) {
      cachedBin = c;
      return c;
    }
  }
  cachedBin = null;
  return null;
}

function run(bin, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err ? err.message : '' });
    });
  });
}

// Команды, меняющие конфигурацию serve/funnel, выполняем строго по очереди.
let queue = Promise.resolve();
function enqueue(fn) {
  const p = queue.then(fn, fn);
  queue = p.then(
    () => {},
    () => {},
  );
  return p;
}

let cache = { at: 0, data: null };

function parseRules(cfg) {
  const allow = cfg.AllowFunnel || {};
  const web = cfg.Web || {};
  const rules = [];
  for (const [hostPort, handlers] of Object.entries(web)) {
    const httpsPort = Number(String(hostPort).split(':').pop());
    const proxy = String(handlers?.Handlers?.['/']?.Proxy || '');
    const m = proxy.match(/:(\d+)\/?$/);
    rules.push({
      httpsPort,
      localPort: m ? Number(m[1]) : null,
      proxy,
      funnelOn: allow[hostPort] === true,
    });
  }
  return rules;
}

export async function getTunnelStatus(force = false) {
  const now = Date.now();
  if (!force && cache.data && now - cache.at < 4000) return cache.data;

  const base = {
    installed: false,
    backendState: 'NotInstalled',
    loggedIn: false,
    dnsName: '',
    url: '',
    funnelOn: false,
    rules: [],
    port: PANEL_PORT,
    error: '',
    tailscaleIps: [],
  };

  const bin = findBin();
  if (!bin) {
    cache = { at: now, data: base };
    return base;
  }
  base.installed = true;

  const st = await run(bin, ['status', '--json']);
  if (st.stdout) {
    try {
      const json = JSON.parse(st.stdout);
      base.backendState = json.BackendState || 'Unknown';
      base.loggedIn = base.backendState === 'Running';
      base.dnsName = String(json.Self?.DNSName || '').replace(/\.$/, '');
      base.hostName = json.Self?.HostName || '';
      base.tailscaleIps = json.Self?.TailscaleIPs || [];
      base.authUrl = json.AuthURL || '';
    } catch {}
  } else if (!st.ok) {
    base.error = st.stderr || st.error || 'tailscale status недоступен';
  }

  if (base.loggedIn && base.dnsName) {
    base.url = `https://${base.dnsName}`;
    const fn = await run(bin, ['funnel', 'status', '--json']);
    if (fn.stdout) {
      try {
        const cfg = JSON.parse(fn.stdout);
        base.rules = parseRules(cfg);
        const panelRule = base.rules.find((r) => r.httpsPort === 443 && r.localPort === PANEL_PORT);
        base.funnelOn = !!(panelRule && panelRule.funnelOn);
      } catch (e) {
        base.error = 'Не удалось разобрать funnel status: ' + e.message;
      }
    }
  }

  cache = { at: now, data: base };
  return base;
}

// Включение/выключение публикации самой панели (порт 443). Правила проектов не затрагиваются.
export async function setFunnel(enabled) {
  return enqueue(async () => {
    const bin = findBin();
    if (!bin) return { ok: false, error: 'Tailscale не установлен' };
    const args = enabled ? ['funnel', '--bg', '--https=443', String(PANEL_PORT)] : ['funnel', '--https=443', 'off'];
    const res = await run(bin, args, 15000);
    if (!res.ok && !res.stdout.includes('Available on the internet')) {
      const msg = (res.stderr || res.stdout || res.error || 'Не удалось изменить режим Funnel').trim();
      return { ok: false, error: msg };
    }
    cache = { at: 0, data: null };
    const status = await getTunnelStatus(true);
    return { ok: true, status };
  });
}

// Публикация локального сервиса на публичном HTTPS-порту Funnel (8443 / 10000).
// localPort = null — снять правило с этого порта.
export async function setPortFunnel(httpsPort, localPort) {
  return enqueue(async () => {
    const bin = findBin();
    if (!bin) return { ok: false, error: 'Tailscale не установлен' };
    const args = localPort
      ? ['funnel', '--bg', `--https=${httpsPort}`, `http://127.0.0.1:${localPort}`]
      : ['funnel', `--https=${httpsPort}`, 'off'];
    const res = await run(bin, args, 20000);
    const text = `${res.stdout}\n${res.stderr}`;
    const ok = res.ok || text.includes('Available on the internet') || (!localPort && (res.ok || text.includes('Funnel')));
    cache = { at: 0, data: null };
    if (!ok) {
      return { ok: false, error: (res.stderr || res.stdout || res.error || 'Не удалось изменить правило Funnel').trim() };
    }
    return { ok: true };
  });
}

export function collectNetworkUrls(port = PANEL_PORT) {
  const lan = [];
  const other = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const ni of list || []) {
      if (ni.family !== 'IPv4' || ni.internal) continue;
      const virtual = /(radmin|tailscale|vpn|virtual|vmware|hyper-?v|vethernet|wsl|docker|zerotier|hamachi|wireguard|openvpn|loopback|tunnel|teredo|isatap)/i.test(name);
      const cgnat = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(ni.address);
      const entry = { url: `http://${ni.address}:${port}`, iface: name, address: ni.address };
      if (virtual || cgnat) other.push({ ...entry, reason: 'VPN / виртуальный адаптер' });
      else lan.push(entry);
    }
  }
  const score = (e) => (e.address.startsWith('192.168.') ? 0 : e.address.startsWith('10.') ? 1 : 2);
  lan.sort((a, b) => score(a) - score(b));
  return { lan, other };
}
