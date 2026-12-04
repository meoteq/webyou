#!/usr/bin/env node
/**
 * Download the pinned portable PHP build used by WebYou.
 *
 * Windows uses the official NTS x64 zip from windows.php.net. Linux x64 uses
 * the fully static static-php-cli "common" CLI build, which already contains
 * mbstring, fileinfo, and pdo_sqlite. Both archives are checked against a
 * pinned SHA-256 and unpacked into `resources/php`. Binaries are never
 * committed; run `npm run fetch-php` after a fresh clone or before packaging.
 */
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BUILDS = {
  win32: {
    platform: 'win32',
    version: '8.4.28',
    archive: 'php-8.4.28-nts-Win32-vs17-x64.zip',
    sha256: 'c1f9280588b7b6ad7b518969022f0b0175f106fab9d0639ad0e4ce7cd47ac1ed',
    executable: 'php.exe',
    source: 'windows.php.net',
    urls: [
      'https://downloads.php.net/~windows/releases/php-8.4.28-nts-Win32-vs17-x64.zip',
      'https://windows.php.net/downloads/releases/php-8.4.28-nts-Win32-vs17-x64.zip',
      'https://downloads.php.net/~windows/releases/archives/php-8.4.28-nts-Win32-vs17-x64.zip',
      'https://windows.php.net/downloads/releases/archives/php-8.4.28-nts-Win32-vs17-x64.zip'
    ]
  },
  linux: {
    platform: 'linux',
    version: '8.4.23',
    archive: 'php-8.4.23-cli-linux-x86_64.tar.gz',
    sha256: '1aeed5bc7967977ca5b1da7163acd91bf9ba3ac56037045d4e91ee2ff2712bb7',
    executable: 'php',
    source: 'static-php.dev',
    urls: ['https://dl.static-php.dev/static-php-cli/common/php-8.4.23-cli-linux-x86_64.tar.gz']
  }
}

/**
 * The official PHP Windows build links against the Visual C++ runtime. A clean
 * Windows installation often has no copy of these DLLs, and then `php.exe`
 * fails before it can print anything. Ship the three redistributable DLLs next
 * to `php.exe`: Windows resolves them from the executable's own folder first.
 */
const VC_RUNTIME_DLLS = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll']

/**
 * Fallback for computers where app-local DLLs are not enough: the official
 * Microsoft installer for the 2015-2022 x64 runtime. `aka.ms` redirects to a
 * newer build over time, so the direct URL is preferred and both are pinned to
 * one known SHA-256.
 */
const VC_REDIST = {
  version: '14.44.35211.0',
  archive: 'VC_redist.x64.exe',
  sha256: 'cc0ff0eb1dc3f5188ae6300faef32bf5beeba4bdd6e8e445a9184072096b713b',
  urls: [
    'https://download.visualstudio.microsoft.com/download/pr/e9604e21-4b79-4096-a4b3-1b63d4b55b4d/CC0FF0EB1DC3F5188AE6300FAEF32BF5BEEBA4BDD6E8E445A9184072096B713B/VC_redist.x64.exe',
    'https://aka.ms/vs/17/release/vc_redist.x64.exe'
  ]
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const destination = path.join(root, 'resources', 'php')
const supportDirectory = path.join(root, 'resources', 'php-support')
const marker = path.join(destination, '.webyou-php.json')
const supportMarker = path.join(supportDirectory, '.webyou-vcredist.json')
const force = process.argv.includes('--force')
const build = BUILDS[process.platform]

function log(message) {
  process.stdout.write(`[fetch-php] ${message}\n`)
}

function fail(message) {
  process.stderr.write(`[fetch-php] ${message}\n`)
  if (process.env.GITHUB_ACTIONS === 'true') {
    const escaped = message
      .replace(/%/g, '%25')
      .replace(/\r/g, '%0D')
      .replace(/\n/g, '%0A')
    process.stdout.write(`::error::${escaped}\n`)
  }
  const summary = process.env.GITHUB_STEP_SUMMARY
  if (summary) {
    try {
      fs.appendFileSync(summary, `### fetch-php failed\n\n\`\`\`\n${message}\n\`\`\`\n`)
    } catch {
      // The annotation above is enough if the summary cannot be written.
    }
  }
  process.exit(1)
}

async function sha256(file) {
  const hash = createHash('sha256')
  const handle = await fsp.open(file)
  try {
    for await (const chunk of handle.createReadStream()) hash.update(chunk)
  } finally {
    await handle.close()
  }
  return hash.digest('hex')
}

async function alreadyInstalled() {
  if (force) return false
  try {
    const info = JSON.parse(await fsp.readFile(marker, 'utf8'))
    if (
      info.platform !== build.platform ||
      info.version !== build.version ||
      info.sha256 !== build.sha256
    ) {
      return false
    }
    await fsp.access(path.join(destination, build.executable))
    return true
  } catch {
    return false
  }
}

async function downloadOnce(url, target) {
  const response = await fetch(url, {
    redirect: 'follow',
    headers: { 'user-agent': 'WebYou-build/1.1 (+https://github.com/meoteq/webyou)' }
  })
  if (!response.ok) {
    let detail = ''
    try {
      const body = (await response.text()).replace(/\s+/g, ' ').trim()
      if (body) detail = ` — ${body.slice(0, 200)}`
    } catch {
      // The status alone is enough when the error body cannot be read.
    }
    throw new Error(`HTTP ${response.status} ${response.statusText}${detail}`)
  }
  const total = Number(response.headers.get('content-length') ?? 0)
  const file = await fsp.open(target, 'w')
  let received = 0
  let lastPercent = -10
  try {
    for await (const chunk of response.body) {
      await file.write(chunk)
      received += chunk.length
      if (total > 0) {
        const percent = Math.floor((received / total) * 100)
        if (percent >= lastPercent + 10) {
          lastPercent = percent
          log(`  ${percent}% (${(received / 1024 / 1024).toFixed(1)} MB)`)
        }
      }
    }
  } finally {
    await file.close()
  }
  if (total > 0 && received !== total) {
    throw new Error(`incomplete download: expected ${total} bytes, received ${received}`)
  }
}

async function download(urls, target) {
  const errors = []
  for (const url of urls) {
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      log(`Downloading ${url}${attempt > 1 ? ` (attempt ${attempt})` : ''}`)
      try {
        await downloadOnce(url, target)
        return
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error)
        errors.push(`${url} -> ${reason}`)
        log(`  failed: ${reason}`)
        await fsp.rm(target, { force: true }).catch(() => undefined)
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 2000))
      }
    }
  }
  fail(`Download failed:\n${errors.join('\n')}`)
}

function outputTail(result) {
  const parts = [result.error?.message, result.stderr, result.stdout]
    .filter((part) => typeof part === 'string' && part.trim().length > 0)
    .join('\n')
    .trim()
  return parts.length > 800 ? `…${parts.slice(-800)}` : parts
}

function systemTar() {
  if (process.platform !== 'win32') return 'tar'
  const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'
  const candidate = path.join(systemRoot, 'System32', 'tar.exe')
  return fs.existsSync(candidate) ? candidate : 'tar'
}

function extractZip(archive, target) {
  if (process.platform === 'win32') {
    // bsdtar ships with Windows 10+ and handles zip archives. It is much more
    // reliable on CI runners than Windows PowerShell 5.1 Expand-Archive.
    const tar = spawnSync(systemTar(), ['-xf', archive, '-C', target], { encoding: 'utf8' })
    if (tar.status === 0) return
    log(`tar failed${outputTail(tar) ? `: ${outputTail(tar)}` : ''}`)

    const escaped = (value) => value.replace(/'/g, "''")
    const command = [
      "$ErrorActionPreference = 'Stop'",
      `Expand-Archive -LiteralPath '${escaped(archive)}' -DestinationPath '${escaped(target)}' -Force`
    ].join('; ')
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
      encoding: 'utf8'
    })
    if (result.status !== 0) {
      const detail = [outputTail(tar), outputTail(result)].filter(Boolean).join('\n')
      fail(`Could not extract ${build.archive}.${detail ? `\n${detail}` : ''}`)
    }
    return
  }
  const result = spawnSync('unzip', ['-q', '-o', archive, '-d', target], { encoding: 'utf8' })
  if (result.status !== 0) {
    const detail = outputTail(result)
    fail(`unzip failed. Install unzip or extract the archive manually.${detail ? `\n${detail}` : ''}`)
  }
}

function extractTarGz(archive, target) {
  const result = spawnSync('tar', ['-xzf', archive, '-C', target], { encoding: 'utf8' })
  if (result.status !== 0) {
    const detail = outputTail(result)
    fail(`Could not extract ${build.archive}.${detail ? `\n${detail}` : ''}`)
  }
}

async function vcRedistReady() {
  if (force) return false
  try {
    const info = JSON.parse(await fsp.readFile(supportMarker, 'utf8'))
    if (info.version !== VC_REDIST.version || info.sha256 !== VC_REDIST.sha256) return false
    await fsp.access(path.join(supportDirectory, VC_REDIST.archive))
    return true
  } catch {
    return false
  }
}

/**
 * Copy the redistributable Visual C++ DLLs next to `php.exe` and download the
 * official installer for the fallback button in the preview banner.
 */
async function installWindowsRuntime() {
  const systemRoot = process.env.SystemRoot ?? 'C:\\Windows'
  const system32 = path.join(systemRoot, 'System32')
  for (const name of VC_RUNTIME_DLLS) {
    const source = path.join(system32, name)
    const stat = await fsp.stat(source).catch(() => null)
    if (!stat?.isFile()) {
      fail(
        `Missing ${name} in ${system32}. Install the Microsoft Visual C++ 2015-2022 x64 ` +
          'runtime on this build machine and run `npm run fetch-php` again.'
      )
    }
    await fsp.copyFile(source, path.join(destination, name))
  }
  log(`Bundled Visual C++ runtime DLLs: ${VC_RUNTIME_DLLS.join(', ')}.`)

  if (await vcRedistReady()) {
    log('Visual C++ redistributable is already in resources/php-support.')
    return
  }

  await fsp.mkdir(supportDirectory, { recursive: true })
  const target = path.join(supportDirectory, VC_REDIST.archive)
  await download(VC_REDIST.urls, target)
  const digest = (await sha256(target)).toLowerCase()
  if (digest !== VC_REDIST.sha256) {
    fail(
      `SHA-256 mismatch for ${VC_REDIST.archive}!\n  expected ${VC_REDIST.sha256}\n` +
        `  received ${digest}\nRefusing to bundle an unverified installer.`
    )
  }
  await fsp.writeFile(
    supportMarker,
    JSON.stringify(
      {
        version: VC_REDIST.version,
        sha256: VC_REDIST.sha256,
        archive: VC_REDIST.archive
      },
      null,
      2
    ),
    'utf8'
  )
  log(`Visual C++ ${VC_REDIST.version} redistributable ready in resources/php-support.`)
}

async function main() {
  if (!build) {
    fail(
      `No pinned PHP build for ${process.platform}-${process.arch}. ` +
        'The portable builds cover Windows x64 and Linux x64; install PHP on this system instead.'
    )
  }
  if (process.arch !== 'x64') {
    fail(
      `PHP ${build.version} is pinned for x64, but Node reports ${process.arch}. ` +
        'Install PHP on this system or add an archive for this architecture.'
    )
  }

  if (await alreadyInstalled()) {
    log(`PHP ${build.version} is already in resources/php.`)
  } else {
    const temporary = await fsp.mkdtemp(path.join(os.tmpdir(), 'webyou-php-'))
    const archive = path.join(temporary, build.archive)
    const unpacked = path.join(temporary, 'php')
    try {
      await download(build.urls, archive)
      const digest = (await sha256(archive)).toLowerCase()
      if (digest !== build.sha256) {
        fail(
          `SHA-256 mismatch!\n  expected ${build.sha256}\n  received ${digest}\nRefusing to unpack an unverified archive.`
        )
      }
      log('SHA-256 verified.')

      await fsp.mkdir(unpacked, { recursive: true })
      if (build.archive.endsWith('.tar.gz')) {
        extractTarGz(archive, unpacked)
      } else {
        extractZip(archive, unpacked)
      }
      if (!fs.existsSync(path.join(unpacked, build.executable))) {
        fail(`${build.executable} was not found in the archive.`)
      }

      await fsp.rm(destination, { recursive: true, force: true })
      await fsp.mkdir(destination, { recursive: true })
      await fsp.cp(unpacked, destination, { recursive: true })
      if (process.platform !== 'win32') {
        await fsp.chmod(path.join(destination, build.executable), 0o755)
      }
      await fsp.writeFile(
        marker,
        JSON.stringify(
          {
            platform: build.platform,
            version: build.version,
            sha256: build.sha256,
            archive: build.archive,
            executable: build.executable,
            source: build.source
          },
          null,
          2
        ),
        'utf8'
      )

      const license = ['LICENSE', 'license.txt', 'LICENSE.txt'].find((name) =>
        fs.existsSync(path.join(destination, name))
      )
      log(
        `PHP ${build.version} installed to resources/php from ${build.source}` +
          `${license ? ` (${license})` : ''}.`
      )
    } finally {
      await fsp.rm(temporary, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  if (build.platform === 'win32') await installWindowsRuntime()
}

main().catch((error) => fail(error instanceof Error ? error.message : String(error)))
