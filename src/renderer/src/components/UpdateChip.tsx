import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useApp } from '../state/AppContext'
import { Icon, type IconName } from './Icon'
import { Tooltip } from './Tooltip'

/**
 * Top-bar pill that surfaces an available or staged update. With automatic
 * updates off, this is the only update control until a version is downloaded.
 */
export function UpdateChip(): ReactNode {
  const { t } = useTranslation()
  const { updater, settings, installUpdate, openUpdateDialog } = useApp()
  if (!settings.autoUpdate && !settings.checkUpdates) return null
  const version = updater.availableVersion
  if (!version) return null

  let label: string
  let tooltip: string
  let icon: IconName
  let disabled = false
  let onClick: (() => void) | null = null

  if (updater.phase === 'available' || updater.phase === 'error') {
    label = t('updater.available')
    tooltip = t('updater.availableTooltip', { version })
    icon = 'download'
    onClick = () => void installUpdate()
  } else if (updater.phase === 'downloading') {
    const progress = Math.round(updater.progress ?? 0)
    label = t('updater.downloading', { progress })
    tooltip = label
    icon = 'download'
    disabled = true
  } else if (updater.phase === 'ready') {
    label = t('updater.restart')
    tooltip = t('updater.restartTooltip', { version })
    icon = 'refresh'
    onClick = openUpdateDialog
  } else if (updater.phase === 'installing') {
    label = t('updater.installing')
    tooltip = label
    icon = 'refresh'
    disabled = true
  } else {
    return null
  }

  return (
    <Tooltip content={tooltip} side="bottom">
      <button
        type="button"
        className="md-chip updater-chip"
        disabled={disabled}
        onClick={() => onClick?.()}
      >
        <Icon name={icon} size={18} />
        <span>{label}</span>
      </button>
    </Tooltip>
  )
}
