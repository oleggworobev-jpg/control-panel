import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastItem {
  id: number;
  kind: 'error' | 'success' | 'info';
  text: string;
}

interface Props {
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}

export function ToastStack({ toasts, onDismiss }: Props) {
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[70] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`animate-toast-in pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 shadow-2xl backdrop-blur-xl ${
            t.kind === 'error'
              ? 'border-wine-500/50 bg-ink-800/95 text-wine-200'
              : t.kind === 'success'
                ? 'border-ok-500/40 bg-ink-800/95 text-ink-100'
                : 'border-ink-600 bg-ink-800/95 text-ink-200'
          }`}
        >
          {t.kind === 'error' ? (
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-wine-400" />
          ) : t.kind === 'success' ? (
            <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-ok-400" />
          ) : (
            <Info size={16} className="mt-0.5 shrink-0 text-ink-300" />
          )}
          <span className="min-w-0 flex-1 break-words text-xs leading-relaxed">{t.text}</span>
          <button onClick={() => onDismiss(t.id)} className="shrink-0 rounded p-0.5 text-ink-400 hover:text-ink-100 transition-colors">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
