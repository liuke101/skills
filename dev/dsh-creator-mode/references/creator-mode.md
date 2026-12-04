# What the native Creator preset is

Creator is an **agent preset**, not an installation, profile, or executable. It is a Cordis composition declared by the `@deepseek-ai/dsh-web-app` bundle and selected per browser session. Its preset id is `cordis`; its display label is *Creator*.

Read the declaration itself:

```text
<presetsDir>/cordis.patch.yml          # native Creator
<presetsDir>/standard.patch.yml        # baseline for comparison
```

`dsh --profile web --dump-config` prints the composed tree the running CLI would boot, including the preset rows.

## Composition

Creator is **Standard plus two things**: its persona adds "You help the user customize DeepSeek Harness itself.", and it mounts `tool-cordis`; in exchange it drops Standard's Office tools (`tool-office`). Everything else — the coding toolset, plan mode, delegation, compaction, `dsh-doc`, `plugin_manager`, and `plugin_market` — is shared with Standard.

| Area | Rows | What it gives the agent |
|---|---|---|
| Persona | `persona` | "You are a coding agent powered by the <model> model. You help the user customize DeepSeek Harness itself." |
| Instructions | `agent-instructions` | Reads project instructions (`AGENTS.md` and host-specific files) up to 64 KiB. |
| Shell and files | `tool-bash` / `tool-pwsh`, `tool-fs`, `tool-fs-search`, `tool-jobs` | The ordinary coding toolset. |
| Planning | `plan-mode` | Plan mode with an approval gate (`exit_plan_mode`) before mutation. |
| Delegation | `tool-subagent`, `tool-subagent-fork`, `workflow-ptc`, `tool-workflow` | Subagents and scripted fan-out. |
| Session aid | `compaction`, `tool-todo`, `tool-goal`, `command-goal`, `tool-ask-user`, `present`, `tool-schedule`, `time-context` | Long-session hygiene and user interaction. |
| Web | `tool-web` | Search and fetch. |
| DSH facts | `tool-cordis` | Read-only `cordis_inspect_list` / `cordis_inspect_query` over Host services, events, configs, tools, Client slots, and theme tokens. |
| DSH docs | `skill-filesystem` + `tool-skill` | Mounts the packaged `dsh-doc` skill from `@deepseek-ai/dsh-agent-preset/skills`. |
| DSH changes | `tool-plugin-manager`, `tool-plugin-market` | Install, enable, disable, remove bundles; browse the plugin market. |

Creator's distinguishing capability is therefore **live, read-only runtime inspection**; the managed write path and the `dsh-doc` skill are shared with Standard.

## How a user selects it

- Per session: the preset chip beside the composer, or the session header's preset label.
- As the default: **Settings → Agent presets**, which writes the choice into the profile patch (`$DSH_HOME/profiles/web/cordis.patch.yml`).
- From the Plugins page: **Add plugin → Create plugin** opens a new Creator session.

Creator sessions are still ordinary DSH sessions: they use the profile's model credentials, permissions, and workspace.

## What carries over to an external agent

| Carries over | How this skill reproduces it |
|---|---|
| Version-accurate facts | The probe locates the installation; the agent reads `docs/`, `dsh-doc`, and package sources instead of memory. |
| Managed profile writes | `dsh plugin --profile <p> add <abs-dir>` installs the package and reconciles `dsh.profile.bundles`; the Web **Plugins** page is the equivalent of `plugin_manager`. |
| Workspace-first authoring | The bundle lives in the workspace; only its installation touches the profile. |
| Verification in the real UI | The agent starts a scratch profile's Web GUI and drives it with browser control. |
| Plan and delegation | The host agent's own plan mode and subagents. |

## What does not carry over

| Native capability | Gap | Compensation |
|---|---|---|
| `cordis_inspect_*` | No live service/slot/theme introspection. | Read the owning package's `README.md` and `src/`; inspect the composed tree with `--dump-config`; inspect rendered pages in the browser. Mark live-registration facts **unverified** when no source states them. |
| `plugin_manager` approval gate | The native tool asks the DSH user before profile-wide changes. | The external agent applies its own consent rule: scratch profile freely, the real profile only on request. |
| `plugin_market` search/install | No tool. | Use the Web **Plugins** page, or `dsh plugin` with an npm spec. |
| Packaged skill loading | No `skill` tool. | Read `<dshDocDir>/SKILL.md` and its reference files directly. |
| Session log and projections | No session-event access. | Not needed for plugin delivery; if a task needs it, say the fact is unverified and point the user to a native Creator session. |

## When to recommend the native session

Suggest a native Creator session in the DSH Web UI when the task depends on live introspection the external agent cannot read (exact registered slot props, a mounted plugin's live `Config` schema, theme tokens), or when the user wants DSH's own approval flow to gate profile changes. The two modes can run side by side: the external agent authors and tests, the native session inspects and approves.
