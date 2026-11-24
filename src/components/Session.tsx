import { useState } from 'react'
import { WifiOff } from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import { useT } from '../lib/i18n'
import { Button, Empty, errorMessage } from './ui'

/** The stored session could not be checked because the server is unreachable or failing */
export function ConnectionLost() {
  const t = useT()
  const { bootError, retryBoot, logout } = useAuth()
  const [retrying, setRetrying] = useState(false)
  const retry = async () => {
    setRetrying(true)
    await retryBoot()
    setRetrying(false)
  }
  return (
    <div className="main">
      <div className="page" style={{ maxWidth: 560 }}>
        <div className="card">
          <Empty
            icon={WifiOff}
            title={t.session.lostTitle}
            action={
              <div className="actions" style={{ justifyContent: 'center' }}>
                <Button variant="primary" loading={retrying} onClick={retry}>
                  {t.common.retry}
                </Button>
                <Button variant="ghost" onClick={logout}>
                  {t.nav.signOut}
                </Button>
              </div>
            }
          >
            {errorMessage(bootError, t)} {t.session.lostBody}
          </Empty>
        </div>
      </div>
    </div>
  )
}
