# Install and test in the DSH Web UI

This is the lab procedure. It installs the workspace bundle into a **scratch profile**, boots its Web GUI on a free port, and verifies through browser control. The user's own profile and running DSH are not touched.

## Preconditions

- `probe.installed` is true and `dsh --version` answers.
- `pnpm` is on PATH: `dsh plugin` forwards to it.
- The scratch profile name `dsh-creator-test` is free, or reuse it deliberately.

## 1. Create the scratch profile

```sh
dsh --profile dsh-creator-test --from-default-profile web --dump-config >/dev/null
```

`--from-default-profile web` copies the shipped Web template (base + web app + presets) and `--dump-config` exits without booting. Reset the profile at any time with the same command; it replaces the previous scratch copy.

## 2. Install the bundle

```sh
dsh plugin --profile dsh-creator-test add /absolute/path/to/bundle
```

The launcher links the directory, adds the dependency, and appends the bundle to `dsh.profile.bundles` when the package declares `dsh.bundle`. Confirm the layer:

```sh
dsh --profile dsh-creator-test --dump-config | grep -A3 '# == <package-name>'
```

A bundle that fails this check is not selected: read the pnpm output, check `package.json` `dsh.bundle.patch`, and confirm `engines.dsh` accepts the running version.

To replace the bundle after editing, re-run the same `add` from the bundle directory. A `link:` install reflects file edits directly; client code needs a page reload, and Host code that changed after load needs a server restart.

## 3. Boot the Web GUI

By default pick a port other than the user's instance. Do not reuse or stop a DSH you did not start, and do not assume 3080 is free. If the user explicitly names their running instance (for example, "use 3080"), follow the live-instance variant in section 6 instead.

```sh
dsh --profile dsh-creator-test --no-open --port 3199
```

Run it as a background job and read its first output line:

```text
dsh web: http://127.0.0.1:3199/?token=<credential>
```

That URL is a process credential. Open it directly in the controlled browser; do not paste it into chat, logs, screenshots, or a report. The token exchange sets a cookie and redirects to `/`.

## 4. Verify through browser control

Use whatever browser capability the host agent has (computer use, Playwright/Chrome MCP, an ego-browser bridge). If it has none, use the fallback below.

Open the tokenized URL once, then:

1. **Dismiss first-run chrome.** A fresh profile may show a preview notice or other modal that blocks clicks; dismiss it before interacting.
2. **Plugins page.** Open **Plugins** / 插件. The installed bundle appears under **Installed plugins** / 已安装插件 with its localized `meta.title`, `meta.description`, and icon. Open its details; a malformed locale, missing icon, or missing detail document leaves a visible diagnostic.
3. **The capability itself.** Exercise the requested surface:
   - Page or panel: navigate to it, perform the primary action, confirm the result.
   - Decoration: find it in the intended slot; confirm it does not cover host controls.
   - Tool: select a model, start a session, ask the model to call the tool, and read the transcript. Ask before spending the user's model credits.
   - Preset: start a new session and confirm the preset chip and its tools/skills.
   - MCP: call the namespaced tool and confirm the result.
4. **Themes and console.** Repeat the visible check in light and dark. Look for a slot crash or console error; a thrown component blanks its slot entry.
5. **Evidence.** Capture one screenshot per meaningful state. Report what the screenshot shows, not just that the page loaded.

A small decoration that targets `shell.overlay` renders on every page, including the landing page. `conversation.composer.dock` renders only in a started conversation, so a model-free smoke test should use an overlay.

### Fallback without browser control

```sh
curl -sS -L -c /tmp/dsh-cookies -b /tmp/dsh-cookies \
  -o /tmp/dsh-page.html -w '%{http_code}\n' 'http://127.0.0.1:3199/?token=<credential>'
```

HTTP 200 proves the server and token exchange, not the UI. The boot payload in the HTML lists the bundle id and its client module URL; that proves discovery and serving, not rendering. Report rendered behavior as **unverified** and ask the user to look, or ask them to enable a browser capability.

## 5. The smoke fixture

`templates/smoke-plugin/` is a disposable UI bundle that renders a blue-dot badge fixed at the bottom-right of every page:

```sh
dsh plugin --profile dsh-creator-test add /absolute/path/to/templates/smoke-plugin
dsh --profile dsh-creator-test --no-open --port 3199
```

Seeing the badge proves install, bundle selection, client-module delivery, slot registration, and rendering in one check. Seeing it in **Plugins** also proves locale and icon lookup. Remove it after the test.

## 6. The user's real profile and running instance

Only with the user's go-ahead, and after the scratch test passes:

```sh
dsh plugin --profile web add /absolute/path/to/bundle
```

### Testing against an instance the user named

When the user says to use their running GUI (for example, "use 3080"), install into that instance's profile instead of the scratch profile:

1. Identify the profile the process booted (`ps` shows `dsh web`, which is the `web` profile). `$DSH_PROFILE` is not necessarily in your shell.
2. Install with `dsh plugin --profile web add ...`.
3. Do not restart or kill the process. A new bundle can activate through HMR. Confirm the Host half with the instance's own tools when available (`plugin_manager` `list_plugins`: the row is `enabled: true` and `fiberPhase: active`) or the **Plugins** page. A Client change can need a page reload; ask the user to reload rather than restarting.
4. Browser control against the live GUI needs its launch-token cookie. A different browser profile may show "dsh web authentication required". Use the already-connected page and its Client inspection, the instance's own tools, or ask the user to look. Do not search logs, history, or process state for the token and do not mint a cookie.
5. Remove the test bundle and verify the row is gone; reload the page if the user is watching.

Other rules for the real profile:

- Say which profile you installed into and that the change affects every session using it.
- Configuration changes can apply through HMR; changed Host code needs a restart of that profile, and client code needs a page reload. The user's running instance may not be yours to restart.
- Never run the install against `desktop` from this shell; the Desktop profile belongs to the application and must be quit first.

## 7. Remove and clean up

```sh
dsh plugin --profile dsh-creator-test remove <package-name>
```

Then stop the server you started, and leave the scratch profile in place only if you will iterate; otherwise ask before deleting `$DSH_HOME/profiles/dsh-creator-test`. Remove any workspace or setting you changed during testing, and never delete the user's sessions, plugins, or profile.

## Troubleshooting

| Symptom | Check |
|---|---|
| Port busy | Pick another free port; do not kill the process that owns it. |
| `pnpm was not found` | Install pnpm or point the plugin manager at it; report the blocker. |
| Bundle missing from Plugins | `--dump-config` entry, `dsh.bundle.patch`, `engines.dsh`, and pnpm output. |
| Bundle listed but nothing renders | Client export and `dsh.client`, page reload, boot payload client URL, slot name, console/slot crash. |
| Install refuses | Version incompatibility, blocked build scripts, registry/proxy failure; report the exact code rather than retrying blindly. |
| First click does nothing | A first-run modal is covering the page; dismiss it. |
| GUI says "authentication required" | You opened the live port without its launch-token cookie. Use the connected page, the instance's own tools, or ask the user; do not hunt for the token. |
| Badge or decoration absent only after an edit | Client bundle cached; reload the page, then restart the server if needed. |
| Plugins page empty or partial after a reload or edit | The profile was recomposing; reload once more before concluding the bundle is missing. |
