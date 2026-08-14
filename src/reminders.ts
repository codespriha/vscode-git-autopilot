/**
 * Teams + Slack webhook payloads for PR review reminders.
 * Pure module (fetch only in `postWebhook`), unit-testable.
 */

export interface ReminderData {
  title: string;
  prUrl: string;
  author: string;
  /** Template; {prUrl} is substituted. */
  message: string;
}

function resolveMessage(data: ReminderData): string {
  return data.message.replace(/\{prUrl\}/g, data.prUrl);
}

export function buildTeamsPayload(data: ReminderData): unknown {
  return {
    type: 'message',
    attachments: [
      {
        contentType: 'application/vnd.microsoft.card.adaptive',
        content: {
          type: 'AdaptiveCard',
          $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
          version: '1.4',
          body: [
            { type: 'TextBlock', size: 'Medium', weight: 'Bolder', text: '📬 PR Review Requested' },
            { type: 'TextBlock', text: data.title, wrap: true },
            { type: 'TextBlock', text: resolveMessage(data), isSubtle: true, wrap: true },
          ],
          actions: [{ type: 'Action.OpenUrl', title: 'Open Pull Request', url: data.prUrl }],
        },
      },
    ],
  };
}

export function buildSlackPayload(data: ReminderData): unknown {
  return {
    text: '📬 PR Review Requested',
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: '📬 PR Review Requested' } },
      {
        type: 'section',
        text: {
          type: 'mrkdwn',
          text: `*<${data.prUrl}|${data.title}>*\n${resolveMessage(data)}`,
        },
      },
    ],
  };
}

export async function postWebhook(
  url: string,
  payload: unknown,
): Promise<{ ok: boolean; status: number }> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function sendReminders(
  data: ReminderData,
  webhooks: { teams?: string; slack?: string },
): Promise<{ teams?: { ok: boolean; status: number }; slack?: { ok: boolean; status: number } }> {
  const result: { teams?: { ok: boolean; status: number }; slack?: { ok: boolean; status: number } } = {};
  if (webhooks.teams) result.teams = await postWebhook(webhooks.teams, buildTeamsPayload(data));
  if (webhooks.slack) result.slack = await postWebhook(webhooks.slack, buildSlackPayload(data));
  return result;
}
