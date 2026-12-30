import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowLeft, ArrowRight, KeyRound, Loader2, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { api } from '../api';
import type { MeInfo } from '../types';

interface Props {
  me: MeInfo;
  onAuthed: () => Promise<void>;
}

export function LoginScreen({ me, onAuthed }: Props) {
  const [mode, setMode] = useState<'email' | 'token'>(me.smtpReady === false ? 'token' : 'email');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(me.loginEmail || '');
  const [code, setCode] = useState('');
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  useEffect(() => {
    if (step === 'code') setTimeout(() => codeRef.current?.focus(), 80);
  }, [step]);

  const requestCode = async (isResend = false) => {
    if (!email.trim()) return setError('Введите e-mail');
    setBusy(true);
    setError('');
    try {
      const r = await api.requestCode(email.trim());
      setStep('code');
      setCode('');
      setCooldown(20);
      setInfo(`Код отправлен на ${r.emailHint || email}. Он действует 10 минут.`);
      if (isResend) setInfo(`Код отправлен повторно на ${r.emailHint || email}.`);
    } catch (e: any) {
      setError(e.message || 'Не удалось отправить код');
      if (e.retryAfter) setCooldown(Number(e.retryAfter) || 20);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = code.replace(/\D/g, '');
    if (clean.length !== 6) return setError('Введите 6 цифр из письма');
    setBusy(true);
    setError('');
    try {
      await api.verifyCode(email.trim(), clean);
      await onAuthed();
    } catch (err: any) {
      setError(err.message || 'Не удалось войти');
      setBusy(false);
    }
  };

  const loginByToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token.trim()) return setError('Введите токен');
    setBusy(true);
    setError('');
    try {
      await api.login(token.trim());
      await onAuthed();
    } catch (err: any) {
      setError(err.message || 'Не удалось войти');
      setBusy(false);
    }
  };

  const switchMode = (m: 'email' | 'token') => {
    setMode(m);
    setError('');
    setInfo('');
    setStep('email');
  };

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="animate-fade-up w-full max-w-sm rounded-2xl border border-ink-600 bg-ink-800/90 p-6 shadow-[0_40px_120px_-30px_rgba(0,0,0,1)] backdrop-blur">
        <div className="mb-5 flex flex-col items-center text-center">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-wine-500 to-wine-700 shadow-[0_10px_30px_-10px_rgba(166,43,62,0.9)] ring-1 ring-wine-400/30">
            <Activity size={24} className="text-white" strokeWidth={2.2} />
          </div>
          <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink-100">Панель управления</h1>
          <p className="mt-1 text-sm text-ink-400">{mode === 'email' ? (step === 'email' ? 'Вход по коду из письма' : 'Введите код из письма') : 'Вход по резервному токену'}</p>
        </div>

        {mode === 'email' && step === 'email' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              requestCode();
            }}
          >
            <label className="mb-1.5 block text-xs font-medium text-ink-300">E-mail</label>
            <div className="relative">
              <Mail size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                type="email"
                placeholder="you@example.com"
                className="input-base !pl-9 text-sm"
                autoFocus
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="email"
              />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-400">На этот адрес придёт 6-значный код. Войти можно только с разрешённого e-mail.</p>
            {error && <div className="mt-3 rounded-lg border border-wine-600/50 bg-wine-600/12 px-3 py-2 text-xs text-wine-200">{error}</div>}
            <button
              type="submit"
              disabled={busy}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-wine-600 px-4 py-2.5 text-sm font-medium text-white shadow-[0_10px_26px_-12px_rgba(166,43,62,1)] transition-all hover:bg-wine-500 active:scale-[0.99] disabled:opacity-60"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} />}
              Получить код
              {!busy && <ArrowRight size={15} className="opacity-70" />}
            </button>
            <div className="mt-4 border-t border-ink-600/70 pt-3 text-center">
              <button type="button" onClick={() => switchMode('token')} className="inline-flex items-center gap-1.5 text-xs text-ink-400 hover:text-ink-200 transition-colors">
                <KeyRound size={12} /> Войти по резервному токену
              </button>
            </div>
          </form>
        )}

        {mode === 'email' && step === 'code' && (
          <form onSubmit={verify}>
            <div className="mb-3 flex items-center justify-center gap-2 rounded-lg border border-ink-600/70 bg-ink-850/70 px-3 py-2 text-xs text-ink-300">
              <Mail size={13} className="shrink-0 text-wine-400" />
              <span className="truncate">{email}</span>
            </div>
            <label className="mb-1.5 block text-xs font-medium text-ink-300">Код из письма</label>
            <input
              ref={codeRef}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                if (error) setError('');
              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="000000"
              className="input-base text-center font-mono text-2xl tracking-[0.45em] !pl-[0.45em]"
            />
            {info && !error && <div className="mt-3 rounded-lg border border-ok-500/30 bg-ok-500/8 px-3 py-2 text-xs text-ink-200">{info}</div>}
            {error && <div className="mt-3 rounded-lg border border-wine-600/50 bg-wine-600/12 px-3 py-2 text-xs text-wine-200">{error}</div>}
            <button
              type="submit"
              disabled={busy || code.length !== 6}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-wine-600 px-4 py-2.5 text-sm font-medium text-white shadow-[0_10px_26px_-12px_rgba(166,43,62,1)] transition-all hover:bg-wine-500 active:scale-[0.99] disabled:opacity-50"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
              Войти
            </button>
            <div className="mt-3 flex items-center justify-between gap-2 text-xs">
              <button type="button" onClick={() => { setStep('email'); setError(''); setInfo(''); }} className="inline-flex items-center gap-1 text-ink-400 hover:text-ink-200 transition-colors">
                <ArrowLeft size={12} /> Изменить e-mail
              </button>
              <button
                type="button"
                disabled={busy || cooldown > 0}
                onClick={() => requestCode(true)}
                className="inline-flex items-center gap-1.5 text-ink-300 hover:text-ink-100 transition-colors disabled:text-ink-500 disabled:pointer-events-none"
              >
                <RefreshCw size={12} className={busy ? 'animate-spin' : ''} />
                {cooldown > 0 ? `Отправить снова через ${cooldown} с` : 'Отправить код ещё раз'}
              </button>
            </div>
          </form>
        )}

        {mode === 'token' && (
          <form onSubmit={loginByToken}>
            <label className="mb-1.5 block text-xs font-medium text-ink-300">Токен доступа</label>
            <div className="relative">
              <KeyRound size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="xxxx-xxxx-xxxx-xxxx-xxxx-xxxx"
                className="input-base !pl-9 font-mono text-[13px] tracking-wide"
                autoFocus
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
            <p className="mt-2 text-[11px] leading-relaxed text-ink-400">Токен показан на компьютере: в панели нажмите «Телефон» или посмотрите его в консоли при запуске.</p>
            {me.smtpReady === false && <div className="mt-3 rounded-lg border border-warn-500/35 bg-warn-500/10 px-3 py-2 text-xs text-warn-400">Отправка писем не настроена — используйте резервный токен.</div>}
            {error && <div className="mt-3 rounded-lg border border-wine-600/50 bg-wine-600/12 px-3 py-2 text-xs text-wine-200">{error}</div>}
            <button
              type="submit"
              disabled={busy}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-wine-600 px-4 py-2.5 text-sm font-medium text-white shadow-[0_10px_26px_-12px_rgba(166,43,62,1)] transition-all hover:bg-wine-500 active:scale-[0.99] disabled:opacity-60"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
              Войти
              {!busy && <ArrowRight size={15} className="opacity-70" />}
            </button>
            {me.smtpReady !== false && (
              <div className="mt-4 border-t border-ink-600/70 pt-3 text-center">
                <button type="button" onClick={() => switchMode('email')} className="inline-flex items-center gap-1.5 text-xs text-ink-400 hover:text-ink-200 transition-colors">
                  <Mail size={12} /> Войти по коду из письма
                </button>
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
