import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocaleProvider } from '../lib/i18n'
import { UpdatePrompt } from './UpdatePrompt'

afterEach(cleanup)

const sw = vi.hoisted(() => ({ needRefresh: false, setNeedRefresh: vi.fn(), update: vi.fn() }))

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [sw.needRefresh, sw.setNeedRefresh],
    offlineReady: [false, vi.fn()],
    updateServiceWorker: sw.update,
  }),
}))

function renderPrompt() {
  return render(
    <LocaleProvider initialLocale="en">
      <UpdatePrompt />
    </LocaleProvider>,
  )
}

describe('UpdatePrompt', () => {
  beforeEach(() => {
    sw.needRefresh = false
    sw.update.mockClear()
    sw.setNeedRefresh.mockClear()
  })

  it('shows nothing while the running version is the latest', () => {
    renderPrompt()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('reloads into the new version only when asked', () => {
    sw.needRefresh = true
    renderPrompt()
    expect(screen.getByRole('status').textContent).toContain('A new version of Khronos is ready.')
    fireEvent.click(screen.getByRole('button', { name: 'Update' }))
    expect(sw.update).toHaveBeenCalledWith(true)
  })

  it('can be put off until the next time the app opens', () => {
    sw.needRefresh = true
    renderPrompt()
    fireEvent.click(screen.getByRole('button', { name: 'Later' }))
    expect(sw.setNeedRefresh).toHaveBeenCalledWith(false)
    expect(sw.update).not.toHaveBeenCalled()
  })
})
