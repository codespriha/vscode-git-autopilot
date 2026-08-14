import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCommitMessage, slugify } from '../src/commitMessage.js';

test('single new file produces feat with scope', () => {
  const msg = generateCommitMessage([
    { path: 'src/feature-toggle.ts', status: 'A', added: 42, deleted: 0 },
  ]);
  assert.ok(msg);
  assert.equal(msg.subject, 'feat(src): add feature toggle');
  assert.match(msg.full, /- A src\/feature-toggle\.ts \(\+42\)/);
});

test('docs files produce docs type', () => {
  const msg = generateCommitMessage([{ path: 'README.md', status: 'M', added: 3, deleted: 1 }]);
  assert.ok(msg);
  assert.equal(msg.subject, 'docs: update readme');
});

test('fix keywords in the diff switch the type to fix', () => {
  const msg = generateCommitMessage(
    [{ path: 'src/image.ts', status: 'M', added: 10, deleted: 2 }],
    'fix a bug where the badge was hidden',
  );
  assert.ok(msg);
  assert.match(msg.subject, /^fix/);
});

test('deletions-only produce refactor', () => {
  const msg = generateCommitMessage([{ path: 'test/old.test.ts', status: 'D', added: 0, deleted: 80 }]);
  assert.ok(msg);
  assert.match(msg.subject, /^refactor/);
});

test('multi-file uses biggest file for topic and lists files in body', () => {
  const msg = generateCommitMessage([
    { path: 'src/index.ts', status: 'M', added: 5, deleted: 1 },
    { path: 'src/image.ts', status: 'M', added: 120, deleted: 30 },
  ]);
  assert.ok(msg);
  assert.equal(msg.subject, 'feat(src): add image and 1 more');
  assert.match(msg.body, /- M src\/image\.ts \(\+120 -30\)/);
});

test('packages scope uses two segments', () => {
  const msg = generateCommitMessage([
    { path: 'packages/foo/src/index.ts', status: 'M', added: 1, deleted: 1 },
  ]);
  assert.ok(msg);
  assert.match(msg.subject, /^feat\(packages\/foo\)/);
});

test('empty changes return null', () => {
  assert.equal(generateCommitMessage([]), null);
});

test('slugify normalizes text into git-safe slug', () => {
  assert.equal(slugify('Add Cool Feature!'), 'add-cool-feature');
  assert.equal(slugify(''), '');
});
