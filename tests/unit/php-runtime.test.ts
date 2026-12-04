import { describe, expect, it } from 'vitest'
import { installStatusFromExitCode, isInstallerCancel } from '@shared/php-runtime'

describe('installStatusFromExitCode', () => {
  it('treats a clean install and a reboot request as success', () => {
    expect(installStatusFromExitCode(0)).toBe('installed')
    expect(installStatusFromExitCode(3010)).toBe('installed')
    expect(installStatusFromExitCode(1641)).toBe('installed')
  })

  it('reports an already present runtime separately', () => {
    expect(installStatusFromExitCode(1638)).toBe('already-installed')
  })

  it('fails for unknown and missing exit codes', () => {
    expect(installStatusFromExitCode(null)).toBe('failed')
    expect(installStatusFromExitCode(1603)).toBe('failed')
  })
})

describe('isInstallerCancel', () => {
  it('recognizes the UAC cancellation message in English and Russian', () => {
    expect(isInstallerCancel('The operation was canceled by the user.')).toBe(true)
    expect(isInstallerCancel('Операция отменена пользователем.')).toBe(true)
  })

  it('does not treat a normal log as cancellation', () => {
    expect(isInstallerCancel('Installation completed successfully.')).toBe(false)
  })
})
