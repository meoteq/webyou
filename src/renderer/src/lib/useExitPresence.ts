import { useCallback, useEffect, useState } from 'react'

export interface ExitPresence {
  mounted: boolean
  closing: boolean
  finish: () => void
}

/**
 * Keeps an overlay mounted while its M3 exit animation runs. Visual timing
 * lives in CSS motion tokens; the fallback only covers environments where
 * `animationend` does not fire (for example a hidden window).
 */
export function useExitPresence(open: boolean, fallbackMs = 500): ExitPresence {
  const [mounted, setMounted] = useState(open)
  const [closing, setClosing] = useState(false)

  useEffect(() => {
    if (open) {
      setMounted(true)
      setClosing(false)
    } else if (mounted) {
      setClosing(true)
    }
  }, [open, mounted])

  const finish = useCallback((): void => {
    setMounted(false)
    setClosing(false)
  }, [])

  useEffect(() => {
    if (!closing) return
    const timer = window.setTimeout(finish, fallbackMs)
    return () => window.clearTimeout(timer)
  }, [closing, fallbackMs, finish])

  return { mounted: open || mounted, closing: closing && !open, finish }
}
