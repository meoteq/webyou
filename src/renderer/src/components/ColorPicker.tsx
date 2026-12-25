import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  hexToHsv,
  hsvToRgb,
  parseHexColor,
  readableTextColor,
  rgbToHex,
  rgbToHsv,
  type HsvColor,
  type RgbColor
} from '@shared/color'
import { DEFAULT_ACCENT_COLOR } from '@shared/theme'
import { TextField } from './Field'

const HUE_GRADIENT =
  'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)'

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min
}

function rgbCss(rgb: RgbColor): string {
  return `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`
}

function channelGradient(channel: keyof RgbColor, rgb: RgbColor): string {
  return `linear-gradient(to right, ${rgbCss({ ...rgb, [channel]: 0 })}, ${rgbCss({
    ...rgb,
    [channel]: 255
  })})`
}

interface ColorSliderProps {
  label: string
  value: number
  min: number
  max: number
  gradient: string
  valueText: string
  onChange: (value: number) => void
}

function ColorSlider({
  label,
  value,
  min,
  max,
  gradient,
  valueText,
  onChange
}: ColorSliderProps): ReactNode {
  const fraction = max === min ? 0 : clamp((value - min) / (max - min), 0, 1)
  return (
    <div className="color-slider">
      <span className="color-slider__label" aria-hidden="true">
        {label}
      </span>
      <div className="color-slider__control">
        <span className="color-slider__track" style={{ background: gradient }} aria-hidden="true" />
        <input
          type="range"
          className="color-slider__input"
          min={min}
          max={max}
          step={1}
          value={value}
          aria-label={label}
          aria-valuetext={valueText}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <span
          className="color-slider__thumb"
          style={{ left: `${fraction * 100}%` }}
          aria-hidden="true"
        />
      </div>
      <output className="color-slider__value">{valueText}</output>
    </div>
  )
}

interface ColorPickerProps {
  value: string
  onChange: (value: string) => void
}

/**
 * In-app M3 Expressive color picker: a saturation/brightness plane, hue track,
 * RGB channel sliders, and a validated HEX field. It replaces the native OS
 * color dialog so the picker follows the app's light, dark, and contrast schemes.
 */
export function ColorPicker({ value, onChange }: ColorPickerProps): ReactNode {
  const { t } = useTranslation()
  const [hsv, setHsv] = useState<HsvColor>(
    () => hexToHsv(value) ?? hexToHsv(DEFAULT_ACCENT_COLOR) ?? { h: 210, s: 58, v: 55 }
  )
  const [hexInput, setHexInput] = useState(value)
  const [hexError, setHexError] = useState(false)
  const dragging = useRef(false)
  const planeRef = useRef<HTMLDivElement | null>(null)
  const hexRef = useRef<HTMLInputElement | null>(null)

  const rgb = useMemo(() => hsvToRgb(hsv), [hsv])
  const hex = rgbToHex(rgb)
  const previewText = readableTextColor(rgb)

  useEffect(() => {
    hexRef.current?.focus()
  }, [])

  const commitHsv = (next: HsvColor, keepHexInput = false): void => {
    const normalized: HsvColor = {
      h: ((next.h % 360) + 360) % 360,
      s: clamp(next.s, 0, 100),
      v: clamp(next.v, 0, 100)
    }
    setHsv(normalized)
    const nextHex = rgbToHex(hsvToRgb(normalized))
    if (!keepHexInput) {
      setHexInput(nextHex)
      setHexError(false)
    }
    onChange(nextHex)
  }

  const commitRgb = (nextRgb: RgbColor): void => {
    const nextHsv = rgbToHsv(nextRgb)
    // Keep the hue stable while adjusting neutral grays.
    commitHsv({ ...nextHsv, h: nextHsv.s === 0 ? hsv.h : nextHsv.h })
  }

  const onHexChange = (next: string): void => {
    setHexInput(next)
    const parsed = parseHexColor(next)
    if (!parsed) {
      setHexError(false)
      return
    }
    setHexError(false)
    const nextHsv = rgbToHsv(parsed)
    setHsv({ ...nextHsv, h: nextHsv.s === 0 ? hsv.h : nextHsv.h })
    onChange(rgbToHex(parsed))
  }

  const onHexBlur = (): void => {
    const parsed = parseHexColor(hexInput)
    if (!parsed) {
      setHexError(true)
      return
    }
    setHexError(false)
    setHexInput(rgbToHex(parsed))
  }

  const updateFromPointer = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const x = clamp((event.clientX - rect.left) / rect.width, 0, 1)
    const y = clamp((event.clientY - rect.top) / rect.height, 0, 1)
    commitHsv({ ...hsv, s: x * 100, v: (1 - y) * 100 })
  }

  const planeStyle = {
    '--color-picker-hue': `${hsv.h}`,
    '--color-picker-x': `${hsv.s}%`,
    '--color-picker-y': `${100 - hsv.v}%`
  } as CSSProperties

  return (
    <div className="color-picker-dialog">
      <div className="color-picker__top">
        <div
          className="color-picker__preview"
          style={{ background: hex, color: previewText }}
          aria-hidden="true"
        >
          <span className="color-picker__preview-sample">Aa</span>
          <span className="color-picker__preview-hex">{hex}</span>
        </div>
        <TextField
          className="color-picker__hex"
          label={t('settings.colorHex')}
          value={hexInput}
          onChange={onHexChange}
          onBlur={onHexBlur}
          error={hexError ? t('settings.colorHexInvalid') : undefined}
          mono
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          inputRef={hexRef}
        />
      </div>

      <div className="color-picker__field">
        <span className="color-picker__field-label">{t('settings.colorPlane')}</span>
        <div
          ref={planeRef}
          className="color-picker__plane"
          style={planeStyle}
          aria-hidden="true"
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
            dragging.current = true
            updateFromPointer(event)
          }}
          onPointerMove={(event) => {
            if (!dragging.current) return
            updateFromPointer(event)
          }}
          onPointerUp={() => {
            dragging.current = false
          }}
          onPointerCancel={() => {
            dragging.current = false
          }}
          onLostPointerCapture={() => {
            dragging.current = false
          }}
        >
          <span className="color-picker__plane-thumb" />
        </div>
      </div>

      <div className="color-picker__sliders">
        <ColorSlider
          label={t('settings.colorHue')}
          min={0}
          max={360}
          value={Math.round(hsv.h)}
          valueText={`${Math.round(hsv.h)}°`}
          gradient={HUE_GRADIENT}
          onChange={(hue) => commitHsv({ ...hsv, h: hue })}
        />
        <div
          className="color-picker__rgb"
          role="group"
          aria-label={t('settings.colorRgb')}
        >
          <ColorSlider
            label={t('settings.colorRed')}
            min={0}
            max={255}
            value={rgb.r}
            valueText={String(rgb.r)}
            gradient={channelGradient('r', rgb)}
            onChange={(r) => commitRgb({ ...rgb, r })}
          />
          <ColorSlider
            label={t('settings.colorGreen')}
            min={0}
            max={255}
            value={rgb.g}
            valueText={String(rgb.g)}
            gradient={channelGradient('g', rgb)}
            onChange={(g) => commitRgb({ ...rgb, g })}
          />
          <ColorSlider
            label={t('settings.colorBlue')}
            min={0}
            max={255}
            value={rgb.b}
            valueText={String(rgb.b)}
            gradient={channelGradient('b', rgb)}
            onChange={(b) => commitRgb({ ...rgb, b })}
          />
        </div>
      </div>
    </div>
  )
}
