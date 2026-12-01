import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const pairs = process.argv.slice(2);
if (!pairs.length || pairs.some(pair => !/^[a-z0-9-]+=.+/.test(pair))) throw new Error('usage: summarize.mjs <label>=<run-dir>...');
const home = os.homedir();

function summarize(pair) {
  const [label, dir] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
  const root = fs.realpathSync(path.resolve(dir));
  const run = JSON.parse(fs.readFileSync(path.join(root, 'run.json'), 'utf8'));
  const sanitize = text => String(text).split(root).join('<run>').split(path.resolve(dir)).join('<run>')
    .split(home).join('<home>').split(run.session).join('<session-id>');
  return {
    label, copilotVersion: run.copilotVersion, pluginVersion: run.pluginVersion, buildJsonSha256: run.buildJsonSha256,
    savedTrust: run.savedTrust ? 'project folder' : run.savedTrustParent ? 'parent folder' : 'none',
    trustProject: run.trustProject, promptModeHooksInCallerEnv: Boolean(run.promptModeHooks),
    launcherExit: run.launcherExit, elapsedSeconds: Math.round(run.elapsedSeconds * 10) / 10,
    launcherEvents: run.launcherEvents.map(event => JSON.parse(sanitize(JSON.stringify(event)))),
    launcherStderr: sanitize(run.launcherStderr),
    copilotStderr: run.copilotStderr.map(sanitize),
    streamTypes: run.streamTypes,
    chatRequests: run.chatRequests, scriptedBashCalls: run.issued.length,
    bashResults: run.bash.map(sanitize),
    hostHookStarts: run.hookStarts,
    zensuDispatcherEvents: run.dispatcherCaptures.map(file => file.replace(/\.json$/, '').split('-').slice(2).join('-')),
    regularCopilotHomeUnchanged: run.regularCopilotHomeUnchanged,
  };
}

process.stdout.write(JSON.stringify({ runs: pairs.map(summarize) }, null, 2) + '\n');
