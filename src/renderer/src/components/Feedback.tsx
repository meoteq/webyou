import { useEffect, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Icon, type IconName } from './Icon'

interface SnackbarProps {
  message: string
  kind?: 'info' | 'success' | 'error'
  onDismiss: () => void
  closing?: boolean
  onExited?: () => void
}

export function Snackbar({
  message,
  kind = 'info',
  onDismiss,
  closing = false,
  onExited
}: SnackbarProps): ReactNode {
  const { t } = useTranslation()
  useEffect(() => {
    if (closing) return
    const timer = window.setTimeout(onDismiss, kind === 'error' ? 6000 : 3800)
    return () => window.clearTimeout(timer)
  }, [message, kind, onDismiss, closing])

  return (
    <div
      className={`md-snackbar md-snackbar--${kind}${closing ? ' is-closing' : ''}`}
      role="status"
      aria-live="polite"
      aria-hidden={closing || undefined}
      onAnimationEnd={(event) => {
        if (
          closing &&
          event.target === event.currentTarget &&
          (event.animationName === 'snackbar-move-out' || event.animationName === 'fade-out')
        ) {
          onExited?.()
        }
      }}
    >
      <Icon name={kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'info'} size={24} />
      <span>{message}</span>
      <button
        type="button"
        className="md-snackbar__close"
        onClick={onDismiss}
        aria-label={t('actions.close')}
      >
        <Icon name="x" size={24} />
      </button>
    </div>
  )
}

export function Spinner({ size = 20, label }: { size?: number; label?: string }): ReactNode {
  const { t } = useTranslation()
  return (
    <span
      className="md-spinner"
      style={{ width: size, height: size }}
      role="progressbar"
      aria-label={label ?? t('loading')}
    >
      <svg viewBox="0 0 48 48" aria-hidden="true">
        <g className="md-spinner__rotator">
          <circle className="md-spinner__track" cx="24" cy="24" r="20" />
          <circle className="md-spinner__arc" cx="24" cy="24" r="20" />
        </g>
      </svg>
    </span>
  )
}

interface EmptyStateProps {
  icon: IconName
  title: string
  hint?: string
  action?: ReactNode
}

export function EmptyState({ icon, title, hint, action }: EmptyStateProps): ReactNode {
  return (
    <div className="md-empty">
      <div className="md-empty__icon">
        <Icon name={icon} size={26} />
      </div>
      <p className="md-empty__title">{title}</p>
      {hint ? <p className="md-empty__hint">{hint}</p> : null}
      {action}
    </div>
  )
}
