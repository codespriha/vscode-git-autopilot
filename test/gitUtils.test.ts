import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRemote, parsePrUrl, buildAuthEnv, mergeChanges } from '../src/gitUtils.js';

test('parse https remote', () => {
  const r = parseRemote('https://github.com/codespriha/custom-responsive-image.git');
  assert.deepEqual(
    { host: r?.host, owner: r?.owner, repo: r?.repo, https: r?.https },
    {
      host: 'github.com',
      owner: 'codespriha',
      repo: 'custom-responsive-image',
      https: true,
    },
  );
});

test('parse scp-like ssh remote', () => {
  const r = parseRemote('git@github.com:codespriha/foo.git');
  assert.equal(r?.host, 'github.com');
  assert.equal(r?.repo, 'foo');
  assert.equal(r?.https, false);
});

test('parse ssh alias remote', () => {
  const r = parseRemote('git@github-codespriha:codespriha/freeze-panes-table.git');
  assert.equal(r?.host, 'github-codespriha');
  assert.equal(r?.owner, 'codespriha');
});

test('invalid remote returns null', () => {
  assert.equal(parseRemote(''), null);
  assert.equal(parseRemote('not-a-url'), null);
});

test('buildAuthEnv injects encoded header without leaking the token', () => {
  const env = buildAuthEnv('github.com', 't0k3n');
  assert.equal(env.GIT_CONFIG_COUNT, '1');
  assert.equal(env.GIT_CONFIG_KEY_0, 'http.extraHeader');
  assert.match(env.GIT_CONFIG_VALUE_0 ?? '', /^AUTHORIZATION: basic /);
  assert.ok(!(env.GIT_CONFIG_VALUE_0 ?? '').includes('t0k3n'));
});

test('mergeChanges combines status and numstat', () => {
  const changes = mergeChanges('M\tsrc/a.ts\nA\tsrc/b.ts', '12\t4\tsrc/a.ts\n30\t0\tsrc/b.ts');
  assert.equal(changes.length, 2);
  const a = changes.find((c) => c.path === 'src/a.ts');
  assert.deepEqual(a, { path: 'src/a.ts', status: 'M', added: 12, deleted: 4 });
});

test('parsePrUrl extracts owner repo and number', () => {
  const p = parsePrUrl('https://github.com/codespriha/custom-responsive-image/pull/42');
  assert.deepEqual(p, { owner: 'codespriha', repo: 'custom-responsive-image', number: 42 });
  assert.equal(parsePrUrl('https://example.com/foo'), null);
});
