import * as vscode from 'vscode';

export interface AutopilotSettings {
  apiBaseUrl: string;
  teamsWebhook: string;
  slackWebhook: string;
  defaultBaseBranch: string;
  mode: 'guided' | 'automatic';
  stageAll: boolean;
  createBranchIfOnDefault: boolean;
  reminderDefaultOn: boolean;
  reminderMessage: string;
}

export function getSettings(): AutopilotSettings {
  const cfg = vscode.workspace.getConfiguration('gitAutopilot');
  return {
    apiBaseUrl: cfg.get<string>('apiBaseUrl', 'https://api.github.com'),
    teamsWebhook: cfg.get<string>('teamsWebhook', ''),
    slackWebhook: cfg.get<string>('slackWebhook', ''),
    defaultBaseBranch: cfg.get<string>('defaultBaseBranch', 'main'),
    mode: cfg.get<'guided' | 'automatic'>('mode', 'guided'),
    stageAll: cfg.get<boolean>('stageAll', true),
    createBranchIfOnDefault: cfg.get<boolean>('createBranchIfOnDefault', true),
    reminderDefaultOn: cfg.get<boolean>('reminderDefaultOn', true),
    reminderMessage: cfg.get<string>(
      'reminderMessage',
      'Please review my pull request: {prUrl}',
    ),
  };
}
