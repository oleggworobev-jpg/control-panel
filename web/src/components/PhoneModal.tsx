import { useEffect, useState } from 'react';
import { Check, Copy, Globe, KeyRound, Loader2, Power, RefreshCw, ShieldCheck, Smartphone, Wifi, X } from 'lucide-react';
import { api } from '../api';
import type { Project, SystemInfo, TunnelInfo } from '../types';

interface Props {
  open: boolean;
  system: SystemInfo | null;
  loginEmail?: string;
  projects?: Project[];
  onClose: () => void;
  onRefresh: () => Promise<void>;
}

export function PhoneModal({ open, system, loginEmail, projects = [], onClose, onRefresh }: Props) {
  const published = projects.filter((p) => p.publicUrl);
  const lan = system?.lanDetails?.length ? system.lanDetails : (system?.lanUrls || []).map((url) => ({ url, iface: 'LAN', address: '' }));
  const other = system?.otherUrls || [];
  const [tunnel, setTunnel] = useState<TunnelInfo | null>(system?.tunnel || null);
  const [tunnelLoading, setTunnelLoading] = useState(false);
  const [toggling, setToggling] = useState(false);
  const [tunnelError, setTunnelError] = useState('');
  const [tab, setTab] = useState<'internet' | 'wifi'>('wifi');
  const [selected, setSelected] = useState(0);
  const [qr, setQr] = useState('');
  const [qrError, setQrError] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelected(0);
    setCopied(null);
    setTunnelError('');
    setTunnel(system?.tunnel || null);
    setTunnelLoading(true);
    api
      .tunnel()
      .then((t) => {
        setTunnel(t);
        if (t.funnelOn) setTab('internet');
        else if (lan.length) setTab('wifi');
        else if (t.installed && t.loggedIn) setTab('internet');
      })
      .catch(() => {})
      .finally(() => setTunnelLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const internetReady = !!(tunnel?.funnelOn && tunnel?.url);
  const qrUrl = tab === 'internet' ? (internetReady ? tunnel!.url : '') : (lan[Math.min(selected, Math.max(lan.length - 1, 0))]?.url || '');

  useEffect(() => {
    if (!open || !qrUrl) {
      setQr('');
      return;
    }
    let cancelled = false;
    setQr('');
    setQrError('');
    api
      .qr(qrUrl)
      .then((r) => {
        if (!cancelled) setQr(r.dataUrl);
      })
      .catch((e) => {
        if (!cancelled) setQrError(e.message || 'Не удалось построить QR-код');
      });
    return () => {
      cancelled = true;
    };
  }, [open, qrUrl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1600);
    } catch {}
  };

  const toggleFunnel = async (enabled: boolean) => {
    setToggling(true);
    setTunnelError('');
    try {
      const r = await api.setFunnel(enabled);
      setTunnel(r.tunnel);
      if (enabled && r.tunnel.funnelOn) setTab('internet');
      onRefresh().catch(() => {});
    } catch (e: any) {
      setTunnelError(e.message || 'Не удалось изменить режим Funnel');
      try {
        const t = await api.tunnel();
        setTunnel(t);
      } catch {}
    } finally {
      setToggling(false);
    }
  };

  const refreshTunnel = async () => {
    setTunnelLoading(true);
    setTunnelError('');
    try {
      const t = await api.tunnel();
      setTunnel(t);
      if (t.funnelOn) setTab('internet');
    } catch (e: any) {
      setTunnelError(e.message || 'Не удалось получить статус Tailscale');
    } finally {
      setTunnelLoading(false);
    }
  };

  if (!open) return null;

  const currentLanUrl = lan[Math.min(selected, Math.max(lan.length - 1, 0))]?.url || '';
  const showTabs = !!(tunnel?.installed && tunnel?.loggedIn) && lan.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-black/65 backdrop-blur-sm p-3 sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="animate-modal-in relative my-auto w-full max-w-lg rounded-2xl border border-ink-600 bg-ink-800 shadow-[0_40px_120px_-30px_rgba(0,0,0,1)]">
        <div className="flex items-start justify-between gap-4 border-b border-ink-600/70 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-wine-600/20 border border-wine-600/40 text-wine-300">
              <Smartphone size={17} />
            </div>
            <div>
              <h2 className="text-lg font-semibold tracking-[-0.01em] text-ink-100">Доступ с телефона</h2>
              <p className="mt-0.5 text-xs text-ink-400">Из любой сети — через интернет — или по Wi-Fi</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-700 hover:text-ink-100 transition-colors">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4 px-5 py-5 sm:px-6">
          {showTabs && (
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-ink-600/70 bg-ink-850/70 p-1">
              <button
                type="button"
                onClick={() => setTab('internet')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === 'internet' ? 'bg-wine-600/25 text-wine-100 border border-wine-500/50' : 'text-ink-400 hover:text-ink-100 border border-transparent'
                }`}
              >
                <Globe size={13} /> Интернет
                {internetReady && <span className="h-1.5 w-1.5 rounded-full bg-ok-500" />}
              </button>
              <button
                type="button"
                onClick={() => setTab('wifi')}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                  tab === 'wifi' ? 'bg-wine-600/25 text-wine-100 border border-wine-500/50' : 'text-ink-400 hover:text-ink-100 border border-transparent'
                }`}
              >
                <Wifi size={13} /> Wi-Fi рядом
              </button>
            </div>
          )}

          {/* ИНТЕРНЕТ */}
          {tab === 'internet' && (
            <>
              {!tunnel ? (
                <div className="flex items-center justify-center gap-2 rounded-xl border border-ink-600/70 bg-ink-850/60 px-4 py-6 text-sm text-ink-400">
                  <Loader2 size={16} className="animate-spin" /> Проверяем Tailscale…
                </div>
              ) : !tunnel.installed ? (
                <div className="rounded-xl border border-warn-500/35 bg-warn-500/10 px-4 py-3 text-sm text-warn-400">
                  Tailscale не установлен. Установите его на компьютер и войдите в аккаунт, затем обновите статус.
                </div>
              ) : !tunnel.loggedIn ? (
                <div className="space-y-3 rounded-xl border border-warn-500/35 bg-warn-500/10 px-4 py-3 text-sm text-warn-400">
                  <div>Tailscale установлен, но вход не выполнен. Войдите в аккаунт Tailscale на компьютере.</div>
                  {tunnel.authUrl && (
                    <a href={tunnel.authUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-wine-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-wine-500 transition-colors">
                      Открыть страницу входа Tailscale
                    </a>
                  )}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-ink-600/70 bg-ink-850/60 px-4 py-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-sm font-medium text-ink-100">
                        <Power size={14} className={tunnel.funnelOn ? 'text-ok-400' : 'text-ink-400'} />
                        Доступ из интернета
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${tunnel.funnelOn ? 'border-ok-500/40 bg-ok-500/10 text-ok-400' : 'border-ink-600 bg-ink-800 text-ink-400'}`}>
                          {tunnel.funnelOn ? 'включён' : 'выключен'}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[11px] text-ink-400" title={tunnel.dnsName}>
                        {tunnel.dnsName || '—'}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={toggling}
                      onClick={() => toggleFunnel(!tunnel.funnelOn)}
                      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors disabled:opacity-60 ${
                        tunnel.funnelOn ? 'border-wine-500/60 bg-wine-600' : 'border-ink-600 bg-ink-700'
                      }`}
                      title={tunnel.funnelOn ? 'Выключить доступ из интернета' : 'Включить доступ из интернета'}
                    >
                      <span className={`inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-ink-900 shadow transition-transform ${tunnel.funnelOn ? 'translate-x-6' : 'translate-x-1'}`}>
                        {toggling ? <Loader2 size={12} className="animate-spin" /> : null}
                      </span>
                    </button>
                  </div>

                  {tunnelError && (
                    <div className="rounded-lg border border-wine-600/50 bg-wine-600/12 px-3 py-2 text-xs text-wine-200">
                      <div className="whitespace-pre-wrap break-words">{tunnelError.replace(/https:\/\/login\.tailscale\.com\/\S+/g, '').trim()}</div>
                      {/https:\/\/login\.tailscale\.com\/\S+/.test(tunnelError) && (
                        <a
                          href={(tunnelError.match(/https:\/\/login\.tailscale\.com\/\S+/) || [''])[0]}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-wine-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-wine-500 transition-colors"
                        >
                          <Globe size={13} /> Включить Funnel в Tailscale
                        </a>
                      )}
                    </div>
                  )}

                  {internetReady ? (
                    <>
                      <div className="flex flex-col items-center gap-3 rounded-xl border border-ink-600/70 bg-ink-850/60 px-4 py-5">
                        {qr ? (
                          <img src={qr} alt="QR-код для открытия панели через интернет" className="h-56 w-56 rounded-xl bg-white p-2 shadow-lg" />
                        ) : qrError ? (
                          <div className="flex h-56 w-56 items-center justify-center rounded-xl border border-wine-600/40 bg-wine-600/10 p-4 text-center text-xs text-wine-200">{qrError}</div>
                        ) : (
                          <div className="flex h-56 w-56 items-center justify-center rounded-xl bg-ink-900">
                            <Loader2 size={22} className="animate-spin text-ink-400" />
                          </div>
                        )}
                        <div className="flex w-full items-center gap-2 rounded-lg border border-ink-600 bg-ink-900 px-3 py-2">
                          <Globe size={14} className="shrink-0 text-wine-400" />
                          <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink-200">{tunnel.url}</span>
                          <button onClick={() => copy(tunnel.url, 'internet')} className="rounded-md p-1 text-ink-400 hover:bg-ink-700 hover:text-ink-100 transition-colors" title="Скопировать адрес">
                            {copied === 'internet' ? <Check size={14} className="text-ok-400" /> : <Copy size={14} />}
                          </button>
                          <a href={tunnel.url} target="_blank" rel="noreferrer" className="rounded-md px-1.5 py-0.5 text-[11px] text-wine-300 hover:bg-ink-700 hover:text-wine-200 transition-colors">
                            Открыть
                          </a>
                        </div>
                        <p className="text-center text-[11px] leading-relaxed text-ink-400">
                          Работает с мобильного интернета и из любой Wi-Fi. Адрес постоянный, HTTPS.
                        </p>
                      </div>
                      {published.length > 0 && (
                        <div className="rounded-xl border border-ink-600/70 bg-ink-850/60 px-4 py-3">
                          <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-ink-400">Запущенные проекты в интернете</div>
                          <div className="space-y-1.5">
                            {published.map((p) => (
                              <a
                                key={p.id}
                                href={p.publicUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="flex items-center justify-between gap-2 rounded-lg border border-ink-600/70 bg-ink-900 px-2.5 py-2 text-xs text-ink-200 transition-colors hover:border-ok-500/40 hover:text-ink-100"
                              >
                                <span className="truncate font-medium">{p.name}</span>
                                <span className="shrink-0 font-mono text-[11px] text-ok-400">{p.publicUrl.replace(/^https?:\/\//, '')}</span>
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="rounded-xl border border-ink-600/70 bg-ink-850/60 px-4 py-4 text-center">
                      <p className="text-xs leading-relaxed text-ink-300">
                        Доступ из интернета выключен. Включите его, чтобы открывать панель с телефона через мобильную сеть — адрес{' '}
                        <span className="font-mono text-ink-200">{tunnel.url || tunnel.dnsName || 'tailscale'}</span> появится здесь вместе с QR-кодом.
                      </p>
                      <button
                        type="button"
                        disabled={toggling}
                        onClick={() => toggleFunnel(true)}
                        className="mt-3 inline-flex items-center gap-2 rounded-lg bg-wine-600 px-4 py-2 text-sm font-medium text-white shadow-[0_10px_26px_-12px_rgba(166,43,62,1)] transition-all hover:bg-wine-500 active:scale-[0.98] disabled:opacity-60"
                      >
                        {toggling ? <Loader2 size={15} className="animate-spin" /> : <Globe size={15} />}
                        Включить доступ из интернета
                      </button>
                    </div>
                  )}
                </>
              )}
              <button type="button" onClick={refreshTunnel} disabled={tunnelLoading || toggling} className="inline-flex items-center gap-1.5 text-[11px] text-ink-400 hover:text-ink-200 transition-colors disabled:opacity-50">
                {tunnelLoading ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />} Обновить статус
              </button>
            </>
          )}

          {/* WI-FI */}
          {tab === 'wifi' && (
            <>
              {lan.length === 0 ? (
                <div className="rounded-xl border border-warn-500/35 bg-warn-500/10 px-4 py-3 text-sm text-warn-400">
                  Не найдено подходящих сетевых интерфейсов. Подключите компьютер к Wi-Fi или локальной сети, либо используйте доступ из интернета.
                </div>
              ) : (
                <>
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-ink-600/70 bg-ink-850/60 px-4 py-5">
                    {qr ? (
                      <img src={qr} alt="QR-код для открытия панели по Wi-Fi" className="h-56 w-56 rounded-xl bg-white p-2 shadow-lg" />
                    ) : qrError ? (
                      <div className="flex h-56 w-56 items-center justify-center rounded-xl border border-wine-600/40 bg-wine-600/10 p-4 text-center text-xs text-wine-200">{qrError}</div>
                    ) : (
                      <div className="flex h-56 w-56 items-center justify-center rounded-xl bg-ink-900">
                        <Loader2 size={22} className="animate-spin text-ink-400" />
                      </div>
                    )}
                    <div className="flex w-full items-center gap-2 rounded-lg border border-ink-600 bg-ink-900 px-3 py-2">
                      <Wifi size={14} className="shrink-0 text-wine-400" />
                      <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink-200">{currentLanUrl}</span>
                      <button onClick={() => copy(currentLanUrl, 'url')} className="rounded-md p-1 text-ink-400 hover:bg-ink-700 hover:text-ink-100 transition-colors" title="Скопировать адрес">
                        {copied === 'url' ? <Check size={14} className="text-ok-400" /> : <Copy size={14} />}
                      </button>
                    </div>
                    {lan.length > 1 && (
                      <div className="flex flex-wrap justify-center gap-1.5">
                        {lan.map((u, i) => (
                          <button
                            key={u.url}
                            onClick={() => setSelected(i)}
                            className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                              i === selected ? 'border-wine-500/60 bg-wine-600/20 text-wine-200' : 'border-ink-600 bg-ink-900 text-ink-400 hover:text-ink-100'
                            }`}
                            title={u.iface}
                          >
                            {u.url.replace(/^https?:\/\//, '')}
                          </button>
                        ))}
                      </div>
                    )}
                    <p className="text-center text-[11px] leading-relaxed text-ink-400">Только если телефон подключён к той же Wi-Fi сети, что и компьютер.</p>
                  </div>
                  {other.length > 0 && (
                    <div className="rounded-lg border border-ink-600/60 bg-ink-850/40 px-3 py-2 text-[11px] leading-relaxed text-ink-400">
                      <span className="text-ink-300">VPN-адреса — не для телефона:</span>{' '}
                      {other.map((o) => `${o.url.replace(/^https?:\/\//, '')} (${o.iface})`).join(', ')}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* Общие шаги и резервный токен */}
          <ol className="space-y-1.5 text-xs text-ink-300">
            <li>
              <span className="mr-1.5 font-semibold text-wine-300">1.</span> Отсканируйте QR-код камерой телефона или откройте ссылку.
            </li>
            <li>
              <span className="mr-1.5 font-semibold text-wine-300">2.</span> Введите e-mail{' '}
              <span className="font-medium text-ink-100">{system?.email || loginEmail || 'владельца'}</span> и код из письма — браузер запомнит вход на 30 дней.
            </li>
            <li>
              <span className="mr-1.5 font-semibold text-wine-300">3.</span> Если письмо не пришло, на странице входа можно войти по резервному токену.
            </li>
          </ol>

          {system?.token && (
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-ink-300">
                <KeyRound size={13} className="text-wine-400" /> Резервный токен
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-ink-600 bg-ink-900 px-3 py-2">
                <code className="min-w-0 flex-1 truncate font-mono text-xs tracking-wide text-wine-200 select-all">{system.token}</code>
                <button onClick={() => copy(system.token!, 'token')} className="rounded-md p-1 text-ink-400 hover:bg-ink-700 hover:text-ink-100 transition-colors" title="Скопировать токен">
                  {copied === 'token' ? <Check size={14} className="text-ok-400" /> : <Copy size={14} />}
                </button>
              </div>
              <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-ink-400">
                <ShieldCheck size={12} className="mt-0.5 shrink-0 text-ok-500" />
                Показан только на компьютере с панелью. Пригодится, если почта недоступна.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
