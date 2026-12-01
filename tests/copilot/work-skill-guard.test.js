'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const plugin = path.resolve(__dirname, '../../src/plugin');
const skill = fs.readFileSync(path.join(plugin, 'skills/zensu-work/SKILL.md'), 'utf8');

function stepZero() {
  const from = skill.indexOf('## Step 0 — Helpers');
  assert(from >= 0, 'missing Step 0');
  const match = /```bash\n([\s\S]*?)```/.exec(skill.slice(from));
  assert(match, 'missing Step 0 bash block');
  return match[1];
}

function run(root) {
  const env = { PATH: process.env.PATH, HOME: os.tmpdir() };
  if (root !== undefined) env.COPILOT_PLUGIN_ROOT = root;
  const script = `${stepZero()}\nprintf '%s\\n%s\\n' "$WO" "$LOG"`;
  const result = spawnSync('bash', ['-c', script], { env, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

test('zensu-work Step 0 stops a session without the hook binding and names folder trust', () => {
  for (const root of [undefined, '']) {
    const unbound = run(root);
    assert.equal(unbound.status, 1);
    assert.match(unbound.output, /^FATAL: Zensu hooks did not run for this command/);
    assert.match(unbound.output, /--trust-project/);
    assert.match(unbound.output, /copilot|Copilot CLI/);
    assert.doesNotMatch(unbound.output, /start a fresh/);
  }
  const bound = run(plugin);
  assert.equal(bound.status, 0, bound.output);
  assert.equal(bound.output, `${plugin}/hooks/lib/zensu-work-order.sh\n${plugin}/hooks/lib/zensu-log.sh\n`);
  assert.match(skill, /When this prints `FATAL`, end the session/);
});
