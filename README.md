# Zensu for GitHub Copilot CLI

A native Copilot CLI plugin with all 32 Zensu skills, six review/PLM agents and
the complete workflow, evidence, acceptance and recovery engine. Version 0.8.7
uses native Copilot events, tools, approvals and session history directly. There
is no Claude compatibility layer, alias environment, transcript projection or
runtime dependency on another coding host.

The independently maintained sources are in `src/plugin/` and `src/`. The build
copies them byte-for-byte to `dist/zensu`, without transformations or imports from
the historical snapshot. The original 0.27.0 source at
`65d6aba7e3f6c0d98af2a02c9b4854c1f0c78980` remains immutable under `upstream/`
for provenance and parity checks; it is not needed to build or run the package.

## Prerequisites

- Node.js 22 or newer, Bash and Git on `PATH`.
- GitHub Copilot CLI, authenticated with access to the chosen model. Native
  workflow integration was probed with CLI **1.0.98**, and AI-work capture with
  CLI **1.0.100**. These are tested versions, not a compatibility range. This package targets the CLI, not the IDE
  extension or GitHub's hosted coding agent.
- The `zensu` CLI and its login for tracked features, Pulse and work orders.
  Local implementation/review and configuration can work without a Zensu account.
- Authenticated `gh` for GitHub PR workflows, or `glab` for GitLab MR workflows.
  Browser validation additionally needs the measured `@playwright/cli` version
  reported by `/zensu-doctor`; other validation drivers need their own tools.

## Install from the native Copilot marketplace

This repository and its marketplace are public. Run:

```bash
copilot plugin marketplace add MKITConsulting/zensu-copilot#marketplace
copilot plugin install zensu@zensu
```

The `#marketplace` suffix selects the generated distribution branch and is
required. The marketplace installs the complete, verified release without a
local build. Each catalog entry pins the package to an immutable commit SHA.
Restart Copilot after installation. To update later:

```bash
copilot plugin marketplace update zensu
copilot plugin update zensu@zensu
```

If you previously installed Zensu directly from a directory, use
`copilot plugin list --json` to identify that installation, then remove it with
`copilot plugin uninstall <direct-install-name>` before installing `zensu@zensu`.
Do not keep both registrations: Copilot can load both sets of hooks. Start a
fresh session after migrating; do not remove your project or Zensu state files.

See [marketplace publication](https://github.com/MKITConsulting/zensu-copilot/blob/main/docs/marketplace.md) for release automation,
version pinning, authentication and validation boundaries.

## Download a release manually

Download and verify the release:

```bash
mkdir zensu-copilot-0.8.7
cd zensu-copilot-0.8.7
gh release download v0.8.7 --repo MKITConsulting/zensu-copilot \
  --pattern zensu-copilot-0.8.7.tar.gz --pattern build.json --pattern SHA256SUMS
shasum -a 256 -c SHA256SUMS
tar -xzf zensu-copilot-0.8.7.tar.gz
copilot plugin install "$(pwd)/zensu"
```

## Build from source

Source verification also requires Python 3 for the marketplace integration
tests. The installed plugin itself does not require Python.

```bash
gh repo clone MKITConsulting/zensu-copilot
cd zensu-copilot
npm run verify
copilot plugin install "$(pwd)/dist/zensu"
```

The install argument must be an absolute path. Restart Copilot after installing
or updating the plugin.
For development without an installed Zensu plugin, load the rebuilt directory
in a fresh session:

```bash
copilot --plugin-dir "$(pwd)/dist/zensu"
```

Do not combine `--plugin-dir` with an installed Zensu version: Copilot loads both
hook registrations. Reinstall the built package and start a fresh session when
Zensu is already installed.

To resume an existing session after an in-place plugin update, run
`/zensu-adopt-session` for the diagnosis. If it reports a runtime digest change,
review the update and explicitly accept it with `/zensu-adopt-session --confirm`.
This verifies the replacement package, archives the old binding and preserves the
workflow; it neither clears a pending review nor silently accepts an update.

Start with `/zensu-help`, `/zensu-doctor`, then `/zensu-setup --project`.
Commands use `/zensu-…`, for example `/zensu-tdd`, `/zensu-autopilot`,
`/zensu-pr-team-review` and `/zensu-session-trail list`.

CLI 1.0.98 caches local installs; after rebuilding, run the same install command
again to refresh the cache. It currently warns that direct installs will be
removed in a future release. Use the native marketplace for released versions;
this checkout's local installation remains supported by the tested version.

Configuration is read from `~/.zensu/config.json` and the project's
`.zensu/config.json`; `ZENSU_CONFIG` selects a full override. Project setup avoids
changing the shared global configuration. The Zensu defaults remain: vanilla
implementation, review-chain enforcement and Zen mode enabled; strict RED/GREEN
TDD is available through `/zensu-tdd-mode`.

Workflows use the tools actually exposed in the session. Progress uses
`update_todo`, another available progress tool, or a real `.zensu/progress/`
checklist. Edits use available `apply_patch` or native create/edit tools.
Interactive conversation can carry required questions when `ask_user` is
absent; missing decisions in headless runs stay pending.

A prompt-mode run (`copilot -p`) needs a folder Copilot trusts. Copilot CLI
1.0.116 skips plugin hooks in an untrusted folder in prompt mode, and Zensu
workflows stop without them instead of running ungated. Use
`copilot --trust-folder -p …` for a repository you trust, or save the folder's
trust at an interactive session's trust prompt. Trust also loads the
repository's own hooks, MCP servers and skills.

## Zen mode and workflow progress

Zen mode is enabled by default. `/zensu-zen-mode` enables it for the current
session; `zen off` or `normal mode` turns it off. The skill also exposes
`--on`, `--off` and `--status` through its bound helper. Configure
`hooks.zenModeDefault` for new sessions or `hooks.zenMode` to disable injection.

During an active Zensu workflow, concise responses carry the current chain position:

```text
Zensu: ✓implement ▶review ·self-review
```

This applies to each user-facing intermediate message as well as the final
answer. Brief updates between tool calls place the line after the message;
they do not wait until the turn ends or add an unnecessary recap or next step.

Copilot receives a fresh anchor after tool execution when the position changes,
without waiting for another user message. This is a response line supplied through
native hook context, not a persistent terminal status bar. It is separate from
the detailed task checklist. Unchanged tool updates are suppressed; turning the
mode off, closing the chain or losing readable state clears stale progress.
Unknown outcomes never become checkmarks. A standalone chain currently has no
verifiable self-review outcome field, so its anchor is omitted at that stage.

The startup hook supplies the full Zen contract even when Copilot transforms the
first prompt before initializing the session. At the end of a turn, the native
stop hook checks the actual main-agent response against the current anchor. If
the line is missing, it requests one presentation-only correction per user turn.
It skips presentation when a workflow policy already blocks completion. A failed
presentation check logs a diagnostic without changing the workflow decision.
It never repeats implementation or review.
This bounded correction still depends on Copilot honoring the continuation;
hook delivery alone is not proof that the line was displayed.
Intermediate messages have no equivalent stop-time correction; their rendering
is explicitly instructed in the prompt contract and changed-anchor delivery,
and is checked separately in native transcript captures.

## Validation

Run `npm run verify` for native protocol, policy, session, evidence, review,
acceptance, launcher and source-independence tests. The suite executes the owned
native engine; fixture-driven checks are kept separate from live Copilot proof.
The [validation record](docs/copilot-runtime.md#observed-validation-record) records
which native build was tested and what was actually observed.

External backend/forge operations, human approval and browser/other driver runs
require separate live acceptance with the applicable tools and disposable data.
The native 0.2.0 test run passed 420 tests and completed a local Copilot workflow
through acceptance, native review and terminal self-review. See the record for
the exact tested build and remaining live proof boundaries.

Version 0.2.1 addresses all thirteen findings from the subsequent invoice workflow
audit, including canonical review packets, current audit receipts and terminal
progress. The repeated native invoice workflow completed its full review chain;
its exact candidate build and per-finding evidence are recorded in the
[follow-up validation](https://github.com/MKITConsulting/zensu-copilot/blob/main/validation/copilot-workflow-fixes-2026-10-19/README.md).
An active native audit now requires explicit `--session` and prints a recovery
command when it is missing. Standalone audits clearly disclose that no workflow
receipt is written.

See [the complete parity map](docs/parity.md) for every skill, agent and host
limitation, and [runtime and live validation](docs/copilot-runtime.md) for the
event contract, state locations, work-order launcher and acceptance procedure.

## License

[FSL-1.1-Apache-2.0](LICENSE), inherited from the pinned Zensu source. Upstream
provenance is recorded in [upstream.json](https://github.com/MKITConsulting/zensu-copilot/blob/main/upstream.json).
The generated `build.json` records the owned files and hashes included in the package.

## Automatic work capture

Agreed implementation goals and new clean commits can be reported through personal
CLI OAuth in direct or workflow mode. Acceptance and revocation remain human web
decisions. See [capture behavior and host limits](docs/ai-work-capture.md).

## Feature context retrieval

Tracked implementation loads the linked context package through
`zensu knowledge context-pack <feature-ref> --json --agent copilot`, then hydrates relevant items
with `zensu knowledge get <item-id> --json --context-load <load-id>` and reads referenced files from the
authorized checkout. Supplementary search uses `--json` so passages are retained.
The CLI must expose `knowledge context-pack --help`; older installations report
the missing capability instead of silently falling back. See the
[context procedure](src/plugin/skills/zensu-implement/references/knowledge-context.md)
for truncation, access failures and evidence handoff. These reads supplement feature,
security and design context. The context board records these API retrievals by package `load_id`, declared agent and server time. Local file reads and model comprehension are not recorded.

## Automatic feature context

An explicit, unambiguous feature key in a main user prompt automatically loads its tracked context package, including outside the Implement skill and in direct mode. Relevant source reads retain the returned `load_id`. The automatic package presents `layers` first and keeps `related_layers` as a separate bounded metadata index with reasons and directed paths. Choose additional sources for a specific task question; never bulk-fetch either group. Disable with `hooks.contextAutoLoad: false`. See [automatic context](https://github.com/MKITConsulting/zensu-copilot/blob/main/src/plugin/docs/automatic-context.md) for host support, bounded reads, failure behavior and evidence limits.


AI work capture declares this plugin's source/version and a work/test purpose.
Use `--run-kind test` for explicit validation or demo goals; ordinary product work
with tests remains work. Test runs are hidden from default My work/Organization
metrics; billing credits remain separately unfiltered. Update the backend and
CLI to the metadata-capable contract before installing this reporter update.
See the shipped `docs/ai-work-capture.md` for retries and historical unknowns.

Blocked legacy capture receipts are preserved byte-for-byte in a private local
archive before a new explicitly scoped goal replaces them. The CLI command
`zensu ai-work recover --session <capture-key>` inspects that session's receipts;
archival and restoration require an exact receipt digest and `--confirm`.
Recovery is offline, preserves pending event IDs, and never submits or accepts work.

Task-description context: prompts without a feature key now automatically retrieve bounded candidates through `zensu knowledge context-search --query <task> --json`. The main agent resolves task and product/repository scope, automatically loads the matching tracked package, and asks only when the feature remains ambiguous. Discovery is not a package receipt. See the automatic-context documentation for transmitted task text, limits and host support.

### Confirmed product scope for AI work

Each captured objective also requires an explicitly selected `--feature <uuid>`.
Optional `--feature-revision <uuid>` must belong to that feature. Product-wide
maintenance uses an explicit `--maintenance-reason <reason>` instead. Missing or
rejected goal scope pauses automatic capture, including the previous goal's Stop
hook, while development continues. Resume with an explicit valid goal. Historical
records keep their original attribution and decisions. See the capture protocol
for the backend → CLI → plugin upgrade order and per-goal scope rules.

Automatic AI-work capture now requires a product explicitly confirmed by the user
via `zensu ai-work bind --product <uuid> --confirm`. Missing or changed bindings
skip capture while coding continues. Cross-product work requires explicit intent
and a reason for each goal; it is never an automatic fallback. Existing unassigned
entries remain in the separate Unassigned view with their history and acceptance.
Upgrade the product-scope backend and CLI before the plugin. See the shipped
`docs/ai-work-capture.md` for identity checks and legacy receipt handling.

CLI setup and troubleshooting: [Install or update the CLI, including `zensu update` and older-version recovery](docs/cli-install-update.md).

### Review context and source-system links

Before handoff, the native capture helper accepts `checkpoint --review-file` with
an explicit summary, acceptance criteria, evidence, limitations and optional
`artifactUrl` for the exact commit. The URL is supplied deliberately, never inferred
from a Git remote. Pending reports retain their original content for retries; a
changed report creates a new result version without inherited acceptance.
See [result reporting and disclosure scope](docs/ai-work-capture.md#explain-the-result-before-human-acceptance).
