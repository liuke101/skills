# Authoring a DSH bundle

This file carries the authoring model and routes you to the installed files that own each detail. The installed version is always right; this file is the map.

## Two manifests

- **Bundle** — an npm package that ships a configuration layer. `package.json` declares `dsh.bundle.patch` (one file or an ordered list). Installed into a profile, its patch inserts or overrides plugin rows.
- **Profile** — a runnable composition under `$DSH_HOME/profiles/<name>`. Its `package.json` declares `dsh.profile.bundles`, the ordered list of bundle patches.

You author **bundles** in the workspace. `dsh plugin` writes the profile.

## Layer order

The composed tree applies, in order:

1. Each bundle patch in `dsh.profile.bundles` order.
2. The profile's `cordis.patch.yml`.
3. `$DSH_HOME/cordis.patch.yml`.
4. Each `--patch <file>` overlay, in argv order.

Later layers win per row id, and a patch replaces the row's whole `config` — never a deep merge. A bundle that overrides an earlier row must restate every config key it needs.

## Route to the owning files

`<dshDoc>` is the probe's `dshDocDir`; `<docs>` is `docsDir`; `<install>` is `installDir`; `<templatesDir>` is `templatesDir`; `<presetsDir>` is `presetsDir`. Read only what the task needs.

For a package install, packages live under `<install>/node_modules/@deepseek-ai/`; for a source checkout, read `<sourceRoot>/packages/<group>/<directory>/` after confirming its `package.json`. Read `src/` over `lib/`.

| Task | Read |
|---|---|
| First bundle, manifest, patch, install rules | `<dshDoc>/references/plugin-development.md`, `<dshDoc>/references/host-plugin.md`, `<docs>/user/develop/basic/publish.md` |
| Plugin code, config schema, lifecycle | `<docs>/user/develop/basic/index.md`, `<docs>/user/develop/basic/config.md`, `<docs>/user/develop/framework/index.md` |
| Add Web UI | `<dshDoc>/references/ui-plugin.md`, `<dshDoc>/references/practices.md`, `<dshDoc>/templates/decoration/`, the slot owner's package `README.md` under `<install>/node_modules/@deepseek-ai/` |
| Add a model tool or a skill | `<dshDoc>/references/tool-design.md`, `<docs>/tool-catalog.md`, `<install>/node_modules/@deepseek-ai/<package>/README.md` and `src/` |
| Change an agent preset | `<dshDoc>/references/compositions.md`, `<presetsDir>/cordis.patch.yml` |
| Connect an MCP server | `<dshDoc>/references/mcp-bundle.md`, `<dshDoc>/templates/mcp/` |
| Save configuration or credentials | `<dshDoc>/references/configuration.md` |
| Icons and details | `<dshDoc>/references/artwork.md`, `<dshDoc>/references/plugin-details.md` |
| Patch dialect and package inventory | `<dshDoc>/references/composition-reference.md`, `<dshDoc>/references/packages.md` |
| Exact Config fields and defaults | `<docs>/config-catalog.md`, or the owning package's `README.md` and `src/` |
| Install, enable, remove semantics | `<install>/node_modules/@deepseek-ai/dsh-plugin-manager/README.md` |
| GUI verification and review | `<dshDoc>/references/verification.md` |

`packages.md` is large: read it in slices, and confirm a package name in its `package.json` before trusting a README table.

## Minimal Host-only bundle

```json
{
  "name": "dsh-hello-plugin",
  "version": "0.1.0",
  "type": "module",
  "main": "index.js",
  "files": ["index.js", "cordis.patch.yml"],
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } },
  "engines": { "dsh": ">=0.2.0 <0.3.0" }
}
```

```yaml
- insert:
    - id: hello
      name: dsh-hello-plugin
```

```js
export const name = 'hello'

export function apply(ctx, config) {
  // Register everything through ctx so unload removes it.
}
```

Installed rows name the package, so Node resolves the installed copy. A relative path in a bundle patch resolves beside the patch file, which ties the bundle to its install location; keep package names in shipped bundles.

## Adding UI

Copy `<templatesDir>/decoration/` into the workspace. Its manifest adds:

```json
"dsh": {
  "bundle": { "patch": "./cordis.patch.yml" },
  "client": {
    "platform": "web",
    "immediately": true,
    "inject": ["@deepseek-ai/dsh-client-ui-conversation"]
  }
}
```

The client module registers itself with `window.__ModuleLoader__.load({ id, factory(require) })`; `id` must equal the package name. Slot registration goes through `ctx.slots.inject(owner, () => ctx.slots.register({ name, id, order }, Component))`. Read the slot owner's README before choosing a slot; do not read another plugin's DOM to guess placement. Register the slot on the client context and keep components free of module-level side effects.

## Tools, skills, presets, MCP

- **Tool**: a Host plugin with `inject: ['tools']` calling `ctx.tools.register`. Read `tool-design.md`; mirror an existing tool package's README and `src/`.
- **Skill**: author `SKILL.md` plus its references, then mount that directory with `@deepseek-ai/dsh-skill-filesystem` `customSkillDirs` in the bundle patch. Read `tool-design.md`.
- **Preset**: insert a `@deepseek-ai/dsh-agent-preset` row whose `config.plugins` lists the capability rows; copy the shape from `<presetsDir>/standard.patch.yml`. Read `compositions.md`.
- **MCP**: configuration-only bundle inserting `@deepseek-ai/dsh-mcp-client`; copy `<templatesDir>/mcp/`.

## Display checklist

Every installed bundle gets a **Plugins** entry, including Host-only bundles:

1. `locale/en.json` with `meta.title` and `meta.description` (sentence case). Add the user's language, e.g. `locale/zh.json`.
2. An original or license-compatible icon: `icon.svg`, `icon.png`, `icon.jpeg`, or `icon.webp`, max 256 KiB, exported as `./icon` (or a package-root `icon` path). Read `artwork.md` before drawing.
3. Optional detail page: `meta.detail` plus one image document; follow `plugin-details.md`. Omit it when the description is enough.
4. `exports` includes `./locale/*.json`, `./icon`, and `./client` when present; `files` includes every runtime file, the patch, locales, icon, and docs.
5. No template copy left in titles, descriptions, ids, or locales.

## Checks before install

```sh
node --check <bundle>/index.js
node --check <bundle>/client.js
node -e "JSON.parse(require('fs').readFileSync('<bundle>/package.json','utf8'))"
node -e "JSON.parse(require('fs').readFileSync('<bundle>/locale/en.json','utf8'))"
```

Then install into the scratch profile and read the CLI result. The first install also validates the patch and plugin names; `--dump-config` shows the bundle's layer.

## Stability and pitfalls

- Declare tunable values in `Config` (Schemastery schema), not constants.
- Register effects, listeners, timers, and DOM inside `apply` with `ctx.effect`/`ctx.on`; return cleanup.
- UI styles use `--dsw-alias-*` theme tokens and the host locale. Never import a Harness Client package such as `@deepseek-ai/dsh-client-ui-primitives`; copy the markup and CSS you need.
- Do not append new session event types; derive state from existing events or a storage service. See `practices.md`.
- Compatibility: `engines.dsh` or DSH peer ranges gate install and startup. Shared DSH packages belong in both `peerDependencies` and `devDependencies`.
- A git install fetches source, not built output; the package needs a self-contained `prepare` script, and pnpm will block it until the user allows the build key it prints.
- HMR reloads changed profile YAML and plugin modules; replaced client code and restarted runtime bindings still need a page reload or process restart. Say which one your check required.
