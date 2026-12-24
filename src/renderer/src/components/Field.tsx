import {
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes
} from 'react'

interface SupportingProps {
  hint?: ReactNode
  error?: ReactNode
  hintId: string
  errorId: string
}

function hasContent(value: ReactNode): boolean {
  return value !== undefined && value !== null && value !== false && value !== ''
}

function Supporting({ hint, error, hintId, errorId }: SupportingProps): ReactNode {
  const showError = hasContent(error)
  const showHint = !showError && hasContent(hint)
  if (!showError && !showHint) return null
  return (
    <p
      id={showError ? errorId : hintId}
      className={showError ? 'md-field__error' : 'md-field__hint'}
      role={showError ? 'alert' : undefined}
    >
      {showError ? error : hint}
    </p>
  )
}

function describedBy(
  showError: boolean,
  showHint: boolean,
  errorId: string,
  hintId: string
): string | undefined {
  if (showError) return errorId
  if (showHint) return hintId
  return undefined
}

export interface TextFieldProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'value' | 'onChange' | 'className' | 'id' | 'placeholder'
  > {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  hint?: ReactNode
  error?: ReactNode
  mono?: boolean
  trailing?: ReactNode
  inputRef?: Ref<HTMLInputElement>
  className?: string
}

/**
 * M3 Expressive outlined text field: 56 dp container, 4 dp (CornerExtraSmall)
 * corners and a persistent label that floats inside the container once the
 * field is focused or filled. Supporting text is linked with aria-describedby;
 * errors replace the hint and set aria-invalid.
 */
export function TextField({
  label,
  value,
  onChange,
  placeholder,
  hint,
  error,
  mono = false,
  trailing,
  inputRef,
  className,
  autoFocus,
  ...rest
}: TextFieldProps): ReactNode {
  const id = useId()
  const hintId = useId()
  const errorId = useId()
  const showError = hasContent(error)
  const showHint = hasContent(hint)

  const control = (
    <div className={`md-field__box${value.length > 0 ? ' is-filled' : ''}`}>
      <label className="md-field__label" htmlFor={id}>
        {label}
      </label>
      <input
        {...rest}
        ref={inputRef}
        id={id}
        autoFocus={autoFocus}
        data-autofocus={autoFocus ? '' : undefined}
        className={`md-field__input${mono ? ' md-field__input--mono' : ''}`}
        value={value}
        // A placeholder of one space keeps :placeholder-shown usable when the
        // field has no visible placeholder of its own.
        placeholder={placeholder && placeholder.length > 0 ? placeholder : ' '}
        aria-invalid={showError || undefined}
        aria-describedby={describedBy(showError, showHint, errorId, hintId)}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )

  return (
    <div className={`md-field${showError ? ' md-field--error' : ''}${className ? ` ${className}` : ''}`}>
      {trailing ? (
        <div className="md-field__row">
          {control}
          {trailing}
        </div>
      ) : (
        control
      )}
      <Supporting hint={hint} error={error} hintId={hintId} errorId={errorId} />
    </div>
  )
}

export interface SelectFieldProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange' | 'className' | 'id'> {
  label: string
  value: string
  onChange: (value: string) => void
  hint?: ReactNode
  error?: ReactNode
  children: ReactNode
  className?: string
}

export function SelectField({
  label,
  value,
  onChange,
  hint,
  error,
  children,
  className,
  ...rest
}: SelectFieldProps): ReactNode {
  const id = useId()
  const hintId = useId()
  const errorId = useId()
  const showError = hasContent(error)
  const showHint = hasContent(hint)

  return (
    <div className={`md-field${showError ? ' md-field--error' : ''}${className ? ` ${className}` : ''}`}>
      <div className="md-field__box md-field__box--select">
        <label className="md-field__label" htmlFor={id}>
          {label}
        </label>
        <select
          {...rest}
          id={id}
          className="md-field__input"
          value={value}
          aria-invalid={showError || undefined}
          aria-describedby={describedBy(showError, showHint, errorId, hintId)}
          onChange={(event) => onChange(event.target.value)}
        >
          {children}
        </select>
      </div>
      <Supporting hint={hint} error={error} hintId={hintId} errorId={errorId} />
    </div>
  )
}
