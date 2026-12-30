import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Cpu,
  ExternalLink,
  FolderOpen,
  Globe,
  Loader2,
  MemoryStick,
  MoreHorizontal,
  Pencil,
  Play,
  RotateCw,
  Square,
  Trash2,
} from 'lucide-react';
import type { Project, ProjectStatus } from '../types';
import { formatCpu, formatMem, formatUptime } from '../lib/format';
import { Sparkline } from './Sparkline';
import { Terminal } from './Terminal';

interface Props {
  project: Project;
  busy: boolean;
  index: number;
  onStart: () => void;
  onStop: () => void;
  onRestart: () => void;
  onClearLogs: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

const STATUS: Record<ProjectStatus, { label: string; dot: string; pill: string }> = {
  stopped: {
    label: 'Остановлен',
    dot: 'bg-ink-400',
    pill: 'bg-ink-700/60 border-ink-600 text-ink-300',
  },
  starting: {
    label: 'Запускается',
    dot: 'bg-warn-500 animate-pulse-dot',
    pill: 'bg-warn-500/10 border-warn-500/35 text-warn-400',
  },
  running: {
    label: 'Работает',
    dot: 'bg-ok-500 animate-pulse-dot',
    pill: 'bg-ok-500/10 border-ok-500/35 text-ok-400',
  },
  error: {
    label: 'Ошибка',
    dot: 'bg-wine-400',
    pill: 'bg-wine-600/20 border-wine-500/45 text-wine-200',
  },
  external: {
    label: 'Запущен вне панели',
    dot: 'bg-warn-500 animate-pulse-dot',
    pill: 'bg-warn-500/10 border-warn-500/35 text-warn-400',
  },
};

export function ProjectCard({ project: p, busy, index, onStart, onStop, onRestart, onClearLogs, onEdit, onDelete }: Props) {
  const [logsOpen, setLogsOpen] = useState(true);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copiedPublic, setCopiedPublic] = useState(false);
  const [, setTick] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);

  const st = STATUS[p.status];
  const active = p.status === 'running' || p.status === 'starting' || p.status === 'external';
  const isRunning = p.status === 'running' || p.status === 'external';
  const hasTerminal = active || (p.logs && p.logs.length > 0);

  useEffect(() => {
    if (!p.startedAt) return;
    const t = setInterval(() => setTick((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, [p.startedAt]);

  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', handler);
    return () => window.removeEventListener('mousedown', handler);
  }, [menuOpen]);

  const uptime = p.startedAt ? formatUptime(Date.now() - p.startedAt) : null;
  const cpuHistory = (p.history || []).map((h) => h.cpu);
  const memHistory = (p.history || []).map((h) => h.mem);
  const canStart = (p.status === 'stopped' || p.status === 'error') && !p.portConflictPid;
  const canStop = active;
  const canRestart = active;

  return (
    <article
      className="animate-fade-up group relative flex flex-col rounded-2xl border border-ink-600/70 bg-ink-800/75 backdrop-blur-sm shadow-[0_18px_50px_-24px_rgba(0,0,0,0.9)] transition-colors hover:border-ink-500/80 overflow-hidden"
      style={{ animationDelay: `${Math.min(index, 6) * 50}ms` }}
    >
      {/* тонкая бургунди-полоска у запущенных */}
      <div
        className={`absolute inset-x-0 top-0 h-px transition-opacity duration-300 ${
          p.status === 'running' || p.status === 'external'
            ? 'opacity-100 bg-gradient-to-r from-transparent via-wine-500/80 to-transparent'
            : 'opacity-0'
        }`}
      />

      <div className="p-5 pb-4">
        {/* Заголовок */}
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${st.dot}`} />
              <h3 className="truncate text-[17px] font-semibold tracking-[-0.01em] text-ink-100">{p.name}</h3>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 pl-[20px] text-xs text-ink-400">
              <FolderOpen size={12} className="shrink-0" />
              <span className="truncate font-mono text-[11px]" title={p.path}>
                {p.path}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap ${st.pill}`}>
              {p.status === 'starting' && <Loader2 size={11} className="animate-spin" />}
              {st.label}
            </span>
            <div className="relative" ref={menuRef}>
              <button
                onClick={() => setMenuOpen((v) => !v)}
                className="rounded-lg p-1.5 text-ink-400 hover:text-ink-100 hover:bg-ink-700 transition-colors"
                title="Ещё"
              >
                <MoreHorizontal size={16} />
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-full z-30 mt-1.5 w-48 overflow-hidden rounded-xl border border-ink-600 bg-ink-750 p-1 shadow-2xl animate-modal-in">
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      onEdit();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-ink-200 hover:bg-ink-700 transition-colors"
                  >
                    <Pencil size={13} /> Настройки проекта
                  </button>
                  <button
                    onClick={() => {
                      setMenuOpen(false);
                      onDelete();
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-wine-300 hover:bg-wine-600/15 transition-colors"
                  >
                    <Trash2 size={13} /> Удалить проект
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* URL / порт / аптайм */}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
          {isRunning ? (
            <a
              href={p.resolvedUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-wine-600/15 border border-wine-600/35 px-2 py-1 font-mono text-[11px] text-wine-200 hover:bg-wine-600/25 hover:border-wine-500/60 transition-colors"
            >
              <Globe size={12} />
              {p.resolvedUrl.replace(/^https?:\/\//, '')}
              <ExternalLink size={11} className="opacity-70" />
            </a>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-md border border-ink-600/70 bg-ink-850/60 px-2 py-1 font-mono text-[11px] text-ink-400">
              <Globe size={12} />
              localhost:{p.port}
            </span>
          )}
          {uptime && (
            <span className="inline-flex items-center gap-1.5 text-ink-300">
              <Clock size={12} className="text-ink-400" />
              {uptime}
            </span>
          )}
          {(p.pid || p.externalPid) && (
            <span className="text-ink-400 font-mono text-[11px]">
              PID {p.pid || p.externalPid}
              {p.status === 'external' && <span className="ml-1 font-sans">· вне панели</span>}
            </span>
          )}
        </div>

        {/* Публичная ссылка через Tailscale Funnel */}
        {p.publicUrl && (
          <div className="mt-2.5 flex items-center gap-1.5">
            <a
              href={p.publicUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-w-0 items-center gap-1.5 rounded-md border border-ok-500/35 bg-ok-500/10 px-2 py-1 font-mono text-[11px] text-ok-400 transition-colors hover:bg-ok-500/20"
              title="Открыть из интернета (без пароля)"
            >
              <Globe size={12} className="shrink-0" />
              <span className="truncate">{p.publicUrl.replace(/^https?:\/\//, '')}</span>
              <ExternalLink size={11} className="shrink-0 opacity-70" />
            </a>
            <button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(p.publicUrl);
                  setCopiedPublic(true);
                  setTimeout(() => setCopiedPublic(false), 1600);
                } catch {}
              }}
              title="Скопировать публичную ссылку"
              className="rounded-md p-1.5 text-ink-400 transition-colors hover:bg-ink-700 hover:text-ink-100"
            >
              {copiedPublic ? <Check size={13} className="text-ok-400" /> : <Copy size={13} />}
            </button>
            <span className="text-[10px] uppercase tracking-wider text-ink-400">из интернета</span>
          </div>
        )}

        {/* Метрики */}
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-ink-600/60 bg-ink-850/60 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-ink-400">
                  <Cpu size={11} /> CPU
                </div>
                <div className={`mt-0.5 whitespace-nowrap text-lg font-semibold tabular-nums leading-tight ${active ? 'text-ink-100' : 'text-ink-400'}`}>
                  {active ? formatCpu(p.cpu) : '—'}
                </div>
              </div>
              <Sparkline values={cpuHistory} color="#c04055" fill="rgba(166,43,62,0.16)" width={84} height={30} />
            </div>
          </div>
          <div className="rounded-xl border border-ink-600/60 bg-ink-850/60 px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-ink-400">
                  <MemoryStick size={11} /> Память
                </div>
                <div className={`mt-0.5 whitespace-nowrap text-lg font-semibold tabular-nums leading-tight ${active ? 'text-ink-100' : 'text-ink-400'}`}>
                  {active ? formatMem(p.mem) : '—'}
                </div>
              </div>
              <Sparkline values={memHistory} color="#63b97f" fill="rgba(78,163,106,0.14)" width={84} height={30} />
            </div>
          </div>
        </div>

        {/* Предупреждения */}
        {p.status === 'error' && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-wine-600/45 bg-wine-600/12 px-3 py-2 text-xs text-wine-200">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>
              Процесс завершился с кодом <span className="font-mono">{p.exitCode ?? '?'}</span>. Подробности — в консоли ниже.
            </span>
          </div>
        )}
        {p.portConflictPid && p.status !== 'external' && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-warn-500/35 bg-warn-500/10 px-3 py-2 text-xs text-warn-400">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>
              Порт {p.port} занят другим процессом (PID {p.portConflictPid}). Запуск недоступен, пока порт не освободится.
            </span>
          </div>
        )}
        {p.status === 'external' && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-warn-500/30 bg-warn-500/8 px-3 py-2 text-xs text-warn-400/90">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>Проект был запущен вручную, вне панели. Его можно открыть или остановить, но живые логи недоступны.</span>
          </div>
        )}

        {/* Действия */}
        <div className="mt-4 flex items-center gap-2">
          {canStart && (
            <button
              onClick={onStart}
              disabled={busy}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-wine-600 px-3.5 py-2 text-sm font-medium text-white shadow-[0_8px_24px_-10px_rgba(166,43,62,0.9)] transition-all hover:bg-wine-500 active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none"
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} fill="currentColor" />}
              Запустить
            </button>
          )}
          {canStop && (
            <button
              onClick={onStop}
              disabled={busy}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-wine-500/50 bg-wine-600/12 px-3.5 py-2 text-sm font-medium text-wine-200 transition-all hover:bg-wine-600/25 active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none"
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Square size={13} fill="currentColor" />}
              Остановить
            </button>
          )}
          {canRestart && (
            <button
              onClick={onRestart}
              disabled={busy}
              title="Перезапустить"
              className="inline-flex items-center justify-center rounded-lg border border-ink-600 bg-ink-850/70 p-2.5 text-ink-300 transition-colors hover:border-ink-500 hover:text-ink-100 hover:bg-ink-700 active:scale-[0.97] disabled:opacity-60"
            >
              <RotateCw size={15} />
            </button>
          )}
          {isRunning && (
            <a
              href={p.resolvedUrl}
              target="_blank"
              rel="noreferrer"
              title="Открыть в браузере"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-ink-600 bg-ink-850/70 px-3 py-2.5 text-sm text-ink-200 transition-colors hover:border-ink-500 hover:bg-ink-700 hover:text-ink-100"
            >
              <ExternalLink size={15} />
              <span className="hidden sm:inline">Открыть</span>
            </a>
          )}
        </div>
      </div>

      {/* Консоль */}
      {hasTerminal && (
        <Terminal
          logs={p.logs || []}
          errorCount={p.errorCount}
          open={logsOpen}
          onToggle={() => setLogsOpen((v) => !v)}
          onClear={onClearLogs}
          external={p.status === 'external'}
        />
      )}
    </article>
  );
}
