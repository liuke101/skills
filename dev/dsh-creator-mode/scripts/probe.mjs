#!/usr/bin/env node
/**
 * Probe a local DeepSeek Harness (DSH) installation for dsh-creator-mode.
 *
 * Prints a human summary, or JSON with --json. Exits 0 when the probe ran,
 * whether or not DSH was found: `installed: false` is an answer, not a crash.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'

const wantJson = process.argv.includes('--json')
const isWindows = process.platform === 'win32'
const skillDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const notes = []

const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')) } catch { return undefined }
}
const isFile = (path) => {
  try { return statSync(path).isFile() } catch { return false }
}
const firstLine = (text) => String(text ?? '').trim().split(/\r?\n/).find(Boolean) ?? ''
const lastLine = (text) => String(text ?? '').trim().split(/\r?\n/).filter(Boolean).at(-1) ?? ''

/** Resolve one executable through PATH, honoring PATHEXT on Windows. */
function which(command) {
  const pathValue = process.env.PATH ?? process.env.Path ?? ''
  const extensions = isWindows
    ? (process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : ['']
  for (const directory of pathValue.split(isWindows ? ';' : ':').filter(Boolean)) {
    for (const extension of extensions) {
      const candidate = join(directory, command + extension)
      if (isFile(candidate)) return candidate
    }
  }
  return undefined
}

/** Run a short, bounded command and return its output. */
function run(command, args, timeout = 20000) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    shell: isWindows,
  })
  return {
    started: result.error === undefined,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error?.message,
  }
}

/** Walk up from a path to the nearest package.json that declares a name. */
function findPackageUp(start) {
  let directory = resolve(start)
  for (let depth = 0; depth < 10; depth += 1) {
    const manifestPath = join(directory, 'package.json')
    const manifest = readJson(manifestPath)
    if (manifest?.name) return { dir: directory, manifestPath, manifest }
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  return undefined
}

const dshPackage = '@deepseek-ai/dsh'
const versionPattern = /\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/

/** Verify an installation root: its package.json must name @deepseek-ai/dsh. */
function verifyInstallRoot(directory) {
  const manifest = readJson(join(directory, 'package.json'))
  if (manifest?.name !== dshPackage) return undefined
  return { installDir: resolve(directory), manifest }
}

/** Detect a source checkout root from a directory and its ancestors. */
function findCheckout(start) {
  let directory = resolve(start)
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(join(directory, 'pnpm-workspace.yaml'))) {
      const root = readJson(join(directory, 'package.json'))
      const cli = readJson(join(directory, 'apps', 'cli', 'package.json'))
      if (root?.name === '@deepseek-ai/dsh-root' && cli?.name === dshPackage) {
        return { root: directory, cliDir: join(directory, 'apps', 'cli'), cliManifest: cli }
      }
    }
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  return undefined
}

/** Resolve a package directory from an installation anchor. */
function resolveFromInstall(anchor, packageName) {
  try {
    const require = createRequire(join(anchor, 'package.json'))
    return dirname(require.resolve(`${packageName}/package.json`))
  } catch {
    const fallback = join(anchor, 'node_modules', ...packageName.split('/'))
    return existsSync(join(fallback, 'package.json')) ? fallback : undefined
  }
}

/** Find a dsh installation: environment, PATH, package roots, checkout. */
function detectInstall() {
  const candidates = []

  const envDir = process.env.DSH_INSTALL_DIR
  if (envDir) {
    const verified = verifyInstallRoot(envDir)
    if (verified) candidates.push({ ...verified, source: 'DSH_INSTALL_DIR' })
    else notes.push(`DSH_INSTALL_DIR is set to ${envDir} but its package.json does not name ${dshPackage}.`)
  }

  const dshPath = which('dsh')
  if (dshPath) {
    let real = dshPath
    try { real = realpathSync(dshPath) } catch { /* keep the PATH entry */ }
    const climbed = findPackageUp(dirname(real))
    if (climbed?.manifest.name === dshPackage) {
      candidates.push({ installDir: climbed.dir, manifest: climbed.manifest, source: 'PATH', dshPath, realPath: real })
    } else {
      notes.push(`Found ${dshPath} on PATH but could not resolve its package directory; trying global package roots.`)
    }
  }

  for (const manager of ['npm', 'pnpm']) {
    const executable = which(manager)
    if (!executable) continue
    const answer = run(executable, ['root', '-g'], 15000)
    const root = lastLine(answer.stdout)
    if (!root) continue
    const candidate = join(root, ...dshPackage.split('/'))
    const verified = verifyInstallRoot(candidate)
    if (verified) candidates.push({ ...verified, source: `${manager} root -g`, dshPath })
  }

  const checkout = findCheckout(process.cwd())
  if (checkout) {
    candidates.push({
      installDir: checkout.cliDir,
      manifest: checkout.cliManifest,
      source: 'checkout',
      checkoutRoot: checkout.root,
      dshPath,
    })
  }

  return { candidates, dshPath, checkout }
}

/** Read the user's profiles without booting them. */
function readProfiles(dshHome) {
  const profilesDir = join(dshHome, 'profiles')
  if (!existsSync(profilesDir)) return { profilesDir, profiles: [] }
  const profiles = []
  for (const entry of readdirSync(profilesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const directory = join(profilesDir, entry.name)
    const manifest = readJson(join(directory, 'package.json'))
    const bundles = Array.isArray(manifest?.dsh?.profile?.bundles)
      ? manifest.dsh.profile.bundles.filter((name) => typeof name === 'string')
      : []
    profiles.push({
      name: entry.name,
      dir: directory,
      initialised: manifest !== undefined,
      bundles,
    })
  }
  profiles.sort((left, right) => {
    if (left.name === 'web') return -1
    if (right.name === 'web') return 1
    return left.name.localeCompare(right.name)
  })
  return { profilesDir, profiles }
}

/** Keep one candidate per resolved installation directory. */
function dedupeCandidates(candidates) {
  const seen = new Set()
  return candidates.filter((candidate) => {
    const key = resolve(candidate.installDir)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function main() {
  const detected = detectInstall()
  const candidates = dedupeCandidates(detected.candidates)
  const dshPath = detected.dshPath
  const checkout = detected.checkout
  const preferred = candidates[0]
  const installDir = preferred?.installDir
  const manifest = preferred?.manifest
  const installKind = preferred?.source === 'checkout'
    ? 'source'
    : preferred?.source === 'PATH' || preferred?.source === 'DSH_INSTALL_DIR'
      ? 'package'
      : preferred?.source
        ? 'package'
        : undefined

  if (candidates.length > 1) {
    const others = candidates.slice(1).map((entry) => `${entry.source}: ${entry.installDir}`)
    notes.push(`Multiple installations found; using ${preferred.source} (${preferred.installDir}). Others: ${others.join('; ')}`)
  }

  let version
  let versionSource
  let cliResponds = false
  if (dshPath) {
    const answer = run(dshPath, ['--version'], 20000)
    const match = firstLine(answer.stdout).match(versionPattern)
    if (answer.started && match) {
      version = match[0]
      versionSource = 'cli'
      cliResponds = true
    } else {
      notes.push(`dsh --version did not answer with a version${answer.error ? ` (${answer.error})` : ''}; using the manifest version.`)
    }
  }
  if (version === undefined && typeof manifest?.version === 'string') {
    version = manifest.version
    versionSource = 'manifest'
  }

  const checkoutRoot = preferred?.checkoutRoot ?? checkout?.root
  const docsDir = installDir
    ? (checkoutRoot ? join(checkoutRoot, 'docs') : join(installDir, 'docs'))
    : undefined
  const anchor = installDir ?? process.cwd()
  const presetPackage = installDir ? resolveFromInstall(anchor, '@deepseek-ai/dsh-agent-preset') : undefined
  const webAppPackage = installDir ? resolveFromInstall(anchor, '@deepseek-ai/dsh-web-app') : undefined
  const dshDocCandidates = [
    presetPackage ? join(presetPackage, 'skills', 'dsh-doc') : undefined,
    checkoutRoot ? join(checkoutRoot, 'packages', 'preset', 'agent-preset', 'skills', 'dsh-doc') : undefined,
  ].filter(Boolean)
  const dshDocDir = dshDocCandidates.find((candidate) => existsSync(join(candidate, 'SKILL.md')))
  if (installDir && !dshDocDir) {
    notes.push('The packaged dsh-doc skill was not found; read the installed docs and package READMEs instead.')
  }

  const dshHome = process.env.DSH_HOME ?? join(homedir(), '.dsh')
  const { profilesDir, profiles } = readProfiles(dshHome)
  const webProfile = profiles.find((profile) => profile.name === 'web')

  if (checkout && checkout.cliDir !== installDir) {
    notes.push(`A source checkout is present at ${checkout.root}; its docs and packages are readable for reference, but the running CLI version is the one reported above.`)
  }
  if (process.env.DSH_PROFILE === 'desktop' || process.env.DSH_PROFILE === 'desktop-dev') {
    notes.push('This shell runs inside a DSH Desktop session. File reads of the app.asar may need the Desktop runtime; the Web profile remains the safer test bench.')
  }
  if (!installDir && (process.platform === 'darwin' || process.platform === 'win32')) {
    notes.push('No CLI installation found. For DSH Desktop, enable its dsh command (application menu: Manage dsh Command) or set DSH_INSTALL_DIR; the packaged app.asar is not readable by ordinary shell tools.')
  }

  const result = {
    installed: Boolean(installDir),
    version: version ?? null,
    versionSource: versionSource ?? null,
    cliResponds,
    installKind: installKind ?? null,
    dshPath: dshPath ?? null,
    installDir: installDir ?? null,
    sourceRoot: checkoutRoot ?? null,
    checkoutRoot: checkout?.root ?? null,
    checkoutDocsDir: checkout && existsSync(join(checkout.root, 'docs')) ? join(checkout.root, 'docs') : null,
    docsDir: docsDir && existsSync(docsDir) ? docsDir : null,
    dshDocDir: dshDocDir ?? null,
    templatesDir: dshDocDir && existsSync(join(dshDocDir, 'templates')) ? join(dshDocDir, 'templates') : null,
    presetsDir: webAppPackage && existsSync(join(webAppPackage, 'presets')) ? join(webAppPackage, 'presets') : null,
    dshHome,
    profilesDir,
    profiles: profiles.map((profile) => profile.name),
    profileDetails: profiles.map((profile) => ({
      name: profile.name,
      dir: profile.dir,
      initialised: profile.initialised,
      bundles: profile.bundles.length,
    })),
    webProfileDir: webProfile?.dir ?? null,
    webBundles: webProfile?.bundles ?? [],
    webUrl: process.env.DSH_WEB_URL ?? null,
    nodePath: process.execPath,
    nodeVersion: process.version,
    npmPath: which('npm') ?? null,
    pnpmPath: which('pnpm') ?? null,
    workspace: process.cwd(),
    skillDir,
    notes,
  }

  if (wantJson) {
    process.stdout.write(`${JSON.stringify(result, undefined, 2)}\n`)
    return
  }

  const lines = [
    'DSH creator mode probe',
    `  installed : ${result.installed ? 'yes' : 'no'}`,
    `  version   : ${result.version ?? 'unknown'}${result.versionSource ? ` (${result.versionSource})` : ''}`,
    `  dsh       : ${result.dshPath ?? 'not on PATH'}`,
    `  install   : ${result.installDir ?? 'not found'}`,
    `  kind      : ${result.installKind ?? 'unknown'}`,
    `  docs      : ${result.docsDir ?? 'not found'}`,
    `  dsh-doc   : ${result.dshDocDir ?? 'not found'}`,
    `  dsh home  : ${result.dshHome}`,
    `  profiles  : ${result.profiles.length > 0 ? result.profiles.join(', ') : 'none'}`,
    `  web URL   : ${result.webUrl ?? 'not in this shell (start one with dsh web)'}`,
    `  workspace : ${result.workspace}`,
  ]
  if (result.notes.length > 0) {
    lines.push('  notes:')
    for (const note of result.notes) lines.push(`    - ${note}`)
  }
  process.stdout.write(`${lines.join('\n')}\n`)
}

try {
  main()
} catch (error) {
  const failure = { installed: false, error: error instanceof Error ? error.message : String(error) }
  if (wantJson) process.stdout.write(`${JSON.stringify(failure, undefined, 2)}\n`)
  else process.stderr.write(`DSH creator mode probe failed: ${failure.error}\n`)
  process.exitCode = 2
}
