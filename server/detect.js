import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const IS_WIN = process.platform === 'win32';
let pickFolderSessionCache = null;

export async function detectProject(rawPath, manager) {
  const dir = String(rawPath || '').trim().replace(/^"|"$/g, '');
  if (!dir) throw new Error('Укажите путь к папке проекта');
  if (!path.isAbsolute(dir)) throw new Error('Путь должен быть абсолютным, например C:\\Users\\olegg\\Projects\\my-app');
  if (!fs.existsSync(dir)) throw new Error(`Папка не найдена: ${dir}`);
  if (!fs.statSync(dir).isDirectory()) throw new Error('Указанный путь — не папка');

  const result = {
    path: dir,
    name: path.basename(dir),
    command: '',
    detectedPort: null,
    suggestedPort: null,
    script: null,
    packageName: '',
    description: '',
    scripts: {},
    hasPackageJson: false,
    supportsPortEnv: false,
    notes: [],
  };

  const pkgFile = path.join(dir, 'package.json');
  if (fs.existsSync(pkgFile)) {
    result.hasPackageJson = true;
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
      result.packageName = pkg.name || '';
      result.description = pkg.description || '';
      result.scripts = pkg.scripts || {};
      if (pkg.name && !/^(my-|app$|project$)/i.test(pkg.name)) {
        result.name = prettifyName(pkg.name);
      }
    } catch (e) {
      result.notes.push('package.json найден, но не читается: ' + e.message);
    }
  } else {
    result.notes.push('package.json не найден — команду запуска нужно указать вручную');
  }

  const scripts = result.scripts;
  const preferred = ['dev', 'start', 'serve', 'preview'].find((s) => scripts[s]);
  if (preferred) {
    result.script = preferred;
    const scriptBody = String(scripts[preferred]);
    const isVite = /\bvite\b/.test(scriptBody) || fs.existsSync(path.join(dir, 'vite.config.ts')) || fs.existsSync(path.join(dir, 'vite.config.js'));
    if (isVite && (preferred === 'dev' || preferred === 'preview')) {
      result.command = `npm run ${preferred} -- --port {port} --strictPort`;
    } else if (preferred === 'start') {
      result.command = 'npm start';
    } else {
      result.command = `npm run ${preferred}`;
    }
  } else if (fs.existsSync(path.join(dir, 'server.js'))) {
    result.command = 'node server.js';
    result.notes.push('package.json без скриптов — запуск через node server.js');
  }

  // Поддержка PORT из окружения
  for (const f of ['server.js', 'server.mjs', 'index.js', 'app.js']) {
    const fp = path.join(dir, f);
    if (fs.existsSync(fp)) {
      try {
        const src = fs.readFileSync(fp, 'utf8').slice(0, 20000);
        if (/process\.env\.PORT/.test(src)) result.supportsPortEnv = true;
      } catch {}
    }
  }

  // Поиск порта в конфигах
  let port = null;
  for (const f of ['vite.config.ts', 'vite.config.js', 'vite.config.mjs']) {
    const fp = path.join(dir, f);
    if (fs.existsSync(fp)) {
      try {
        const src = fs.readFileSync(fp, 'utf8');
        const m = src.match(/\bport\s*:\s*(\d{2,5})/);
        if (m) port = Number(m[1]);
      } catch {}
    }
  }
  if (!port) {
    for (const f of ['server.js', 'server.mjs', 'index.js', 'app.js']) {
      const fp = path.join(dir, f);
      if (fs.existsSync(fp)) {
        try {
          const src = fs.readFileSync(fp, 'utf8').slice(0, 20000);
          const m = src.match(/process\.env\.PORT\s*\)\s*\|\|\s*(\d{2,5})/) || src.match(/\.listen\(\s*(\d{2,5})/);
          if (m) port = Number(m[1]);
        } catch {}
      }
    }
  }
  if (!port) {
    for (const body of Object.values(scripts)) {
      const m = String(body).match(/(?:--port|-p)\s+(\d{2,5})/);
      if (m) {
        port = Number(m[1]);
        break;
      }
    }
  }
  if (!port) port = 5173;
  result.detectedPort = port;

  // Свободный порт: не занят другими проектами панели и не слушается системой
  const used = new Set(manager.config.projects.map((p) => Number(p.port)));
  let candidate = port;
  for (let i = 0; i < 100; i++) {
    if (!used.has(candidate) && !(await manager.isPortListening(candidate))) break;
    candidate++;
  }
  result.suggestedPort = candidate;
  if (candidate !== port) result.notes.push(`Порт ${port} занят, предложен свободный ${candidate}`);

  if (result.command.includes('{port}')) {
    result.notes.push('Команда использует {port} — порт подставится при запуске');
  } else if (result.supportsPortEnv) {
    result.notes.push('Проект читает PORT из переменных окружения — порт будет передан автоматически');
  } else if (result.command) {
    result.notes.push('Проверьте, что проект действительно слушает указанный порт');
  }

  return result;
}

function prettifyName(name) {
  const cleaned = name.replace(/^@[^/]+\//, '').replace(/[-_]+/g, ' ').trim();
  if (!cleaned) return name;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

// Нативный диалог выбора папки Windows (только для локального клиента).
// В фоновой сессии (задача планировщика / служба) окно некому показать — сразу сообщаем об этом.
export async function pickFolder() {
  if (!IS_WIN) return Promise.reject(new Error('Выбор папки доступен только в Windows'));
  // Диалог возможен только в интерактивной сессии пользователя (не в сессии 0 службы/планировщика)
  if (!pickFolderSessionCache) {
    pickFolderSessionCache = await new Promise((resolve) => {
      try {
        const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${process.pid}).SessionId`], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
        let out = '';
        p.stdout.on('data', (d) => (out += d));
        p.on('exit', () => resolve(parseInt(out.trim(), 10)));
        p.on('error', () => resolve(-1));
      } catch {
        resolve(-1);
      }
    });
  }
  if (pickFolderSessionCache === 0) {
    throw new Error('Панель запущена в фоновом режиме (автозагрузка) — системный диалог недоступен. Введите путь к папке вручную.');
  }
  return pickFolderDialog();
}

function pickFolderDialog() {
  return new Promise((resolve, reject) => {
    const script = `
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = 'CenterScreen'
$owner.ShowInTaskbar = $false
$owner.Opacity = 0
$owner.Width = 1; $owner.Height = 1
$owner.Show()
$d = New-Object System.Windows.Forms.FolderBrowserDialog
$d.Description = 'Выберите папку проекта'
$d.ShowNewFolderButton = $false
if ($d.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($d.SelectedPath) }
$owner.Close()
`;
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
      windowsHide: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => (out += d));
    const t = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      reject(new Error('Диалог выбора папки не отвечает'));
    }, 5 * 60 * 1000);
    child.on('error', (e) => {
      clearTimeout(t);
      reject(e);
    });
    child.on('exit', () => {
      clearTimeout(t);
      const p = out.trim();
      if (!p) return resolve('');
      resolve(p);
    });
  });
}
