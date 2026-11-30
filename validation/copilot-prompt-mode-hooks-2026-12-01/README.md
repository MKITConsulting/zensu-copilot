# Copilot CLI prompt-mode plugin hooks — native capture, 2026-12-01

**Outcome:**

- **Untrusted folder: no Zensu hook runs.** Copilot CLI 1.0.116 in prompt mode
  (`-p`) ran no hook of the Zensu plugin in a folder that was not trusted. This
  held for the installed plugin and for `--plugin-dir`. Both scripted Bash calls
  ran without the shell binding: `COPILOT_PLUGIN_ROOT` and
  `ZENSU_BOUND_SESSION_ID` were empty. It is the whole session, not the first call.
- **User hooks still run there.** In the same untrusted setup, a hook file in
  `$COPILOT_HOME/hooks/` ran for `sessionStart` and both `preToolUse` calls, while
  the installed plugin's hooks again did not run.
- **Trust restores every Zensu hook.** Saved folder trust, `--trust-folder`, and
  `GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS=true` each made all nine Zensu hook events
  run, from `sessionStart` on, and bound both Bash calls.
- **The startup warning is not the cause.** `Failed to reload managed hooks after
  enabling managed settings … no hook session for session id …` and
  `"has_hooks":false` at session creation appeared in all six runs, with and
  without hooks.

This explains the `/zensu-tdd` aborts of the live runs on 2026-11-26, which are
not part of this capture. A real-model run on Copilot CLI 1.0.109 ran the plugin's
hooks in an untrusted folder (43 hook starts in its session log). Copilot updated
itself to 1.0.116 during that run. The next two runs used 1.0.116, logged no hook
event at all, and stopped in Phase 0 because `COPILOT_PLUGIN_ROOT` was empty.

This is a native capture of the host. It used real Copilot CLI 1.0.116 processes
and their hook runner. The model is not real: a loopback OpenAI-compatible
provider started by [probe.mjs](probe.mjs) answers every request, so no premium
request was used. This is not a fixture test, and no test reads these files.

## Setup

**Host:** macOS 26.7.2 on Apple silicon (`darwin-arm64`), Node v26.13.1, and
Copilot CLI 1.0.116 in prompt mode (`copilot -p … --output-format json`).

**Plugin bytes:** the installed Zensu 0.8.6, copied into each run. Its `build.json`
SHA-256 is `68356eea516ed70fe905565501e29fe1dfd9d480a0e4e36d770c53d6d029ebe5`,
the value the
[`copilot-stop-deadline-2026-11-21`](../copilot-stop-deadline-2026-11-21/README.md)
capture recorded for the released 0.8.6. In every run the copy matched its
`build.json` inventory before and after: 286 files, none missing, none extra,
none different. This change edits skills only, so it cannot change which hooks
the host loads.

**Offline model and isolation:** set up as in the earlier captures.

- Model and provider: `COPILOT_OFFLINE=true` with a loopback
  `COPILOT_PROVIDER_BASE_URL`, `COPILOT_PROVIDER_TYPE=openai`,
  `COPILOT_PROVIDER_WIRE_API=completions` and `COPILOT_MODEL=gpt-5.4`.
- Isolation: every run had a new `COPILOT_HOME`, a temporary `HOME`, a new Git
  repository as its working folder, and a `PATH` holding only `node`, `git` and
  the system directories. `COPILOT_AUTO_UPDATE=false` was set.
- Flags: `--no-auto-update --no-ask-user --disable-builtin-mcps --allow-all-tools
  --log-level debug`. `--allow-all-tools` does not trust the folder.
- Installed mode wrote the plugin into the run's `COPILOT_HOME` with an
  `installedPlugins` entry and `enabledPlugins: {"zensu@zensu": true}`, the shape
  of a marketplace install. `--plugin-dir` mode set `COPILOT_PLUGIN_DIR_ONLY=true`.
- `ZENSU_COPILOT_CAPTURE_DIR` recorded every payload the Zensu dispatcher
  received. The run's own session log counted the host's `hook.start` and
  `hook.end` events.
- Unchanged before and after every run: the regular Copilot home's settings,
  config, permission and MCP files, its installed Zensu plugin, its session-state
  count, `~/.zensu/config.json` and the listing of Copilot's package cache.

**Script:** the provider answered the first two requests that offered `bash` with
one `bash` call each, which prints the two binding variables. It answered the
third with `Probe complete.`.

## Results

| Run | Plugin | Folder | Host hook events | Zensu dispatcher events | Bash calls bound |
| --- | --- | --- | ---: | ---: | --- |
| `untrusted-installed` | installed | untrusted | 0 | 0 | no, no |
| `untrusted-plugin-dir` | `--plugin-dir` | untrusted | 0 | 0 | no, no |
| `untrusted-user-hook` | installed, plus a user hook | untrusted | 6 (user hook only) | 0 | no, no |
| `saved-trust` | installed | `trustedFolders` entry | 18 | 9 | yes, yes |
| `trust-folder-flag` | installed | `--trust-folder` | 18 | 9 | yes, yes |
| `untrusted-opt-in` | installed | untrusted, `GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS=true` | 18 | 9 | yes, yes |

The nine dispatcher events were `sessionStart`, `userPromptSubmitted`,
`userPromptTransformed`, `preToolUse` and `postToolUse` for each call, `agentStop`
and `sessionEnd`. Every run listed the plugin under `Plugins loaded` and exited 0
after three model requests.

Only the three runs with hooks logged `Loading repo hooks in prompt mode (folder
is trusted or opt-in set)`. In the 1.0.116 package, prompt mode loads these
deferred hooks only when the folder is trusted, when `COPILOT_ALLOW_ALL` is
exactly `true`, or when `GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS` is `true`. Copilot
documents `--trust-folder` and `COPILOT_ALLOW_ALL`; `copilot help environment`
does not list `GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS`.

## Consequence for Zensu

Without the binding, no Zensu gate runs in the session. A skill that went on with
a root found some other way would run the workflow ungated. The Phase 0 guard of
`/zensu-tdd`, Step 0 of `/zensu-pr-team-review` and the `/zensu-doctor` fallback
therefore stop on an empty `COPILOT_PLUGIN_ROOT` and name folder trust, not a
restart: running the same prompt-mode command again changes nothing.

## Limits

- **Scripted model.** This shows how the host loads hooks, not how a real model
  reacts to the stop message.
- **One host version.** Only 1.0.116 was measured here. The 1.0.109 behavior comes
  from the 2026-11-26 live runs; 1.0.109 is no longer in the package cache.
  Which release from 1.0.110 to 1.0.116 changed it is not determined.
- **Not exercised:** interactive sessions, `COPILOT_ALLOW_ALL=true`, and Windows.

## Files

- [probe.mjs](probe.mjs) runs one scenario:
  `node probe.mjs <run-root> <name> <plugin> <installed|plugin-dir> [--trust] [--trust-folder] [--user-hook] [--env=NAME=VALUE]`.
  `--trust` saves the folder in the run's `trustedFolders`; `--trust-folder` passes
  the Copilot flag.
- [summarize.mjs](summarize.mjs) builds [capture.json](capture.json) from the run
  directories, with local paths and session identifiers replaced by placeholders:
  `node summarize.mjs <run-root> untrusted-installed untrusted-plugin-dir untrusted-user-hook saved-trust trust-folder-flag untrusted-opt-in`.

The six runs used `probe.mjs` with SHA-256
`61344b14312fa7e113c22cbde63e9c9075cf9e7eac960a3c35691d103fb98e80`, unchanged
during the batch. Raw transcripts, provider request bodies and debug logs are not
included.
