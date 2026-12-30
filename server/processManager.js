import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { LOGS_DIR, newId, saveConfig } from './store.js';
import { getTunnelStatus, setPortFunnel } from './tunnel.js';

const MAX_LOG_LINES = 2000;
const SNAPSHOT_LOG_LINES = 600;
const HISTORY_LEN = 60;
const IS_WIN = process.platform === 'win32';
const CORES = Math.max(1, os.cpus().length);

const ANSI_RE = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g;
const URL_RE = /(https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/[^\s"'`)]*)?)/i;
const ERROR_RE = /(\berror\b|\bfailed\b|\bexception\b|EADDRINUSE|npm ERR|ERR!|Unhandled|Cannot find|is not recognized|не является внутренней|traceback)/i;

function stripAnsi(s) {
  return String(s).replace(ANSI_RE, '');
}

function normalizeUrl(u) {
  return u.replace('//0.0.0.0', '//localhost').replace('//[::1]', '//localhost').replace('//127.0.0.1', '//localhost');
}

function normPath(p) {
  return p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
}

function killTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve();
    if (IS_WIN) {
      const p = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      p.on('exit', () => resolve());
      p.on('error', () => resolve());
    } else {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {}
      }
      resolve();
    }
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export class ProjectManager extends EventEmitter {
  constructor(config) {
    super();
    this.config = config;
    this.runtimes = new Map();
    this.prevCpu = new Map(); // pid -> { time, at }
    this.ticking = false;
    this.timer = null;
    for (const p of config.projects) this.ensureRuntime(p.id);
  }

  ensureRuntime(id) {
    if (!this.runtimes.has(id)) {
      this.runtimes.set(id, {
        status: 'stopped',
        pid: null,
        startedAt: null,
        exitCode: null,
        stoppedByUser: false,
        detectedUrl: '',
        externalPid: null,
        portConflictPid: null,
        cpu: 0,
        mem: 0,
        history: [],
        logs: [],
        seq: 0,
        errorCount: 0,
        logStream: null,
        readyTimer: null,
        starting: false,
        publicUrl: '',
        publicApplied: null,
        publicFailedAt: 0,
      });
    }
    return this.runtimes.get(id);
  }

  getProject(id) {
    return this.config.projects.find((p) => p.id === id);
  }

  publicProject(p) {
    const rt = this.ensureRuntime(p.id);
    return {
      ...p,
      status: rt.status,
      pid: rt.pid,
      externalPid: rt.externalPid,
      portConflictPid: rt.portConflictPid,
      startedAt: rt.startedAt,
      exitCode: rt.exitCode,
      detectedUrl: rt.detectedUrl,
      cpu: rt.cpu,
      mem: rt.mem,
      history: rt.history,
      errorCount: rt.errorCount,
      resolvedUrl: this.resolvedUrl(p),
      publicUrl: rt.publicUrl || '',
    };
  }

  resolvedUrl(p) {
    const rt = this.ensureRuntime(p.id);
    if (rt.detectedUrl) return rt.detectedUrl;
    const tpl = p.url && p.url.trim() ? p.url.trim() : `http://localhost:${p.port}`;
    return tpl.replace(/\{port\}/g, String(p.port));
  }

  snapshot() {
    return this.config.projects.map((p) => {
      const pub = this.publicProject(p);
      const rt = this.ensureRuntime(p.id);
      return { ...pub, logs: rt.logs.slice(-SNAPSHOT_LOG_LINES) };
    });
  }

  emitState(id) {
    const p = this.getProject(id);
    if (!p) return;
    this.emit('state', this.publicProject(p));
  }

  // ---------- CRUD ----------

  addProject(data) {
    const p = {
      id: newId(),
      name: data.name,
      path: data.path,
      command: data.command,
      port: Number(data.port),
      url: data.url || '',
      env: data.env || {},
      publicEnabled: !!data.publicEnabled,
      publicPort: data.publicPort ? Number(data.publicPort) : null,
      createdAt: Date.now(),
    };
    this.config.projects.push(p);
    saveConfig(this.config);
    this.ensureRuntime(p.id);
    this.emitState(p.id);
    return this.publicProject(p);
  }

  updateProject(id, data) {
    const p = this.getProject(id);
    if (!p) throw new Error('Проект не найден');
    const rt = this.ensureRuntime(id);
    if (rt.status === 'running' || rt.status === 'starting' || rt.status === 'external') {
      throw new Error('Сначала остановите проект, затем меняйте настройки');
    }
    Object.assign(p, {
      name: data.name ?? p.name,
      path: data.path ?? p.path,
      command: data.command ?? p.command,
      port: Number(data.port ?? p.port),
      url: data.url ?? p.url,
      env: data.env ?? p.env,
      publicEnabled: data.publicEnabled ?? p.publicEnabled,
      publicPort: data.publicPort !== undefined ? (data.publicPort ? Number(data.publicPort) : null) : p.publicPort,
    });
    saveConfig(this.config);
    this.emitState(id);
    this.reconcilePublic().catch(() => {});
    return this.publicProject(p);
  }

  async removeProject(id) {
    const p = this.getProject(id);
    if (!p) throw new Error('Проект не найден');
    const rt = this.ensureRuntime(id);
    if (rt.status === 'running' || rt.status === 'starting') await this.stop(id);
    if (rt.status === 'external') await this.stop(id);
    this.config.projects = this.config.projects.filter((x) => x.id !== id);
    saveConfig(this.config);
    this.runtimes.delete(id);
    this.emit('removed', id);
    this.reconcilePublic().catch(() => {});
  }

  clearLogs(id) {
    const rt = this.ensureRuntime(id);
    rt.logs = [];
    rt.errorCount = 0;
    this.emit('reset', id);
    this.emitState(id);
  }

  // ---------- logs ----------

  pushLog(id, stream, text) {
    const rt = this.ensureRuntime(id);
    const clean = stripAnsi(text).replace(/\r/g, '').trimEnd();
    if (!clean) return;
    const line = { seq: ++rt.seq, ts: Date.now(), stream, text: clean };
    rt.logs.push(line);
    if (rt.logs.length > MAX_LOG_LINES) rt.logs.splice(0, rt.logs.length - MAX_LOG_LINES);
    if (stream !== 'sys' && ERROR_RE.test(clean)) rt.errorCount++;
    if (stream !== 'sys') {
      const m = clean.match(URL_RE);
      if (m && !rt.detectedUrl) {
        rt.detectedUrl = normalizeUrl(m[1]);
        if (rt.status === 'starting' && rt.pid) {
          rt.status = 'running';
          clearTimeout(rt.readyTimer);
          this.emitState(id);
        }
      }
    }
    if (!rt.logStream) {
      try {
        rt.logStream = fs.createWriteStream(path.join(LOGS_DIR, `${id}.log`), { flags: 'a' });
        rt.logStream.on('error', () => {});
      } catch {
        rt.logStream = null;
      }
    }
    if (rt.logStream) rt.logStream.write(`[${new Date(line.ts).toISOString()}] ${stream === 'err' ? 'ERR ' : stream === 'sys' ? 'SYS ' : ''}${clean}\n`);
    this.emit('log', { id, line });
  }

  // ---------- lifecycle ----------

  async start(id) {
    const p = this.getProject(id);
    if (!p) throw new Error('Проект не найден');
    const rt = this.ensureRuntime(id);
    if (rt.status === 'running' || rt.status === 'starting') throw new Error('Проект уже запущен');
    if (rt.status === 'external') throw new Error('Проект уже запущен вне панели — сначала остановите его');
    if (!fs.existsSync(p.path)) throw new Error(`Папка проекта не найдена: ${p.path}`);
    if (!p.command || !p.command.trim()) throw new Error('Не задана команда запуска');

    if (await this.isPortListening(p.port)) {
      throw new Error(`Порт ${p.port} занят другим процессом. Освободите порт или измените его в настройках проекта.`);
    }

    rt.logs = [];
    rt.seq = 0;
    rt.errorCount = 0;
    rt.history = [];
    rt.cpu = 0;
    rt.mem = 0;
    rt.exitCode = null;
    rt.detectedUrl = '';
    rt.stoppedByUser = false;
    rt.portConflictPid = null;
    rt.externalPid = null;
    rt.publicUrl = '';
    rt.publicApplied = null;
    rt.publicFailedAt = 0;
    this.emit('reset', id);

    const command = p.command.replace(/\{port\}/g, String(p.port));
    const env = { ...process.env, PORT: String(p.port), ...(p.env || {}) };
    delete env.PANEL_PORT;
    // Подсказка Vite-проектам (rhyme): через какой публичный порт Funnel они доступны,
    // чтобы HMR-сокет подключался к внешнему адресу.
    if (p.publicEnabled && p.publicPort) env.PUBLIC_HTTPS_PORT = String(p.publicPort);
    else delete env.PUBLIC_HTTPS_PORT;

    this.pushLog(id, 'sys', `$ ${command}`);
    this.pushLog(id, 'sys', `Порт: ${p.port} · Папка: ${p.path}`);

    let child;
    try {
      child = spawn(IS_WIN ? 'cmd.exe' : '/bin/sh', IS_WIN ? ['/d', '/s', '/c', command] : ['-c', command], {
        cwd: p.path,
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: !IS_WIN,
      });
    } catch (e) {
      rt.status = 'error';
      rt.exitCode = -1;
      this.pushLog(id, 'err', `Не удалось запустить процесс: ${e.message}`);
      this.emitState(id);
      throw e;
    }

    rt.status = 'starting';
    rt.pid = child.pid;
    rt.startedAt = Date.now();
    rt.starting = true;
    this.emitState(id);
    // Публикация через Tailscale Funnel (если включена) — сразу после старта процесса
    this.reconcilePublic().catch(() => {});

    // Если за 3 секунды не появилось URL, но процесс жив — считаем запущенным.
    rt.readyTimer = setTimeout(() => {
      if (rt.status === 'starting' && rt.pid === child.pid) {
        rt.status = 'running';
        this.emitState(id);
      }
    }, 3000);

    const attach = (stream, name) => {
      let buf = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        buf += chunk;
        const parts = buf.split(/\r?\n/);
        buf = parts.pop() ?? '';
        for (const line of parts) this.pushLog(id, name, line);
        if (buf.length > 20000) {
          this.pushLog(id, name, buf);
          buf = '';
        }
      });
      stream.on('end', () => {
        if (buf.trim()) this.pushLog(id, name, buf);
        buf = '';
      });
    };
    attach(child.stdout, 'out');
    attach(child.stderr, 'err');

    child.on('error', (err) => {
      this.pushLog(id, 'err', `Ошибка процесса: ${err.message}`);
    });

    child.on('exit', (code, signal) => {
      clearTimeout(rt.readyTimer);
      this.emit(`exit:${id}:${child.pid}`);
      if (rt.pid !== child.pid) return;
      const wasUser = rt.stoppedByUser;
      rt.pid = null;
      rt.starting = false;
      rt.startedAt = null;
      rt.cpu = 0;
      rt.mem = 0;
      rt.exitCode = code ?? (signal ? -1 : 0);
      this.prevCpu.delete(child.pid);
      if (wasUser || code === 0) {
        rt.status = 'stopped';
        rt.exitCode = wasUser ? null : code;
        this.pushLog(id, 'sys', 'Процесс остановлен');
      } else {
        rt.status = 'error';
        this.pushLog(id, 'err', `Процесс завершился с кодом ${rt.exitCode}`);
      }
      rt.stoppedByUser = false;
      this.emitState(id);
      // Процесс завершился — снимаем публичное правило Funnel
      this.reconcilePublic().catch(() => {});
    });
  }

  async stop(id) {
    const p = this.getProject(id);
    if (!p) throw new Error('Проект не найден');
    const rt = this.ensureRuntime(id);

    if (rt.status === 'external' && rt.externalPid) {
      const pid = rt.externalPid;
      this.pushLog(id, 'sys', `Остановка внешнего процесса PID ${pid}…`);
      await killTree(pid);
      // На всякий случай дожидаемся освобождения порта
      for (let i = 0; i < 10; i++) {
        if (!(await this.isPortListening(p.port))) break;
        await sleep(200);
      }
      rt.externalPid = null;
      rt.status = 'stopped';
      this.pushLog(id, 'sys', 'Внешний процесс остановлен');
      this.emitState(id);
      return;
    }

    if (!rt.pid) {
      if (rt.status !== 'stopped') {
        rt.status = 'stopped';
        this.emitState(id);
      }
      return;
    }

    const pid = rt.pid;
    rt.stoppedByUser = true;
    this.pushLog(id, 'sys', 'Остановка…');
    const exited = new Promise((resolve) => {
      const t = setTimeout(resolve, 6000);
      this.once(`exit:${id}:${pid}`, () => {
        clearTimeout(t);
        resolve();
      });
    });
    // Подстраховка: если exit не придёт, снимаем состояние принудительно
    await killTree(pid);
    await Promise.race([exited, sleep(6500)]);
    if (rt.pid === pid) {
      clearTimeout(rt.readyTimer);
      rt.pid = null;
      rt.startedAt = null;
      rt.stoppedByUser = false;
      rt.cpu = 0;
      rt.mem = 0;
      rt.status = 'stopped';
      this.emitState(id);
    }
  }

  async restart(id) {
    const rt = this.ensureRuntime(id);
    if (rt.status === 'running' || rt.status === 'starting' || rt.status === 'external') {
      await this.stop(id);
      await sleep(350);
    }
    await this.start(id);
  }

  async stopAll() {
    const ids = this.config.projects
      .filter((p) => ['running', 'starting', 'external'].includes(this.ensureRuntime(p.id).status))
      .map((p) => p.id);
    await Promise.allSettled(ids.map((id) => this.stop(id)));
  }

  async startAll() {
    const ids = this.config.projects
      .filter((p) => this.ensureRuntime(p.id).status === 'stopped')
      .map((p) => p.id);
    for (const id of ids) {
      try {
        await this.start(id);
      } catch (e) {
        this.pushLog(id, 'err', e.message);
      }
    }
  }

  async isPortListening(port) {
    if (!IS_WIN) return false;
    try {
      const out = await runPowerShell(
        `@(Get-NetTCPConnection -State Listen -LocalPort ${Number(port)} -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess) | ConvertTo-Json -Compress`,
        4000,
      );
      const parsed = JSON.parse(out || '[]');
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return arr.length > 0;
    } catch {
      return false;
    }
  }

  // ---------- monitoring ----------

  startMonitoring() {
    if (this.timer) return;
    this.tick();
    this.timer = setInterval(() => this.tick(), 2000);
    this.reconcilePublic().catch(() => {});
    this.reconcileTimer = setInterval(() => this.reconcilePublic().catch(() => {}), 15000);
  }

  stopMonitoring() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
    this.reconcileTimer = null;
  }

  // Приводит правила Tailscale Funnel в соответствие с запущенными проектами:
  // запущенный проект с publicEnabled публикуется на своём publicPort, остановленный — снимается.
  async reconcilePublic() {
    if (this.reconciling) return;
    this.reconciling = true;
    try {
      const tunnel = await getTunnelStatus();
      if (!tunnel.installed) return;
      const now = Date.now();
      for (const p of this.config.projects) {
        const rt = this.ensureRuntime(p.id);
        const active = rt.status === 'running' || rt.status === 'starting';
        const want = !!(p.publicEnabled && p.publicPort && active && tunnel.loggedIn && tunnel.dnsName);
        const rule = (tunnel.rules || []).find((r) => r.httpsPort === Number(p.publicPort));
        const published = !!(rule && rule.funnelOn && rule.localPort === Number(p.port));

        if (want) {
          const expectedUrl = `https://${tunnel.dnsName}:${p.publicPort}`;
          if (rt.publicApplied === Number(p.publicPort) && published) {
            if (rt.publicUrl !== expectedUrl) {
              rt.publicUrl = expectedUrl;
              this.emitState(p.id);
            }
            continue;
          }
          if (now - (rt.publicFailedAt || 0) < 60000) continue;
          const res = await setPortFunnel(Number(p.publicPort), p.port);
          if (res.ok) {
            rt.publicApplied = Number(p.publicPort);
            rt.publicUrl = expectedUrl;
            if (!published) this.pushLog(p.id, 'sys', `Публичная ссылка: ${expectedUrl}`);
            this.emitState(p.id);
          } else {
            rt.publicFailedAt = now;
            if (rt.publicApplied !== null) {
              rt.publicApplied = null;
              rt.publicUrl = '';
              this.emitState(p.id);
            }
            this.pushLog(p.id, 'sys', `Не удалось опубликовать проект в интернете: ${res.error}`);
          }
        } else if (rt.publicApplied !== null || published) {
          if (published) await setPortFunnel(Number(p.publicPort), null);
          if (rt.publicApplied !== null || rt.publicUrl) {
            rt.publicApplied = null;
            rt.publicUrl = '';
            this.emitState(p.id);
          }
        }
      }

      // Чистим устаревшие правила на публичных портах (например, оставшиеся после перезапуска панели)
      const fresh = await getTunnelStatus(true);
      for (const r of fresh.rules || []) {
        if (![8443, 10000].includes(r.httpsPort) || !r.funnelOn) continue;
        const owner = this.config.projects.find((p) => {
          const rt = this.ensureRuntime(p.id);
          return (
            p.publicEnabled &&
            Number(p.publicPort) === r.httpsPort &&
            (rt.status === 'running' || rt.status === 'starting') &&
            Number(p.port) === r.localPort
          );
        });
        if (!owner) await setPortFunnel(r.httpsPort, null);
      }
    } catch {
      // сбой опроса Tailscale не должен ломать мониторинг
    } finally {
      this.reconciling = false;
    }
  }

  async tick() {
    if (this.ticking) return;
    this.ticking = true;
    const startedAt = Date.now();
    try {
      const data = await this.queryProcesses();
      if (data) this.applyProcessData(data, startedAt);
    } catch (e) {
      // молча пропускаем сбой опроса
    } finally {
      this.ticking = false;
    }
  }

  async queryProcesses() {
    if (!IS_WIN) return null;
    const script = [
      '$ErrorActionPreference="SilentlyContinue"',
      '$procs = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,WorkingSetSize,KernelModeTime,UserModeTime,CommandLine',
      '$listeners = Get-NetTCPConnection -State Listen | Select-Object LocalPort,OwningProcess',
      '@{ procs = @($procs); listeners = @($listeners) } | ConvertTo-Json -Compress -Depth 3',
    ].join('; ');
    const out = await runPowerShell(script, 8000);
    if (!out) return null;
    const parsed = JSON.parse(out);
    const procs = Array.isArray(parsed.procs) ? parsed.procs : parsed.procs ? [parsed.procs] : [];
    const listeners = Array.isArray(parsed.listeners) ? parsed.listeners : parsed.listeners ? [parsed.listeners] : [];
    return { procs, listeners };
  }

  applyProcessData({ procs, listeners }, tickStart) {
    const byPid = new Map();
    const children = new Map();
    for (const pr of procs) {
      byPid.set(pr.ProcessId, pr);
      if (!children.has(pr.ParentProcessId)) children.set(pr.ParentProcessId, []);
      children.get(pr.ParentProcessId).push(pr.ProcessId);
    }
    const listening = new Map(); // port -> pid
    for (const l of listeners) {
      if (!listening.has(l.LocalPort)) listening.set(l.LocalPort, l.OwningProcess);
    }

    const now = Date.now();
    const metricsPayload = {};
    let changed = false;

    for (const p of this.config.projects) {
      const rt = this.ensureRuntime(p.id);

      if (rt.pid) {
        // дерево процессов проекта
        const stats = this.measureTree(rt.pid, `int-${rt.pid}`, byPid, children, now);
        rt.cpu = stats.cpu;
        rt.mem = stats.mem;
        rt.history.push({ t: now, cpu: rt.cpu, mem: rt.mem });
        if (rt.history.length > HISTORY_LEN) rt.history.splice(0, rt.history.length - HISTORY_LEN);
        metricsPayload[p.id] = { cpu: rt.cpu, mem: rt.mem, point: { t: now, cpu: rt.cpu, mem: rt.mem } };
      }

      // Внешний запуск: порт слушается, но не нашим процессом
      if (!rt.pid) {
        const ownerPid = listening.get(Number(p.port));
        let extPid = null;
        if (ownerPid && !rt.pid) {
          const projPath = normPath(p.path);
          let cur = ownerPid;
          for (let depth = 0; depth < 8 && cur; depth++) {
            const pr = byPid.get(cur);
            if (!pr) break;
            const cmd = String(pr.CommandLine || '').toLowerCase();
            const exe = String(pr.Name || '').toLowerCase();
            if (cmd.includes(projPath) || cmd.includes(projPath.replace(/\\/g, '/'))) {
              extPid = ownerPid;
              break;
            }
            // cmd.exe / npm, запущенные из папки проекта: проверяем и родителя
            if (exe === 'node.exe' && depth === 0) {
              // не наш ли это процесс, но из папки проекта (например, запущен вручную)
              if (cmd.includes(projPath)) {
                extPid = ownerPid;
                break;
              }
            }
            cur = pr.ParentProcessId;
          }
        }
        if (extPid) {
          if (rt.externalPid !== extPid || rt.status !== 'external') {
            rt.externalPid = extPid;
            rt.status = 'external';
            rt.portConflictPid = null;
            rt.exitCode = null;
            this.pushLog(p.id, 'sys', `Обнаружен запущенный вне панели процесс на порту ${p.port} (PID ${extPid}). Логи недоступны.`);
            this.emitState(p.id);
            changed = true;
          }
        } else {
          if (rt.status === 'external') {
            const oldExt = rt.externalPid;
            rt.status = 'stopped';
            rt.externalPid = null;
            rt.cpu = 0;
            rt.mem = 0;
            rt.history = [];
            this.prevCpu.delete(`ext-${oldExt}`);
            this.pushLog(p.id, 'sys', 'Внешний процесс больше не слушает порт');
            this.emitState(p.id);
            changed = true;
          } else if (ownerPid && rt.portConflictPid !== ownerPid) {
            rt.portConflictPid = ownerPid;
            this.emitState(p.id);
            changed = true;
          } else if (!ownerPid && rt.portConflictPid) {
            rt.portConflictPid = null;
            this.emitState(p.id);
            changed = true;
          }
        }

        // Метрики внешнего процесса (запущен вне панели)
        if (rt.externalPid && rt.status === 'external') {
          const stats = this.measureTree(rt.externalPid, `ext-${rt.externalPid}`, byPid, children, now);
          rt.cpu = stats.cpu;
          rt.mem = stats.mem;
          rt.history.push({ t: now, cpu: rt.cpu, mem: rt.mem });
          if (rt.history.length > HISTORY_LEN) rt.history.splice(0, rt.history.length - HISTORY_LEN);
          metricsPayload[p.id] = { cpu: rt.cpu, mem: rt.mem, point: { t: now, cpu: rt.cpu, mem: rt.mem } };
        }
      }
    }

    if (Object.keys(metricsPayload).length || changed) {
      this.emit('metrics', { at: now, projects: metricsPayload });
    }
  }

  measureTree(rootPid, key, byPid, children, now) {
    const stack = [rootPid];
    const seen = new Set();
    let mem = 0;
    let cpuTime = 0;
    while (stack.length) {
      const pid = stack.pop();
      if (seen.has(pid)) continue;
      seen.add(pid);
      const pr = byPid.get(pid);
      if (pr) {
        mem += Number(pr.WorkingSetSize) || 0;
        cpuTime += (Number(pr.KernelModeTime) || 0) + (Number(pr.UserModeTime) || 0);
      }
      for (const c of children.get(pid) || []) stack.push(c);
    }
    const prev = this.prevCpu.get(key);
    let cpu = 0;
    if (prev && cpuTime >= prev.time) {
      const dt = (now - prev.at) / 1000;
      const dTime = cpuTime - prev.time; // 100ns units
      if (dt > 0.2) cpu = Math.min(100, (dTime / 1e7 / dt / CORES) * 100);
    }
    this.prevCpu.set(key, { time: cpuTime, at: now });
    return { cpu: Math.round(cpu * 10) / 10, mem: Math.round(mem / 1024 / 1024) };
  }
}

function runPowerShell(script, timeoutMs = 8000) {
  return new Promise((resolve) => {
    if (!IS_WIN) return resolve('');
    const full = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${script}`;
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', full], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      resolve(v);
    };
    const t = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish('');
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', () => {});
    child.on('error', () => finish(''));
    child.on('exit', () => finish(out.trim()));
  });
}

export { runPowerShell };
