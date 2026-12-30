export function formatUptime(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0с';
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}д ${h}ч`;
  if (h > 0) return `${h}ч ${m}м`;
  if (m > 0) return `${m}м ${sec}с`;
  return `${sec}с`;
}

export function formatMem(mb: number): string {
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} ГБ`;
  return `${Math.round(mb)} МБ`;
}

export function formatCpu(cpu: number): string {
  if (cpu < 0.05) return '0%';
  if (cpu < 10) return `${cpu.toFixed(1)}%`;
  return `${Math.round(cpu)}%`;
}

export function formatTime(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export const ERROR_LINE_RE =
  /(\berror\b|\bfailed\b|\bexception\b|EADDRINUSE|npm ERR|ERR!|Unhandled|Cannot find|is not recognized|не является внутренней|traceback)/i;
