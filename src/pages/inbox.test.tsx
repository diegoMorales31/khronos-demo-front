import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, within } from '@testing-library/react'
import type { Notice } from '../api/types'
import { json, mockApi, noContent, renderApp, user, type Call } from '../test/helpers'

const lucia = user(5, 'WORKER')

const shift = { date: '2030-05-10', startTime: '18:00', endTime: '02:00', endsNextDay: true, zone: 'Barra' }
const dinner = { title: 'Cena de empresa', dateTime: '2030-05-10T19:00', zone: 'Salón' }

const notices: Notice[] = [
  { id: 9, type: 'ASSIGNED', data: { shifts: [shift], events: [dinner] }, createdAt: '2030-05-01T10:00:00Z', readAt: null },
  {
    id: 8,
    type: 'SHIFT_CHANGED',
    data: { before: shift, after: { ...shift, startTime: '19:00' } },
    createdAt: '2030-04-30T10:00:00Z',
    readAt: null,
  },
  { id: 7, type: 'EVENT_UNASSIGNED', data: { event: dinner, reason: 'EVENT_CANCELLED' }, createdAt: '2030-04-29T10:00:00Z', readAt: '2030-04-29T11:00:00Z' },
]

/** A worker with two unread notices; `extra` answers first */
function workerApi(extra: (call: Call) => Response | undefined = () => undefined) {
  return mockApi((call) => {
    const answer = extra(call)
    if (answer) return answer
    if (call.path === '/users/me') return json(200, lucia)
    if (call.path === '/workers/5') return json(200, { userId: 5, establishmentId: 1, isActive: true })
    if (call.path === '/notifications/unread-count') return json(200, { count: 2 })
    if (call.path === '/notifications') return json(200, { items: notices, unreadCount: 2, hasMore: false })
    if (call.method === 'POST' && call.path.startsWith('/notifications/')) return noContent()
    return undefined
  })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the in-app notifications', () => {
  it('shows the unread count on the menu', async () => {
    workerApi()
    renderApp('/notifications')
    const link = await screen.findByRole('link', { name: /Avisos2/ })
    expect(within(link).getByLabelText('2 sin leer')).toBeTruthy()
  })

  it('words each notice in the chosen language, newest first', async () => {
    workerApi()
    renderApp('/notifications')

    expect(await screen.findByText('Tienes 1 turno nuevo y 1 evento')).toBeTruthy()
    expect(screen.getByText('vie, 10 may · 18:00–02:00 (+1) · Barra')).toBeTruthy()
    expect(screen.getAllByText('vie, 10 may 19:00 · Cena de empresa · Salón')).toHaveLength(2)
    expect(screen.getByText('Ha cambiado uno de tus turnos')).toBeTruthy()
    expect(screen.getByText('Ahora: vie, 10 may · 19:00–02:00 (+1) · Barra')).toBeTruthy()
    expect(screen.getByText('Ya no estás en Cena de empresa')).toBeTruthy()
    expect(screen.getByText('El evento se ha cancelado.')).toBeTruthy()
    expect(screen.getAllByLabelText('Sin leer')).toHaveLength(2)
  })

  it('says the new notes of a shift when only they changed', async () => {
    const notesOnly: Notice = {
      id: 11,
      type: 'SHIFT_CHANGED',
      data: { before: { ...shift, notes: null }, after: { ...shift, notes: 'Abrir la terraza' } },
      createdAt: '2030-05-02T10:00:00Z',
      readAt: null,
    }
    workerApi((call) =>
      call.path === '/notifications' ? json(200, { items: [notesOnly], unreadCount: 1, hasMore: false }) : undefined,
    )
    renderApp('/notifications')

    expect(await screen.findByText('Notas: Abrir la terraza')).toBeTruthy()
    expect(screen.getByText('Ahora: vie, 10 may · 18:00–02:00 (+1) · Barra')).toBeTruthy()
  })

  it('words a global event told to everyone, without a zone', async () => {
    const meeting = { title: 'Reunión de equipo', dateTime: '2030-05-10T09:00', zone: null }
    const announced: Notice = { id: 10, type: 'EVENT_ANNOUNCED', data: { events: [meeting] }, createdAt: '2030-05-02T10:00:00Z', readAt: null }
    workerApi((call) =>
      call.path === '/notifications' ? json(200, { items: [announced], unreadCount: 1, hasMore: false }) : undefined,
    )
    renderApp('/notifications')

    expect(await screen.findByText('Nuevo evento para todos: Reunión de equipo')).toBeTruthy()
    expect(screen.getByText('vie, 10 may 09:00 · Reunión de equipo')).toBeTruthy()
  })

  it('marks a notice read when it is opened, and goes to the schedule', async () => {
    const calls = workerApi()
    renderApp('/notifications')

    fireEvent.click(await screen.findByText('Ha cambiado uno de tus turnos'))

    expect(await screen.findByRole('heading', { name: 'Mi horario' })).toBeTruthy()
    expect(calls.some((c) => c.method === 'POST' && c.path === '/notifications/8/read')).toBe(true)
  })

  it('does not mark again one already read', async () => {
    const calls = workerApi()
    renderApp('/notifications')
    fireEvent.click(await screen.findByText('Ya no estás en Cena de empresa'))
    await screen.findByRole('heading', { name: 'Mi horario' })
    expect(calls.some((c) => c.method === 'POST' && c.path.startsWith('/notifications/7'))).toBe(false)
  })

  it('marks everything read at once', async () => {
    const calls = workerApi()
    renderApp('/notifications')
    fireEvent.click(await screen.findByRole('button', { name: 'Marcar todo como leído' }))
    await vi.waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/notifications/read-all')).toBe(true))
  })

  it('shows the unread count on the app icon, and clears it once everything is read', async () => {
    const setAppBadge = vi.fn(async () => {})
    const clearAppBadge = vi.fn(async () => {})
    Object.assign(navigator, { setAppBadge, clearAppBadge })
    let unread = 2
    workerApi((call) => {
      if (call.path === '/notifications/unread-count') return json(200, { count: unread })
      if (call.method === 'POST' && call.path === '/notifications/read-all') {
        unread = 0
        return noContent()
      }
    })
    try {
      renderApp('/notifications')
      await vi.waitFor(() => expect(setAppBadge).toHaveBeenCalledWith(2))

      fireEvent.click(await screen.findByRole('button', { name: 'Marcar todo como leído' }))
      await vi.waitFor(() => expect(clearAppBadge).toHaveBeenCalled())
    } finally {
      delete (navigator as { setAppBadge?: unknown }).setAppBadge
      delete (navigator as { clearAppBadge?: unknown }).clearAppBadge
    }
  })

  it('loads older notices on demand', async () => {
    const calls = workerApi((call) => {
      if (call.path === '/notifications') return json(200, { items: notices.slice(0, 2), unreadCount: 2, hasMore: true })
      if (call.path === '/notifications?before=8') return json(200, { items: notices.slice(2), unreadCount: 2, hasMore: false })
    })
    renderApp('/notifications')
    fireEvent.click(await screen.findByRole('button', { name: 'Ver avisos anteriores' }))

    expect(await screen.findByText('Ya no estás en Cena de empresa')).toBeTruthy()
    expect(calls.some((c) => c.path === '/notifications?before=8')).toBe(true)
    expect(screen.queryByRole('button', { name: 'Ver avisos anteriores' })).toBeNull()
  })

  it('says so when there are none', async () => {
    workerApi((call) => (call.path === '/notifications' ? json(200, { items: [], unreadCount: 0, hasMore: false }) : undefined))
    renderApp('/notifications')
    expect(await screen.findByText('No tienes avisos')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Marcar todo como leído' })).toBeNull()
  })
})
