/**
 * Heuristic commit-message generation from a changed-file summary.
 * Pure module: no `vscode` imports, so it is unit-testable.
 */

export interface ChangedFile {
  path: string;
  /** One of A/M/D/R/C/U from `git diff --name-status`. */
  status: string;
  added: number;
  deleted: number;
}

export interface CommitMessage {
  subject: string;
  body: string;
  full: string;
}

const TYPE_VERBS: Record<string, string> = {
  feat: 'add',
  fix: 'fix',
  docs: 'update',
  test: 'test',
  refactor: 'refactor',
  chore: 'update',
  perf: 'improve',
  style: 'update',
  build: 'update',
};

const CODE_EXT_RE =
  /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|css|scss|json|md|mdx|html|py|go|rs|java|yml|yaml|sh)$/i;

function detectType(changes: ChangedFile[], diffText: string): string {
  const paths = changes.map((c) => c.path.toLowerCase());
  const any = (re: RegExp) => paths.some((p) => re.test(p));

  if (any(/^docs?\//) || any(/\.(md|mdx|rst|txt)$/)) return 'docs';
  if (changes.every((c) => c.status === 'D')) return 'refactor';
  if (any(/(^|\/)(test|tests|__tests__|spec)(\/|\.)/) && any(/\.(ts|tsx|js|jsx|mjs|cjs)$/)) {
    return 'test';
  }
  if (changes.some((c) => c.status === 'D')) return 'fix';
  if (changes.some((c) => c.status === 'A')) return 'feat';

  const lower = diffText.toLowerCase();
  if (/(fix|bug|error|broken|crash|wrong|resolve|correct)/.test(lower)) return 'fix';
  if (/(feat|feature|implement|introduce|support )/.test(lower)) return 'feat';
  if (any(/\.(ts|tsx|js|jsx|vue|svelte|css|scss|py|go|rs|java)$/)) return 'feat';
  return 'chore';
}

const PACKAGE_DIRS = new Set(['packages', 'modules', 'apps', 'lib', 'src', 'plugins']);

function detectScope(changes: ChangedFile[]): string | undefined {
  const counts = new Map<string, number>();
  for (const c of changes) {
    const parts = c.path.split('/');
    if (parts.length < 2) continue;
    const first = parts[0] ?? '';
    const scope = PACKAGE_DIRS.has(first) && parts.length >= 3 ? `${first}/${parts[1] ?? ''}` : first;
    counts.set(scope, (counts.get(scope) ?? 0) + 1);
  }
  let best: string | undefined;
  let bestN = 0;
  for (const [scope, n] of counts) {
    if (n > bestN) {
      best = scope;
      bestN = n;
    }
  }
  return best;
}

function fileTopic(path: string): string {
  const base = path.split('/').pop() || path;
  let name = base.replace(/\.(test|spec)\./i, '.');
  name = name.replace(CODE_EXT_RE, '');
  name = name.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  return name || base;
}

/** Normalize any text into a git-safe slug (for branch names). */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Build a conventional commit message from the changed files. */
export function generateCommitMessage(
  changes: ChangedFile[],
  diffText = '',
): CommitMessage | null {
  if (changes.length === 0) return null;

  const type = detectType(changes, diffText);
  const scope = detectScope(changes);
  const verb = TYPE_VERBS[type] ?? 'update';

  const sorted = [...changes].sort((a, b) => b.added + b.deleted - (a.added + a.deleted));
  const biggest = sorted[0];
  if (!biggest) return null;
  const topic = fileTopic(biggest.path);

  const scopePart = scope ? `(${scope})` : '';
  const subject =
    changes.length === 1
      ? `${type}${scopePart}: ${verb} ${topic}`
      : `${type}${scopePart}: ${verb} ${topic} and ${changes.length - 1} more`;

  const lines = sorted.map((c) => {
    const counts = `${c.added > 0 ? `+${c.added}` : ''}${c.deleted > 0 ? ` -${c.deleted}` : ''}`.trim();
    return `- ${c.status} ${c.path}${counts ? ` (${counts})` : ''}`;
  });
  const body = lines.join('\n');

  return { subject, body, full: `${subject}\n\n${body}` };
}
