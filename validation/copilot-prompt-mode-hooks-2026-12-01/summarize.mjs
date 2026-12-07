import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [runRoot, ...names] = process.argv.slice(2);
if (!runRoot || !names.length) throw new Error('usage: summarize.mjs <run-root> <name>...');
const home = os.homedir();

function summarize(name) {
  const root = path.join(path.resolve(runRoot), name);
  const run = JSON.parse(fs.readFileSync(path.join(root, 'run.json'), 'utf8'));
  const sanitize = text => {
    let value = String(text).split(root).join('<run>').split(home).join('<home>');
    if (run.sessionId) value = value.split(run.sessionId).join('<session-id>');
    return value;
  };
  const receipt = check => ({ version: check.version, buildJsonSha256: check.buildJsonSha256, files: check.files,
    missing: check.missing.length, extra: check.extra.length, different: check.different.length });
  return {
    name, copilotVersion: run.copilotVersion, pluginSource: run.mode, savedFolderTrust: run.trust, trustFolderFlag: run.trustFolderFlag, userHook: run.userHook, extraEnv: run.extraEnv,
    pluginReceiptBefore: receipt(run.receiptBefore), pluginReceiptAfter: receipt(run.receiptAfter),
    exitCode: run.exitCode, signal: run.signal, timedOut: run.timedOut, elapsedSeconds: Math.round(run.elapsedSeconds * 10) / 10,
    chatRequests: run.chatRequests, scriptedBashCalls: run.issued.length,
    bashResults: run.toolResults.map(result => ({ id: result.id, success: result.success, output: sanitize(result.content).split('\n')[0] })),
    hostHookEvents: run.hookEvents,
    zensuDispatcherEvents: run.dispatcherCaptures.map(file => file.replace(/\.json$/, '').split('-').slice(2).join('-')),
    userHookLog: run.userHookLog,
    hostLog: run.logLines.map(line => sanitize(line.replace(/^\S+ /, ''))),
    regularCopilotHomeUnchanged: run.globalStateUnchanged,
  };
}

process.stdout.write(JSON.stringify({ runs: names.map(summarize) }, null, 2) + '\n');
