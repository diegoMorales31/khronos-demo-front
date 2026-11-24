import { RefreshCw } from 'lucide-react'
import { useRegisterSW } from 'virtual:pwa-register/react'
import { useT } from '../lib/i18n'
import { Button } from './ui'

/**
 * Registers the service worker and, when a new version of the app has been downloaded, offers
 * to reload into it. The new version never takes over on its own, so nobody loses what they
 * are typing; it is used anyway the next time the app is opened from scratch.
 */
export function UpdatePrompt() {
  const t = useT()
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW()

  if (!needRefresh) return null

  return (
    <div className="floating-banner update-banner" role="status">
      <RefreshCw size={16} strokeWidth={1.5} />
      <span>{t.update.available}</span>
      <Button size="sm" variant="ghost" onClick={() => setNeedRefresh(false)}>
        {t.update.later}
      </Button>
      <Button size="sm" variant="primary" onClick={() => updateServiceWorker(true)}>
        {t.update.reload}
      </Button>
    </div>
  )
}
