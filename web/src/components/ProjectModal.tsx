import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, FolderOpen, Info, Loader2, ScanSearch, X } from 'lucide-react';
import { api } from '../api';
import type { DetectResult, Project } from '../types';

const PUBLIC_PORTS = [8443, 10000];

interface Props {
  open: boolean;
  mode: 'add' | 'edit';
  project: Project | null;
  projects: Project[];
  local: boolean;
  onClose: () => void;
  onSaved: (project: Project, mode: 'add' | 'edit') => void;
}

function envToText(env: Record<string, string> | undefined): string {
  if (!env) return '';
  return Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

function textToEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return out;
}

export function ProjectModal({ open, mode, project, projects, local, onClose, onSaved }: Props) {
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  const [command, setCommand] = useState('');
  const [port, setPort] = useState('');
  const [url, setUrl] = useState('');
  const [envText, setEnvText] = useState('');
  const [publicEnabled, setPublicEnabled] = useState(false);
  const [publicPort, setPublicPort] = useState<number | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [scripts, setScripts] = useState<Record<string, string>>({});
  const [description, setDescription] = useState('');
  const [detected, setDetected] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const pathRef = useRef<HTMLInputElement>(null);
  const usedPublicPorts = new Set(
    projects.filter((x) => x.id !== project?.id && x.publicEnabled && x.publicPort).map((x) => Number(x.publicPort)),
  );
  const freePublicPorts = PUBLIC_PORTS.filter((pt) => !usedPublicPorts.has(pt));

  useEffect(() => {
    if (!open) return;
    setError('');
    setNotes([]);
    setScripts({});
    setDescription('');
    setDetected(false);
    setDetecting(false);
    setPicking(false);
    setSaving(false);
    if (mode === 'edit' && project) {
      setPath(project.path);
      setName(project.name);
      setCommand(project.command);
      setPort(String(project.port));
      setUrl(project.url || '');
      setEnvText(envToText(project.env));
      setDetected(true);
      setPublicEnabled(!!project.publicEnabled);
      setPublicPort(project.publicPort ? Number(project.publicPort) : (freePublicPorts[0] ?? null));
    } else {
      setPath('');
      setName('');
      setCommand('');
      setPort('');
      setUrl('');
      setEnvText('');
      setPublicEnabled(freePublicPorts.length > 0);
      setPublicPort(freePublicPorts[0] ?? null);
    }
    setTimeout(() => pathRef.current?.focus(), 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, project]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, onClose]);

  const runDetect = useCallback(
    async (dir?: string) => {
      const target = (dir ?? path).trim();
      if (!target) {
        setError('Сначала укажите путь к папке проекта');
        return;
      }
      setDetecting(true);
      setError('');
      try {
        const r: DetectResult = await api.detect(target);
        setPath(r.path);
        setName((prev) => (mode === 'add' || !prev ? r.name : prev));
        if (r.command) setCommand(r.command);
        if (r.suggestedPort || r.detectedPort) setPort(String(r.suggestedPort ?? r.detectedPort));
        setNotes(r.notes || []);
        setScripts(r.scripts || {});
        setDescription(r.description || '');
        setDetected(true);
      } catch (e: any) {
        setError(e.message || 'Не удалось определить проект');
        setDetected(false);
      } finally {
        setDetecting(false);
      }
    },
    [path, mode],
  );

  const handlePick = async () => {
    setPicking(true);
    setError('');
    try {
      const r = await api.pickFolder();
      if (r.path) {
        setPath(r.path);
        await runDetect(r.path);
      }
    } catch (e: any) {
      setError(e.message || 'Не удалось открыть диалог выбора папки');
    } finally {
      setPicking(false);
    }
  };

  const applyScript = (scriptName: string) => {
    const body = String(scripts[scriptName] || '');
    const isVite = /\bvite\b/.test(body);
    if (isVite && (scriptName === 'dev' || scriptName === 'preview')) {
      setCommand(`npm run ${scriptName} -- --port {port} --strictPort`);
    } else if (scriptName === 'start') {
      setCommand('npm start');
    } else {
      setCommand(`npm run ${scriptName}`);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const portNum = Number(port);
    if (!name.trim()) return setError('Укажите название проекта');
    if (!path.trim()) return setError('Укажите путь к папке проекта');
    if (!command.trim()) return setError('Укажите команду запуска');
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return setError('Порт должен быть числом от 1 до 65535');
    if (publicEnabled && !publicPort) return setError('Выберите публичный порт для доступа из интернета');
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        path: path.trim(),
        command: command.trim(),
        port: portNum,
        url: url.trim(),
        env: textToEnv(envText),
        publicEnabled,
        publicPort: publicEnabled ? publicPort : null,
      };
      const saved: Project = mode === 'edit' && project ? await api.updateProject(project.id, payload) : await api.addProject(payload);
      onSaved(saved, mode);
    } catch (err: any) {
      setError(err.message || 'Не удалось сохранить проект');
    } finally {
      setSaving(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-black/65 backdrop-blur-sm p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && !saving && onClose()}>
      <form
        onSubmit={handleSubmit}
        className="animate-modal-in relative my-auto w-full max-w-xl rounded-2xl border border-ink-600 bg-ink-800 shadow-[0_40px_120px_-30px_rgba(0,0,0,1)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-ink-600/70 px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-lg font-semibold tracking-[-0.01em] text-ink-100">{mode === 'edit' ? 'Настройки проекта' : 'Новый проект'}</h2>
            <p className="mt-0.5 text-xs text-ink-400">
              {mode === 'edit' ? 'Изменения можно вносить, пока проект остановлен' : 'Укажите папку — панель сама подберёт команду запуска и порт'}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-700 hover:text-ink-100 transition-colors">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5 sm:px-6">
          {/* Путь */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-ink-300">Папка проекта</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                ref={pathRef}
                value={path}
                onChange={(e) => {
                  setPath(e.target.value);
                  setDetected(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    runDetect();
                  }
                }}
                placeholder="C:\Users\olegg\Projects\my-app"
                className="input-base flex-1 font-mono text-[12px]"
                spellCheck={false}
              />
              <div className="flex gap-2">
                {local && (
                  <button
                    type="button"
                    onClick={handlePick}
                    disabled={picking || detecting}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-850 px-3 py-2 text-xs font-medium text-ink-200 hover:border-ink-500 hover:bg-ink-700 transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {picking ? <Loader2 size={14} className="animate-spin" /> : <FolderOpen size={14} />}
                    Выбрать…
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => runDetect()}
                  disabled={detecting || picking}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-wine-600/50 bg-wine-600/15 px-3 py-2 text-xs font-medium text-wine-200 hover:bg-wine-600/25 hover:border-wine-500/70 transition-colors disabled:opacity-50 whitespace-nowrap"
                >
                  {detecting ? <Loader2 size={14} className="animate-spin" /> : <ScanSearch size={14} />}
                  Определить
                </button>
              </div>
            </div>
            {local && <p className="mt-1.5 text-[11px] text-ink-400">«Выбрать…» откроет системный диалог на этом компьютере.</p>}
          </div>

          {description && <p className="rounded-lg border border-ink-600/60 bg-ink-850/60 px-3 py-2 text-xs text-ink-300">{description}</p>}

          {detected && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_120px]">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-300">Название</label>
                <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Мой проект" className="input-base" />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-300">Порт</label>
                <input
                  value={port}
                  onChange={(e) => setPort(e.target.value.replace(/[^\d]/g, '').slice(0, 5))}
                  inputMode="numeric"
                  placeholder="5173"
                  className="input-base font-mono tabular-nums"
                />
              </div>
            </div>
          )}

          {detected && (
            <>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-300">Команда запуска</label>
                <input
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  placeholder="npm run dev -- --port {port} --strictPort"
                  className="input-base font-mono text-[12px]"
                  spellCheck={false}
                />
                <p className="mt-1.5 text-[11px] text-ink-400">
                  <code className="rounded bg-ink-900 px-1 py-0.5 font-mono text-wine-300">{'{port}'}</code> подставится автоматически. Переменная{' '}
                  <code className="rounded bg-ink-900 px-1 py-0.5 font-mono text-wine-300">PORT</code> тоже передаётся процессу.
                </p>
                {Object.keys(scripts).length > 0 && (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-ink-400">Скрипты package.json:</span>
                    {Object.keys(scripts).map((s) => {
                      const body = String(scripts[s] || '');
                      const isVite = /\bvite\b/.test(body);
                      const cmd =
                        isVite && (s === 'dev' || s === 'preview')
                          ? `npm run ${s} -- --port {port} --strictPort`
                          : s === 'start'
                            ? 'npm start'
                            : `npm run ${s}`;
                      const activeScript = command === cmd;
                      return (
                        <button
                          key={s}
                          type="button"
                          onClick={() => applyScript(s)}
                          className={`rounded-md border px-1.5 py-0.5 font-mono text-[11px] transition-colors ${
                            activeScript
                              ? 'border-wine-500/60 bg-wine-600/20 text-wine-200'
                              : 'border-ink-600 bg-ink-850 text-ink-300 hover:border-ink-500 hover:text-ink-100'
                          }`}
                          title={body}
                        >
                          {s}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-300">
                  Адрес в браузере <span className="font-normal text-ink-400">(необязательно)</span>
                </label>
                <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={`http://localhost:${port || '5173'}`} className="input-base font-mono text-[12px]" spellCheck={false} />
                <p className="mt-1.5 text-[11px] text-ink-400">Если пусто — используется http://localhost:порт. Можно указать путь, например с {'{port}'}.</p>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-ink-300">
                  Переменные окружения <span className="font-normal text-ink-400">(необязательно, по одной KEY=VALUE на строку)</span>
                </label>
                <textarea
                  value={envText}
                  onChange={(e) => setEnvText(e.target.value)}
                  rows={2}
                  placeholder="NODE_ENV=development"
                  className="input-base font-mono text-[12px] resize-y"
                  spellCheck={false}
                />
              </div>

              {/* Публикация в интернете */}
              <div className="rounded-xl border border-ink-600/70 bg-ink-850/50 px-3.5 py-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-ink-200">Доступ из интернета</div>
                    <div className="mt-0.5 text-[11px] leading-relaxed text-ink-400">
                      Публичная HTTPS-ссылка через Tailscale Funnel — откроется после запуска проекта. Без пароля.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={publicEnabled}
                    disabled={!publicEnabled && freePublicPorts.length === 0}
                    onClick={() => {
                      const next = !publicEnabled;
                      setPublicEnabled(next);
                      if (next && !publicPort) setPublicPort(freePublicPorts[0] ?? null);
                    }}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-40 disabled:pointer-events-none ${
                      publicEnabled ? 'border-wine-500/60 bg-wine-600' : 'border-ink-600 bg-ink-700'
                    }`}
                    title={publicEnabled ? 'Выключить доступ из интернета' : 'Включить доступ из интернета'}
                  >
                    <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-ink-900 shadow transition-transform ${publicEnabled ? 'translate-x-6' : 'translate-x-1'}`} />
                  </button>
                </div>
                {publicEnabled && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <span className="text-[11px] text-ink-400">Публичный порт:</span>
                    {[...new Set([...freePublicPorts, ...(publicPort ? [publicPort] : [])])]
                      .sort((a, b) => a - b)
                      .map((pt) => (
                        <button
                          key={pt}
                          type="button"
                          onClick={() => setPublicPort(pt)}
                          className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                            publicPort === pt
                              ? 'border-wine-500/60 bg-wine-600/20 text-wine-200'
                              : 'border-ink-600 bg-ink-900 text-ink-300 hover:border-ink-500 hover:text-ink-100'
                          }`}
                        >
                          {pt}
                        </button>
                      ))}
                    <span className="text-[11px] text-ink-400">
                      → <span className="font-mono text-ink-300">https://…ts.net:{publicPort}</span>
                    </span>
                  </div>
                )}
                {!publicEnabled && freePublicPorts.length === 0 && (
                  <div className="mt-2 text-[11px] text-warn-400">Свободных публичных портов нет: 8443 и 10000 заняты другими проектами.</div>
                )}
              </div>
            </>
          )}

          {notes.length > 0 && (
            <div className="rounded-xl border border-ink-600/70 bg-ink-850/70 px-3.5 py-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-ink-400">
                <Info size={12} /> Что определено
              </div>
              <ul className="space-y-1 text-xs text-ink-300">
                {notes.map((n, i) => (
                  <li key={i} className="flex gap-2">
                    <Check size={13} className="mt-0.5 shrink-0 text-ok-500" />
                    <span>{n}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-wine-600/50 bg-wine-600/12 px-3 py-2 text-xs text-wine-200">{error}</div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-ink-600/70 px-5 py-4 sm:px-6">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-lg border border-ink-600 px-4 py-2 text-sm text-ink-300 hover:bg-ink-700 hover:text-ink-100 transition-colors disabled:opacity-50">
            Отмена
          </button>
          <button
            type="submit"
            disabled={saving || !detected}
            className="inline-flex items-center gap-2 rounded-lg bg-wine-600 px-4 py-2 text-sm font-medium text-white shadow-[0_10px_26px_-12px_rgba(166,43,62,1)] transition-all hover:bg-wine-500 active:scale-[0.98] disabled:opacity-45 disabled:pointer-events-none"
          >
            {saving && <Loader2 size={15} className="animate-spin" />}
            {mode === 'edit' ? 'Сохранить' : 'Добавить проект'}
          </button>
        </div>
      </form>
    </div>
  );
}
