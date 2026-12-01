import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';

const USAGE = 'usage: probe.mjs <run-root> <name> <plugin> <installed|plugin-dir> [--trust] [--trust-folder] [--user-hook] [--env=NAME=VALUE]';
const [runRoot, name, pluginArg, mode, ...flags] = process.argv.slice(2);
if (!runRoot || !name || !pluginArg || !['installed', 'plugin-dir'].includes(mode)) throw new Error(USAGE);
for (const flag of flags) if (!['--trust', '--trust-folder', '--user-hook'].includes(flag) && !/^--env=[A-Z_]+=.*/.test(flag)) throw new Error(USAGE);
const trust = flags.includes('--trust');
const trustFolderFlag = flags.includes('--trust-folder');
const userHook = flags.includes('--user-hook');
const extraEnv = Object.fromEntries(flags.filter(flag => flag.startsWith('--env=')).map(flag => {
  const [key, ...value] = flag.slice('--env='.length).split('=');
  return [key, value.join('=')];
}));

const root = path.join(path.resolve(runRoot), name);
if (fs.existsSync(root)) throw new Error(`run directory already exists: ${root}`);
const dirs = Object.fromEntries(['home', 'userhome', 'project', 'hooks', 'logs', 'provider', 'bin'].map(key => [key, path.join(root, key)]));
for (const dir of Object.values(dirs)) fs.mkdirSync(dir, { recursive: true });
const sha = data => crypto.createHash('sha256').update(data).digest('hex');
const save = (file, value) => fs.writeFileSync(path.join(root, file), JSON.stringify(value, null, 2) + '\n');
const which = command => execFileSync('/usr/bin/which', [command]).toString().trim();
const copilotEntry = fs.realpathSync(which('copilot'));
const gitBinary = which('git');
const nodeBinary = process.execPath;
const model = 'gpt-5.4';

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
function receiptCheck(dir) {
  const receipt = fs.readFileSync(path.join(dir, 'build.json'));
  const build = JSON.parse(receipt);
  const files = inventory(dir);
  delete files['build.json'];
  const expected = Object.fromEntries(build.files.map(file => [file.target, file.sha256]));
  const missing = Object.keys(expected).filter(file => !(file in files));
  const extra = Object.keys(files).filter(file => !(file in expected));
  const different = Object.keys(expected).filter(file => file in files && files[file] !== expected[file]);
  return { version: build.version, buildJsonSha256: sha(receipt), files: Object.keys(expected).length, missing, extra, different };
}

const plugin = mode === 'installed' ? path.join(dirs.home, 'installed-plugins', 'zensu', 'zensu') : path.join(root, 'plugin');
fs.cpSync(fs.realpathSync(pluginArg), plugin, { recursive: true });
const receiptBefore = receiptCheck(plugin);
const marketplace = { source: 'github', repo: 'MKITConsulting/zensu-copilot', ref: 'marketplace' };
const config = { firstLaunchAt: new Date().toISOString(), trustedFolders: trust ? [dirs.project] : [] };
if (mode === 'installed') {
  config.installedPlugins = [{ name: 'zensu', marketplace: 'zensu', version: receiptBefore.version, installed_at: new Date().toISOString(),
    cache_path: plugin, installed_source: marketplace, enabled: true }];
  fs.writeFileSync(path.join(dirs.home, 'settings.json'), JSON.stringify({ enabledPlugins: { 'zensu@zensu': true }, extraKnownMarketplaces: { zensu: { source: marketplace } } }, null, 2));
}
fs.writeFileSync(path.join(dirs.home, 'config.json'), JSON.stringify(config, null, 2));
const userHookLog = path.join(root, 'user-hook.log');
if (userHook) {
  fs.mkdirSync(path.join(dirs.home, 'hooks'), { recursive: true });
  const command = event => ({ type: 'command', bash: `printf '%s\\n' ${event} >> '${userHookLog}'; printf '{}\\n'`, timeoutSec: 10 });
  fs.writeFileSync(path.join(dirs.home, 'hooks', 'user-probe.json'), JSON.stringify({ version: 1, hooks: { sessionStart: [command('sessionStart')], preToolUse: [command('preToolUse')] } }, null, 2));
}

fs.writeFileSync(path.join(dirs.project, 'README.md'), 'Disposable project for a Copilot CLI prompt-mode hook probe.\n');
const git = (...args) => execFileSync(gitBinary, ['-C', dirs.project, ...args], { stdio: 'pipe' });
git('init', '-q');
git('config', 'user.name', 'Zensu Live Validation');
git('config', 'user.email', 'live-validation@example.invalid');
git('add', '.');
git('commit', '-qm', 'test: seed probe project');
fs.symlinkSync(nodeBinary, path.join(dirs.bin, 'node'));
fs.symlinkSync(gitBinary, path.join(dirs.bin, 'git'));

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

const probeCommand = n => `printf 'probe-${n} COPILOT_PLUGIN_ROOT=[%s] ZENSU_BOUND_SESSION_ID=[%s]\\n' "\${COPILOT_PLUGIN_ROOT-}" "\${ZENSU_BOUND_SESSION_ID-}"`;
const requests = [];
const issued = [];
let chatRequests = 0;
let child = null;
let killed = null;
const stopChild = reason => {
  if (killed || !child) return;
  killed = { reason, t: Date.now() };
  try { process.kill(-child.pid, 'SIGTERM'); } catch {}
  setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 5000).unref();
};
function chunk(delta, finish) {
  return `data: ${JSON.stringify({ id: 'chatcmpl-probe', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}
const server = http.createServer((request, response) => {
  const parts = [];
  request.on('data', part => parts.push(part));
  request.on('end', () => {
    const raw = Buffer.concat(parts).toString('utf8');
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = { unparsed: true }; }
    const entry = { index: requests.length, t: Date.now(), method: request.method, url: request.url, bytes: Buffer.byteLength(raw) };
    requests.push(entry);
    fs.writeFileSync(path.join(dirs.provider, `request-${String(entry.index).padStart(3, '0')}.json`), JSON.stringify({ method: request.method, url: request.url, body }, null, 2));
    if (request.method === 'GET' && /models/.test(request.url)) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ object: 'list', data: [{ id: model, object: 'model', owned_by: 'probe' }] }));
      return;
    }
    if (request.method !== 'POST' || !/chat\/completions/.test(request.url)) {
      entry.unhandled = true;
      response.writeHead(404, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'not handled by probe provider' } }));
      return;
    }
    chatRequests += 1;
    entry.chat = chatRequests;
    if (chatRequests >= 6) {
      entry.stoppedRun = true;
      response.writeHead(503, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ error: { message: 'probe stopped the run' } }));
      stopChild(`chat request ${chatRequests} arrived`);
      return;
    }
    const toolResults = (body.messages || []).filter(message => message.role === 'tool').length;
    const offersBash = (body.tools || []).some(tool => tool?.function?.name === 'bash');
    entry.toolResults = toolResults;
    entry.offersBash = offersBash;
    const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
    const call = offersBash && toolResults < 2
      ? { id: `call_probe_${toolResults + 1}`, name: 'bash', arguments: JSON.stringify({ command: probeCommand(toolResults + 1), description: `Binding probe ${toolResults + 1}` }) }
      : null;
    if (call) issued.push({ request: entry.index, id: call.id, arguments: call.arguments });
    entry.response = call ? { tool: call.name, id: call.id } : { text: true };
    if (body.stream) {
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      if (call) {
        response.write(chunk({ role: 'assistant', content: null, tool_calls: [{ index: 0, id: call.id, type: 'function', function: { name: call.name, arguments: '' } }] }, null));
        response.write(chunk({ tool_calls: [{ index: 0, function: { arguments: call.arguments } }] }, null));
        response.write(chunk({}, 'tool_calls'));
      } else {
        response.write(chunk({ role: 'assistant', content: 'Probe complete.' }, null));
        response.write(chunk({}, 'stop'));
      }
      response.write(`data: ${JSON.stringify({ id: 'chatcmpl-probe', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model, choices: [], usage })}\n\n`);
      response.end('data: [DONE]\n\n');
      return;
    }
    const message = call
      ? { role: 'assistant', content: null, tool_calls: [{ id: call.id, type: 'function', function: { name: call.name, arguments: call.arguments } }] }
      : { role: 'assistant', content: 'Probe complete.' };
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify({ id: 'chatcmpl-probe', object: 'chat.completion', created: Math.floor(Date.now() / 1000), model, choices: [{ index: 0, message, finish_reason: call ? 'tool_calls' : 'stop' }], usage }));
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
  HOME: dirs.userhome, PWD: dirs.project, PATH: `${dirs.bin}:/usr/bin:/bin:/usr/sbin:/sbin`,
  COPILOT_HOME: dirs.home, COPILOT_OFFLINE: 'true', COPILOT_AUTO_UPDATE: 'false',
  COPILOT_DISABLE_LOGIN_SHELL_ENV: '1', COPILOT_PROVIDER_BASE_URL: `http://127.0.0.1:${port}/v1`, COPILOT_PROVIDER_TYPE: 'openai',
  COPILOT_PROVIDER_API_KEY: 'offline-probe', COPILOT_PROVIDER_WIRE_API: 'completions', COPILOT_MODEL: model,
  ZENSU_COPILOT_CAPTURE_DIR: dirs.hooks,
});
if (mode === 'plugin-dir') env.COPILOT_PLUGIN_DIR_ONLY = 'true';
Object.assign(env, extraEnv);
const args = [copilotEntry, '-C', dirs.project];
if (mode === 'plugin-dir') args.push('--plugin-dir', plugin, '--add-dir', plugin);
if (trustFolderFlag) args.push('--trust-folder');
args.push('--output-format', 'json', '--no-auto-update', '--no-ask-user', '--disable-builtin-mcps', '--allow-all-tools',
  '--log-level', 'debug', '--log-dir', dirs.logs, '-p', 'Run the binding probe.');
save('command.json', { node: nodeBinary, args, envOverrides: Object.fromEntries(Object.entries(env).filter(([key]) => /^(HOME|PWD|PATH|COPILOT_|GITHUB_COPILOT_|ZENSU_)/.test(key))) });
const before = globalState();
save('global-before.json', before);
const started = Date.now();
child = spawn(nodeBinary, args, { cwd: dirs.project, env, stdio: ['ignore', fs.openSync(path.join(root, 'output.jsonl'), 'w'), fs.openSync(path.join(root, 'stderr.txt'), 'w')], detached: true });
let timedOut = false;
const timer = setTimeout(() => { timedOut = true; stopChild('timeout'); }, 600 * 1000);
const code = await new Promise(resolve => child.on('exit', (exitCode, signal) => resolve({ exitCode, signal })));
clearTimeout(timer);
server.close();
const after = globalState();
save('global-after.json', after);

const output = fs.readFileSync(path.join(root, 'output.jsonl'), 'utf8').split('\n').filter(Boolean)
  .map(line => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
const start = output.find(event => event.type === 'session.start')?.data || {};
const toolResults = output.filter(event => event.type === 'tool.execution_complete')
  .map(event => ({ id: event.data.toolCallId, success: event.data.success, content: event.data.result?.content ?? null }));
const hookEvents = {};
const sessionEvents = start.sessionId ? path.join(dirs.home, 'session-state', start.sessionId, 'events.jsonl') : null;
if (sessionEvents && fs.existsSync(sessionEvents)) {
  for (const line of fs.readFileSync(sessionEvents, 'utf8').split('\n').filter(Boolean)) {
    let event;
    try { event = JSON.parse(line); } catch { continue; }
    if (!/^hook\./.test(event.type)) continue;
    const key = `${event.type}:${event.data?.hookType || '?'}`;
    hookEvents[key] = (hookEvents[key] || 0) + 1;
  }
}
const logLines = fs.readdirSync(dirs.logs).filter(file => file.endsWith('.log'))
  .flatMap(file => fs.readFileSync(path.join(dirs.logs, file), 'utf8').split('\n'))
  .filter(line => /has_hooks|Loading repo hooks in prompt mode|Plugins loaded|no hook session for session id/.test(line));
save('run.json', {
  name, mode, trust, trustFolderFlag, userHook, extraEnv, port, model, copilotVersion: start.copilotVersion || null, sessionId: start.sessionId || null,
  plugin, receiptBefore, receiptAfter: receiptCheck(plugin), started, elapsedSeconds: (Date.now() - started) / 1000, timedOut, killed, ...code,
  chatRequests, requests, issued, toolResults, hookEvents,
  dispatcherCaptures: fs.readdirSync(dirs.hooks).sort(),
  userHookLog: fs.existsSync(userHookLog) ? fs.readFileSync(userHookLog, 'utf8').split('\n').filter(Boolean) : null,
  logLines, globalStateUnchanged: JSON.stringify(before) === JSON.stringify(after),
});
console.log(JSON.stringify({ name, copilotVersion: start.copilotVersion || null, exit: code, timedOut, chatRequests, issued: issued.length,
  hookEvents: Object.values(hookEvents).reduce((sum, count) => sum + count, 0), dispatcherCaptures: fs.readdirSync(dirs.hooks).length,
  globalStateUnchanged: JSON.stringify(before) === JSON.stringify(after) }));
