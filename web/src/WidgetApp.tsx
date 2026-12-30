import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertCircle, Cpu, ExternalLink, Globe, Loader2, MemoryStick, Play, RotateCw, Square } from 'lucide-react';
import { api } from './api';
import { usePanel } from './hooks/usePanel';
import type { Project } from './types';
import { formatCpu, formatMem } from './lib/format';

declare global {
  interface Window {
    widgetAPI?: { openPanel: () => void };
  }
}

const STATUS_LABEL: Record<Project['status'], string> = {
  stopped: 'Остановлен',
  starting: 'Запускается…',
  running: 'Работает',
  error: 'Ошибка',
  external: 'Вне панели',
};

function openFullPanel() {
  if (window.widgetAPI) window.widgetAPI.openPanel();
  else window.open('/', '_blank');
}

export default function WidgetApp() {
  const { me, projects, connected, reload } = usePanel();
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const errorTimer = useRef<number | null>(null);

  const showError = useCallback((text: string) => {
    setError(text);
    if (errorTimer.current) window.clearTimeout(errorTimer.current);
    errorTimer.current = window.setTimeout(() => setError(''), 5000);
  }, []);

  // Если панель ещё не поднялась после загрузки компьютера — пробуем переподключиться
  useEffect(() => {
    if (me && me.authed) return;
    const t = window.setInterval(() => reload(), 3000);
    return () => window.clearInterval(t);
  }, [me, reload]);

  const runAction = useCallback(
    async (id: string, fn: () => Promise<unknown>) => {
      setBusyIds((prev) => new Set(prev).add(id));
      try {
        await fn();
      } catch (e: any) {
        showError(e?.message || 'Не удалось выполнить действие');
      } finally {
        setBusyIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [showError],
  );

  if (!me || !me.authed) {
    return (
      <div className="h-screen w-screen p-2">
        <div className="flex h-full flex-col items-center justify-center rounded-[18px] border border-ink-600/80 bg-ink-850 px-5 text-center shadow-[0_16px_40px_-18px_rgba(0,0,0,0.9)]">
          <div className="mb-2.5 flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-wine-500 to-wine-700 ring-1 ring-wine-400/30">
            <Activity size={18} className="text-white" strokeWidth={2.2} />
          </div>
          {me ? (
            <>
              <div className="text-[13px] font-semibold text-ink-100">Панель недоступна</div>
              <div className="mt-1 text-[11px] leading-relaxed text-ink-400">Подключение восстановится автоматически, как только панель запустится</div>
              <button
                onClick={() => reload()}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-ink-600 bg-ink-800 px-3 py-1.5 text-[11px] text-ink-200 transition-colors hover:border-ink-500 hover:text-ink-100"
              >
                <RotateCw size={12} /> Повторить
              </button>
            </>
          ) : (
            <div className="mt-2 flex items-center gap-2 text-[11px] text-ink-400">
              <Loader2 size={13} className="animate-spin" /> Подключение…
            </div>
          )}
        </div>
      </div>
    );
  }

  const running = projects.filter((p) => ['running', 'starting', 'external'].includes(p.status));
  const totalCpu = running.reduce((s, p) => s + (p.cpu || 0), 0);
  const totalMem = running.reduce((s, p) => s + (p.mem || 0), 0);

  return (
    <div className="h-screen w-screen p-2">
      <div className="relative flex h-full flex-col overflow-hidden rounded-[18px] border border-ink-600/80 bg-ink-850 shadow-[0_16px_40px_-18px_rgba(0,0,0,0.9)]">
        {/* Шапка — за неё можно перетаскивать виджет */}
        <div className="widget-drag flex shrink-0 items-center gap-2 border-b border-ink-600/60 px-3 py-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-wine-500 to-wine-700 shadow-[0_6px_18px_-8px_rgba(166,43,62,0.9)] ring-1 ring-wine-400/30">
            <Activity size={15} className="text-white" strokeWidth={2.3} />
          </div>
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="text-[13px] font-semibold tracking-[-0.01em] text-ink-100">Панель</span>
            <span className={`h-1.5 w-1.5 self-center rounded-full ${connected ? 'bg-ok-500' : 'bg-warn-500 animate-pulse'}`} title={connected ? 'На связи' : 'Переподключение…'} />
          </div>
          <div className="ml-auto flex items-center gap-2 text-[11px] tabular-nums">
            <span className="rounded-md border border-ink-600/80 bg-ink-800 px-1.5 py-0.5 text-ink-300">
              <span className="font-semibold text-ink-100">{running.length}</span>
              <span className="text-ink-500"> / {projects.length}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-ink-400">
              <Cpu size={11} className="text-wine-400" />
              <span className="text-ink-200">{formatCpu(totalCpu)}</span>
            </span>
            <span className="inline-flex items-center gap-1 text-ink-400">
              <MemoryStick size={11} className="text-ok-400" />
              <span className="text-ink-200">{running.length ? formatMem(totalMem) : '0 МБ'}</span>
            </span>
            <button
              onClick={openFullPanel}
              title="Открыть полную версию в браузере (логи, настройки, добавление проектов)"
              className="widget-nodrag ml-0.5 inline-flex h-7 w-7 items-center justify-center rounded-lg border border-ink-600 bg-ink-800 text-ink-300 transition-colors hover:border-ink-500 hover:bg-ink-700 hover:text-ink-100"
            >
              <ExternalLink size={13} />
            </button>
          </div>
        </div>

        {/* Список проектов — без логов */}
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2.5 py-2.5">
          {projects.length === 0 ? (
            <div className="flex h-full items-center justify-center px-4 text-center text-[11px] leading-relaxed text-ink-400">
              Проектов пока нет. Добавьте их в полной версии панели.
            </div>
          ) : (
            projects.map((p) => {
              const active = p.status === 'running' || p.status === 'starting' || p.status === 'external';
              const isRunning = p.status === 'running' || p.status === 'external';
              const busy = busyIds.has(p.id);
              const canStart = (p.status === 'stopped' || p.status === 'error') && !p.portConflictPid;
              const dotClass =
                p.status === 'running'
                  ? 'bg-ok-500 animate-pulse-dot'
                  : p.status === 'starting'
                    ? 'bg-warn-500 animate-pulse-dot'
                    : p.status === 'external'
                      ? 'bg-warn-500'
                      : p.status === 'error'
                        ? 'bg-wine-400'
                        : 'bg-ink-400';
              const meta =
                p.status === 'error'
                  ? `Ошибка${p.exitCode != null ? ` · код ${p.exitCode}` : ''}`
                  : p.status === 'external'
                    ? `Вне панели · ${formatCpu(p.cpu)} · ${formatMem(p.mem)}`
                    : p.status === 'starting'
                      ? `Запускается…${active ? ` · ${formatCpu(p.cpu)} · ${formatMem(p.mem)}` : ''}`
                      : p.status === 'running'
                        ? `Работает · ${formatCpu(p.cpu)} · ${formatMem(p.mem)}`
                        : p.portConflictPid
                          ? `Порт ${p.port} занят другим процессом`
                          : `Остановлен · порт ${p.port}`;

              return (
                <div key={p.id} className="flex items-center gap-2 rounded-xl border border-ink-600/70 bg-ink-800/80 px-2.5 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${dotClass}`} />
                      <span className="truncate text-[13px] font-medium leading-tight text-ink-100" title={p.path}>
                        {p.name}
                      </span>
                    </div>
                    <div
                      className={`mt-1 truncate pl-[14px] text-[11px] leading-tight tabular-nums ${
                        p.status === 'error' ? 'text-wine-300' : p.portConflictPid && !active ? 'text-warn-400' : 'text-ink-400'
                      }`}
                    >
                      {meta}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {canStart && (
                      <button
                        onClick={() => runAction(p.id, () => api.start(p.id))}
                        disabled={busy}
                        className="inline-flex h-7 items-center gap-1 rounded-lg bg-wine-600 px-2.5 text-[11px] font-medium text-white shadow-[0_6px_16px_-8px_rgba(166,43,62,1)] transition-all hover:bg-wine-500 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-60"
                        title="Запустить проект"
                      >
                        {busy ? <Loader2 size={12} className="animate-spin" /> : <Play size={11} fill="currentColor" />}
                        Запустить
                      </button>
                    )}
                    {active && (
                      <>
                        <button
                          onClick={() => runAction(p.id, () => api.stop(p.id))}
                          disabled={busy}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-wine-500/50 bg-wine-600/12 px-2.5 text-[11px] font-medium text-wine-200 transition-all hover:bg-wine-600/25 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-60"
                          title="Остановить проект"
                        >
                          {busy ? <Loader2 size={12} className="animate-spin" /> : <Square size={9} fill="currentColor" />}
                          Стоп
                        </button>
                        <button
                          onClick={() => runAction(p.id, () => api.restart(p.id))}
                          disabled={busy}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-ink-600 bg-ink-850 text-ink-300 transition-colors hover:border-ink-500 hover:bg-ink-700 hover:text-ink-100 disabled:opacity-60"
                          title="Перезапустить"
                        >
                          <RotateCw size={12} />
                        </button>
                      </>
                    )}
                    {isRunning && (
                      <a
                        href={p.resolvedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-ink-600 bg-ink-850 text-ink-300 transition-colors hover:border-ink-500 hover:bg-ink-700 hover:text-ink-100"
                        title={`Открыть локально: ${p.resolvedUrl}`}
                      >
                        <ExternalLink size={12} />
                      </a>
                    )}
                    {isRunning && p.publicUrl && (
                      <a
                        href={p.publicUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-ok-500/35 bg-ok-500/10 text-ok-400 transition-colors hover:bg-ok-500/20"
                        title={`Открыть из интернета: ${p.publicUrl}`}
                      >
                        <Globe size={12} />
                      </a>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {error && (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 flex items-start gap-1.5 rounded-lg border border-wine-500/60 bg-wine-800/95 px-2.5 py-2 text-[11px] leading-snug text-wine-100 shadow-xl">
            <AlertCircle size={13} className="mt-px shrink-0 text-wine-300" />
            <span className="min-w-0 break-words">{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
