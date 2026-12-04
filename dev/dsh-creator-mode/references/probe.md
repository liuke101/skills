# Probing the local DSH installation

`scripts/probe.mjs` answers one question: does this machine have a DSH installation this agent can read and run? It is read-only and offline.

```sh
node "<skill dir>/scripts/probe.mjs"          # human summary
node "<skill dir>/scripts/probe.mjs" --json   # machine-readable
```

Exit code `0` means the probe ran, whether or not it found DSH. `installed: false` is an answer, not a crash. Exit code `2` means the probe itself failed; fall back to the manual checks below and report what you could not inspect.

## JSON fields

| Field | Meaning |
|---|---|
| `installed` | A verified `@deepseek-ai/dsh` package directory was found. |
| `version`, `versionSource` | The version from `dsh --version` (`cli`) or from the package manifest (`manifest`). |
| `cliResponds` | `dsh --version` answered within the timeout. |
| `dshPath` | The `dsh` executable resolved through PATH, when present. |
| `installDir` | The verified package directory (`DSH_INSTALL_DIR` for a checkout). |
| `installKind` | `package` for npm/pnpm/global installs, `source` for a checkout. |
| `sourceRoot` | Checkout root for a source install, otherwise `null`. |
| `checkoutRoot`, `checkoutDocsDir` | A source checkout found from the current directory, even when a different installation is running. |
| `docsDir` | The installed user and developer documentation. |
| `dshDocDir` | The packaged `dsh-doc` skill directory (contains `SKILL.md`, `references/`, `templates/`). |
| `templatesDir` | Starter bundles to copy: `decoration`, `mcp`. |
| `presetsDir` | The web bundle's `presets/`, including `cordis.patch.yml` (native Creator). |
| `dshHome`, `profilesDir` | `$DSH_HOME` (default `~/.dsh`) and its `profiles/`. |
| `profiles` | Profile names; `profileDetails` adds directory and bundle count. |
| `webProfileDir`, `webBundles` | The `web` profile and its ordered bundle list. |
| `webUrl` | `DSH_WEB_URL` when this shell runs inside a DSH session. |
| `nodePath`, `nodeVersion`, `npmPath`, `pnpmPath` | Toolchain the next steps can use. |
| `workspace`, `skillDir` | Invocation directory and this skill's directory. |
| `notes` | Anomalies worth reporting to the user. |

## Detection order

1. `DSH_INSTALL_DIR`, accepted only when its `package.json` names `@deepseek-ai/dsh`.
2. `dsh` on PATH, following symlinks to the package directory.
3. `npm root -g` and `pnpm root -g`, for shimmed Windows and Volta-style installs.
4. A source checkout found from the current directory upward: `pnpm-workspace.yaml`, root `package.json` named `@deepseek-ai/dsh-root`, `apps/cli/package.json` named `@deepseek-ai/dsh`.
5. Otherwise `installed: false`.

A Desktop-only machine may have no `dsh` command. DSH Desktop can register one (application menu: **Manage dsh Command…**); the packaged `app.asar` is not readable by ordinary shell tools. Ask the user to enable the command or provide `DSH_INSTALL_DIR`.

## Manual probe

Use this when Node is unavailable or the script fails.

```sh
command -v dsh && dsh --version
printf '%s\n' "$DSH_INSTALL_DIR" "$DSH_HOME" "$DSH_PROFILE" "$DSH_PROFILE_DIR"
readlink -f "$(command -v dsh)"
node -p "require(require.resolve('@deepseek-ai/dsh/package.json', { paths: [process.env.DSH_INSTALL_DIR || process.cwd()] })).version"
```

PowerShell:

```powershell
Get-Command dsh -ErrorAction SilentlyContinue | Select-Object Source
dsh --version
$env:DSH_INSTALL_DIR; $env:DSH_HOME; $env:DSH_PROFILE
Get-ChildItem (Join-Path $env:USERPROFILE '.dsh\profiles')
```

Verify a candidate directory by reading its `package.json`; the `name` must be `@deepseek-ai/dsh`. A directory that merely contains a `dsh` file is not an installation.

## When DSH is missing

Report the failure exactly as SKILL.md says, then ask for one of: install with npm, point at an existing install, cancel.

- npm: `npm install -g @deepseek-ai/dsh` (add `@latest` when the user wants the newest release).
- pnpm: `pnpm add -g @deepseek-ai/dsh`.
- A user-supplied directory: verify `package.json` first, then re-run the probe with `DSH_INSTALL_DIR=<dir>`.
- No Node.js: installing Node.js LTS is a prerequisite; say so instead of installing it silently.

Global installs sometimes need elevated permissions on macOS/Linux. Do not use `sudo` or change prefix settings without the user's agreement.

After installation, re-run the probe. Only then enter the mode.

## Multiple installations

The probe prefers `DSH_INSTALL_DIR`, then PATH, then package roots, then the checkout. When several distinct installations are reported, use the one the user's `dsh` resolves to and say which one you used; a checkout in the current directory is useful for reading source, but it does not prove the running CLI version. `dsh --profile <p> --dump-config` shows the composition the chosen CLI would boot.

## Profiles

`profiles` comes from `$DSH_HOME/profiles/*`; a profile that has never booted has no `package.json`. The `web` profile is the default GUI profile. The native Creator preset is per session, not per profile, so every web-based profile can run it.
