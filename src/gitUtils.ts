/**
 * Pure helpers for parsing git remotes and building git auth env.
 * No `vscode` imports.
 */

import type { ChangedFile } from './commitMessage';

export interface ParsedRemote {
  url: string;
  host: string;
  owner: string;
  repo: string;
  https: boolean;
}

export function parseRemote(remoteUrl: string): ParsedRemote | null {
  const url = remoteUrl.trim();
  if (!url) return null;

  let host = '';
  let path = '';
  let https = false;

  if (/^https?:\/\//i.test(url)) {
    https = /^https:\/\//i.test(url);
    try {
      const u = new URL(url);
      host = u.hostname;
      path = u.pathname.replace(/^\/+/, '');
    } catch {
      return null;
    }
  } else if (/^ssh:\/\//i.test(url)) {
    try {
      const u = new URL(url);
      host = u.hostname;
      path = u.pathname.replace(/^\/+/, '');
    } catch {
      return null;
    }
  } else if (url.includes('@') && url.includes(':')) {
    // scp-like: git@github.com:owner/repo.git or git@github-codespriha:owner/repo.git
    const sep = url.indexOf(':');
    const userHost = url.slice(0, sep);
    host = userHost.split('@').pop() ?? '';
    path = url.slice(sep + 1);
  } else {
    return null;
  }

  path = path.replace(/\.git$/, '').replace(/\/+$/, '');
  const segments = path.split('/').filter(Boolean);
  if (segments.length < 2) return null;
  const owner = segments[0] ?? '';
  const repo = segments[1] ?? '';
  return { url, host, owner, repo, https };
}

/** Parse a github.com pull-request URL. */
export function parsePrUrl(url: string): { owner: string; repo: string; number: number } | null {
  try {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts.length >= 4 && parts[2] === 'pull') {
      return { owner: parts[0] ?? '', repo: parts[1] ?? '', number: Number(parts[3] ?? NaN) };
    }
  } catch {
    /* ignore */
  }
  return null;
}

/**
 * Environment variables that add a one-shot basic-auth header for `git push`
 * without the token appearing on the command line.
 */
export function buildAuthEnv(host: string, token: string): NodeJS.ProcessEnv {
  const cred = Buffer.from(`x-access-token:${token}`).toString('base64');
  return {
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'http.extraHeader',
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${cred}`,
  };
}

/** Merge `git diff --name-status` and `--numstat` output into ChangedFile[]. */
export function mergeChanges(nameStatus: string, numstat: string): ChangedFile[] {
  const map = new Map<string, ChangedFile>();

  for (const line of nameStatus.split('\n')) {
    if (!line.trim()) continue;
    const m = line.match(/^([ MADRCU?!]+)\s+(.*)$/);
    if (!m) continue;
    const status = m[1]?.trim().charAt(0) ?? 'M';
    const path = (m[2] ?? '').trim();
    if (path) map.set(path, { path, status, added: 0, deleted: 0 });
  }

  for (const line of numstat.split('\n')) {
    const parts = line.split('\t');
    if (parts.length < 3) continue;
    const added = Number(parts[0]) || 0;
    const deleted = Number(parts[1]) || 0;
    const path = parts.slice(2).join('\t').trim();
    if (!path) continue;
    const existing = map.get(path);
    if (existing) {
      existing.added += added;
      existing.deleted += deleted;
    } else {
      map.set(path, { path, status: 'M', added, deleted });
    }
  }

  return [...map.values()];
}
