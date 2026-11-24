// Push notifications on this device: the browser's subscription, kept in step with the API's list of
// devices (PUT/DELETE /api/push-subscriptions). The service worker (src/sw.ts) shows what arrives.
import { api } from '../api/endpoints'

/**
 * - unsupported: this browser can't receive push, or the service worker isn't there (npm run dev)
 * - install: iPhone or iPad in Safari; push only works once the app is on the home screen
 * - unavailable: the server has no push keys, so only emails go out
 * - denied: the person blocked notifications for the site; only the browser's settings can undo it
 */
export type PushState = 'unsupported' | 'install' | 'unavailable' | 'denied' | 'off' | 'on'

// Whose device this is, so a later sign-in by someone else does not take over the subscription
const OWNER_KEY = 'khronos.push.user'

export function needsInstall(): boolean {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
  return ios && !standalone
}

async function registration(): Promise<ServiceWorkerRegistration | undefined> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return undefined
  return navigator.serviceWorker.getRegistration()
}

export async function pushState(userId: number): Promise<PushState> {
  if (needsInstall()) return 'install'
  const reg = await registration()
  if (!reg) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  if (!(await api.push.publicKey())) return 'unavailable'
  const subscription = await reg.pushManager.getSubscription()
  return subscription && Notification.permission === 'granted' && readOwner() === userId ? 'on' : 'off'
}

/** Asks for permission (call it from a tap: browsers ignore it otherwise) and registers this device. */
export async function enablePush(userId: number): Promise<PushState> {
  const reg = await registration()
  if (!reg) return 'unsupported'
  const key = await api.push.publicKey()
  if (!key) return 'unavailable'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'off'

  let subscription = await reg.pushManager.getSubscription()
  // A subscription made with another server key can't be used by this server
  if (subscription && !sameKey(subscription.options.applicationServerKey, key.publicKey)) {
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: fromBase64url(key.publicKey),
  })
  await api.push.subscribe(subscription.toJSON())
  writeOwner(userId)
  return 'on'
}

/** Takes this device off the user's list and drops the browser's subscription. */
export async function disablePush(): Promise<void> {
  const subscription = await (await registration())?.pushManager.getSubscription()
  writeOwner(null)
  if (!subscription) return
  try {
    await api.push.unsubscribe(subscription.endpoint)
  } finally {
    await subscription.unsubscribe()
  }
}

/**
 * Registers this device again for the person who turned notifications on here. The server forgets
 * every device on a password change and drops endpoints the push service rotated, so each sign-in
 * puts this one back. Failing is harmless: the next sign-in tries again.
 */
export async function syncPush(userId: number): Promise<void> {
  try {
    if (readOwner() !== userId || Notification.permission !== 'granted') return
    const subscription = await (await registration())?.pushManager.getSubscription()
    if (subscription) await api.push.subscribe(subscription.toJSON())
  } catch {
    // Not supported here, or the server is unreachable
  }
}

/** On sign-out, so whoever uses this device next does not get this person's notifications. */
export async function forgetPushDevice(): Promise<void> {
  if (readOwner() === null) return
  // Signing out waits for this at most a few seconds, and goes ahead if it fails
  const giveUp = new Promise<void>((resolve) => setTimeout(resolve, 3000))
  await Promise.race([disablePush().catch(() => {}), giveUp])
}

function sameKey(current: ArrayBuffer | null, publicKey: string): boolean {
  if (!current) return false
  const a = new Uint8Array(current)
  const b = fromBase64url(publicKey)
  return a.length === b.length && a.every((byte, i) => byte === b[i])
}

function fromBase64url(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=')
  const binary = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function readOwner(): number | null {
  try {
    const value = localStorage.getItem(OWNER_KEY)
    return value ? Number(value) : null
  } catch {
    return null
  }
}

function writeOwner(userId: number | null) {
  try {
    if (userId === null) localStorage.removeItem(OWNER_KEY)
    else localStorage.setItem(OWNER_KEY, String(userId))
  } catch {
    // Private mode: notifications still work, they just aren't put back automatically on sign-in
  }
}
