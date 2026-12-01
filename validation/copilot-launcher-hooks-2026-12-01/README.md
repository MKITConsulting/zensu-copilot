# Copilot CLI work-order launcher and plugin hooks — native capture, 2026-12-01

**Outcome:**

- **The launcher on `main` cannot start a session.** Built from `c39247e`, it
  passes `--no-remote`, and Copilot CLI 1.0.116 refuses to start:
  `error: --no-remote was removed. Use /remote off in a session; manage incoming
  connections in /environments.` The launcher reported `harness_failed`.
- **Without that flag, `main` reports a session without hooks as a success.**
  With only `--no-remote` removed from that launcher, Copilot ran no hook in the
  untrusted folder, yet both Bash calls printed the plugin root and the session
  ID: the launcher had exported them into Copilot's environment. The launcher
  reported `success`.
- **Untrusted folder: the fixed launcher stops the session at its first turn.**
  Built from `dc657be`, it saw no dispatcher receipt when the session's
  `user.message` arrived, stopped Copilot before any model request and reported
  `harness_unavailable`. Its stderr named folder trust and `--trust-project`.
- **`--trust-folder` cannot serve the launcher.** Built from `d4ffd41`, the
  launcher mapped `--trust-project` to `--trust-folder`, and Copilot refused the
  combination: `error: the argument '--session-id <id>' cannot be used with
  '--trust-folder'`. The claim needs its fixed `--session-id`.
- **`--trust-project` now loads every Zensu hook.** Built from `dc657be`, the
  launcher sets `GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS=true` in Copilot's
  environment for the run. All nine Zensu hook events ran, both Bash calls were
  bound, and the launcher reported success.
- **Saved trust also works, for the project folder or a folder above it.** A
  `trustedFolders` entry for the project folder, or for the directory that holds
  it, loaded every Zensu hook without `--trust-project`.

This is a native capture of the host. It used real Copilot CLI 1.0.116 processes,
started by the real launcher of each build. The model is not real: a loopback
OpenAI-compatible provider started by [probe.mjs](probe.mjs) answers every
request, so no premium request was used. This is not a fixture test, and no test
reads these files.

## Setup

**Host:** macOS 26.7.2 on Apple silicon (`darwin-arm64`), Node v26.13.1, and
Copilot CLI 1.0.116.

**Plugin bytes:** three builds of this repository and one variant, each copied
into the run. Their `build.json` SHA-256 values:

| Commit | Change | `build.json` SHA-256 |
| --- | --- | --- |
| `c39247e` | `main` before this change | `09c7fa9ffb1bb711736964739ae85aafd180cf9c9a30fb824f6595065f24fac8` |
| `c39247e` variant | the `main` build with only `'--no-remote', ` removed from `harness/launcher.js` and that file's hash updated in `build.json` | `3012cd023b17f1c6b668a454823177d4089fa81fcdfb00a1769facf7fa0ce1df` |
| `d4ffd41` | receipt check, `--trust-project` as `--trust-folder` | `0cc593efd11bdf8c8074bd0cfec114269568f226da8a150b29dc0b6e0e80b51c` |
| `dc657be` | receipt check, `--trust-project` as the prompt-mode opt-in | `c34075bbad8f4e590b8d2350fbad486f3cc29b27750897fb9c0cc30a5e0365f5` |

**Launcher call:** `harness/launcher.js --order <id> --session-id <id> --project
<run>/project --copilot <copilot> --log <run>/copilot.log [--trust-project] --
--allow-all-tools --log-level debug --log-dir <run>/logs`. No Zensu plugin was
installed in the run's Copilot home, so the launcher passed its own root with
`--plugin-dir`. `--allow-all-tools` does not trust the folder.

**Offline model and isolation:**

- Model and provider: `COPILOT_OFFLINE=true` with a loopback
  `COPILOT_PROVIDER_BASE_URL`, `COPILOT_PROVIDER_TYPE=openai`,
  `COPILOT_PROVIDER_WIRE_API=completions` and `COPILOT_MODEL=gpt-5.4`.
- Isolation: every run had a new `COPILOT_HOME`, a temporary `HOME`, a new Git
  repository as its project folder, and a `PATH` holding only `node`, `git` and
  the system directories. `COPILOT_AUTO_UPDATE=false` was set.
- `ZENSU_SESSION_TOKEN` held a placeholder. No `zensu` CLI was on `PATH`, and the
  scripted model never ran the steps of `/zensu-work`, so no Zensu backend was
  contacted and no lease existed.
- `ZENSU_COPILOT_CAPTURE_DIR` recorded every payload the Zensu dispatcher
  received. The run's own session log counted the host's `hook.start` events.
- Unchanged before and after every run: the regular Copilot home's settings,
  config, permission and MCP files, its installed Zensu plugin, its session-state
  count, `~/.zensu/config.json` and the listing of Copilot's package cache.

**Script:** the provider answered the first two requests that offered `bash` with
one `bash` call each, which prints `COPILOT_PLUGIN_ROOT`, `COPILOT_SESSION_ID` and
`ZENSU_BOUND_SESSION_ID`. It answered the third with `Probe complete.`.

## Results

| Run | Build | Trust | Launcher result | Model requests | Host hook starts | Bash calls bound |
| --- | --- | --- | --- | ---: | ---: | --- |
| `main-untrusted` | `c39247e` | none | `harness_failed`, exit 1 | 0 | 0 | none ran |
| `main-without-no-remote` | `c39247e` variant | none | success, exit 0 | 3 | 0 | yes, yes, from the launcher's environment |
| `trust-folder-attempt` | `d4ffd41` | `--trust-project` | `harness_failed`, exit 1 | 0 | 0 | none ran |
| `untrusted` | `dc657be` | none | `harness_unavailable`, exit 1 | 0 | 0 | none ran |
| `trust-project` | `dc657be` | `--trust-project` | success, exit 0 | 3 | 9 | yes, yes |
| `saved-trust` | `dc657be` | `trustedFolders`: project folder | success, exit 0 | 3 | 9 | yes, yes |
| `saved-trust-parent` | `dc657be` | `trustedFolders`: the directory that holds the project folder | success, exit 0 | 3 | 9 | yes, yes |

In both `harness_failed` runs, Copilot printed its usage error and exited 1
before it emitted any event. The launcher printed no `session_started` line.

In `main-without-no-remote`, no hook ran and the Zensu dispatcher received
nothing, yet both Bash calls printed the run's plugin root and session ID for
`COPILOT_PLUGIN_ROOT`, `COPILOT_SESSION_ID` and `ZENSU_BOUND_SESSION_ID`. The
launcher on `main` puts these variables into Copilot's environment, and the
agent's shell inherited them. The session went on through all three model
requests, and the launcher reported success.

In `untrusted`, Copilot emitted `session.start` and the `user.message` of
`/zensu-work <order>`, and no hook ran. The launcher found no receipt at that
first turn event and stopped the session. Copilot then emitted `abort` and a
`result` with exit code 143, and the launcher reported
`{"event":"exited","status":"failure","exit_code":null,"reason":"harness_unavailable"}`.
No model request was made and no Bash call ran.

In the three successful runs, the nine dispatcher events were `sessionStart`,
`userPromptSubmitted`, `userPromptTransformed`, `preToolUse` and `postToolUse` for
each call, `agentStop` and `sessionEnd`. Both Bash calls printed the run's plugin
root and its session ID for `COPILOT_PLUGIN_ROOT`, `COPILOT_SESSION_ID` and
`ZENSU_BOUND_SESSION_ID`. The launcher no longer exports these variables, so the
values came from the hook's per-command binding.

## Consequence for Zensu

The launcher on `main` fails every work order on Copilot CLI 1.0.116. Dropping
`--no-remote` alone would turn that into a silent bypass: an order would run in an
untrusted folder with no Zensu gate, look bound to the agent's shell, and report
success. The fixed launcher therefore drops `--no-remote`, keeps the session
selectors out of Copilot's environment, and stops a session that no dispatcher
receipt from the selected plugin root confirms by its first turn.

A worker has two ways to run an order with hooks: trust the checkout's folder or
a folder above it in Copilot, or pass `--trust-project`. The flag sets
`GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS=true`, which Copilot CLI's 1.0.40
changelog introduced as the prompt-mode opt-in for repository hooks, next to a
separate `GITHUB_COPILOT_PROMPT_MODE_WORKSPACE_MCP` for workspace MCP servers. In
the 1.0.116 package, prompt mode loads these deferred hooks when
`COPILOT_ALLOW_ALL` is `true`, when that variable is `true`, or when Copilot's
workspace-trust check passes for the folder or the session.

## Limits

- **Scripted model.** This shows how the host and the launcher behave, not a real
  `/zensu-work` order: no Zensu backend, lease, renewal or release ran, and the
  scripted Bash calls did not run the skill's Step 0 guard.
- **One host version.** Only Copilot CLI 1.0.116 was measured.
- **Not measured here:** that `--trust-project` also loads the repository's own
  hooks. That statement rests on the 1.0.40 changelog entry. Also not exercised:
  an installed Zensu plugin selected by the launcher, `COPILOT_ALLOW_ALL=true`,
  interactive sessions, and Windows.

## Files

- [probe.mjs](probe.mjs) runs one scenario through a plugin build's launcher:
  `node probe.mjs <run-root> <name> <plugin> [--saved-trust | --saved-trust-parent] [--trust-project] [--prompt-mode-hooks]`.
  `--saved-trust` saves the project folder in the run's `trustedFolders`,
  `--saved-trust-parent` saves the directory that holds it, and `--trust-project`
  passes the launcher option. `--prompt-mode-hooks` sets
  `GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS=true` in the launcher's own environment;
  no run of this capture used it.
- [summarize.mjs](summarize.mjs) builds [capture.json](capture.json) from the run
  directories, with local paths and session identifiers replaced by placeholders:
  `node summarize.mjs main-untrusted=<dir> main-without-no-remote=<dir> trust-folder-attempt=<dir> untrusted=<dir> trust-project=<dir> saved-trust=<dir> saved-trust-parent=<dir>`.

The seven runs used `probe.mjs` with SHA-256
`6eca0ee7cbd5171b95c3a4059965c9d6b0331e32e9de99ee13a3772260b17c36`. The file was
last changed before the first run started. Raw transcripts, provider request
bodies and debug logs are not included.
