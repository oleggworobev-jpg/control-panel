export type ProjectStatus = 'stopped' | 'starting' | 'running' | 'error' | 'external';

export interface LogLine {
  seq: number;
  ts: number;
  stream: 'out' | 'err' | 'sys';
  text: string;
}

export interface MetricPoint {
  t: number;
  cpu: number;
  mem: number;
}

export interface Project {
  id: string;
  name: string;
  path: string;
  command: string;
  port: number;
  url: string;
  env: Record<string, string>;
  createdAt: number;
  status: ProjectStatus;
  pid: number | null;
  externalPid: number | null;
  portConflictPid: number | null;
  startedAt: number | null;
  exitCode: number | null;
  detectedUrl: string;
  cpu: number;
  mem: number;
  history: MetricPoint[];
  errorCount: number;
  resolvedUrl: string;
  publicEnabled: boolean;
  publicPort: number | null;
  publicUrl: string;
  logs?: LogLine[];
}

export interface TunnelInfo {
  installed: boolean;
  backendState: string;
  loggedIn: boolean;
  dnsName: string;
  url: string;
  funnelOn: boolean;
  port: number;
  error: string;
  authUrl?: string;
  hostName?: string;
  tailscaleIps: string[];
}

export interface UrlDetail {
  url: string;
  iface: string;
  address: string;
  reason?: string;
}

export interface SystemInfo {
  cores: number;
  totalMemMB: number;
  freeMemMB: number;
  hostname: string;
  platform: string;
  panelPort: number;
  lanUrls: string[];
  lanDetails?: UrlDetail[];
  otherUrls?: UrlDetail[];
  local: boolean;
  email?: string | null;
  method?: string;
  token?: string;
  tunnel?: TunnelInfo;
}

export interface MeInfo {
  authed: boolean;
  local: boolean;
  method?: string | null;
  email?: string | null;
  loginEmail?: string;
  emailHint?: string;
  smtpReady?: boolean;
}

export interface DetectResult {
  path: string;
  name: string;
  command: string;
  detectedPort: number | null;
  suggestedPort: number | null;
  script: string | null;
  packageName: string;
  description: string;
  scripts: Record<string, string>;
  hasPackageJson: boolean;
  supportsPortEnv: boolean;
  notes: string[];
}

export interface ProjectFormData {
  name: string;
  path: string;
  command: string;
  port: number;
  url: string;
  env: Record<string, string>;
}
