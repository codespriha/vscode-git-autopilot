import * as vscode from 'vscode';

const TOKEN_KEY = 'gitAutopilot.token';

export async function getToken(context: vscode.ExtensionContext): Promise<string | undefined> {
  return context.secrets.get(TOKEN_KEY);
}

export async function setToken(context: vscode.ExtensionContext, token: string): Promise<void> {
  await context.secrets.store(TOKEN_KEY, token.trim());
}

export async function clearToken(context: vscode.ExtensionContext): Promise<void> {
  await context.secrets.delete(TOKEN_KEY);
}

/** Ask the user for a token once and persist it in VS Code SecretStorage. */
export async function promptForToken(
  context: vscode.ExtensionContext,
): Promise<string | undefined> {
  const value = await vscode.window.showInputBox({
    prompt:
      'Paste a GitHub personal access token (repo + pull_request scopes). It is stored securely in VS Code SecretStorage.',
    password: true,
    ignoreFocusOut: true,
  });
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  await setToken(context, trimmed);
  return trimmed;
}
