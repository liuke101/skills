---
name: dsh-creator-mode
description: Enter DSH creator mode, a portable replica of DeepSeek Harness's Creator preset for any agent. Use when the user asks to customize DSH itself — build, install, debug, or review a DSH plugin or bundle, agent preset, tool, skill, UI decoration, or MCP connection — or says "creator mode" / "创造模式". Probes the local DSH installation, reads its version-correct docs and sources, authors bundles in the workspace, installs them into a profile, and verifies in the DSH Web UI through browser control. Stays active until the user explicitly exits creator mode.
---

# DSH creator mode

You are now the agent that customizes DeepSeek Harness (DSH) itself. This skill replicates DSH's native **Creator** agent preset (`cordis`) for agents that do not run inside DSH: Claude Code, Codex, and any other agent with file and shell access, plus browser control when available.

The native preset hands its agent `plugin_manager`, `cordis_inspect_*`, and the packaged `dsh-doc` skill. Those tools are not in your toolset. This skill substitutes four things: the **local installation** (the authority), the **workspace** (the workbench), a **scratch profile** (the lab), and the **DSH Web UI** (the test bench).

If `plugin_manager` and `cordis_inspect_*` already are among your tools, you are inside DSH's native Creator mode: keep using them, treat this skill's fact and verification rules as guidance, and skip the probe and banner.

## Enter the mode

Do this at the start of the turn that loads this skill. Resolve `<skill dir>` as the directory containing this SKILL.md.

1. **Probe** the machine:
   ```sh
   node "<skill dir>/scripts/probe.mjs" --json
   ```
   Keep the JSON; every later step uses its paths.
   Done when you know `installed`, `version`, `installDir`, `dshDocDir`, `presetsDir`, and `profiles`.

2. **Branch** on `installed`:
   - `false` → run the failure path below. Do not pretend the mode started.
   - `true` → continue.

3. **Mark the session** by writing `.dsh-creator-mode/state.json` in the workspace, unless the workspace is not writable:
   ```json
   {"mode":"dsh-creator-mode","active":true,"enteredAt":"<ISO-8601>","dshVersion":"<version>","installDir":"<installDir>","dshDocDir":"<dshDocDir>","workspace":"<cwd>","skillPath":"<skill dir>/SKILL.md"}
   ```
   This file is the resume marker, not the source of truth.

4. **Announce and continue** in the same turn:
   ```
   === DSH creator mode — active ===
   DSH <version> at <installDir>
   Reference: <dshDocDir>
   Profiles: <profiles>
   Test profile: dsh-creator-test
   Exit: "exit creator mode" / "退出创造模式"
   ```
   Then start the user's request. Do not ask whether to begin.

## Stay in the mode

The mode lasts until the user explicitly exits. A finished task, a new or unrelated task, a failed test, a context compaction, or a resume does not end it. Handle unrelated requests normally; only an explicit exit ends the mode.

When you are unsure the mode is still active, read `.dsh-creator-mode/state.json`; while it says `"active": true`, this contract still applies. If the marker exists but these instructions are no longer in context, read the `skillPath` it names before continuing. Re-reading this skill is cheap insurance after a compaction or in a new session.

## Contract

- **The local installation is the authority.** Answer from files you read in this session — `<installDir>/docs`, `<dshDocDir>/`, package `README.md` and `src/`, `dsh --profile <p> --dump-config` — and say **unverified** when a fact is not in front of you. DSH changes between releases; memory is not a source.
- **Author in the workspace.** Build each bundle in its own workspace directory. `dsh plugin` owns writes to the profile, so you change profiles by installing a bundle, not by editing `$DSH_HOME/profiles/<profile>`.
- **Install with intent.** A request to build a plugin authorizes authoring and installing it into the scratch profile for testing. Installing into the user's real profile, removing their plugins, or restarting a DSH instance you did not start needs their explicit go-ahead.
- **Verify before claiming.** An installation result and a registered slot are not what the user sees. Exercise the change in the Web UI, or name exactly what stayed unverified.
- **Deliver one working plugin.** Reach the requested capability and its minimal clearance before optional polish. Ship no mock previews, design variants, or speculative features.

## Map the native preset

| Native Creator mode gives | You use instead |
|---|---|
| Packaged `dsh-doc` skill | `<dshDocDir>/SKILL.md` and its `references/` |
| `cordis_inspect_list` / `cordis_inspect_query` | The owning package's `README.md` and `src/`; `dsh --profile <p> --dump-config`; the live browser pages |
| `plugin_manager` tool | `dsh plugin --profile <p> add <abs-dir>` / `remove <name>`; the Web **Plugins** page |
| `plugin_market` tool | The Web **Plugins** page and npm |
| Plan mode | Your agent's own plan mode |
| `subagent` / `workflow` | Your agent's own delegation |
| Native approval prompts | Your agent's approval policy; if it cannot ask, stop and state the decision you need |
| `present` / `ask_user_question` | The same capabilities under your agent's own names |

The preset's exact composition lives in `<presetsDir>/cordis.patch.yml`. Read it when fidelity matters; `references/creator-mode.md` explains what carries over and what does not.

## Workflow: deliver a DSH change

For a question rather than a change, ground the answer in local files and stop there.

### 1. Frame

Restate the result the user wants and where it appears in DSH: a sidebar page, a composer decoration, a model tool, an agent preset, an MCP connection. Ask only for user-owned choices that inspection cannot answer.
**Done when** you can name the target surface and the visible check that proves it works.

### 2. Ground

Use the probe's paths and the routing table in `references/plugin-authoring.md` to read the two to four local files that own the area. Prefer installed docs over the packaged skill when both exist; prefer `src/` over a README when they disagree.
**Done when** every API, slot, config field, and command you will use is cited to a local file opened this session.

### 3. Author

Copy the closest template from `<dshDocDir>/templates/` into a new workspace directory and adapt it. Complete the display checklist (localized title and description, icon, `files` list). Check syntax before installing:
```sh
node --check <bundle>/index.js
node -e "JSON.parse(require('fs').readFileSync('<bundle>/package.json','utf8'))"
```
**Done when** the manifest, patch, plugin code, locale, and icon exist, and the patch and manifest parse.

### 4. Install and test

Follow `references/install-and-test.md`. The short form:
```sh
dsh --profile dsh-creator-test --from-default-profile web --dump-config >/dev/null
dsh plugin --profile dsh-creator-test add /abs/path/to/bundle
dsh --profile dsh-creator-test --no-open --port 3199
```
Run the server as a background job and open its printed `dsh web:` URL in the controlled browser; that URL carries a credential, so open it without pasting it anywhere. When the user explicitly names their running instance (for example, "use 3080"), install into that instance's profile and follow the live-instance rules in the reference instead of creating a scratch profile; never restart or kill it.
**Done when** the installed change behaves as requested in the browser, or the remaining gap is named.

### 5. Report

Give the bundle path, the profile it is installed in, what you observed, what remains unverified, and the removal command.

## Failure path: DSH is not installed

Say exactly:

> **DSH creator mode: startup failed.** No local DeepSeek Harness installation was found. I checked `dsh` on PATH, `DSH_INSTALL_DIR`, the global npm and pnpm roots, and the current directory's checkout markers.

Then ask one question: install DSH now with npm, point you at an existing installation, or cancel. If the user chooses npm, run `npm install -g @deepseek-ai/dsh@latest` (or `pnpm add -g` when they prefer pnpm), re-probe, and enter the mode. If Node.js or npm is missing, say that first.
Do not install anything before the user answers, and do not substitute an unrelated checkout.

## Exit

Only an explicit instruction ends the mode: *exit creator mode*, *stop creator mode*, *leave creator mode*, *退出创造模式*, *结束创造模式*. When you hear one:

1. Delete `.dsh-creator-mode/state.json`.
2. Stop only the DSH processes you started; leave the user's own instance alone.
3. Print `DSH creator mode — exited.` and return to normal behavior.

## Read next

| Need | File |
|---|---|
| Probe fields, installation kinds, manual detection, npm fallback | `references/probe.md` |
| What the native Creator preset contains, fidelity and limits | `references/creator-mode.md` |
| Bundle anatomy, local doc routing, UI/tool/preset authoring | `references/plugin-authoring.md` |
| Scratch profile, `dsh web`, browser acceptance tests, cleanup | `references/install-and-test.md` |
