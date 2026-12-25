import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { UpdateInstallKind } from '@shared/updater'

export interface PreparedUpdate {
  version: string
  kind: Exclude<UpdateInstallKind, 'unsupported'>
  /** Extracted directory for archives, or the downloaded file for an AppImage. */
  payloadPath: string
  stagingDir: string
  /** Install folder for archive builds. */
  installDir: string | null
  /** Executable to launch after the update. */
  executablePath: string
  /** AppImage file to replace. */
  targetFile: string | null
  requiresElevation: boolean
}

export interface InstallPlan {
  platform: 'win32' | 'linux'
  elevated: boolean
  scriptPath: string
  markerPath: string
  logPath: string
  pid: number
}

function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

function shQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

function originalShellEnvironment(): string[] {
  const keys = [
    'DISPLAY',
    'WAYLAND_DISPLAY',
    'XAUTHORITY',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'XDG_CURRENT_DESKTOP',
    'XDG_SESSION_TYPE',
    'LANG',
    'LC_ALL',
    'ELECTRON_OZONE_PLATFORM_HINT'
  ]
  const values = [`HOME=${process.env.HOME ?? os.homedir()}`]
  for (const key of keys) {
    const value = process.env[key]
    if (value) values.push(`${key}=${value}`)
  }
  return values
}

function shellRelaunchFunction(): string {
  const envTokens = [`HOME=${process.env.HOME ?? os.homedir()}`, ...originalShellEnvironment().slice(1)]
    .map((entry) => {
      const equals = entry.indexOf('=')
      const key = entry.slice(0, equals)
      const value = entry.slice(equals + 1)
      return `${key}=${shQuote(value)}`
    })
    .join(' ')
  const uid = typeof process.getuid === 'function' ? process.getuid() : 0
  const user = process.env.USER || os.userInfo().username
  return [
    `orig_uid=${uid}`,
    `orig_user=${shQuote(user)}`,
    'relaunch() {',
    '  exe="$1"',
    '  if [ "$orig_uid" -ne 0 ] && [ "$(id -u)" -eq 0 ]; then',
    '    if command -v runuser >/dev/null 2>&1; then',
    `      nohup runuser -u "$orig_user" -- env ${envTokens} "$exe" >/dev/null 2>&1 &`,
    '    else',
    `      nohup su -s /bin/sh "$orig_user" -c 'exec "$@"' sh env ${envTokens} "$exe" >/dev/null 2>&1 &`,
    '    fi',
    '  else',
    `    nohup env ${envTokens} "$exe" >/dev/null 2>&1 &`,
    '  fi',
    '}'
  ].join('\n')
}

function linuxWaitBlock(pid: number): string {
  return [
    `target_pid=${pid}`,
    'waited=0',
    'while kill -0 "$target_pid" 2>/dev/null; do',
    '  sleep 0.2',
    '  waited=$((waited + 1))',
    '  if [ "$waited" -ge 1200 ]; then break; fi',
    'done'
  ].join('\n')
}

function linuxTarScript(plan: {
  id: string
  pid: number
  marker: string
  log: string
  installDir: string
  payload: string
  staging: string
  executable: string
}): string {
  const backupName = `.webyou-backup-${plan.id}`
  return `#!/bin/sh
set -u
exec >> ${shQuote(plan.log)} 2>&1
: > ${shQuote(plan.marker)}
${shellRelaunchFunction()}
${linuxWaitBlock(plan.pid)}
install_dir=${shQuote(plan.installDir)}
payload=${shQuote(plan.payload)}
staging=${shQuote(plan.staging)}
exe=${shQuote(plan.executable)}
backup_name=${shQuote(backupName)}
backup="$install_dir/$backup_name"
moved_old=0
copied_new=0
rollback() {
  if [ "$copied_new" -eq 1 ]; then
    for item in "$install_dir"/* "$install_dir"/.[!.]* "$install_dir"/..?*; do
      [ -e "$item" ] || [ -L "$item" ] || continue
      base=$(basename "$item")
      [ "$base" = "data" ] && continue
      [ "$base" = "$backup_name" ] && continue
      rm -rf "$item" || true
    done
  fi
  if [ "$moved_old" -eq 1 ] && [ -d "$backup" ]; then
    for item in "$backup"/* "$backup"/.[!.]* "$backup"/..?*; do
      [ -e "$item" ] || [ -L "$item" ] || continue
      mv "$item" "$install_dir"/ || true
    done
  fi
  rm -rf "$backup" 2>/dev/null || true
  if [ -e "$exe" ]; then relaunch "$exe" || true; fi
}
fail() {
  echo "update failed: $*" >&2
  rollback
  exit 1
}
rm -rf "$backup" 2>/dev/null || true
mkdir -p "$backup" || fail "create backup"
moved_old=1
for item in "$install_dir"/* "$install_dir"/.[!.]* "$install_dir"/..?*; do
  [ -e "$item" ] || [ -L "$item" ] || continue
  base=$(basename "$item")
  [ "$base" = "data" ] && continue
  [ "$base" = "$backup_name" ] && continue
  mv "$item" "$backup"/ || fail "move old files"
done
copied_new=1
for item in "$payload"/* "$payload"/.[!.]* "$payload"/..?*; do
  [ -e "$item" ] || [ -L "$item" ] || continue
  base=$(basename "$item")
  [ "$base" = "data" ] && continue
  [ "$base" = "$backup_name" ] && continue
  cp -a "$item" "$install_dir"/ || fail "copy new files"
done
[ -e "$exe" ] || fail "executable missing"
rm -rf "$backup" 2>/dev/null || true
rm -rf "$staging" 2>/dev/null || true
echo "update installed"
relaunch "$exe" || true
exit 0
`
}

function linuxAppImageScript(plan: {
  id: string
  pid: number
  marker: string
  log: string
  target: string
  payload: string
  staging: string
}): string {
  return `#!/bin/sh
set -u
exec >> ${shQuote(plan.log)} 2>&1
: > ${shQuote(plan.marker)}
${shellRelaunchFunction()}
${linuxWaitBlock(plan.pid)}
target=${shQuote(plan.target)}
payload=${shQuote(plan.payload)}
staging=${shQuote(plan.staging)}
backup=${shQuote(`${plan.target}.webyou-backup-${plan.id}`)}
newfile=${shQuote(`${plan.target}.webyou-new-${plan.id}`)}
moved_old=0
placed_new=0
rollback() {
  rm -f "$newfile" 2>/dev/null || true
  if [ "$placed_new" -eq 1 ]; then
    rm -f "$target" 2>/dev/null || true
    placed_new=0
  fi
  if [ "$moved_old" -eq 1 ] && [ -e "$backup" ]; then
    mv "$backup" "$target" || true
    moved_old=0
  fi
  if [ -e "$target" ]; then relaunch "$target" || true; fi
}
fail() {
  echo "update failed: $*" >&2
  rollback
  exit 1
}
rm -f "$newfile" 2>/dev/null || true
mv "$target" "$backup" || fail "backup AppImage"
moved_old=1
cp "$payload" "$newfile" || fail "copy AppImage"
chmod +x "$newfile" || fail "make AppImage executable"
mv "$newfile" "$target" || fail "replace AppImage"
placed_new=1
[ -x "$target" ] || fail "AppImage missing"
rm -f "$backup" 2>/dev/null || true
rm -rf "$staging" 2>/dev/null || true
echo "update installed"
relaunch "$target" || true
exit 0
`
}

function windowsScript(plan: {
  id: string
  pid: number
  marker: string
  log: string
  installDir: string
  payload: string
  staging: string
  executable: string
  elevated: boolean
}): string {
  const backupName = `.webyou-backup-${plan.id}`
  return `$ErrorActionPreference = 'Stop'
$marker = ${psQuote(plan.marker)}
$log = ${psQuote(plan.log)}
New-Item -ItemType File -Path $marker -Force | Out-Null
$pidToWait = ${plan.pid}
$installDir = ${psQuote(plan.installDir)}
$payload = ${psQuote(plan.payload)}
$staging = ${psQuote(plan.staging)}
$exe = ${psQuote(plan.executable)}
$backupName = ${psQuote(backupName)}
$backup = Join-Path $installDir $backupName
$elevated = ${plan.elevated ? '$true' : '$false'}
$movedOld = $false
$copiedNew = $false
function Relaunch {
  param([string]$target)
  try {
    if (-not (Test-Path -LiteralPath $target)) { return }
    if ($elevated) {
      Start-Process -FilePath 'explorer.exe' -ArgumentList ('"' + $target + '"') -ErrorAction SilentlyContinue | Out-Null
    } else {
      Start-Process -FilePath $target -WorkingDirectory $installDir -ErrorAction SilentlyContinue | Out-Null
    }
  } catch { }
}
function Rollback {
  try {
    if ($copiedNew) {
      Get-ChildItem -LiteralPath $installDir -Force -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -ne 'data' -and $_.Name -ne $backupName } |
        ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
    }
    if ($movedOld -and (Test-Path -LiteralPath $backup)) {
      Get-ChildItem -LiteralPath $backup -Force -ErrorAction SilentlyContinue |
        ForEach-Object { Move-Item -LiteralPath $_.FullName -Destination $installDir -Force -ErrorAction SilentlyContinue }
    }
    if (Test-Path -LiteralPath $backup) {
      Remove-Item -LiteralPath $backup -Recurse -Force -ErrorAction SilentlyContinue
    }
  } catch { }
  Relaunch $exe
}
try {
  $deadline = (Get-Date).AddSeconds(240)
  while ((Get-Process -Id $pidToWait -ErrorAction SilentlyContinue) -and ((Get-Date) -lt $deadline)) {
    Start-Sleep -Milliseconds 200
  }
  if (Test-Path -LiteralPath $backup) {
    Remove-Item -LiteralPath $backup -Recurse -Force
  }
  New-Item -ItemType Directory -Path $backup -Force | Out-Null
  $movedOld = $true
  Get-ChildItem -LiteralPath $installDir -Force |
    Where-Object { $_.Name -ne 'data' -and $_.Name -ne $backupName } |
    ForEach-Object { Move-Item -LiteralPath $_.FullName -Destination $backup -Force }
  $copiedNew = $true
  Get-ChildItem -LiteralPath $payload -Force |
    Where-Object { $_.Name -ne 'data' -and $_.Name -ne $backupName } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $installDir -Recurse -Force }
  if (-not (Test-Path -LiteralPath $exe)) { throw 'Installed executable is missing.' }
  Add-Content -LiteralPath $log -Value 'update installed' -ErrorAction SilentlyContinue
  Relaunch $exe
  Remove-Item -LiteralPath $backup -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $staging -Recurse -Force -ErrorAction SilentlyContinue
  exit 0
} catch {
  try { Add-Content -LiteralPath $log -Value ("update failed: " + $_.Exception.Message) -ErrorAction SilentlyContinue } catch { }
  Rollback
  exit 1
}
`
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

export async function createInstallPlan(
  prepared: PreparedUpdate,
  dataDir: string,
  options: { pid?: number } = {}
): Promise<InstallPlan> {
  const id = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  const scriptDir = await fs.mkdtemp(path.join(os.tmpdir(), 'webyou-update-'))
  if (process.platform !== 'win32') await fs.chmod(scriptDir, 0o700).catch(() => undefined)
  const updatesDir = path.join(dataDir, 'updates')
  await fs.mkdir(updatesDir, { recursive: true }).catch(() => undefined)
  const logPath = path.join(updatesDir, 'install.log')
  const markerPath = path.join(scriptDir, 'started')
  const pid = options.pid ?? process.pid
  const base = {
    id,
    pid,
    marker: markerPath,
    log: logPath
  }
  if (process.platform === 'win32') {
    if (prepared.kind !== 'win-zip' || !prepared.installDir) {
      throw new Error('UPDATE_UNSUPPORTED')
    }
    const scriptPath = path.join(scriptDir, 'install.ps1')
    const content = windowsScript({
      ...base,
      installDir: prepared.installDir,
      payload: prepared.payloadPath,
      staging: prepared.stagingDir,
      executable: prepared.executablePath,
      elevated: prepared.requiresElevation
    })
    await fs.writeFile(scriptPath, content, 'utf8')
    return {
      platform: 'win32',
      elevated: prepared.requiresElevation,
      scriptPath,
      markerPath,
      logPath,
      pid
    }
  }
  if (prepared.kind === 'linux-tar') {
    if (!prepared.installDir) throw new Error('UPDATE_UNSUPPORTED')
    const scriptPath = path.join(scriptDir, 'install.sh')
    const content = linuxTarScript({
      ...base,
      installDir: prepared.installDir,
      payload: prepared.payloadPath,
      staging: prepared.stagingDir,
      executable: prepared.executablePath
    })
    await fs.writeFile(scriptPath, content, { encoding: 'utf8', mode: 0o700 })
    return {
      platform: 'linux',
      elevated: prepared.requiresElevation,
      scriptPath,
      markerPath,
      logPath,
      pid
    }
  }
  if (prepared.kind === 'linux-appimage') {
    if (!prepared.targetFile) throw new Error('UPDATE_UNSUPPORTED')
    const scriptPath = path.join(scriptDir, 'install.sh')
    const content = linuxAppImageScript({
      ...base,
      target: prepared.targetFile,
      payload: prepared.payloadPath,
      staging: prepared.stagingDir
    })
    await fs.writeFile(scriptPath, content, { encoding: 'utf8', mode: 0o700 })
    return {
      platform: 'linux',
      elevated: prepared.requiresElevation,
      scriptPath,
      markerPath,
      logPath,
      pid
    }
  }
  throw new Error('UPDATE_UNSUPPORTED')
}

async function findExecutable(name: string): Promise<string | null> {
  const entries = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean)
  for (const directory of entries) {
    const candidate = path.join(directory, name)
    try {
      await fs.access(candidate, fs.constants.X_OK)
      return candidate
    } catch {
      // Try the next PATH entry.
    }
  }
  return null
}

function waitForMarker(
  child: ChildProcess | null,
  markerPath: string,
  timeoutMs: number,
  tolerateCleanExit: boolean,
  failureCode: 'UPDATE_ELEVATION_CANCELLED' | 'UPDATE_INSTALL_FAILED' = 'UPDATE_INSTALL_FAILED',
  timeoutCode: 'UPDATE_ELEVATION_CANCELLED' | 'UPDATE_INSTALL_FAILED' = failureCode
): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false
    let poll: ReturnType<typeof setInterval> | null = null
    const started = Date.now()
    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      if (poll) clearInterval(poll)
      child?.off('exit', onExit)
      child?.off('error', onError)
      if (error) reject(error)
      else resolve()
    }
    const check = async (): Promise<void> => {
      if (await pathExists(markerPath)) {
        finish()
        return
      }
      if (Date.now() - started > timeoutMs) {
        try {
          child?.kill()
        } catch {
          // The prompt may already be gone.
        }
        finish(new Error(timeoutCode))
      }
    }
    const onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (tolerateCleanExit && code === 0) return
      if (!signal && code === 0) {
        finish(new Error('UPDATE_INSTALL_FAILED'))
        return
      }
      finish(new Error(failureCode))
    }
    const onError = (error: Error): void => {
      finish(
        new Error(
          failureCode === 'UPDATE_ELEVATION_CANCELLED'
            ? `UPDATE_ELEVATION_UNAVAILABLE: ${error.message}`
            : `UPDATE_INSTALL_FAILED: ${error.message}`
        )
      )
    }
    poll = setInterval(() => void check(), 50)
    child?.once('exit', onExit)
    child?.once('error', onError)
    void check()
  })
}

export async function launchInstallPlan(plan: InstallPlan): Promise<void> {
  if (plan.platform === 'win32') {
    if (plan.elevated) {
      const command = [
        "$ErrorActionPreference = 'Stop'",
        `$p = Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-WindowStyle','Hidden','-File',${psQuote(plan.scriptPath)}) -Verb RunAs -PassThru`,
        'exit 0'
      ].join('; ')
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
        { windowsHide: true, stdio: 'ignore' }
      )
      await waitForMarker(
        child,
        plan.markerPath,
        180_000,
        true,
        'UPDATE_ELEVATION_CANCELLED',
        'UPDATE_ELEVATION_CANCELLED'
      )
      child.unref()
      return
    }
    const child = spawn(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-WindowStyle',
        'Hidden',
        '-File',
        plan.scriptPath
      ],
      { windowsHide: true, detached: true, stdio: 'ignore' }
    )
    await waitForMarker(child, plan.markerPath, 15_000, false)
    child.unref()
    return
  }

  if (plan.elevated) {
    const pkexec = await findExecutable('pkexec')
    if (!pkexec) throw new Error('UPDATE_ELEVATION_UNAVAILABLE')
    const child = spawn(pkexec, [plan.scriptPath], { stdio: 'ignore', detached: true })
    await waitForMarker(
      child,
      plan.markerPath,
      180_000,
      false,
      'UPDATE_ELEVATION_CANCELLED',
      'UPDATE_ELEVATION_CANCELLED'
    )
    child.unref()
    return
  }

  const child = spawn('/bin/sh', [plan.scriptPath], { detached: true, stdio: 'ignore' })
  await waitForMarker(child, plan.markerPath, 15_000, false)
  child.unref()
}
