import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { json, mockApi, noContent, type Call } from '../test/helpers'
import { disablePush, enablePush, forgetPushDevice, pushState, syncPush } from './push'

const KEY = 'BFfioXriDLXRtXOUjFkHaVKNk-2Z0qX_IvsJzFF8HoyfMH8jeyl1R_GuCEapxHukXU61-AZt_OOSEPg-i5257Gw'
const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/phone-1'
const SUBSCRIPTION_JSON = { endpoint: ENDPOINT, expirationTime: null, keys: { p256dh: 'p', auth: 'a' } }

function keyBytes(base64url: string) {
  return Uint8Array.from(atob(base64url.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
}

/** A browser with a service worker and push; the subscription lives in `browser.subscription` */
function fakeBrowser(permission: NotificationPermission, answer: NotificationPermission = 'granted') {
  const browser = {
    permission,
    subscription: null as null | { endpoint: string; options: { applicationServerKey: ArrayBuffer }; toJSON: () => unknown; unsubscribe: () => Promise<boolean> },
    subscribedWith: null as Uint8Array | null,
  }
  const makeSubscription = (key: Uint8Array) => ({
    endpoint: ENDPOINT,
    options: { applicationServerKey: key.buffer as ArrayBuffer },
    toJSON: () => SUBSCRIPTION_JSON,
    unsubscribe: vi.fn(async () => {
      browser.subscription = null
      return true
    }),
  })
  const registration = {
    pushManager: {
      getSubscription: async () => browser.subscription,
      subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
        browser.subscribedWith = applicationServerKey
        browser.subscription = makeSubscription(applicationServerKey)
        return browser.subscription
      },
    },
  }
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { getRegistration: async () => registration } })
  vi.stubGlobal('PushManager', class {})
  vi.stubGlobal('Notification', {
    get permission() {
      return browser.permission
    },
    requestPermission: async () => {
      browser.permission = answer
      return answer
    },
  })
  return { browser, makeSubscription }
}

function pushApi(publicKey: string | null) {
  return mockApi((call: Call) => {
    if (call.path === '/push-subscriptions/public-key') return publicKey ? json(200, { publicKey }) : noContent()
    if (call.path.startsWith('/push-subscriptions')) return noContent()
  })
}

beforeEach(() => localStorage.clear())

afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'serviceWorker')
})

describe('push notifications on this device', () => {
  it('subscribes with the server key and registers the device after a tap', async () => {
    const { browser } = fakeBrowser('default')
    const calls = pushApi(KEY)

    expect(await pushState(5)).toBe('off')
    expect(await enablePush(5)).toBe('on')

    expect(browser.subscribedWith).toEqual(keyBytes(KEY))
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({ path: '/push-subscriptions', body: SUBSCRIPTION_JSON })
    expect(await pushState(5)).toBe('on')
    // Someone else signed in on the same device sees it off for them
    expect(await pushState(9)).toBe('off')
  })

  it('registers nothing when the person says no', async () => {
    fakeBrowser('default', 'denied')
    const calls = pushApi(KEY)

    expect(await enablePush(5)).toBe('denied')
    expect(calls.some((c) => c.method === 'PUT')).toBe(false)
    expect(await pushState(5)).toBe('denied')
  })

  it('says so when the server has no push keys', async () => {
    fakeBrowser('default')
    pushApi(null)

    expect(await pushState(5)).toBe('unavailable')
  })

  it('replaces a subscription made with another server key', async () => {
    const { browser, makeSubscription } = fakeBrowser('granted')
    const old = makeSubscription(new Uint8Array(65))
    browser.subscription = old
    pushApi(KEY)

    await enablePush(5)

    expect(old.unsubscribe).toHaveBeenCalled()
    expect(browser.subscribedWith).toEqual(keyBytes(KEY))
  })

  it('takes the device off the list and drops the subscription when turned off', async () => {
    const { browser } = fakeBrowser('default')
    const calls = pushApi(KEY)
    await enablePush(5)

    await disablePush()

    expect(calls.at(-1)).toMatchObject({ method: 'DELETE', path: `/push-subscriptions?endpoint=${encodeURIComponent(ENDPOINT)}` })
    expect(browser.subscription).toBeNull()
    expect(await pushState(5)).toBe('off')
  })

  it('puts the device back on each sign-in only for whoever turned it on', async () => {
    fakeBrowser('default')
    const calls = pushApi(KEY)
    await enablePush(5)
    calls.length = 0

    await syncPush(9)
    expect(calls).toHaveLength(0)

    await syncPush(5)
    expect(calls).toMatchObject([{ method: 'PUT', path: '/push-subscriptions' }])
  })

  it('forgets the device on sign-out', async () => {
    const { browser } = fakeBrowser('default')
    const calls = pushApi(KEY)
    await enablePush(5)

    await forgetPushDevice()

    expect(calls.at(-1)?.method).toBe('DELETE')
    expect(browser.subscription).toBeNull()
  })

  it('asks iPhone users to add the app to the home screen first', async () => {
    fakeBrowser('default')
    pushApi(KEY)
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')

    expect(await pushState(5)).toBe('install')
  })

  it('reports no support where there is no service worker, as with npm run dev', async () => {
    pushApi(KEY)

    expect(await pushState(5)).toBe('unsupported')
  })
})
