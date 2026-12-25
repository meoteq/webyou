import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode
} from 'react'
import { useTranslation } from 'react-i18next'
import type { ThemePreference } from '@shared/types'
import { ACCENT_PRESETS, normalizeAccentColor } from '@shared/theme'
import {
  APP_SCALE_STEP,
  clampAppScale,
  MAX_APP_SCALE,
  MIN_APP_SCALE
} from '@shared/settings'
import { Button, IconButton } from '../components/Button'
import { SegmentedGroup, type SegmentedOption } from '../components/Segmented'
import { Dialog } from '../components/Dialog'
import { Icon, type IconName } from '../components/Icon'
import { Slider } from '../components/Slider'
import { Switch } from '../components/Switch'
import { useApp } from '../state/AppContext'

const THEMES: { id: ThemePreference; icon: IconName }[] = [
  { id: 'system', icon: 'monitor' },
  { id: 'light', icon: 'sun' },
  { id: 'dark', icon: 'moon' }
]

const LANGUAGES: readonly SegmentedOption<'ru' | 'en'>[] = [
  { id: 'ru', label: 'Русский' },
  { id: 'en', label: 'English' }
]

export function SettingsDialog(): ReactNode {
  const { t } = useTranslation()
  const { settings, highContrast, settingsOpen, setSettingsOpen, updateSettings, appInfo, server } =
    useApp()
  const [scale, setScale] = useState(settings.appScale)
  const [fontSize, setFontSize] = useState(settings.fontSize)
  const [delay, setDelay] = useState(settings.autoSaveDelay)
  const scaleTimer = useRef<number | null>(null)
  const fontTimer = useRef<number | null>(null)
  const delayTimer = useRef<number | null>(null)
  const themeButtons = useRef<Array<HTMLButtonElement | null>>([])
  const selectedThemeIndex = Math.max(
    THEMES.findIndex((theme) => theme.id === settings.theme),
    0
  )

  const onThemeKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    let next = index
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = (index + 1) % THEMES.length
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = (index - 1 + THEMES.length) % THEMES.length
    } else if (event.key === 'Home') {
      next = 0
    } else if (event.key === 'End') {
      next = THEMES.length - 1
    } else {
      return
    }
    event.preventDefault()
    const theme = THEMES[next]
    if (theme) void updateSettings({ theme: theme.id })
    themeButtons.current[next]?.focus()
  }

  useEffect(() => {
    setScale(settings.appScale)
  }, [settings.appScale])

  useEffect(() => {
    setFontSize(settings.fontSize)
  }, [settings.fontSize])

  useEffect(() => {
    setDelay(settings.autoSaveDelay)
  }, [settings.autoSaveDelay])

  useEffect(() => {
    return () => {
      if (scaleTimer.current !== null) window.clearTimeout(scaleTimer.current)
      if (fontTimer.current !== null) window.clearTimeout(fontTimer.current)
      if (delayTimer.current !== null) window.clearTimeout(delayTimer.current)
    }
  }, [])

  const commitScale = (value: number): void => {
    const next = clampAppScale(value)
    setScale(next)
    if (scaleTimer.current !== null) window.clearTimeout(scaleTimer.current)
    scaleTimer.current = window.setTimeout(() => {
      void updateSettings({ appScale: next })
    }, 160)
  }

  const commitFontSize = (value: number): void => {
    const next = Math.min(32, Math.max(10, Math.round(value)))
    setFontSize(next)
    if (fontTimer.current !== null) window.clearTimeout(fontTimer.current)
    fontTimer.current = window.setTimeout(() => {
      void updateSettings({ fontSize: next })
    }, 160)
  }

  const commitDelay = (value: number): void => {
    const next = Math.min(3000, Math.max(150, Math.round(value / 50) * 50))
    setDelay(next)
    if (delayTimer.current !== null) window.clearTimeout(delayTimer.current)
    delayTimer.current = window.setTimeout(() => {
      void updateSettings({ autoSaveDelay: next })
    }, 160)
  }

  const commitAccent = (value: string): void => {
    const accentColor = normalizeAccentColor(value)
    if (accentColor) void updateSettings({ accentColor })
  }
  const customAccent = !ACCENT_PRESETS.some(
    (preset) => preset.color.toLowerCase() === settings.accentColor.toLowerCase()
  )

  const phpLabel = appInfo?.phpVersion
    ? t('settings.phpFound', { version: appInfo.phpVersion })
    : t('settings.phpMissing')

  return (
    <Dialog
      open={settingsOpen}
      title={t('settings.title')}
      onClose={() => setSettingsOpen(false)}
      size="medium"
      actions={
        <Button variant="text" onClick={() => setSettingsOpen(false)}>
          {t('actions.close')}
        </Button>
      }
    >
      <div className="settings-form">
        <section className="settings-section">
          <h3 className="settings-section__title">{t('settings.appearance')}</h3>

          <div className="setting-row setting-row--stack">
            <div className="setting-row__label">
              <p className="md-title-small">{t('settings.theme')}</p>
            </div>
            <div className="theme-picker" role="radiogroup" aria-label={t('settings.theme')}>
              {THEMES.map((theme, index) => {
                const selected = settings.theme === theme.id
                return (
                  <button
                    key={theme.id}
                    ref={(node) => {
                      themeButtons.current[index] = node
                    }}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    tabIndex={index === selectedThemeIndex ? 0 : -1}
                    className={`theme-option${selected ? ' is-selected' : ''}`}
                    onClick={() => void updateSettings({ theme: theme.id })}
                    onKeyDown={(event) => onThemeKeyDown(event, index)}
                  >
                    <span className={`theme-option__preview theme-option__preview--${theme.id}`}>
                      <span />
                    </span>
                    <span className="theme-option__label">
                      <Icon name={theme.icon} size={16} />
                      {t(`settings.theme${theme.id === 'system' ? 'System' : theme.id === 'light' ? 'Light' : 'Dark'}`)}
                      <span className="theme-option__check" aria-hidden="true">
                        <Icon name="check" size={14} />
                      </span>
                    </span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-row__label">
              <p className="md-title-small">{t('settings.language')}</p>
              <p className="md-body-small">{t('settings.languageHint')}</p>
            </div>
            <SegmentedGroup
              className="segmented--text"
              value={settings.language}
              label={t('settings.language')}
              options={LANGUAGES}
              onChange={(language) => void updateSettings({ language })}
            />
          </div>

          <div className="setting-row setting-row--stack">
            <div className="setting-row__label">
              <p className="md-title-small">{t('settings.appScale')}</p>
              <p className="md-body-small">{t('settings.appScaleHint')}</p>
            </div>
            <div className="range-row">
              <IconButton
                icon="minus"
                label={t('settings.decreaseScale')}
                variant="tonal"
                dense
                tooltipSide="right"
                onClick={() => commitScale(scale - APP_SCALE_STEP)}
                disabled={scale <= MIN_APP_SCALE}
              />
              <Slider
                min={MIN_APP_SCALE}
                max={MAX_APP_SCALE}
                step={APP_SCALE_STEP}
                value={scale}
                label={t('settings.appScale')}
                valueText={t('settings.scaleValue', { value: scale })}
                onChange={commitScale}
              />
              <span className="range-row__value">
                {t('settings.scaleValue', { value: scale })}
              </span>
              <IconButton
                icon="plus"
                label={t('settings.increaseScale')}
                variant="tonal"
                dense
                tooltipSide="left"
                onClick={() => commitScale(scale + APP_SCALE_STEP)}
                disabled={scale >= MAX_APP_SCALE}
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-row__label">
              <p className="md-title-small">{t('settings.dynamicColors')}</p>
              <p className="md-body-small">{t('settings.dynamicColorsHint')}</p>
            </div>
            <Switch
              checked={settings.dynamicColors}
              label={t('settings.dynamicColors')}
              onChange={(dynamicColors) => void updateSettings({ dynamicColors })}
            />
          </div>

          {settings.dynamicColors ? null : (
            <div className="setting-row">
              <div className="setting-row__label">
                <p className="md-title-small">{t('settings.accentColor')}</p>
                <p className="md-body-small">{t('settings.accentColorHint')}</p>
              </div>
              <div
                className="color-picker"
                role="group"
                aria-label={t('settings.accentColor')}
              >
                {ACCENT_PRESETS.map((preset) => {
                  const selected =
                    preset.color.toLowerCase() === settings.accentColor.toLowerCase()
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`color-swatch${selected ? ' is-selected' : ''}`}
                      style={{ '--swatch-color': preset.color } as CSSProperties}
                      aria-label={t(`settings.accent_${preset.id}`)}
                      aria-pressed={selected}
                      onClick={() => commitAccent(preset.color)}
                    />
                  )
                })}
                <label
                  className={`color-swatch color-swatch--custom${customAccent ? ' is-selected' : ''}`}
                  style={{ '--swatch-color': settings.accentColor } as CSSProperties}
                  title={t('settings.customColor')}
                >
                  <input
                    type="color"
                    value={settings.accentColor}
                    aria-label={t('settings.customColor')}
                    onChange={(event) => commitAccent(event.target.value)}
                  />
                </label>
              </div>
            </div>
          )}

          <div className="setting-row">
            <div className="setting-row__label">
              <p className="md-title-small">{t('settings.highContrast')}</p>
              <p className="md-body-small">{t('settings.highContrastHint')}</p>
            </div>
            <Switch
              checked={highContrast}
              label={t('settings.highContrast')}
              onChange={(checked) =>
                void updateSettings({ highContrast: checked ? 'on' : 'off' })
              }
            />
          </div>

          <div className="setting-row">
            <div className="setting-row__label">
              <p className="md-title-small">{t('settings.borders')}</p>
              <p className="md-body-small">
                {highContrast ? t('settings.bordersHighContrastHint') : t('settings.bordersHint')}
              </p>
            </div>
            <Switch
              checked={highContrast || settings.borders}
              label={t('settings.borders')}
              disabled={highContrast}
              onChange={(borders) => void updateSettings({ borders })}
            />
          </div>
        </section>

        <section className="settings-section">
          <h3 className="settings-section__title">{t('settings.editor')}</h3>

          <div className="setting-row setting-row--stack">
            <div className="setting-row__label">
              <p className="md-title-small">{t('settings.fontSize')}</p>
              <p className="md-body-small">{t('settings.fontSizeHint')}</p>
            </div>
            <div className="range-row">
              <IconButton
                icon="minus"
                label={t('settings.decreaseFont')}
                variant="tonal"
                dense
                tooltipSide="right"
                onClick={() => commitFontSize(fontSize - 1)}
                disabled={fontSize <= 10}
              />
              <Slider
                min={10}
                max={32}
                step={1}
                value={fontSize}
                label={t('settings.fontSize')}
                valueText={`${fontSize}px`}
                onChange={commitFontSize}
              />
              <span className="range-row__value">{fontSize}px</span>
              <IconButton
                icon="plus"
                label={t('settings.increaseFont')}
                variant="tonal"
                dense
                tooltipSide="left"
                onClick={() => commitFontSize(fontSize + 1)}
                disabled={fontSize >= 32}
              />
            </div>
          </div>

          <div className="setting-row">
            <div className="setting-row__label">
              <p className="md-title-small">{t('settings.wordWrap')}</p>
              <p className="md-body-small">{t('settings.wordWrapHint')}</p>
            </div>
            <Switch
              checked={settings.wordWrap}
              label={t('settings.wordWrap')}
              onChange={(checked) => void updateSettings({ wordWrap: checked })}
            />
          </div>

          <div className="setting-row setting-row--stack">
            <div className="setting-row__label">
              <p className="md-title-small">{t('settings.autoSave')}</p>
              <p className="md-body-small">{t('settings.autoSaveHint')}</p>
            </div>
            <div className="range-row">
              <Slider
                min={150}
                max={3000}
                step={50}
                value={delay}
                label={t('settings.autoSave')}
                valueText={t('settings.delayValue', { value: delay })}
                onChange={commitDelay}
              />
              <span className="range-row__value">{t('settings.delayValue', { value: delay })}</span>
            </div>
          </div>
        </section>

        <section className="settings-section">
          <h3 className="settings-section__title">{t('settings.about')}</h3>
          <dl className="about-list">
            <div className="about-list__row">
              <dt>{t('settings.versionLabel')}</dt>
              <dd>{appInfo ? `WebYou ${appInfo.version}` : '—'}</dd>
            </div>
            <div className="about-list__row">
              <dt>{t('settings.php')}</dt>
              <dd className={appInfo?.phpVersion ? 'is-positive' : 'is-muted'}>{phpLabel}</dd>
            </div>
            <div className="about-list__row">
              <dt>{t('settings.server')}</dt>
              <dd>
                {server.state === 'running' && server.port
                  ? t('settings.serverRunning', { port: server.port })
                  : t('settings.serverStopped')}
              </dd>
            </div>
            <div className="about-list__row">
              <dt>{t('settings.dataFolder')}</dt>
              <dd className="about-list__path" title={appInfo?.dataDir}>
                {appInfo?.dataDir ?? '—'}
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </Dialog>
  )
}
