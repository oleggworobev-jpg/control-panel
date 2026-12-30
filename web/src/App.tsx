import { useCallback, useRef, useState } from 'react';
import { FolderPlus, Loader2, Plus } from 'lucide-react';
import { api } from './api';
import { usePanel } from './hooks/usePanel';
import type { Project } from './types';
import { Header } from './components/Header';
import { ProjectCard } from './components/ProjectCard';
import { ProjectModal } from './components/ProjectModal';
import { PhoneModal } from './components/PhoneModal';
import { LoginScreen } from './components/LoginScreen';
import { ConfirmDialog } from './components/ConfirmDialog';
import { ToastStack, type ToastItem } from './components/ToastStack';

interface ConfirmState {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
  action: () => Promise<void>;
}

export default function App() {
  const { me, projects, system, connected, logout, reload } = usePanel();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastId = useRef(0);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const [busyAll, setBusyAll] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const toast = useCallback((kind: ToastItem['kind'], text: string) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  const dismissToast = useCallback((id: number) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  const setBusy = (id: string, on: boolean) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const runAction = useCallback(
    async (id: string, fn: () => Promise<unknown>, okMsg?: string) => {
      setBusy(id, true);
      try {
        await fn();
        if (okMsg) toast('success', okMsg);
      } catch (e: any) {
        toast('error', e?.message || 'Не удалось выполнить действие');
      } finally {
        setBusy(id, false);
      }
    },
    [toast],
  );

  const handleStop = (p: Project) => {
    if (p.status === 'external') {
      setConfirm({
        title: `Остановить «${p.name}»?`,
        message: `Проект запущен вне панели (PID ${p.externalPid}). Процесс будет завершён, порт ${p.port} освободится.`,
        confirmLabel: 'Остановить',
        danger: true,
        action: () => runAction(p.id, () => api.stop(p.id), `«${p.name}» остановлен`),
      });
      return;
    }
    runAction(p.id, () => api.stop(p.id));
  };

  const handleDelete = (p: Project) => {
    setConfirm({
      title: `Удалить «${p.name}» из панели?`,
      message: 'Проект исчезнет из списка, его логи будут очищены. Файлы на диске не затрагиваются. Если проект запущен, он будет остановлен.',
      confirmLabel: 'Удалить',
      danger: true,
      action: async () => {
        await api.deleteProject(p.id);
        toast('success', `Проект «${p.name}» удалён из панели`);
      },
    });
  };

  const handleConfirm = async () => {
    if (!confirm) return;
    setConfirmBusy(true);
    try {
      await confirm.action();
      setConfirm(null);
    } catch (e: any) {
      toast('error', e?.message || 'Не удалось выполнить действие');
      setConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const handleStartAll = async () => {
    setBusyAll(true);
    try {
      await api.startAll();
      toast('info', 'Запуск всех остановленных проектов…');
    } catch (e: any) {
      toast('error', e?.message || 'Не удалось запустить проекты');
    } finally {
      setBusyAll(false);
    }
  };

  const handleStopAll = async () => {
    setBusyAll(true);
    try {
      await api.stopAll();
      toast('info', 'Все проекты остановлены');
    } catch (e: any) {
      toast('error', e?.message || 'Не удалось остановить проекты');
    } finally {
      setBusyAll(false);
    }
  };

  if (!me) {
    return (
      <div className="flex min-h-full items-center justify-center">
        <Loader2 size={26} className="animate-spin text-wine-400" />
      </div>
    );
  }

  if (!me.authed) {
    return <LoginScreen me={me} onAuthed={reload} />;
  }

  return (
    <div className="flex min-h-full flex-col">
      <Header
        projects={projects}
        system={system}
        connected={connected}
        busyAll={busyAll}
        onAdd={() => setAddOpen(true)}
        onPhone={() => setPhoneOpen(true)}
        onStartAll={handleStartAll}
        onStopAll={handleStopAll}
        onLogout={logout}
      />

      <main className="mx-auto w-full max-w-[1500px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
        {projects.length === 0 ? (
          <div className="animate-fade-up mx-auto mt-10 flex max-w-md flex-col items-center rounded-2xl border border-dashed border-ink-600 bg-ink-800/50 px-6 py-12 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-ink-600 bg-ink-850 text-wine-400">
              <FolderPlus size={26} />
            </div>
            <h2 className="text-lg font-semibold text-ink-100">Пока нет ни одного проекта</h2>
            <p className="mt-1.5 text-sm text-ink-400">
              Добавьте папку с проектом — панель сама найдёт команду запуска, назначит порт и покажет логи.
            </p>
            <button
              onClick={() => setAddOpen(true)}
              className="mt-6 inline-flex items-center gap-2 rounded-lg bg-wine-600 px-4 py-2.5 text-sm font-medium text-white shadow-[0_10px_26px_-12px_rgba(166,43,62,1)] transition-all hover:bg-wine-500 active:scale-[0.98]"
            >
              <Plus size={16} /> Добавить первый проект
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-2">
            {projects.map((p, i) => (
              <ProjectCard
                key={p.id}
                project={p}
                index={i}
                busy={busyIds.has(p.id)}
                onStart={() => runAction(p.id, () => api.start(p.id))}
                onStop={() => handleStop(p)}
                onRestart={() => runAction(p.id, () => api.restart(p.id))}
                onClearLogs={() => runAction(p.id, () => api.clearLogs(p.id))}
                onEdit={() => setEditing(p)}
                onDelete={() => handleDelete(p)}
              />
            ))}
          </div>
        )}
      </main>

      <footer className="mx-auto flex w-full max-w-[1500px] flex-wrap justify-between gap-x-4 gap-y-1 px-4 pb-6 text-[11px] text-ink-400 sm:px-6 lg:px-8">
        <span>Метрики обновляются каждые 2 секунды · логи хранятся в памяти и в data/logs</span>
        {system && (
          <span>
            Порт панели {system.panelPort} · {system.cores} ядер · {Math.round(system.totalMemMB / 1024)} ГБ ОЗУ
          </span>
        )}
      </footer>

      <ProjectModal
        open={addOpen}
        mode="add"
        project={null}
        projects={projects}
        local={!!system?.local}
        onClose={() => setAddOpen(false)}
        onSaved={(p) => {
          setAddOpen(false);
          toast('success', `Проект «${p.name}» добавлен`);
        }}
      />
      <ProjectModal
        open={!!editing}
        mode="edit"
        project={editing}
        projects={projects}
        local={!!system?.local}
        onClose={() => setEditing(null)}
        onSaved={(p) => {
          setEditing(null);
          toast('success', `Настройки «${p.name}» сохранены`);
        }}
      />
      <PhoneModal open={phoneOpen} system={system} loginEmail={me.loginEmail} projects={projects} onClose={() => setPhoneOpen(false)} onRefresh={reload} />
      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title || ''}
        message={confirm?.message || ''}
        confirmLabel={confirm?.confirmLabel}
        danger={confirm?.danger}
        busy={confirmBusy}
        onConfirm={handleConfirm}
        onCancel={() => !confirmBusy && setConfirm(null)}
      />
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
