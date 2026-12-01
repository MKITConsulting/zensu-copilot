import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';

const USAGE = 'usage: probe.mjs <run-root> <name> <plugin> [--saved-trust | --saved-trust-parent] [--trust-project] [--prompt-mode-hooks]';
const [runRoot, name, pluginArg, ...flags] = process.argv.slice(2);
if (!runRoot || !name || !pluginArg || flags.some(flag => !['--saved-trust', '--saved-trust-parent', '--trust-project', '--prompt-mode-hooks'].includes(flag))) throw new Error(USAGE);
const savedTrust = flags.includes('--saved-trust');
const savedTrustParent = flags.includes('--saved-trust-parent');
const trustProject = flags.includes('--trust-project');
const promptModeHooks = flags.includes('--prompt-mode-hooks');
const root = path.join(path.resolve(runRoot), name);
if (fs.existsSync(root)) throw new Error(`run directory already exists: ${root}`);
const dirs = Object.fromEntries(['home', 'userhome', 'project', 'hooks', 'logs', 'bin'].map(key => [key, path.join(root, key)]));
for (const dir of Object.values(dirs)) fs.mkdirSync(dir, { recursive: true });
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const save = (file, value) => fs.writeFileSync(path.join(root, file), JSON.stringify(value, null, 2) + '\n');
const which = command => execFileSync('/usr/bin/which', [command]).toString().trim();
const copilotEntry = fs.realpathSync(which('copilot'));
const gitBinary = which('git');
const model = 'gpt-5.4';
const ORDER = crypto.randomUUID();
const SESSION = crypto.randomUUID();

const plugin = path.join(root, 'plugin');
fs.cpSync(fs.realpathSync(pluginArg), plugin, { recursive: true });
const receipt = fs.readFileSync(path.join(plugin, 'build.json'));
const pluginVersion = JSON.parse(fs.readFileSync(path.join(plugin, 'plugin.json'), 'utf8')).version;
const trustedFolders = savedTrust ? [dirs.project] : savedTrustParent ? [root] : [];
fs.writeFileSync(path.join(dirs.home, 'config.json'), JSON.stringify({ firstLaunchAt: new Date().toISOString(), trustedFolders }));
fs.writeFileSync(path.join(dirs.project, 'README.md'), 'Disposable project for a work-order launcher probe.\n');
const git = (...args) => execFileSync(gitBinary, ['-C', dirs.project, ...args], { stdio: 'pipe' });
git('init', '-q');
git('config', 'user.name', 'Zensu Live Validation');
git('config', 'user.email', 'live-validation@example.invalid');
git('add', '.');
git('commit', '-qm', 'test: seed probe project');
fs.symlinkSync(process.execPath, path.join(dirs.bin, 'node'));
fs.symlinkSync(gitBinary, path.join(dirs.bin, 'git'));

function inventory(dir) {
  const result = {};
  if (!fs.existsSync(dir)) return result;
  const walk = current => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) result[path.relative(dir, full)] = sha(fs.readFileSync(full));
    }
  };
  walk(dir);
  return result;
}
function globalState() {
  const home = os.homedir();
  const copilotHome = path.join(home, '.copilot');
  const files = [path.join(home, '.zensu/config.json'), ...['settings.json', 'config.json', 'permissions-config.json', 'mcp-config.json'].map(file => path.join(copilotHome, file))];
  const sessionState = path.join(copilotHome, 'session-state');
  return {
    files: Object.fromEntries(files.map(file => [file, fs.existsSync(file) ? sha(fs.readFileSync(file)) : null])),
    installedZensu: inventory(path.join(copilotHome, 'installed-plugins/zensu/zensu')),
    sessionStateEntries: fs.existsSync(sessionState) ? fs.readdirSync(sessionState).length : null,
    packageCache: fs.existsSync(path.join(home, 'Library/Caches/copilot/pkg/darwin-arm64')) ? fs.readdirSync(path.join(home, 'Library/Caches/copilot/pkg/darwin-arm64')).sort() : null,
  };
}

const selectors = ['COPILOT_PLUGIN_ROOT', 'COPILOT_SESSION_ID', 'ZENSU_BOUND_SESSION_ID'];
const probeCommand = n => `printf 'probe-${n}'; for v in ${selectors.join(' ')}; do printf ' %s=[%s]' "$v" "$(printenv "$v")"; done; printf '\\n'`;
const requests = [];
const issued = [];
let chatRequests = 0;
function chunk(delta, finish) {
  return `data: ${JSON.stringify({ id: 'chatcmpl-probe', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const server = http.createServer((request, response) => {
  const parts = [];
  request.on('data', part => parts.push(part));
  request.on('end', () => {
    const raw = Buffer.concat(parts).toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = {}; }
    const entry = { t: Date.now(), method: request.method, url: request.url };
    requests.push(entry);
    if (request.method === 'GET' && /models/.test(request.url)) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: model, object: 'model', owned_by: 'probe' }] }));
      return;
    }
    if (request.method !== 'POST' || !/chat\/completions/.test(request.url) || chatRequests >= 6) {
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'probe refused' } }));
      return;
    }
    chatRequests += 1;
    entry.chat = chatRequests;
    const toolResults = (body.messages || []).filter(message => message.role === 'tool').length;
    const offersBash = (body.tools || []).some(tool => tool?.function?.name === 'bash');
    const call = offersBash && toolResults < 2
      ? { id: `call_probe_${toolResults + 1}`, arguments: JSON.stringify({ command: probeCommand(toolResults + 1), description: `Launcher probe ${toolResults + 1}` }) }
      : null;
    if (call) issued.push(call.id);
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    if (call) {
      response.write(chunk({ role: 'assistant', content: null, tool_calls: [{ index: 0, id: call.id, type: 'function', function: { name: 'bash', arguments: '' } }] }, null));
      response.write(chunk({ tool_calls: [{ index: 0, function: { arguments: call.arguments } }] }, null));
      response.write(chunk({}, 'tool_calls'));
    } else {
      response.write(chunk({ role: 'assistant', content: 'Probe complete.' }, null));
      response.write(chunk({}, 'stop'));
    }
    response.write(`data: ${JSON.stringify({ id: 'chatcmpl-probe', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model, choices: [], usage })}\n\n`);
    response.end('data: [DONE]\n\n');
  });
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const env = {};
for (const [key, value] of Object.entries(process.env)) {
  if (/^(CLAUDE|ZENSU_|COPILOT_|GITHUB_COPILOT_|GH_|GITHUB_)/.test(key) || ['PLUGIN_ROOT', 'PLUGIN_DATA', 'NODE_OPTIONS', 'OLLAMA_HOST'].includes(key)) continue;
  env[key] = value;
}
Object.assign(env, {
  HOME: dirs.userhome, PATH: `${dirs.bin}:/usr/bin:/bin:/usr/sbin:/sbin`, COPILOT_HOME: dirs.home,
  COPILOT_OFFLINE: 'true', COPILOT_AUTO_UPDATE: 'false', COPILOT_DISABLE_LOGIN_SHELL_ENV: '1',
  COPILOT_PROVIDER_BASE_URL: `http://127.0.0.1:${port}/v1`, COPILOT_PROVIDER_TYPE: 'openai', COPILOT_PROVIDER_API_KEY: 'offline-probe',
  COPILOT_PROVIDER_WIRE_API: 'completions', COPILOT_MODEL: model, ZENSU_COPILOT_CAPTURE_DIR: dirs.hooks,
  ZENSU_SESSION_TOKEN: 'zst_probe_placeholder',
});
if (promptModeHooks) env.GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS = 'true';
const args = [path.join(plugin, 'harness', 'launcher.js'), '--order', ORDER, '--session-id', SESSION, '--project', dirs.project,
  '--copilot', copilotEntry, '--log', path.join(root, 'copilot.log'), ...(trustProject ? ['--trust-project'] : []), '--',
  '--allow-all-tools', '--log-level', 'debug', '--log-dir', dirs.logs];
save('command.json', { node: process.execPath, args, envOverrides: Object.fromEntries(Object.entries(env).filter(([key]) => /^(HOME|PATH|COPILOT_|ZENSU_)/.test(key))) });
const before = globalState();
const started = Date.now();
const child = spawn(process.execPath, args, { cwd: dirs.project, env, stdio: ['ignore', 'pipe', 'pipe'] });
let stdout = '';
let stderr = '';
child.stdout.on('data', part => { stdout += part; });
child.stderr.on('data', part => { stderr += part; });
const timer = setTimeout(() => child.kill('SIGTERM'), 300000);
const exitCode = await new Promise(resolve => child.on('close', resolve));
clearTimeout(timer);
server.close();
const after = globalState();

const stream = fs.existsSync(path.join(root, 'copilot.log')) ? fs.readFileSync(path.join(root, 'copilot.log'), 'utf8').split('\n') : [];
const events = stream.map(line => { try { return JSON.parse(line); } catch { return null; } }).filter(event => event && typeof event === 'object');
const startEvent = events.find(event => event.type === 'session.start')?.data || {};
const bash = events.filter(event => event.type === 'tool.execution_complete').map(event => String(event.data?.result?.content || '').split('\n')[0]);
const hookStarts = {};
const sessionEvents = path.join(dirs.home, 'session-state', SESSION, 'events.jsonl');
if (fs.existsSync(sessionEvents)) {
  for (const line of fs.readFileSync(sessionEvents, 'utf8').split('\n')) {
    try {
      const event = JSON.parse(line);
      if (event.type === 'hook.start') hookStarts[event.data.hookType] = (hookStarts[event.data.hookType] || 0) + 1;
    } catch {}
  }
}
const nonJson = stream.filter(line => line && !line.startsWith('{'));
save('run.json', {
  name, savedTrust, savedTrustParent, trustProject, promptModeHooks, plugin, pluginVersion, buildJsonSha256: sha(receipt), copilotVersion: startEvent.copilotVersion || null,
  session: SESSION, started, elapsedSeconds: (Date.now() - started) / 1000, launcherExit: exitCode,
  launcherEvents: stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)), launcherStderr: stderr.trim(),
  copilotStderr: nonJson, streamTypes: events.map(event => event.type), chatRequests, issued, bash, hookStarts,
  dispatcherCaptures: fs.readdirSync(dirs.hooks).sort(),
  regularCopilotHomeUnchanged: JSON.stringify(before) === JSON.stringify(after),
});
console.log(JSON.stringify({ name, exitCode, events: stdout.trim(), chatRequests, bash: bash.length, hookStarts: Object.values(hookStarts).reduce((a, b) => a + b, 0) }));
