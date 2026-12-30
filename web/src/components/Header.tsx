import { Activity, Cpu, Globe, LogOut, MemoryStick, Play, Plus, Smartphone, Square, Wifi, WifiOff } from 'lucide-react';
import type { Project, SystemInfo } from '../types';
import { formatCpu, formatMem } from '../lib/format';

interface Props {
  projects: Project[];
  system: SystemInfo | null;
  connected: boolean;
  busyAll: boolean;
  onAdd: () => void;
  onPhone: () => void;
  onStartAll: () => void;
  onStopAll: () => void;
  onLogout: () => void;
}

export function Header({ projects, system, connected, busyAll, onAdd, onPhone, onStartAll, onStopAll, onLogout }: Props) {
  const running = projects.filter((p) => ['running', 'starting', 'external'].includes(p.status));
  const totalCpu = running.reduce((s, p) => s + (p.cpu || 0), 0);
  const totalMem = running.reduce((s, p) => s + (p.mem || 0), 0);
  const canStartAny = projects.some((p) => (p.status === 'stopped' || p.status === 'error') && !p.portConflictPid);
  const canStopAny = running.length > 0;

  return (
    <header className="sticky top-0 z-40 border-b border-ink-600/60 bg-ink-900/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 sm:px-6 lg:px-8">
        {/* Бренд */}
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-wine-500 to-wine-700 shadow-[0_10px_30px_-10px_rgba(166,43,62,0.9)] ring-1 ring-wine-400/30">
            <Activity size={20} className="text-white" strokeWidth={2.2} />
          </div>
          <div className="min-w-0">
            <h1 className="text-[17px] font-semibold leading-tight tracking-[-0.01em] text-ink-100">Панель управления</h1>
            <div className="flex items-center gap-1.5 text-[11px] text-ink-400">
              {connected ? <Wifi size={11} className="text-ok-500" /> : <WifiOff size={11} className="text-wine-400" />}
              <span className="truncate">
                {connected ? 'на связи' : 'переподключение…'}
                {system?.hostname ? ` · ${system.hostname}` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Сводка */}
        <div className="hidden items-center gap-2 xl:flex">
          <div className="flex items-center gap-2 rounded-xl border border-ink-600/70 bg-ink-850/70 px-3 py-1.5 text-xs">
            <span className="text-ink-400">Запущено</span>
            <span className="font-semibold tabular-nums text-ink-100">
              {running.length}
              <span className="text-ink-400 font-normal"> / {projects.length}</span>
            </span>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl border border-ink-600/70 bg-ink-850/70 px-3 py-1.5 text-xs text-ink-300">
            <Cpu size={13} className="text-wine-400" />
            <span className="tabular-nums text-ink-100 font-medium">{formatCpu(totalCpu)}</span>
          </div>
          <div className="flex items-center gap-1.5 rounded-xl border border-ink-600/70 bg-ink-850/70 px-3 py-1.5 text-xs text-ink-300">
            <MemoryStick size={13} className="text-ok-400" />
            <span className="tabular-nums text-ink-100 font-medium">{running.length ? formatMem(totalMem) : '0 МБ'}</span>
          </div>
          {system?.tunnel?.funnelOn && system.tunnel.url && (
            <a
              href={system.tunnel.url}
              target="_blank"
              rel="noreferrer"
              title={`Панель доступна из интернета: ${system.tunnel.url}`}
              className="flex items-center gap-1.5 rounded-xl border border-ok-500/35 bg-ok-500/10 px-3 py-1.5 text-xs font-medium text-ok-400 transition-colors hover:bg-ok-500/20"
            >
              <Globe size={13} />
              В сети
            </a>
          )}
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            onClick={onStartAll}
            disabled={!canStartAny || busyAll}
            title="Запустить все остановленные проекты"
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-850/70 px-3 py-2 text-xs font-medium text-ink-200 transition-colors hover:border-ink-500 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-40 disabled:pointer-events-none"
          >
            <Play size={13} fill="currentColor" />
            <span className="hidden sm:inline">Запустить все</span>
          </button>
          <button
            onClick={onStopAll}
            disabled={!canStopAny || busyAll}
            title="Остановить все запущенные проекты"
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-850/70 px-3 py-2 text-xs font-medium text-ink-200 transition-colors hover:border-wine-500/60 hover:bg-wine-600/15 hover:text-wine-200 disabled:opacity-40 disabled:pointer-events-none"
          >
            <Square size={11} fill="currentColor" />
            <span className="hidden sm:inline">Остановить все</span>
          </button>
          <button
            onClick={onPhone}
            title="Открыть панель на телефоне"
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-850/70 px-3 py-2 text-xs font-medium text-ink-200 transition-colors hover:border-ink-500 hover:bg-ink-700 hover:text-ink-100"
          >
            <span className="relative">
              <Smartphone size={14} />
              {system?.tunnel?.funnelOn && <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-ok-500 ring-2 ring-ink-850" />}
            </span>
            <span className="hidden md:inline">Телефон</span>
          </button>
          {!system?.local && (
            <button
              onClick={onLogout}
              title="Выйти"
              className="inline-flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-850/70 px-3 py-2 text-xs font-medium text-ink-300 transition-colors hover:border-ink-500 hover:text-ink-100"
            >
              <LogOut size={14} />
            </button>
          )}
          <button
            onClick={onAdd}
            className="inline-flex items-center gap-1.5 rounded-lg bg-wine-600 px-3.5 py-2 text-xs font-semibold text-white shadow-[0_10px_26px_-12px_rgba(166,43,62,1)] transition-all hover:bg-wine-500 active:scale-[0.98]"
          >
            <Plus size={15} strokeWidth={2.5} />
            <span>Добавить проект</span>
          </button>
        </div>
      </div>
    </header>
  );
}
