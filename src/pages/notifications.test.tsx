import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen } from '@testing-library/react'
import { es } from '../lib/i18n/es'
import { json, mockApi, renderApp, user, type Call } from '../test/helpers'

const push = vi.hoisted(() => ({
  pushState: vi.fn(),
  enablePush: vi.fn(),
  disablePush: vi.fn(),
  syncPush: vi.fn(),
  forgetPushDevice: vi.fn(),
}))
vi.mock('../lib/push', () => push)

const lucia = user(5, 'WORKER')

function workerApi() {
  return mockApi((call: Call) => {
    if (call.path === '/users/me') return json(200, lucia)
    if (call.path === '/workers/5') return json(200, { userId: 5, establishmentId: 1, isActive: true })
    return undefined
  })
}

beforeEach(() => {
  sessionStorage.clear()
  push.enablePush.mockResolvedValue('on')
  push.disablePush.mockResolvedValue(undefined)
  push.syncPush.mockResolvedValue(undefined)
  push.forgetPushDevice.mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('notifications on the account page', () => {
  it('turns them on with a tap and says so', async () => {
    push.pushState.mockResolvedValue('off')
    workerApi()
    renderApp('/account')

    expect(await screen.findByText(es.notifications.state.off)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: es.notifications.enable }))

    expect(await screen.findByText(es.notifications.state.on)).toBeTruthy()
    expect(push.enablePush).toHaveBeenCalledWith(5)
    expect(screen.getByText(es.notifications.enabled)).toBeTruthy()
  })

  it('turns them off on this device', async () => {
    push.pushState.mockResolvedValue('on')
    workerApi()
    renderApp('/account')

    fireEvent.click(await screen.findByRole('button', { name: es.notifications.disable }))

    expect(await screen.findByText(es.notifications.state.off)).toBeTruthy()
    expect(push.disablePush).toHaveBeenCalled()
  })

  it('tells iPhone users to add the app to the home screen, with nothing to press', async () => {
    push.pushState.mockResolvedValue('install')
    workerApi()
    renderApp('/account')

    expect(await screen.findByText(es.notifications.state.install)).toBeTruthy()
    expect(screen.queryByRole('button', { name: es.notifications.enable })).toBeNull()
  })

  it('puts the device back on the list when the worker signs in, and forgets it on sign-out', async () => {
    push.pushState.mockResolvedValue('on')
    workerApi()
    renderApp('/account')
    await screen.findByText(es.notifications.state.on)
    expect(push.syncPush).toHaveBeenCalledWith(5)

    fireEvent.click(screen.getByRole('button', { name: es.nav.signOut }))
    await vi.waitFor(() => expect(push.forgetPushDevice).toHaveBeenCalled())
  })

  it('is not shown to owners', async () => {
    push.pushState.mockResolvedValue('off')
    mockApi((call: Call) => {
      if (call.path === '/users/me') return json(200, { ...user(2, 'OWNER'), plan: 'BASIC' })
      if (call.path.startsWith('/establishments')) return json(200, [])
      return undefined
    })
    renderApp('/account')

    expect(await screen.findByText(es.account.language)).toBeTruthy()
    expect(screen.queryByText(es.notifications.title)).toBeNull()
  })
})
