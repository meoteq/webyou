#!/usr/bin/env node
/**
 * Fail the package build early when `resources/php` does not contain a working
 * PHP runtime for the target platform. This prevents a Windows copy of PHP
 * from silently ending up inside a Linux package (or the other way around).
 * Pass `win32` or `linux` as the first argument to check a package target; the
 * build must still run on that platform because the binary is executed.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const directory = path.join(root, 'resources', 'php')
const markerPath = path.join(directory, '.webyou-php.json')
const current = process.platform === 'win32' ? 'win32' : 'linux'
const target = process.argv[2] ?? current

if (target !== 'win32' && target !== 'linux') {
  process.stderr.write(`[verify-php] unknown target platform "${target}" (expected win32 or linux)\n`)
  process.exit(1)
}
if (target !== current) {
  process.stderr.write(
    `[verify-php] this package targets ${target}, but verification is running on ${current}. ` +
      'Build on the target platform so the matching PHP binary is packaged.\n'
  )
  process.exit(1)
}

const executableName = target === 'win32' ? 'php.exe' : 'php'
const executable = path.join(directory, executableName)

function fail(message) {
  process.stderr.write(`[verify-php] ${message}\n`)
  process.exit(1)
}

if (!fs.existsSync(markerPath)) {
  fail('resources/php is missing or incomplete. Run `npm run fetch-php` first.')
}

let marker
try {
  marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'))
} catch (error) {
  fail(`cannot read resources/php/.webyou-php.json: ${error instanceof Error ? error.message : error}`)
}

// Older fetch-php versions did not record the platform. Accept those markers:
// the executable check below still proves that the binary runs on this system.
if (marker.platform && marker.platform !== target) {
  fail(
    `resources/php contains the ${marker.platform} build, but this package targets ${target}. ` +
      'Delete resources/php and run `npm run fetch-php` on the target platform.'
  )
}

if (!fs.existsSync(executable)) {
  fail(`${executableName} is missing from resources/php. Run \`npm run fetch-php\` again.`)
}

let version
try {
  version = execFileSync(executable, ['-v'], {
    encoding: 'utf8',
    timeout: 10000,
    windowsHide: true
  }).split(/\r?\n/)[0]
} catch (error) {
  const detail = error instanceof Error ? error.message : String(error)
  fail(
    `${executableName} could not start on this computer (${detail}). ` +
      'On Windows install the Microsoft Visual C++ 2015-2022 x64 runtime, then retry.'
  )
}
if (!/^PHP\s/i.test(version.trim())) {
  fail(`${executableName} did not report a PHP version. Output: ${version.trim()}`)
}

const required = ['mbstring', 'fileinfo', 'pdo_sqlite']
if (target === 'win32') {
  // php.exe and its extensions need the Visual C++ runtime. The package ships
  // it app-locally so a clean Windows machine does not need a system install.
  const runtime = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll']
  for (const name of runtime) {
    const file = path.join(directory, name)
    if (!fs.existsSync(file)) {
      fail(
        `missing Visual C++ runtime ${path.relative(root, file)}. ` +
          'Run `npm run fetch-php` again so the DLL is copied next to php.exe.'
      )
    }
  }
  const redist = path.join(root, 'resources', 'php-support', 'VC_redist.x64.exe')
  if (!fs.existsSync(redist)) {
    fail(
      `missing ${path.relative(root, redist)}. ` +
        'Run `npm run fetch-php` again so the in-app installer is packaged.'
    )
  }
  for (const name of required) {
    const file = path.join(directory, 'ext', `php_${name}.dll`)
    if (!fs.existsSync(file)) fail(`missing extension ${path.relative(root, file)}`)
  }
} else {
  let modules
  try {
    modules = execFileSync(executable, ['-m'], {
      encoding: 'utf8',
      timeout: 10000,
      windowsHide: true
    })
  } catch (error) {
    fail(`could not list PHP modules: ${error instanceof Error ? error.message : error}`)
  }
  const loaded = new Set(
    modules
      .split(/\r?\n/)
      .map((line) => line.trim().toLowerCase())
      .filter(Boolean)
  )
  for (const name of required) {
    if (!loaded.has(name)) fail(`PHP module ${name} is not compiled into this build`)
  }
}

const shortVersion = version.trim().replace(/^PHP\s+/i, '').split(' ')[0]
process.stdout.write(
  `[verify-php] PHP ${shortVersion} (${target}, ` +
    `${required.join(', ')}) is ready.\n`
)
