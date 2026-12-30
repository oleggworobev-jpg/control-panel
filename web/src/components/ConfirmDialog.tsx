import { useEffect } from 'react';
import { AlertTriangle, Loader2, X } from 'lucide-react';

interface Props {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, title, message, confirmLabel = 'Подтвердить', danger, busy, onConfirm, onCancel }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && !busy && onCancel()}>
      <div className="animate-modal-in w-full max-w-sm rounded-2xl border border-ink-600 bg-ink-800 p-5 shadow-[0_40px_120px_-30px_rgba(0,0,0,1)]">
        <div className="flex items-start gap-3">
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${danger ? 'border-wine-600/45 bg-wine-600/15 text-wine-300' : 'border-ink-600 bg-ink-700 text-ink-200'}`}>
            <AlertTriangle size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-semibold text-ink-100">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-ink-300">{message}</p>
          </div>
          <button onClick={onCancel} disabled={busy} className="rounded-lg p-1 text-ink-400 hover:bg-ink-700 hover:text-ink-100 transition-colors">
            <X size={16} />
          </button>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onCancel} disabled={busy} className="rounded-lg border border-ink-600 px-3.5 py-2 text-xs font-medium text-ink-300 hover:bg-ink-700 hover:text-ink-100 transition-colors disabled:opacity-50">
            Отмена
          </button>
          <button
            onClick={onConfirm}
            disabled={busy}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium text-white transition-all active:scale-[0.98] disabled:opacity-60 ${
              danger ? 'bg-wine-600 hover:bg-wine-500' : 'bg-wine-600 hover:bg-wine-500'
            }`}
          >
            {busy && <Loader2 size={13} className="animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
