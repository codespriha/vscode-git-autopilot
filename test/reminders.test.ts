import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { buildTeamsPayload, buildSlackPayload, sendReminders } from '../src/reminders.js';

const data = {
  title: 'feat: add badge',
  prUrl: 'https://github.com/codespriha/foo/pull/1',
  author: 'codespriha',
  message: 'Please review: {prUrl}',
};

afterEach(() => {
  delete (globalThis as { fetch?: unknown }).fetch;
});

test('teams payload is an adaptive card with action and substituted message', () => {
  const payload = buildTeamsPayload(data) as {
    attachments: Array<{ content: { type: string; body: Array<{ text: string }>; actions: Array<{ url: string }> } }>;
  };
  const content = payload.attachments[0].content;
  assert.equal(content.type, 'AdaptiveCard');
  assert.equal(content.actions[0].url, data.prUrl);
  assert.match(content.body[2].text, /Please review: https:\/\/github\.com\/codespriha\/foo\/pull\/1/);
});

test('slack payload is block kit with link and message', () => {
  const payload = buildSlackPayload(data) as {
    text: string;
    blocks: Array<{ text: { text: string } }>;
  };
  assert.equal(payload.text, '📬 PR Review Requested');
  assert.match(payload.blocks[1].text.text, /\|feat: add badge\>/);
  assert.match(payload.blocks[1].text.text, /Please review: https:\/\/github\.com\/codespriha\/foo\/pull\/1/);
});

test('sendReminders reports per-webhook results', async () => {
  (globalThis as { fetch: unknown }).fetch = async () => ({ ok: true, status: 200 });
  const res = await sendReminders(data, {
    teams: 'https://teams.example',
    slack: 'https://slack.example',
  });
  assert.deepEqual(res.teams, { ok: true, status: 200 });
  assert.deepEqual(res.slack, { ok: true, status: 200 });
});

test('sendReminders skips unconfigured webhooks and surfaces failures', async () => {
  (globalThis as { fetch: unknown }).fetch = async () => ({ ok: false, status: 400 });
  const res = await sendReminders(data, { teams: 'https://teams.example' });
  assert.equal(res.slack, undefined);
  assert.deepEqual(res.teams, { ok: false, status: 400 });
});

test('sendReminders reports network failure as status 0', async () => {
  (globalThis as { fetch: unknown }).fetch = async () => {
    throw new Error('network down');
  };
  const res = await sendReminders(data, { teams: 'https://teams.example' });
  assert.deepEqual(res.teams, { ok: false, status: 0 });
});
