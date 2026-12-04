import { describe, expect, it } from 'vitest'
import { phpServerEnv } from '@shared/php-env'

const base = { PATH: '/bin', PHP_CLI_SERVER_WORKERS: '8', PHP_INI_SCAN_DIR: '/etc/php' }

describe('phpServerEnv', () => {
  it('does not ask PHP to fork on Windows', () => {
    const env = phpServerEnv('win32', true, base)
    expect(env.PHP_CLI_SERVER_WORKERS).toBeUndefined()
    expect(env.PATH).toBe('/bin')
  })

  it('enables worker processes on Linux', () => {
    const env = phpServerEnv('linux', true, base)
    expect(env.PHP_CLI_SERVER_WORKERS).toBe('2')
  })

  it('hides the system php.ini from a bundled PHP', () => {
    const env = phpServerEnv('win32', true, base)
    expect(env.PHP_INI_SCAN_DIR).toBe('')
  })

  it('keeps the system scan dir for a system PHP', () => {
    const env = phpServerEnv('linux', false, base)
    expect(env.PHP_INI_SCAN_DIR).toBe('/etc/php')
  })

  it('does not mutate the base environment', () => {
    phpServerEnv('linux', true, base)
    expect(base.PHP_CLI_SERVER_WORKERS).toBe('8')
    expect(base.PHP_INI_SCAN_DIR).toBe('/etc/php')
  })
})
