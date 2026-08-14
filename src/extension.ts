import * as vscode from 'vscode';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import { getSettings, type AutopilotSettings } from './settings';
import { getToken, clearToken, promptForToken } from './auth';
import { generateCommitMessage, slugify } from './commitMessage';
import { parseRemote, parsePrUrl, buildAuthEnv, mergeChanges } from './gitUtils';
import { getDefaultBranch, findExistingPr, createPr, getPr } from './github';
import { sendReminders, type ReminderData } from './reminders';

const execFileAsync = promisify(execFile) as (
  file: string,
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; encoding: 'utf8'; maxBuffer: number },
) => Promise<{ stdout: string; stderr: string }>;

const output = vscode.window.createOutputChannel('Git AutoPilot');
const log = (msg: string): void => output.appendLine(`[${new Date().toISOString()}] ${msg}`);

async function runGit(cwd: string, args: string[], env?: NodeJS.ProcessEnv): Promise<string> {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    env: env ?? process.env,
    encoding: 'utf8',
    maxBuffer: 10 * 1024 * 1024,
  });
  return stdout.trim();
}

function repoDir(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

async function ensureToken(context: vscode.ExtensionContext): Promise<string | undefined> {
  const existing = await getToken(context);
  if (existing) return existing;
  return promptForToken(context);
}

async function maybeSendReminder(
  context: vscode.ExtensionContext,
  settings: AutopilotSettings,
  data: Omit<ReminderData, 'message'>,
): Promise<void> {
  if (!settings.teamsWebhook && !settings.slackWebhook) return;

  let send = settings.reminderDefaultOn;
  if (settings.mode === 'guided') {
    const pick = await vscode.window.showQuickPick(
      [
        {
          label: 'Send review reminder',
          description: 'Notify the configured Teams/Slack webhook about this PR',
        },
        { label: 'Skip' },
      ],
      { placeHolder: 'Send a review reminder to Teams/Slack?', ignoreFocusOut: true },
    );
    send = pick?.label === 'Send review reminder';
  }
  if (!send) return;

  const results = await sendReminders(
    { ...data, message: settings.reminderMessage },
    { teams: settings.teamsWebhook, slack: settings.slackWebhook },
  );
  const parts: string[] = [];
  if (results.teams) parts.push(`Teams: ${results.teams.ok ? 'sent' : `HTTP ${results.teams.status}`}`);
  if (results.slack) parts.push(`Slack: ${results.slack.ok ? 'sent' : `HTTP ${results.slack.status}`}`);
  void vscode.window.showInformationMessage(`Git AutoPilot: review reminder — ${parts.join(', ')}`);
}

async function runAutopilot(context: vscode.ExtensionContext): Promise<void> {
  const settings = getSettings();
  const cwd = repoDir();
  if (!cwd) {
    void vscode.window.showErrorMessage('Git AutoPilot: open a workspace folder first.');
    return;
  }

  const token = await ensureToken(context);
  if (!token) return;

  const remoteUrl = await runGit(cwd, ['remote', 'get-url', 'origin']).catch(() => '');
  const parsed = remoteUrl ? parseRemote(remoteUrl) : null;
  if (!parsed) {
    void vscode.window.showErrorMessage('Git AutoPilot: could not parse the origin remote URL.');
    return;
  }

  const author = (await runGit(cwd, ['config', 'user.name']).catch(() => '')) || parsed.owner;

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: 'Git AutoPilot' },
    async (progress) => {
      try {
        progress.report({ message: 'Staging changes…' });
        if (settings.stageAll) await runGit(cwd, ['add', '-A']);

        const nameStatus = await runGit(cwd, ['diff', '--cached', '--name-status']).catch(() => '');
        const numstat = await runGit(cwd, ['diff', '--cached', '--numstat']).catch(() => '');
        const changes = mergeChanges(nameStatus, numstat);
        if (changes.length === 0) {
          void vscode.window.showInformationMessage('Git AutoPilot: nothing to commit.');
          return;
        }

        const diffText = await runGit(cwd, ['diff', '--cached']).catch(() => '');
        const generated = generateCommitMessage(changes, diffText);
        if (!generated) return;

        let subject = generated.subject;
        let body = generated.body;
        if (settings.mode === 'guided') {
          const s = await vscode.window.showInputBox({
            prompt: 'Commit subject',
            value: generated.subject,
            ignoreFocusOut: true,
          });
          if (s === undefined) return;
          if (!s.trim()) {
            void vscode.window.showWarningMessage('Git AutoPilot: aborted — empty subject.');
            return;
          }
          const b = await vscode.window.showInputBox({
            prompt: 'Commit body (optional)',
            value: generated.body,
            ignoreFocusOut: true,
          });
          if (b === undefined) return;
          subject = s.trim();
          body = b.trim();
        }

        let branch = await runGit(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']).catch(() => '');
        if (!branch || branch === 'HEAD') {
          void vscode.window.showErrorMessage('Git AutoPilot: detached HEAD — checkout a branch first.');
          return;
        }

        const apiBase = settings.apiBaseUrl.replace(/\/+$/, '');
        let defaultBranch = settings.defaultBaseBranch;
        try {
          defaultBranch = await getDefaultBranch(apiBase, parsed.owner, parsed.repo, token);
        } catch (e) {
          log(`falling back to configured base branch: ${(e as Error).message}`);
        }

        if (settings.createBranchIfOnDefault && branch === defaultBranch) {
          let name = `feat/${slugify(subject) || 'changes'}`;
          if (settings.mode === 'guided') {
            const n = await vscode.window.showInputBox({
              prompt: 'Create a feature branch before committing',
              value: name,
              ignoreFocusOut: true,
            });
            if (n === undefined) return;
            if (!n.trim()) {
              void vscode.window.showWarningMessage('Git AutoPilot: aborted — empty branch name.');
              return;
            }
            name = n.trim();
          }
          await runGit(cwd, ['checkout', '-b', name]);
          branch = name;
          log(`created branch ${name}`);
        }

        progress.report({ message: 'Committing…' });
        await runGit(cwd, ['commit', '-m', subject, '-m', body]);
        log(`committed on ${branch}: ${subject}`);

        progress.report({ message: 'Pushing…' });
        const authEnv = parsed.https ? buildAuthEnv(parsed.host, token) : undefined;
        try {
          await runGit(cwd, ['push', '-u', 'origin', branch], authEnv);
        } catch (e) {
          void vscode.window.showErrorMessage(
            `Git AutoPilot: push failed — ${(e as Error).message}`,
          );
          return;
        }
        log(`pushed origin/${branch}`);

        progress.report({ message: 'Creating PR…' });
        let pr = await findExistingPr(apiBase, parsed.owner, parsed.repo, branch, token);
        if (!pr) {
          pr = await createPr(apiBase, parsed.owner, parsed.repo, token, {
            title: subject,
            body,
            base: defaultBranch,
            head: branch,
          });
        }
        log(`PR #${pr.number}: ${pr.url}`);

        await maybeSendReminder(context, settings, {
          title: subject,
          prUrl: pr.url,
          author,
        });

        void vscode.window.showInformationMessage(`Git AutoPilot: PR #${pr.number} — ${pr.url}`);
        await vscode.env.openExternal(vscode.Uri.parse(pr.url));
      } catch (e) {
        log(`error: ${(e as Error).stack ?? (e as Error).message}`);
        void vscode.window.showErrorMessage(`Git AutoPilot: ${(e as Error).message}`);
      }
    },
  );
}

async function sendReminderCommand(context: vscode.ExtensionContext): Promise<void> {
  const settings = getSettings();
  if (!settings.teamsWebhook && !settings.slackWebhook) {
    void vscode.window.showWarningMessage(
      'Git AutoPilot: configure gitAutopilot.teamsWebhook or gitAutopilot.slackWebhook first.',
    );
    return;
  }
  const url = await vscode.window.showInputBox({ prompt: 'Pull request URL', ignoreFocusOut: true });
  if (!url) return;
  const parsedPr = parsePrUrl(url);
  if (!parsedPr) {
    void vscode.window.showWarningMessage('Git AutoPilot: could not parse the PR URL.');
    return;
  }

  let title = url;
  try {
    const token = await ensureToken(context);
    if (token) {
      const apiBase = settings.apiBaseUrl.replace(/\/+$/, '');
      const info = await getPr(apiBase, parsedPr.owner, parsedPr.repo, parsedPr.number, token);
      title = info.title || url;
    }
  } catch (e) {
    log(`could not fetch PR info: ${(e as Error).message}`);
  }

  const results = await sendReminders(
    { title, prUrl: url, author: parsedPr.owner, message: settings.reminderMessage },
    { teams: settings.teamsWebhook, slack: settings.slackWebhook },
  );
  const parts: string[] = [];
  if (results.teams) parts.push(`Teams: ${results.teams.ok ? 'sent' : `HTTP ${results.teams.status}`}`);
  if (results.slack) parts.push(`Slack: ${results.slack.ok ? 'sent' : `HTTP ${results.slack.status}`}`);
  void vscode.window.showInformationMessage(`Git AutoPilot: review reminder — ${parts.join(', ')}`);
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('gitAutopilot.setToken', async () => {
      const token = await promptForToken(context);
      if (token) void vscode.window.showInformationMessage('Git AutoPilot: token updated.');
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('gitAutopilot.clearToken', async () => {
      await clearToken(context);
      void vscode.window.showInformationMessage('Git AutoPilot: token cleared.');
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('gitAutopilot.autopilot', () => runAutopilot(context)),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('gitAutopilot.sendReminder', () =>
      sendReminderCommand(context),
    ),
  );

  log('activated');
}

export function deactivate(): void {
  /* noop */
}
