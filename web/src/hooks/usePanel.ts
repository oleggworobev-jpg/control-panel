import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { LogLine, MeInfo, Project, SystemInfo } from '../types';

type Me = MeInfo;

export function usePanel() {
  const [me, setMe] = useState<Me | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [connected, setConnected] = useState(false);
  const esRef = useRef<EventSource | null>(null);
  const loadingRef = useRef(false);

  const disconnect = useCallback(() => {
    esRef.current?.close();
    esRef.current = null;
    setConnected(false);
  }, []);

  const connect = useCallback(() => {
    esRef.current?.close();
    const es = new EventSource('/api/events', { withCredentials: true });
    esRef.current = es;
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.addEventListener('snapshot', (e) => {
      const data = JSON.parse((e as MessageEvent).data);
      setProjects(data.projects);
      setConnected(true);
    });
    es.addEventListener('state', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as Project;
      setProjects((prev) => {
        if (prev.some((p) => p.id === data.id)) {
          return prev.map((p) => (p.id === data.id ? { ...p, ...data, logs: p.logs } : p));
        }
        return [...prev, { ...data, logs: [] }];
      });
    });
    es.addEventListener('metrics', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as {
        at: number;
        projects: Record<string, { cpu: number; mem: number; point: { t: number; cpu: number; mem: number } }>;
      };
      setProjects((prev) =>
        prev.map((p) => {
          const m = data.projects[p.id];
          if (!m) return p;
          const history = p.history ? [...p.history] : [];
          if (m.point && (!history.length || history[history.length - 1].t !== m.point.t)) {
            history.push(m.point);
            if (history.length > 60) history.splice(0, history.length - 60);
          }
          return { ...p, cpu: m.cpu, mem: m.mem, history };
        }),
      );
    });
    es.addEventListener('log', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { id: string; line: LogLine };
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== data.id) return p;
          const logs = p.logs ? [...p.logs, data.line] : [data.line];
          if (logs.length > 2000) logs.splice(0, logs.length - 2000);
          return { ...p, logs };
        }),
      );
    });
    es.addEventListener('reset', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { id: string };
      setProjects((prev) => prev.map((p) => (p.id === data.id ? { ...p, logs: [], errorCount: 0 } : p)));
    });
    es.addEventListener('removed', (e) => {
      const data = JSON.parse((e as MessageEvent).data) as { id: string };
      setProjects((prev) => prev.filter((p) => p.id !== data.id));
    });
  }, []);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const m = await api.me();
      setMe(m);
      if (m.authed) {
        const snap = await api.snapshot();
        setProjects(snap.projects);
        setSystem(snap.system);
        connect();
      } else {
        disconnect();
      }
    } catch {
      setMe({ authed: false, local: false });
    } finally {
      loadingRef.current = false;
    }
  }, [connect, disconnect]);

  useEffect(() => {
    load();
    return () => disconnect();
  }, [load, disconnect]);

  const login = useCallback(
    async (token: string) => {
      await api.login(token);
      await load();
    },
    [load],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {}
    disconnect();
    setProjects([]);
    setMe({ authed: false, local: false });
  }, [disconnect]);

  return { me, projects, system, connected, login, logout, reload: load, setProjects };
}
