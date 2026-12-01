'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { dispatch } = require('../../src/dispatcher');

const plugin = path.resolve(__dirname, '../../src/plugin');

function fixture(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'zensu-launcher-receipt-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(CLAUDE_|COPILOT_|ZENSU_)/.test(key) || ['PLUGIN_ROOT', 'PLUGIN_DATA', 'NODE_OPTIONS'].includes(key)) delete env[key];
  }
  const receipts = path.join(base, 'receipts');
  fs.mkdirSync(receipts, { mode: 0o700 });
  Object.assign(env, { HOME: base, COPILOT_HOME: path.join(base, 'copilot'), COPILOT_PLUGIN_DATA: path.join(base, 'data'),
    ZENSU_LAUNCHER_RECEIPT_DIR: receipts });
  const sessionId = crypto.randomUUID();
  const prompt = (raw = {}, overrides = {}) => dispatch('userPromptSubmitted', { sessionId, cwd: base, prompt: 'work', ...raw },
    { env: { ...env, ...overrides }, root: plugin });
  const receipt = id => path.join(receipts, `${crypto.createHash('sha256').update(id).digest('hex')}.json`);
  return { base, receipts, sessionId, prompt, receipt };
}

test('a main-session hook confirms the launcher session with its plugin root', t => {
  const f = fixture(t);
  assert.deepEqual(f.prompt(), {});
  const file = f.receipt(f.sessionId);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')),
    { schemaVersion: 1, sessionId: f.sessionId, pluginRoot: fs.realpathSync.native(plugin) });
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(f.receipts), [path.basename(file)]);
  assert.deepEqual(f.prompt(), {});
  assert.deepEqual(fs.readdirSync(f.receipts), [path.basename(file)]);
});

test('a subagent event never confirms the launcher session', t => {
  const f = fixture(t);
  f.prompt();
  fs.rmSync(f.receipt(f.sessionId));
  const child = crypto.randomUUID();
  assert.deepEqual(f.prompt({ sessionId: child, agentId: child, agentType: 'zensu:review-aspect', parentAgentId: f.sessionId }), {});
  assert.deepEqual(fs.readdirSync(f.receipts), []);
});

test('an unsafe, linked, relative or missing receipt directory is skipped without failing the hook', t => {
  const f = fixture(t);
  const open = path.join(f.base, 'open');
  fs.mkdirSync(open);
  fs.chmodSync(open, 0o770);
  const link = path.join(f.base, 'link');
  fs.symlinkSync(f.receipts, link);
  for (const target of [open, link, 'relative/receipts', path.join(f.base, 'missing')]) {
    assert.deepEqual(f.prompt({}, { ZENSU_LAUNCHER_RECEIPT_DIR: target }), {}, target);
  }
  assert.deepEqual(fs.readdirSync(open), []);
  assert.deepEqual(fs.readdirSync(f.receipts), []);
  assert.deepEqual(f.prompt({}, { ZENSU_LAUNCHER_RECEIPT_DIR: '' }), {});
  assert.deepEqual(fs.readdirSync(f.receipts), []);
});
