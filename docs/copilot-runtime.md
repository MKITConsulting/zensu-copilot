# Native Copilot runtime and validation

## Package and policy boundary

Version 0.2.0 is an owned native implementation. `src/plugin/` contains the policy
engine, shell helpers, skills, agents and documentation; `src/` contains Copilot
execution, transcript, session-trail and headless modules. `scripts/build.js`
copies those files byte-for-byte into `dist/zensu`. It performs no source-host
import, string patching, schema emulation or skill/agent rendering. The build works
without `upstream/`; that immutable snapshot is used only for historical provenance
and parity verification. Source licensing is retained.

The root `plugin.json` uses Agent Plugins format. Copilot registrations live in
`com.github.copilot/`; `hooks/registry.json` lists native policy handlers in order.
`build.json` records owned source paths and final SHA256 hashes. The installed
runtime needs neither the source checkout nor another coding host/plugin.

## Direct native contracts

The dispatcher receives one native event name and its JSON on stdin. Policies
consume `eventName`, `sessionId`, `cwd`, `toolName`, `toolArgs`, `toolResult`,
`agentId`, `agentType` and `parentAgentId` directly. Tool names remain `bash`,
`view`, `create`, `edit`, `task`, `grep`, `glob`, `apply_patch`, etc. Native input
validation rejects foreign envelopes instead of translating them. The actual
Copilot shell-hook wire field `stop_hook_active` is accepted as a boolean only
for `agentStop` and `subagentStop`; it does not bypass completion gates.

Patch inspection produces native-shaped file operations solely to inspect every
create/update/delete/move endpoint. Every native search root is inspected. This
is bounded policy analysis, not another host's tool protocol. The event retains
the actual original arguments; unknown mutation schemas, ambiguous paths and
patch lines that still hold a lone CR, U+2028 or U+2029 after CRLF
normalization fail closed. Each policy run receives one operation: the event's
fields with that operation's `toolName` and `toolArgs`, without the event-wide
`toolCalls` list. An added file's `toolArgs` carry `path`, `content` and
`operation`, like a native `create`; an updated, moved or deleted file's carry
`path`, `operation`, `old_str` and `new_str`, plus `sourcePath` for a move
destination. No operation repeats the whole patch, so a policy input grows with
its own operation rather than with the patch. The dispatcher denies a
`preToolUse` operation whose policy input exceeds 1 MiB before any policy runs,
naming its path, its size and the limit; the capability gate and the session
binder keep their own 1 MiB check. A native capture in the checkout's
`validation/copilot-patch-inputs-2026-11-20/` observed both sides with Copilot
CLI 1.0.109 and a scripted offline model: a 95,019-byte, six-operation patch that
the previous shape denied passed every policy, and the host's own `apply_patch`
started a new line at a lone CR, so a header hidden behind one created a second
file, while U+2028 and U+2029 stayed inside the line.
Native shell results distinguish transport success from the host's terminal exit
footer. Tasks distinguish dispatched, failed and actually completed results.

Policies return flat native decisions/context. No nested foreign hook output is
accepted. A policy error or whole-event timeout denies the operation; a failed
stop gate preserves pending state. A stop check that runs out of time without a
decision releases the stop with a stderr notice that no completion was proven,
the rule of the shared stop checker, so a slow machine cannot hold a session in
repeated stop continuations; a decision a check already reached stands. A native
capture of the released bytes with a scripted model, in the checkout's
`validation/copilot-stop-deadline-2026-11-21/`, observed this with stop checks
slowed past 35 s: 0.8.6 released the stop with that notice and Copilot made no
further model request, while 0.8.5 blocked the same stop and Copilot asked the
model again after each block. Copilot's
bounded continuation budget cannot turn incomplete work into a completed chain.

The tool-event deadlines grow with the work: 50 s for `preToolUse` and 35 s for
`postToolUse` per normalized operation (one patch file or search root), capped at
250 s. `sessionStart` and `userPromptTransformed` keep the 80 s budget described
below. `agentStop` also has 80 s within a 90 s registration, and the dispatcher
passes the shared stop checker a `ZENSU_STOP_DEADLINE_SECONDS` value that ends at
least 20 s before the dispatcher would stop that check. Every other event keeps 35 s. A policy handler that outlives its own
timeout is killed with SIGKILL, so a signal trap cannot stretch the deadline. GitHub's
Copilot CLI hooks reference documents an expired hook `timeoutSec` as fail-open
and states no maximum, so every registration leaves at least 10 s between the
dispatcher's fail-closed deadline and its host timeout (260 s for both tool
events). A native capture in the checkout's
`validation/copilot-hook-timeout-2026-11-12/` observed both sides with a
repository `preToolUse` hook: Copilot CLI 1.0.107 waited 250 s and applied the
hook's deny under `timeoutSec: 260`, and 1.0.109 sent SIGTERM to a hook that
outlived `timeoutSec: 5`, then ran the pre-approved tool call. The plugin
registration itself and a deny between 250 s and 260 s were not exercised.
Every matching policy still runs once per normalized operation, so each gate sees
every file.

### Startup and context deadlines

The native `sessionStart` and `userPromptTransformed` registrations allow 90
seconds. Their sequential dispatchers use an 80-second budget, leaving time for
final output. Context discovery has one 20-second total CLI budget inside its
30-second shell-hook allowance; help probes and retrieval share that budget and
are never retried automatically. Every other event keeps the budget described above.

If a later context hook exhausts the event budget, already loaded session and
Zen context is retained alongside an explicit unfinished-hook diagnostic. This
does not authorize a tool, complete a workflow or count as a successful startup.
Autopilot resume parses principal and lifecycle metadata once, authenticates the
project, then avoids its state worker when the project has no durable Autopilot
artifacts. Linked, unreadable, malformed and existing storage still follows the
original validation path, including existing lease artifacts. On macOS and Linux,
an empty-state resume needs at most three Node starts; other platforms retain
the full native storage validator, including its Windows junction checks.

## Identity and data

Native child correlation preserves the root owner and child authority. An unknown
child cannot become the main thread. Before an admitted Bash call the dispatcher
binds `COPILOT_PLUGIN_ROOT`, `COPILOT_PLUGIN_DATA`, `COPILOT_SESSION_ID`,
`COPILOT_PROJECT_DIR` and protected `ZENSU_BOUND_SESSION_ID`. The helper validates
the selector, executing root, private record, project and runtime digest.
Foreign ambient identity is discarded, never translated or used as a fallback.

The binding exists only where Copilot runs the plugin's hooks. Copilot CLI 1.0.116
runs no plugin hook in a prompt-mode (`-p`) session whose folder is not trusted:
the session gets neither the binding nor any Zensu gate, for every call and not
only the first one. A trusted folder restores all of them from `sessionStart`.
`copilot --trust-folder -p …` trusts the folder for that one session, and trust
saved at an interactive session's folder-trust prompt covers later runs. Trust
also loads the repository's own hooks, MCP servers and skills, so give it only to
a repository you trust. The workflow skills stop at their first helper call when
`COPILOT_PLUGIN_ROOT` is empty, relay the folder-trust remedy and never continue
without the hooks; running the same command again does not help. A native capture
with a scripted offline model, in the checkout's
`validation/copilot-prompt-mode-hooks-2026-12-01/`, observed 1.0.116: in an
untrusted folder no Zensu hook ran, from the installed plugin or through
`--plugin-dir`, while a user hook from `$COPILOT_HOME/hooks/` did run; with the
folder trusted, every Zensu hook ran and both Bash calls were bound. Real-model
runs on 2026-11-26 showed the change: Copilot CLI 1.0.109 ran the plugin's hooks
in an untrusted folder, and the next two runs, after Copilot had updated itself
to 1.0.116, ran none.

| Location | Content |
| --- | --- |
| `~/.zensu/config.json` | Shared Zensu defaults |
| `<project>/.zensu/config.json` | Project overlay; `ZENSU_CONFIG` replaces both inputs |
| `<project>/.zensu/state/` | Bound CAS workflows, leases and evidence state |
| `COPILOT_PLUGIN_DATA` / host `PLUGIN_DATA` | Native plugin-private data |
| `<COPILOT_HOME>/zensu/plugin-data/` | Plugin data fallback |
| `<plugin-data>/copilot-sessions/<sha256(id)>.json` | Native session observations and child correlation |
| `<COPILOT_HOME>/session-state/<id>/events.jsonl` | Actual native session history, read-only |
| `<COPILOT_HOME>/session-state/<id>/workspace.yaml` | Supported native scalar workspace metadata |

Copilot replaces local installations in place. Resuming a session bound to the
previous bytes therefore remains blocked until the user explicitly authorizes
`/zensu-adopt-session --confirm`. The repair checks the replacement build receipt,
private-store ownership, identity, project and compatible persisted state under
locks. It archives the old binding and superseded review leases, while preserving
the workflow bytes, revision, pending tickets and completion flags. Ordinary
hooks and automatic adoption never waive a runtime digest mismatch. Copilot may
create the surrounding plugin-data container with `0755`; it must be owned by the
current user, canonical and not writable by group/others. The private
`session-control/v1/records` hierarchy remains strictly `0700` with `0600` records.

There is no compatibility configuration directory or generated transcript store.
Native readers inspect original event envelopes and correlate tool-call IDs.
Duplicate tool requests, assistant narration, automatic messages, child messages
and successful asynchronous dispatches cannot fabricate human activity or review
evidence. Existing records are observations, not assumed process liveness.

## Approvals and reviewer results

Plan approval requires the uniquely correlated native `human_response.recorded`
event, accepted plan bytes and implementation action. Feedback, rejection,
`exit_only`, automation and transport success leave the plan pending.

Remembered browser consent requires the exact native hook permission request for
the Bash arguments/tool call and an approved completion whose decision source is
human response. Missing/ambiguous/automated receipts never populate consent.
Explicit parent navigation policy remains supported. Native reviewer refusals are
read from structured request/completion pairs; failure prose is not a permission
receipt. A later successful background dispatch does not erase a refusal.

The review engine retains complete panels, independent judges, finding
verification, one-use tickets, leased read roles, convergence, bounded fixes and
terminal self-review. All six packaged agents remain read-only. Main-thread
implementation uses the actual exposed native editing tools. Required unanswered
questions remain pending even in headless execution.

## Tools and capabilities

Native `task` requires the advertised schema including `agent_type`, `name`,
`description`, `prompt` and execution mode. Copilot supplies the plugin namespace,
for example `zensu:code-reviewer`. Native `skill` can load `zensu-doctor`; direct
`view` of the chosen skill is also supported. File-tool paths must be expanded
absolute paths, not shell-variable text.

Progress uses exposed `update_todo({todos: "..."})`, another real progress tool,
or a `.zensu/progress/` Markdown checklist. It stays distinct from plan-step
status and the evidence log. Missing `create` is not a blocker when `apply_patch`
is exposed. Missing questions never grants approval. PowerShell, mutating LSP and
unaccounted dynamic workflow operations remain denied.

The doctor directly checks the native manifest, registrations, agents, skills,
rule carriers, configuration, binding, workflow/lease state and a bounded Copilot
version probe. It does not read another host's settings or claim unprobed effective
permissions/MCP access are healthy.

## Headless work-order launcher

`harness/launcher.js` selects exactly one native plugin using Copilot's read-only
plugin inventory. An identical installed package is reused without `--plugin-dir`;
a missing installation loads the requested directory, while stale, disabled,
duplicate or unverifiable installations stop with a repair diagnostic. It then
runs Copilot with a fixed native session ID, JSON event stream, explicit caller
permissions, no automatic update, no remote
export, no built-in MCPs and no unanswered question interaction. It owns process
supervision, lease watchdog/renewal, cancellation, identity checks, bounded output
drain and release. A terminal success must name the claim's session ID; a missing
result, lease loss, blocked outcome or failure cannot report success. Optional
logs are private and redact known credential values.

The launcher no longer passes `--no-remote`: Copilot CLI 1.0.103 retired that
flag, and 1.0.116 refuses to start with it, so every launch failed. It keeps the
session selectors (`COPILOT_PLUGIN_ROOT`, `COPILOT_SESSION_ID`,
`ZENSU_BOUND_SESSION_ID` and the other bound names) out of Copilot's environment;
the native hook binds them per command. With only `--no-remote` dropped, the
inherited values reached the agent's shell in an untrusted folder, so a session
that ran no hook looked bound and reported success. Copilot CLI 1.0.116
runs no plugin hook in a prompt-mode session whose folder is not trusted, so the
dispatcher confirms every main session with a receipt in the launcher's private
`ZENSU_LAUNCHER_RECEIPT_DIR`. A session that no receipt from the selected plugin
root confirms by its first turn is stopped and reported as `harness_unavailable`.
`--trust-project` sets `GITHUB_COPILOT_PROMPT_MODE_REPO_HOOKS=true` in Copilot's
environment for that one run. Copilot CLI 1.0.116 refuses `--trust-folder` next to
`--session-id`, and the claim needs its fixed session ID. The variable is the
prompt-mode opt-in for repository hooks that the Copilot CLI 1.0.40 changelog
introduced: it loads the plugin's hooks and the repository's own hooks, while
workspace MCP servers stay behind their own opt-in. Callers pass it only for a
repository they trust; `--trust-folder` and `--sync-session` stay owned by the
launcher. A native capture in the checkout's
`validation/copilot-launcher-hooks-2026-12-01/` records these host behaviors and
the launcher before and after the fix on Copilot CLI 1.0.116.

The existing Zensu service still calls its product-document endpoints
`doc claude-md`, `doc claude-md-context` and `generate_claude_md`. These are remote
product API names, not a coding-host bridge. Their context is used to author
Copilot-oriented `AGENTS.md`; no other coding host is installed or invoked.

## Local validation

```bash
npm run verify
```

The suite combines native protocol/runtime/integration tests with owned regression
tests for evidence, acceptance, review ledger, finding verification, aspect
activation and full-suite CI contracts. Those regressions execute the native
owned engine, not the historical snapshot. A hermetic build test removes all
source-host files and verifies deterministic byte-identical packaging.

Fixtures cover native envelopes, failed/async results, independent session
bindings, selector mutation, guarded patches/searches, protected records, strict
RED/GREEN and terminal gates, real local evidence commands, human receipt
correlation, reviewer denials, session trail, reanchor claims and headless
cancellation. Synthetic events are not presented as a live Copilot test.

## Live acceptance after installation

Use a disposable Git repository and fresh Copilot session. Freeze the exact build
before starting. Verify discovery, `/zensu-doctor`, bound Bash and file tools,
then complete a small local implementation and its complete review/self-review
chain. Inspect actual native events, evidence records and final state. Test human
approval, finding/fix, backend/forge, browser and work-order flows separately with
authorized disposable data. Never mutate real product records for a smoke test.

## Observed validation record

Native 0.2.0 was validated on **2026-10-19**, using **Copilot CLI 1.0.98**.
The final automated run of `npm run verify` passed **420/420 tests**, with no
failures, cancellations or skips. The package check verified 1015 immutable
historical files, 252 emitted file hashes, 32 skills, six agents, 11 native hook
events and 125 runtime syntax checks.

The clean installed-plugin live session was
`fdd809e7-f38a-4df5-8ae5-1ea76c2220a7`. Its frozen `build.json` SHA256 was
`d655362c685ffab29713478d767c4115f949f9781b893a9b2d6c371b66e5ec28`.
Captured hook events identified exactly one installed Zensu package; every file
matched that receipt. The disposable library fixture demonstrated:

- Native doctor discovery with no blockers, bound Bash and native patch edits.
- Implementation of `negate(n)` while preserving the existing `double(n)` API.
- Four passing tests, successful build and 100% source coverage.
- Two acceptance criteria observed by real commands in a throwaway npm consumer,
  with persisted evidence tied to the current tree.
- Three native review-aspect completions, an independent judge, finding
  verification, code-review completion and one-use review-ticket consumption.
- Terminal self-review and `chainDone: true`, with required full-suite and
  acceptance gates passing and no bypass-ledger entries.

A redundant second judge invocation contained a mismatched evidence summary and
was explicitly discarded; the independently completed first judge used the correct
packet. An earlier duplicate-install smoke run and an earlier run exposing the
native `stop_hook_active` wire field were aborted and are not completion evidence.
Both integration defects were repaired and regression-tested before the clean run.

The final package additionally contains the tested explicit in-place runtime
adoption repair, the exact native recovery-command/skill routing, updated
diagnostics and this documentation. The initial resume attempt exposed an overly
strict recovery-command recognizer; it was stopped with both binding and workflow
bytes unchanged, then repaired and covered by an actual dispatcher regression. A second resume
attempt identified an overly strict check on Copilot's `0755` data container;
the check now distinguishes that host container from the `0700` private hierarchy.
Neither failed attempt changed the original binding or workflow. The frozen workflow
receipt above therefore identifies the full-chain test build, not the final
installed receipt. Final install hashes and same-session resume/adoption results
are recorded separately in the checkout's `validation/native-acceptance.json`,
so writing the attestation does not alter the package it attests.

Strict RED/GREEN, failed/async events, negative approval cases, pending-chain
preservation during updates, reanchoring and launcher cancellation were exercised
by fixtures. Native session-trail also read an actual Copilot session. Real human
plan/browser approvals, finding/fix rounds, external Zensu/forge operations,
browser/other validation drivers and backend work-order round trips still require
separate live acceptance. This local run does not certify those external flows or
provide the original host's Desktop-only capabilities.
