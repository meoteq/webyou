import type { PhpRuntimeInstallStatus } from './types'

/**
 * Maps the exit code of the Microsoft Visual C++ redistributable to a result.
 * `3010`/`1641` mean "installed, restart suggested"; `1638` means a newer
 * version was already present. `null` means the process never produced a code.
 */
export function installStatusFromExitCode(code: number | null): PhpRuntimeInstallStatus {
  if (code === 0 || code === 3010 || code === 1641) return 'installed'
  if (code === 1638) return 'already-installed'
  if (code === null) return 'failed'
  return 'failed'
}

/** True when PowerShell reported that the user dismissed the UAC prompt. */
export function isInstallerCancel(output: string): boolean {
  return /cancel(?:l)?ed|отмен/i.test(output)
}
