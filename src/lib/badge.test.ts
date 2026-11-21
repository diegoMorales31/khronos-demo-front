import { describe, expect, it, vi } from 'vitest'
import { showAppBadge } from './badge'

describe('showAppBadge', () => {
  it('puts the count on the icon, and clears it at zero', async () => {
    const nav = { setAppBadge: vi.fn(async () => {}), clearAppBadge: vi.fn(async () => {}) }

    await showAppBadge(3, nav)
    await showAppBadge(0, nav)

    expect(nav.setAppBadge).toHaveBeenCalledWith(3)
    expect(nav.clearAppBadge).toHaveBeenCalledTimes(1)
  })

  it('does nothing where the browser has no badge', async () => {
    await expect(showAppBadge(3, {})).resolves.toBeUndefined()
  })

  it('never fails when the browser refuses', async () => {
    const nav = {
      setAppBadge: vi.fn(async () => {
        throw new DOMException('Not allowed', 'NotAllowedError')
      }),
    }
    await expect(showAppBadge(3, nav)).resolves.toBeUndefined()
  })
})
