'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const plugin = path.resolve(__dirname, '../../src/plugin');
const read = name => fs.readFileSync(path.join(plugin, 'skills', name, 'SKILL.md'), 'utf8');
const HOOKS_INACTIVE = 'FATAL: Zensu hooks did not run for this command';
const ROOT_GONE = 'FATAL: active plugin root is unavailable — start a fresh GitHub Copilot CLI session';

function section(text, start, end) {
  const from = text.indexOf(start);
  assert(from >= 0, `missing section ${start}`);
  const to = text.indexOf(end, from + start.length);
  return text.slice(from, to < 0 ? undefined : to);
}
function bashBlock(text) {
  const match = /```bash\n([\s\S]*?)```/.exec(text);
  assert(match, 'missing bash block');
  return match[1].replace(/^ {3}/gm, '');
}
function run(script, root) {
  const env = { PATH: process.env.PATH, HOME: os.tmpdir() };
  if (root !== undefined) env.COPILOT_PLUGIN_ROOT = root;
  const result = spawnSync('bash', ['-c', script], { env, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}
function assertGuard(script, skill) {
  for (const root of [undefined, '']) {
    const unbound = run(script, root);
    assert.equal(unbound.status, 1);
    assert(unbound.output.includes(HOOKS_INACTIVE), unbound.output);
    assert.match(unbound.output, /copilot --trust-folder -p/);
    assert(unbound.output.includes(`then run /${skill} again`), unbound.output);
    assert.doesNotMatch(unbound.output, /start a fresh/);
  }
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'zensu-root-guard-'));
  try {
    const gone = run(script, empty);
    assert.equal(gone.status, 1);
    assert(gone.output.includes(ROOT_GONE), gone.output);
    assert(!gone.output.includes(HOOKS_INACTIVE), gone.output);
  } finally { fs.rmSync(empty, { recursive: true, force: true }); }
  const bound = run(script, plugin);
  assert.equal(bound.status, 0, bound.output);
  assert.equal(bound.output, '');
}

test('the zensu-tdd Phase 0 guard stops an unbound shell with the folder-trust remedy, not a restart', () => {
  const step = section(read('zensu-tdd'), '1. **Validate the active plugin root once.**', '\n2. ');
  assertGuard(bashBlock(step), 'zensu-tdd');
  assert.match(step, /Never continue the workflow without the hooks/);
  assert.match(step, /never derive a root from this skill's own directory/);
});

test('the zensu-pr-team-review Step 0 guard separates missing hooks from a missing installation', () => {
  const step = section(read('zensu-pr-team-review'), '## Step 0 — Resolve the VCS driver', '\n## ');
  assertGuard(bashBlock(step), 'zensu-pr-team-review');
});

test('the doctor fallback names folder trust when the plugin root rendered empty', () => {
  const fallback = section(read('zensu-doctor'), 'If the bash call itself fails to run', '\nPrint its output verbatim');
  const blocks = [...fallback.matchAll(/```\n([\s\S]*?)```/g)].map(match => match[1]);
  assert.equal(blocks.length, 2);
  assert.match(fallback, /`\/hooks\/lib\/zensu-doctor\.sh` with nothing before `\/hooks`/);
  assert.match(blocks[0], /❌ {2}Hooks: Zensu hooks did not run for this command/);
  assert.match(blocks[0], /copilot --trust-folder -p/);
  assert.doesNotMatch(blocks[0], /start a fresh/);
  assert.match(blocks[1], /❌ {2}Session Control: plugin root unavailable or invalid — start a fresh GitHub Copilot CLI session/);
  for (const block of blocks) assert.match(block, /^Summary: 1 ❌ {2}0 ⚠️ {2}— resolve the ❌ items first\.$/m);
});
