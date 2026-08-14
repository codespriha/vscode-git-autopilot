/**
 * GitHub REST API client for build/default-branch/PR operations.
 * Uses global `fetch` (Node 18+ / VS Code extension host).
 */

export interface PrInfo {
  number: number;
  url: string;
}

function headers(token: string): Record<string, string> {
  return {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };
}

export async function getDefaultBranch(
  apiBaseUrl: string,
  owner: string,
  repo: string,
  token: string,
): Promise<string> {
  const res = await fetch(`${apiBaseUrl}/repos/${owner}/${repo}`, { headers: headers(token) });
  if (!res.ok) throw new Error(`Failed to read repo ${owner}/${repo}: HTTP ${res.status}`);
  const data = (await res.json()) as { default_branch?: string };
  return data.default_branch ?? 'main';
}

export async function findExistingPr(
  apiBaseUrl: string,
  owner: string,
  repo: string,
  headBranch: string,
  token: string,
): Promise<PrInfo | null> {
  const q = `repo:${owner}/${repo} type:pr head:${owner}:${headBranch} state:open`;
  const res = await fetch(`${apiBaseUrl}/search/issues?q=${encodeURIComponent(q)}`, {
    headers: headers(token),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    items?: Array<{ number: number; pull_request?: unknown; html_url?: string }>;
  };
  const item = data.items?.find((i) => i.pull_request);
  if (!item) return null;
  return {
    number: item.number,
    url:
      item.html_url ??
      `https://github.com/${owner}/${repo}/pull/${item.number}`,
  };
}

export async function createPr(
  apiBaseUrl: string,
  owner: string,
  repo: string,
  token: string,
  params: { title: string; body: string; base: string; head: string },
): Promise<PrInfo> {
  const res = await fetch(`${apiBaseUrl}/repos/${owner}/${repo}/pulls`, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({
      title: params.title,
      body: params.body,
      base: params.base,
      head: params.head,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Failed to create PR: HTTP ${res.status} ${text.slice(0, 300)}`);
  }
  const data = (await res.json()) as { number: number; html_url?: string };
  return {
    number: data.number,
    url: data.html_url ?? `https://github.com/${owner}/${repo}/pull/${data.number}`,
  };
}

export async function getPr(
  apiBaseUrl: string,
  owner: string,
  repo: string,
  number: number,
  token: string,
): Promise<{ title: string; user?: { login?: string } }> {
  const res = await fetch(`${apiBaseUrl}/repos/${owner}/${repo}/pulls/${number}`, {
    headers: headers(token),
  });
  if (!res.ok) throw new Error(`Failed to read PR #${number}: HTTP ${res.status}`);
  return (await res.json()) as { title: string; user?: { login?: string } };
}
