import { app } from 'electron'
import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { installStatusFromExitCode, isInstallerCancel } from '@shared/php-runtime'
import type { PhpRuntimeInstallResult } from '@shared/types'

/** Name of the official Microsoft installer shipped next to the app. */
const INSTALLER = 'VC_redist.x64.exe'
/** A redistributable install is quick, but a slow disk can take a while. */
const INSTALL_TIMEOUT = 10 * 60 * 1000

export function phpRuntimeInstallerPath(): string {
  const base = app.isPackaged
    ? path.join(process.resourcesPath, 'php-support')
    : path.join(app.getAppPath(), 'resources', 'php-support')
  return path.join(base, INSTALLER)
}

interface InstallerRun {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
}

/**
 * Runs the redistributable with an UAC prompt and waits for it. Shell.openPath
 * cannot report completion, so PowerShell starts the process elevated and
 * returns its exit code.
 */
function runInstaller(installer: string): Promise<InstallerRun> {
  return new Promise((resolve) => {
    const escaped = installer.replace(/'/g, "''")
    const script = [
      '$ErrorActionPreference = "Stop"',
      `$child = Start-Process -FilePath '${escaped}' ` +
        "-ArgumentList @('/install','/quiet','/norestart') -Verb RunAs -Wait -PassThru",
      'exit $child.ExitCode'
    ].join('; ')

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true }
    )

    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (result: InstallerRun): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }
    const timer = setTimeout(() => {
      child.kill()
      finish({ code: null, stdout, stderr, timedOut: true })
    }, INSTALL_TIMEOUT)

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', (error) => {
      finish({ code: null, stdout, stderr: `${stderr}${error.message}`, timedOut: false })
    })
    child.on('exit', (code) => {
      finish({ code, stdout, stderr, timedOut: false })
    })
  })
}

/**
 * Installs the Microsoft Visual C++ 2015-2022 x64 runtime from the bundled
 * installer. This is the manual fallback behind the "Install PHP" button: the
 * app-local runtime DLLs normally make php.exe start on their own.
 */
export async function installPhpRuntime(): Promise<PhpRuntimeInstallResult> {
  if (process.platform !== 'win32') {
    return { status: 'unsupported', phpAvailable: false }
  }

  const installer = phpRuntimeInstallerPath()
  const stat = await fs.stat(installer).catch(() => null)
  if (!stat?.isFile()) {
    return {
      status: 'failed',
      phpAvailable: false,
      detail: `INSTALLER_MISSING: ${installer}`
    }
  }

  const result = await runInstaller(installer)
  if (result.timedOut) return { status: 'failed', phpAvailable: false, detail: 'INSTALL_TIMEOUT' }
  if (result.code === null) {
    return {
      status: 'failed',
      phpAvailable: false,
      detail: result.stderr.trim() || 'INSTALLER_DID_NOT_START'
    }
  }

  const status = installStatusFromExitCode(result.code)
  if (status !== 'failed') {
    return { status, phpAvailable: false, detail: result.stderr.trim() || undefined }
  }

  const output = `${result.stdout}\n${result.stderr}`
  if (isInstallerCancel(output)) {
    return { status: 'cancelled', phpAvailable: false }
  }

  return {
    status: 'failed',
    phpAvailable: false,
    detail: output.trim().slice(-500) || `EXIT_${result.code}`
  }
}
