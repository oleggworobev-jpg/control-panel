import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, ChevronDown, Eraser, Search, Terminal as TerminalIcon, X } from 'lucide-react';
import type { LogLine } from '../types';
import { ERROR_LINE_RE, formatTime } from '../lib/format';

interface Props {
  logs: LogLine[];
  errorCount: number;
  open: boolean;
  onToggle: () => void;
  onClear: () => void;
  external?: boolean;
}

const URL_SPLIT = /(https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/[^\s"'`)]*)?)/i;

function renderText(text: string) {
  const parts = text.split(URL_SPLIT);
  if (parts.length === 1) return text;
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <a
        key={i}
        href={part.replace('//0.0.0.0', '//localhost')}
        target="_blank"
        rel="noreferrer"
        className="text-wine-300 underline decoration-wine-500/50 underline-offset-2 hover:text-wine-200 break-all"
      >
        {part}
      </a>
    ) : (
      <span key={i}>{part}</span>
    ),
  );
}

export function Terminal({ logs, errorCount, open, onToggle, onClear, external }: Props) {
  const [filter, setFilter] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const programmatic = useRef(false);
  const lastCount = useRef(0);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((l) => l.text.toLowerCase().includes(q));
  }, [logs, filter]);

  // Автопрокрутка при новых строках
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (autoScroll && logs.length !== lastCount.current) {
      programmatic.current = true;
      el.scrollTop = el.scrollHeight;
      requestAnimationFrame(() => {
        programmatic.current = false;
      });
    }
    lastCount.current = logs.length;
  }, [logs, autoScroll, open]);

  // При включении автоскролла сразу прыгаем вниз
  useEffect(() => {
    if (autoScroll && open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [autoScroll, open]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el || programmatic.current) return;
    const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    if (!atBottom && autoScroll) setAutoScroll(false);
  };

  const lastTs = logs.length ? logs[logs.length - 1].ts : null;

  return (
    <div className="border-t border-ink-600/70 bg-ink-950/70 rounded-b-2xl overflow-hidden">
      {/* Заголовок консоли */}
      <div className="flex items-center gap-2 px-4 py-2.5 bg-ink-900/60">
        <button
          onClick={onToggle}
          className="flex items-center gap-2 text-xs font-medium tracking-wide text-ink-300 hover:text-ink-100 transition-colors"
          title={open ? 'Свернуть консоль' : 'Развернуть консоль'}
        >
          <TerminalIcon size={14} className="text-wine-400" />
          <span>Консоль</span>
          <ChevronDown size={14} className={`transition-transform ${open ? '' : '-rotate-90'}`} />
        </button>
        {errorCount > 0 && (
          <span className="rounded-full bg-wine-600/25 text-wine-200 border border-wine-600/50 px-2 py-0.5 text-[11px] font-medium">
            {errorCount} {errorCount === 1 ? 'ошибка' : errorCount < 5 ? 'ошибки' : 'ошибок'}
          </span>
        )}
        {external && <span className="hidden text-[11px] text-ink-400 sm:inline">внешний процесс — логи недоступны</span>}
        {open && (
          <div className="ml-auto flex items-center gap-1.5">
            <div className="relative hidden sm:block">
              <Search size={12} className="absolute left-2 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Фильтр"
                className="w-32 md:w-40 rounded-md border border-ink-600 bg-ink-900/80 py-1 pl-6 pr-6 text-[11px] text-ink-200 placeholder:text-ink-400 outline-none focus:border-wine-500"
              />
              {filter && (
                <button onClick={() => setFilter('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-100">
                  <X size={12} />
                </button>
              )}
            </div>
            <button
              onClick={() => setAutoScroll((v) => !v)}
              title={autoScroll ? 'Автопрокрутка включена' : 'Автопрокрутка выключена'}
              className={`rounded-md p-1.5 transition-colors ${autoScroll ? 'text-wine-300 bg-wine-600/20' : 'text-ink-400 hover:text-ink-100 hover:bg-ink-700'}`}
            >
              <ArrowDownToLine size={14} />
            </button>
            <button
              onClick={onClear}
              title="Очистить логи"
              className="rounded-md p-1.5 text-ink-400 hover:text-ink-100 hover:bg-ink-700 transition-colors"
            >
              <Eraser size={14} />
            </button>
          </div>
        )}
      </div>

      {open && (
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="max-h-72 min-h-[88px] overflow-y-auto px-4 py-3 font-mono text-[12px] leading-[1.55]"
        >
          {filtered.length === 0 ? (
            <div className="text-ink-400 select-none">
              {logs.length === 0 ? 'Логов пока нет. Запустите проект — здесь появится вывод консоли.' : 'Ничего не найдено по фильтру.'}
            </div>
          ) : (
            filtered.map((line) => {
              const isErrLine = line.stream !== 'sys' && ERROR_LINE_RE.test(line.text);
              if (line.stream === 'sys') {
                return (
                  <div key={line.seq} className="flex gap-2 text-ink-400">
                    <span className="shrink-0 select-none text-ink-500">›</span>
                    <span className="break-words whitespace-pre-wrap">{line.text}</span>
                  </div>
                );
              }
              return (
                <div
                  key={line.seq}
                  className={`flex gap-2 rounded px-1 -mx-1 ${isErrLine ? 'bg-wine-600/15 text-wine-200' : line.stream === 'err' ? 'text-wine-300/90' : 'text-ink-200'}`}
                >
                  <span className="shrink-0 select-none text-ink-500 tabular-nums" title={new Date(line.ts).toLocaleString('ru-RU')}>
                    {formatTime(line.ts)}
                  </span>
                  <span className="break-words whitespace-pre-wrap min-w-0">{renderText(line.text)}</span>
                </div>
              );
            })
          )}
          {logs.length > 0 && lastTs && (
            <div className="mt-1 flex items-center gap-2 text-ink-500 select-none">
              <span className="inline-block h-3 w-1.5 bg-wine-500/80 animate-blink" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
