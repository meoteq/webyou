import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import type { UpdaterState } from '@shared/types'
import { Brand } from './components/Brand'
import { Dialog } from './components/Dialog'
import { Snackbar, WavyProgress } from './components/Feedback'
import { TextContextMenu } from './components/TextContextMenu'
import { StartScreen } from './screens/StartScreen'
import { Workspace } from './screens/Workspace'
import { CreateProjectDialog } from './screens/CreateProjectDialog'
import { SettingsDialog } from './screens/SettingsDialog'
import { useApp, type FileConflict, type SaveFailure } from './state/AppContext'

function Splash(): ReactNode {
  return (
    <div className="boot-screen">
      <Brand showTagline />
      <WavyProgress className="boot-screen__progress" />
    </div>
  )
}

export function MissingApi(): ReactNode {
  const { t } = useTranslation()
  return (
    <div className="boot-screen">
      <Brand showTagline />
      <p className="boot-screen__message">{t('errors.preload')}</p>
    </div>
  )
}

function ToastHost(): ReactNode {
  const { t } = useTranslation()
  const { toast, dismissToast } = useApp()
  const [shown, setShown] = useState(toast)
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    if (toast) {
      setShown(toast)
      setClosing(false)
    } else if (shown) {
      setClosing(true)
    }
  }, [toast, shown])

  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(() => {
      setShown(null)
      setClosing(false)
    }, 500)
    return () => window.clearTimeout(timer)
  }, [closing])

  if (!shown) return null
  return (
    <Snackbar
      message={t(shown.key, shown.options)}
      kind={shown.kind}
      closing={closing}
      onDismiss={dismissToast}
      onExited={() => {
        setShown(null)
        setClosing(false)
      }}
    />
  )
}

/**
 * Shown when a dirty tab collided with an external edit. It cannot be dismissed
 * with Escape: one side has to win before autosave resumes.
 */
function ConflictDialog(): ReactNode {
  const { t } = useTranslation()
  const { conflict, conflictCount, resolveConflict } = useApp()
  const lastShown = useRef<{ conflict: FileConflict; count: number } | null>(null)
  if (conflict) lastShown.current = { conflict, count: conflictCount }
  const shown = conflict ? { conflict, count: conflictCount } : lastShown.current
  if (!shown) return null
  const item = shown.conflict
  return (
    <Dialog
      open={conflict !== null}
      title={t('dialog.conflict.title')}
      description={item.relative}
      onClose={() => undefined}
      dismissible={false}
      actions={
        <>
          <button
            type="button"
            className="md-button md-button--text"
            onClick={() => void resolveConflict('reload')}
          >
            {t('dialog.conflict.reload')}
          </button>
          <button
            type="button"
            className="md-button md-button--filled"
            onClick={() => void resolveConflict('mine')}
            data-autofocus
          >
            {t('dialog.conflict.keepMine')}
          </button>
        </>
      }
    >
      <p className="md-dialog__message">
        {t('dialog.conflict.message', { name: item.name })}
      </p>
      {shown.count > 1 ? (
        <p className="md-body-small dialog-queue-note">
          {t('dialog.conflict.queue', { count: shown.count - 1 })}
        </p>
      ) : null}
    </Dialog>
  )
}

/**
 * Shown when closing a project or a tab would drop edits that could not be
 * written. Closing is blocked until the person cancels or explicitly discards.
 */
function SaveFailureDialog(): ReactNode {
  const { t } = useTranslation()
  const { saveFailure, dismissSaveFailure, discardAndClose } = useApp()
  const lastShown = useRef<SaveFailure | null>(null)
  if (saveFailure) lastShown.current = saveFailure
  const shown = saveFailure ?? lastShown.current
  if (!shown) return null
  return (
    <Dialog
      open={saveFailure !== null}
      title={t('dialog.saveFailed.title')}
      description={t('dialog.saveFailed.message', { count: shown.files.length })}
      onClose={dismissSaveFailure}
      actions={
        <>
          <button type="button" className="md-button md-button--text" onClick={dismissSaveFailure}>
            {t('actions.cancel')}
          </button>
          <button
            type="button"
            className="md-button md-button--filled md-button--danger"
            onClick={() => void discardAndClose()}
            data-autofocus
          >
            {t('dialog.saveFailed.discard')}
          </button>
        </>
      }
    >
      <ul className="save-failure-list">
        {shown.files.map((file) => (
          <li key={file.path}>
            <span className="save-failure-list__name">{file.relative}</span>
            <span className="save-failure-list__reason">{t(file.reason)}</span>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}

/**
 * Offers to restart once an update has been downloaded and verified. Automatic
 * updates open it as soon as the download finishes; the top chip reopens it.
 */
function UpdateDialog(): ReactNode {
  const { t } = useTranslation()
  const { updater, updateDialogOpen, closeUpdateDialog, restartUpdate } = useApp()
  const lastShown = useRef<UpdaterState | null>(null)
  if (updater.phase === 'ready' || updater.phase === 'installing') {
    lastShown.current = updater
  }
  const shown = lastShown.current
  if (!shown) return null
  const installing = updater.phase === 'installing'
  const open =
    updateDialogOpen && (updater.phase === 'ready' || updater.phase === 'installing')
  return (
    <Dialog
      open={open}
      title={t('dialog.update.title')}
      description={
        shown.availableVersion
          ? t('dialog.update.description', { version: shown.availableVersion })
          : undefined
      }
      onClose={closeUpdateDialog}
      dismissible={!installing}
      actions={
        <>
          <button
            type="button"
            className="md-button md-button--text"
            onClick={closeUpdateDialog}
            disabled={installing}
          >
            {t('dialog.update.later')}
          </button>
          <button
            type="button"
            className="md-button md-button--filled"
            onClick={() => void restartUpdate()}
            disabled={installing}
            data-autofocus
          >
            {installing ? t('dialog.update.installing') : t('dialog.update.restart')}
          </button>
        </>
      }
    >
      <p className="md-dialog__message">{t('dialog.update.message')}</p>
      {updater.error ? (
        <p className="md-dialog__message update-dialog__error" role="alert">
          {t(updater.error)}
        </p>
      ) : null}
      {updater.requiresElevation ? (
        <p className="md-body-small dialog-queue-note">{t('dialog.update.elevation')}</p>
      ) : null}
    </Dialog>
  )
}

export default function App(): ReactNode {
  const { t } = useTranslation()
  const { ready, fatal, project } = useApp()

  if (!ready) return <Splash />
  if (fatal) {
    return (
      <div className="boot-screen">
        <Brand showTagline />
        <p className="boot-screen__message">{t('errors.generic')}</p>
      </div>
    )
  }

  return (
    <>
      {project ? <Workspace /> : <StartScreen />}
      <CreateProjectDialog />
      <SettingsDialog />
      <ConflictDialog />
      <SaveFailureDialog />
      <UpdateDialog />
      <TextContextMenu />
      <ToastHost />
    </>
  )
}
