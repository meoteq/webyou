import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Icon, type IconName } from './Icon'
import { Tooltip } from './Tooltip'

type ButtonVariant = 'filled' | 'tonal' | 'outlined' | 'text' | 'elevated'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  icon?: IconName
  trailingIcon?: IconName
  children: ReactNode
}

export function Button({
  variant = 'filled',
  icon,
  trailingIcon,
  children,
  className,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`md-button md-button--${variant}${className ? ` ${className}` : ''}`}
      {...rest}
    >
      {icon ? <Icon name={icon} size={20} /> : null}
      <span className="md-button__label">{children}</span>
      {trailingIcon ? <Icon name={trailingIcon} size={20} /> : null}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName
  label: string
  selected?: boolean
  selectedIndicator?: boolean
  variant?: 'standard' | 'filled' | 'tonal'
  dense?: boolean
  tooltipSide?: 'top' | 'bottom' | 'left' | 'right'
}

export function IconButton({
  icon,
  label,
  selected,
  selectedIndicator = false,
  variant = 'standard',
  dense = false,
  tooltipSide = 'bottom',
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  const { 'aria-pressed': ariaPressed, ...buttonProps } = rest
  const hasPressedProp = ariaPressed !== undefined
  const toggle = selected !== undefined || hasPressedProp
  const pressed = hasPressedProp ? ariaPressed : selected
  return (
    <Tooltip content={label} side={tooltipSide}>
      <button
        type={type}
        aria-label={label}
        aria-pressed={toggle ? pressed : undefined}
        className={`md-icon-button md-icon-button--${variant}${dense ? ' md-icon-button--dense' : ''}${
          selected === true ? ' is-selected' : ''
        }${className ? ` ${className}` : ''}`}
        {...buttonProps}
      >
        <Icon name={icon} size={dense ? 20 : 24} />
        {selected === true && selectedIndicator ? (
          <span className="md-icon-button__check" aria-hidden="true">
            <Icon name="check" size={12} />
          </span>
        ) : null}
      </button>
    </Tooltip>
  )
}

interface ChipProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  selected?: boolean
  icon?: IconName
  children: ReactNode
}

export function FilterChip({ selected = false, icon, children, className, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={`md-chip${selected ? ' is-selected' : ''}${className ? ` ${className}` : ''}`}
      {...rest}
    >
      {selected ? <Icon name="check" size={18} /> : icon ? <Icon name={icon} size={18} /> : null}
      <span>{children}</span>
    </button>
  )
}
