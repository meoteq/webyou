<h1 align="center">WebYou</h1>

<p align="center">
  A friendly desktop IDE for people learning to build websites.
</p>

<p align="center">
  <img alt="Version" src="https://img.shields.io/badge/version-1.4.0-006494?style=for-the-badge&labelColor=1a2530">&nbsp;&nbsp;&nbsp;
  <img alt="Platforms" src="https://img.shields.io/badge/platform-Windows%20%7C%20Linux-006494?style=for-the-badge&labelColor=1a2530">&nbsp;&nbsp;&nbsp;
  <img alt="License" src="https://img.shields.io/badge/license-GPLv3-006494?style=for-the-badge&labelColor=1a2530">&nbsp;&nbsp;&nbsp;
  <img alt="UI languages" src="https://img.shields.io/badge/UI-EN%20%7C%20RU-006494?style=for-the-badge&labelColor=1a2530">
</p>

<p align="center">
  <img alt="Electron" src="https://img.shields.io/badge/-Electron-1a2530?style=flat-square&logo=electron&logoColor=9BCBFB">&nbsp;&nbsp;
  <img alt="React" src="https://img.shields.io/badge/-React-1a2530?style=flat-square&logo=react&logoColor=9BCBFB">&nbsp;&nbsp;
  <img alt="TypeScript" src="https://img.shields.io/badge/-TypeScript-1a2530?style=flat-square&logo=typescript&logoColor=9BCBFB">&nbsp;&nbsp;
  <img alt="Vite" src="https://img.shields.io/badge/-Vite-1a2530?style=flat-square&logo=vite&logoColor=9BCBFB">&nbsp;&nbsp;
  <img alt="PHP 8.4" src="https://img.shields.io/badge/-PHP%208.4-1a2530?style=flat-square&logo=php&logoColor=9BCBFB">
</p>

<p align="center">
  <img src="docs/screenshots/workspace.png" alt="WebYou workspace: file tree, tag shelf, code editor and live preview" width="900">
</p>

WebYou lets you write HTML, CSS, JavaScript, and PHP and see the page update as you type. There are no accounts, no cloud, and nothing to set up: unpack the archive, run the executable, and start from a template.

The interface comes in English and Russian and follows Material 3 Expressive: calm surfaces, dynamic Material You color, soft shapes, and restrained motion. By default the accent follows the system color; Settings also offers presets and a custom color picker.

[Screenshots](#screenshots) · [Features](#features) · [Install](#install) · [Development](#development) · [License](#license) · [По-русски](#кратко-по-русски)

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/start.png" alt="Start screen with three templates"><br><sub>Start screen. Pick a template or open a folder.</sub></td>
    <td width="50%"><img src="docs/screenshots/create-project.png" alt="Create project dialog"><br><sub>New project. Choose a template, a name, and a folder.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/phone-preview.png" alt="Live preview in phone width"><br><sub>Responsive preview. Switch between phone, tablet, and desktop widths.</sub></td>
    <td width="50%"><img src="docs/screenshots/php-form.png" alt="PHP contact form template"><br><sub>PHP out of the box. The contact form template works right away.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/problems.png" alt="Problems panel showing an HTML error"><br><sub>Problems panel. Errors come with a short explanation and a line number.</sub></td>
    <td width="50%"><img src="docs/screenshots/settings-dark.png" alt="Settings dialog in the dark theme"><br><sub>Light, dark, or system theme, dynamic or custom accent color, high contrast, optional borders, plus font size, word wrap, and autosave delay.</sub></td>
  </tr>
</table>

## Features

### Workspace

- Two panes: a collapsible file tree, a tag shelf, editor tabs, a problems panel, and a live preview with a draggable splitter.
- A CodeMirror 6 editor with highlighting for HTML, CSS, JavaScript, JSON, and PHP, plus autocomplete, word wrap, font size control, and a light or dark theme.
- Material You dynamic color from the system accent when the OS provides one (Windows and macOS accents; on Linux: DankMaterialShell/matugen palettes, XDG Desktop Portal, KDE Plasma, GNOME/Cinnamon, and GTK themes), with accent presets and a custom color picker in Settings.
- Application scale in Settings that matches the system display scale by default (for example 125% on a 125% Windows display), adjustable from 80% to 400% independently of the system scale, and remembered across launches.
- The window opens maximized on first launch, then remembers its normal size and whether it was maximized. Closing while minimized never makes the next launch start minimized.
- A high-contrast mode that follows the system preference by default, strengthens colors and focus outlines, and keeps panel borders on. Optional borders add thin outlines around panels, bars, and lists.
- Autosave after a short pause (adjustable in Settings) and `Ctrl+S` when you prefer to save by hand.
- Built-in updates from GitHub Releases. Automatic updates are on by default: WebYou checks at startup, downloads a new version in the background, and asks to restart. With automatic updates off and checking on, an **Update available** pill appears at the top and installs when clicked. Settings has separate switches for automatic downloads and startup checks; turning both off makes no update network requests. Downloads are checked against the release's SHA-256 digest, and your projects and settings stay in place. Replacing files in a protected folder asks for administrator permission (UAC on Windows, polkit on Linux).
- Right-click menus. In the editor and in any text field you get Cut, Copy, Paste, Delete, and Select all, with their shortcuts shown. In the file tree, right-click a file or folder for its actions, or the empty space for New file, New folder, Refresh, and Collapse all.

### Writing HTML

- A tag shelf that inserts or wraps common tags, so you don't have to memorize the syntax. Forms generate a label, an `id`, and a matching `name`.
- Project templates in both interface languages: a blank page, a business card site, and a working PHP contact form.
- A start screen and a recent projects list, so the first three clicks are obvious.

### Preview

- A sandboxed `<webview>` with phone, tablet, and desktop widths, back, forward, and reload buttons, scroll restoration, and caching turned off. External links open in your system browser.
- Bundled PHP 8.4. Portable builds for Windows and Linux x64 run a local server on `127.0.0.1` with a WebYou `php.ini`. If PHP can't start, a static Node server keeps HTML, CSS, and JS previews working, and the interface explains what happened.

### Problems panel

- HTMLHint checks your markup, `php -l` checks PHP syntax, and PHP runtime errors from the server show up in the same panel with the file and line. Click a problem to jump straight to it.

## Install

Release archives are built for Windows (portable zip) and Linux (AppImage and tar.gz). Nothing needs to be installed.

### Windows

1. Download `WebYou-1.4.0-win-x64.zip` and unpack it into any folder, for example `C:\WebYou`. Keep the folder together: `resources/php` and `resources/templates` must stay next to the executable.
2. Run `WebYou.exe`.
3. Windows SmartScreen may warn you about an unsigned application. Choose **More info**, then **Run anyway**. The app is not signed, so this is expected.
4. Create a project from a template, or open an existing folder.

The archive also contains `README.txt` with bilingual quick-start notes, `LICENSE.txt`, and third-party notices in `resources/licenses`.

#### Where settings live

Settings and the recent projects list are stored in a `data` folder next to `WebYou.exe`. If that folder isn't writable (for example in `Program Files`), WebYou uses `%APPDATA%\webyou` instead. Your projects are never moved: they stay wherever you created or opened them.

#### PHP and the Visual C++ runtime

The bundled PHP is the official Windows build from [windows.php.net](https://windows.php.net/download/). PHP 8.4 is built with Visual Studio 2022, so it needs the Microsoft Visual C++ 2015-2022 x64 runtime. WebYou ships `vcruntime140.dll`, `vcruntime140_1.dll`, and `msvcp140.dll` next to `php.exe`, and Windows loads those app-local copies first, so a clean computer works without installing anything.

If PHP still can't start, the preview banner shows an **Install PHP** button. It runs the bundled `VC_redist.x64.exe` with a UAC prompt, checks PHP again, and restarts the preview. The static preview keeps working in the meantime.

### Linux

The release page publishes two x64 archives:

- `WebYou-1.4.0-linux-x86_64.AppImage`: make it executable with `chmod +x WebYou-1.4.0-linux-x86_64.AppImage` and run it.
- `WebYou-1.4.0-linux-x64.tar.gz`: unpack it and run the `webyou` executable inside.

Both include a fully static PHP 8.4.23 build with `mbstring`, `fileinfo`, and `pdo_sqlite`. WebYou prefers that copy. If it can't start, WebYou falls back to a `php` on your `PATH`, and then to the static Node preview server.

Settings live in a `data` folder next to the executable when it is writable (the tarball case), and in `~/.config/webyou` otherwise (the AppImage case).

## Development

You need Node.js 22 or newer (tested with Node 24). Windows 10/11 x64 and Linux x64 use the same pinned download script, and the portable archives bundle PHP on both platforms.

On Windows and Linux x64:

```bash
npm install
npm run fetch-php
npm run dev
```

On other platforms, skip `npm run fetch-php` and install PHP yourself if you want PHP previews.

### Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Electron and Vite with hot reload |
| `npm run build` | Production build into `out/` (run `npm run typecheck` separately) |
| `npm run typecheck` | Strict TypeScript for main, preload, and renderer |
| `npm test` | Vitest unit tests |
| `npm run test:e2e` | Verifies PHP, builds, then runs Playwright against the Electron app |
| `npm run fetch-php` | Downloads and verifies the pinned PHP build (Windows and Linux x64) |
| `npm run verify-php` | Checks that `resources/php` matches this platform and starts |
| `npm run licenses` | Regenerates third-party notices |
| `npm run theme` | Regenerates the static fallback M3 tokens and preview swatches from the default source color |
| `npm run dist` | Windows portable zip: `dist/WebYou-1.4.0-win-x64.zip` (alias for `dist:win`) |
| `npm run dist:win` | Builds the Windows zip |
| `npm run dist:linux` | Builds the Linux AppImage and tar.gz into `dist/` |

### About the bundled PHP

`npm run fetch-php` pins PHP 8.4.28 NTS Win32 vs17 x64 on Windows and PHP 8.4.23 CLI x86_64 (fully static) on Linux. It checks the published SHA-256 before unpacking and refuses to run on unsupported platforms. On Windows it also copies `vcruntime140.dll`, `vcruntime140_1.dll`, and `msvcp140.dll` next to `php.exe`, and downloads the pinned Microsoft `VC_redist.x64.exe` into `resources/php-support` for the in-app installer button.

These generated files are never committed (`resources/php/` and `resources/php-support/` are ignored). Run the script after a fresh clone and before packaging.

`npm run verify-php` runs automatically before the end-to-end suite and before every package build. It starts the bundled interpreter and fails with a clear message if `resources/php` is missing, belongs to another platform, or lacks `mbstring`, `fileinfo`, or `pdo_sqlite`. On Windows it also requires the three runtime DLLs and the bundled `VC_redist.x64.exe`. Package scripts pass the target (`win32` or `linux`), so building a Linux archive on Windows stops instead of shipping a Windows `php.exe`.

The Electron binary is installed by the normal `electron` postinstall. If your environment blocks install scripts, run `node node_modules/electron/install.js` manually.

<details>
<summary>Project layout</summary>

```text
src/
  main/        Electron window, IPC, settings, project manager, PHP server
  preload/     contextBridge API (`window.webyou`)
  renderer/    React UI, CodeMirror editor, preview, tag shelf, i18n
  shared/      Types, IPC channel names, pure helpers used by both sides
resources/
  templates/   Localized project templates (blank, business-card, php-form)
  php/         Generated by scripts/fetch-php.mjs (ignored by git)
  php-support/ Generated VC_redist.x64.exe for the Install PHP button (ignored)
  licenses/    PHP licenses, static PHP library notices, third-party notices
scripts/       fetch-php, theme generator, license collector
build/         Application icon (512x512 PNG)
.github/       CI workflow: checks, e2e, Windows and Linux packages
tests/
  unit/        Vitest tests for pure helpers
  e2e/         Playwright Electron tests
```

`CLAUDE.md` contains short guidance for AI coding agents: architecture, commands, invariants, and known pitfalls. User-facing documentation stays in this README.

</details>

<details>
<summary>Security model</summary>

- The main window runs with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`. The renderer sees only the typed `window.webyou` bridge.
- The preview uses the separate `persist:webyou-preview` session, with no preload, no Node integration, permissions denied, and the cache cleared. New windows and navigation are intercepted, and only `http(s)` links go to the system browser.
- Every file operation resolves the path in the main process and rejects anything outside the open project root.
- A Content-Security-Policy header is applied to the application window. The development build relaxes it for Vite. The packaged build does not allow remote frames or external scripts.
- IPC handlers accept only known channels and validate argument types and sizes.
- The updater is the only optional network feature. It talks to GitHub Releases over HTTPS, accepts only GitHub asset URLs, verifies the asset's SHA-256 digest before unpacking, and keeps the downloaded archive in the writable data folder. Updates are disabled completely when both update switches are off.

</details>

<details>
<summary>Tests and continuous integration</summary>

Unit tests cover tag insertion and wrapping, generated tag markup, path containment, PHP lint and runtime parsing, the PHP server environment (including the Windows no-fork rule), preview page selection, and updater version selection, archive extraction, and install scripts. The Playwright suite launches the real Electron app in an isolated temporary data folder, creates a project from a template, edits the editor, waits for the preview to update, inserts a tag with the shelf, checks that a PHP syntax error appears in the Problems panel, and exercises the updater through a local release feed.

`.github/workflows/build.yml` runs on every push to `main`, on pull requests, and on tags:

| Job | Runner | What it does |
| --- | --- | --- |
| Checks | Ubuntu | `npm ci`, typecheck, unit tests |
| End-to-end | Windows | Fetches PHP, builds, runs Playwright (traces saved on failure) |
| Windows package | Windows | Fetches PHP, builds `dist/WebYou-1.4.0-win-x64.zip` |
| Linux package | Ubuntu | Fetches static PHP, builds the AppImage and tar.gz |

Pushing a tag such as `v1.0.0` publishes all archives to a GitHub Release. The workflow needs no secrets: builds are unsigned, and only the release job requests `contents: write`.

</details>

### Known limitations

- The PHP built-in server handles page requests one at a time, so a long script blocks other preview requests. That's fine for learning projects.
- There is no Git, terminal, database, Composer, or debugger.
- Automatic updates support Windows x64 ZIP and Linux x64 AppImage/tar.gz builds. Other builds show that automatic updates are unavailable.
- The portable archive is unsigned, and some antivirus products may take a close look at a local `php.exe` listening on `127.0.0.1`.
- On some distributions the Linux AppImage needs FUSE 2 (`libfuse2` or `libfuse2t64`). The tarball has no such dependency.
- The preview deliberately uses the Electron `<webview>` tag. If a future Electron version removes it, the fallback is `WebContentsView`, which would mean giving up drawing tag forms above the preview area.

## License

WebYou is free software. You can redistribute it and modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.

WebYou is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY, without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details. The full text is in `LICENSE`. If it is missing, see <https://www.gnu.org/licenses/>.

Copyright (C) 2026 WebYou. The corresponding source is this repository.

The bundled PHP is a separate program under the PHP License 3.01 (`resources/licenses/php-license.txt`). WebYou runs it as a subprocess, so it is not covered by WebYou's GPL. The Linux archive uses a fully static build that also links third-party libraries, and their notices are collected in `resources/licenses/static-php-licenses.txt`. Third-party notices for the application itself are generated into `resources/licenses/THIRD-PARTY-NOTICES.txt`. The Windows archive also includes Microsoft's Visual C++ Redistributable and three runtime DLLs, which are redistributed under Microsoft's Visual Studio license terms and are not covered by WebYou's GPL.

## Кратко по-русски

WebYou: переносимая среда для первых шагов в веб-разработке. Установка не нужна: распакуйте `WebYou-1.4.0-win-x64.zip` в любую папку и запустите `WebYou.exe`.

Слева код с подсветкой и автосохранением, справа живой предпросмотр. Внутри уже есть PHP 8.4 и три шаблона: пустая страница, сайт-визитка и форма обратной связи. Интерфейс переключается между русским и английским, а тема бывает светлой, тёмной или системной.

WebYou проверяет обновления на GitHub Releases при запуске. Автоматические обновления включены по умолчанию: новая версия скачивается в фоне и приложение предлагает перезапуститься. Если отключить автоматическую загрузку и оставить только проверку, вверху появляется кнопка «Доступно обновление», а установка запускается по нажатию. Если выключить обе настройки, приложение не обращается к сети для проверки обновлений. Скачанные файлы сверяются с SHA-256 из релиза, а проекты и настройки при обновлении сохраняются.

### Windows

- Настройки лежат в папке `data` рядом с `exe`. Если туда нельзя писать, используется `%APPDATA%\webyou`.
- Рядом с `php.exe` лежат `vcruntime140.dll`, `vcruntime140_1.dll` и `msvcp140.dll`, поэтому на чистой Windows PHP запускается без отдельной установки.
- Если PHP всё равно не стартует, в плашке предпросмотра есть кнопка «Установить PHP». Она запускает встроенный `VC_redist.x64.exe` с запросом прав администратора и перезапускает просмотр.
- Сборка не подписана, поэтому SmartScreen может показать предупреждение. Нажмите «Подробнее», затем «Выполнить в любом случае».

### Linux

Для Linux публикуются AppImage и tar.gz. В них входит полностью статический PHP 8.4.23 с `mbstring`, `fileinfo` и `pdo_sqlite`. Если встроенный PHP не запускается, WebYou пробует системный `php`, а затем встроенный статический сервер для HTML, CSS и JS.

### Разработка

```bash
npm install
npm run fetch-php
npm run dev
```

Сборка архива: `npm run dist`, для Linux: `npm run dist:linux`. Тесты: `npm test` и `npm run test:e2e`.

### Лицензия

GNU GPL v3 или любая более новая версия (файл `LICENSE`). Исходный код находится в этом репозитории. PHP распространяется отдельно под PHP License 3.01 и в GPL не входит.
