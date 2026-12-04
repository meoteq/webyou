/**
 * Environment for the PHP built-in server child process.
 *
 * PHP's built-in server forks worker processes only on platforms with fork().
 * On Windows the variable makes PHP print "forking is not supported on this
 * platform" to stderr on every start, so it must stay unset there.
 */
export function phpServerEnv(
  platform: string,
  bundled: boolean,
  base: Record<string, string | undefined>
): Record<string, string | undefined> {
  return {
    ...base,
    ...(platform === 'win32'
      ? { PHP_CLI_SERVER_WORKERS: undefined }
      : { PHP_CLI_SERVER_WORKERS: '2' }),
    // A bundled PHP must not read a developer's global php.ini. A system PHP
    // keeps its normal scan dir so distribution extensions stay loaded.
    ...(bundled ? { PHP_INI_SCAN_DIR: '' } : {})
  }
}
