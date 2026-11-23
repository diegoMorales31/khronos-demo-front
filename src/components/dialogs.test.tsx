import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { KEvent, Shift, Zone } from '../api/types'
import { LocaleProvider } from '../lib/i18n'
import type { StaffMember } from '../lib/queries'
import { addDays, deviceTimeZone, today } from '../lib/time'
import { EventDrawer, EventFormDialog } from './EventDialogs'
import { ResetPasswordDialog } from './ResetPasswordDialog'
import { ShiftBatchDialog } from './ShiftDialogs'
import { ToastProvider } from './ui'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <LocaleProvider initialLocale="es">
        <ToastProvider>{node}</ToastProvider>
      </LocaleProvider>
    </QueryClientProvider>,
  )
}

function person(userId: number, firstName: string, lastName: string): StaffMember {
  return {
    userId,
    establishmentId: 1,
    isActive: true,
    user: { id: userId, username: firstName.toLowerCase(), firstName, lastName, phoneNumber: null, email: 'x@y.es', role: 'WORKER' },
    name: `${firstName} ${lastName}`,
    initials: `${firstName[0]}${lastName[0]}`,
  }
}

const zones: Zone[] = [{ id: 7, name: 'Sala', establishmentId: 1 }]
// The dates here are the device's, so the venue is in the device's zone
const timeZone = deviceTimeZone()
const lucia = person(1, 'Lucía', 'Romero')
const marco = person(2, 'Marco', 'Bianchi')
const tomas = person(3, 'Tomás', 'Vidal')

describe('ShiftBatchDialog', () => {
  it('never sends days that have already passed', async () => {
    const posted: unknown[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        posted.push(JSON.parse(String(init?.body)))
        return new Response('[]', { status: 201 })
      }),
    )
    const yesterday = addDays(today(), -1)
    const tomorrow = addDays(today(), 1)
    wrap(
      <ShiftBatchDialog
        staff={[lucia]}
        zones={zones}
        anchorDate={yesterday}
        draft={{ workerIds: [1], zoneId: 7, dates: [yesterday, tomorrow], startTime: '18:00', endTime: '23:00' }}
        timeZone={timeZone}
        onClose={() => {}}
      />,
    )
    expect(screen.getByText('Los días que ya han pasado no se incluyen.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Añadir turno' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]).toEqual([{ workerId: 1, zoneId: 7, date: tomorrow, startTime: '18:00', endTime: '23:00', notes: null }])
  })
})

describe('ShiftBatchDialog with events', () => {
  const day = addDays(today(), 1)
  const kevent = (id: number, title: string, time: string): KEvent => ({
    id,
    title,
    dateTime: `${day}T${time}:00`,
    zoneId: 7,
    zoneName: 'Sala',
    global: false,
    peopleNumber: 40,
    establishmentId: 1,
    description: null,
  })
  // The shift below runs 18:00–23:00: it covers the dinner and the drinks, not the brunch
  const events = [kevent(9, 'Cena', '19:00'), kevent(10, 'Copas', '22:00'), kevent(11, 'Brunch', '11:00')]

  function stubApi(existing: { workerId: number; eventId: number }[] = []) {
    const posts: { url: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const json = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
        if (init?.method === 'POST') {
          const body = JSON.parse(String(init.body))
          posts.push({ url, body })
          return url.endsWith('/with-events') ? json({ shifts: body.shifts, assignments: body.assignments }, 201) : json(body, 201)
        }
        if (url.includes('/events/establishment/')) return json(events)
        if (url.includes('/worker-events/establishment/'))
          return json(existing.map((a, i) => ({ id: 50 + i, ...a })))
        return json([])
      }),
    )
    return posts
  }

  function renderDialog(eventIds?: number[]) {
    wrap(
      <ShiftBatchDialog
        staff={[lucia, marco]}
        zones={zones}
        anchorDate={day}
        draft={{ workerIds: [1, 2], zoneId: 7, dates: [day], startTime: '18:00', endTime: '23:00', eventIds }}
        timeZone={timeZone}
        onClose={() => {}}
      />,
    )
  }

  it('offers only the events the shift covers', async () => {
    stubApi()
    renderDialog()
    await waitFor(() => expect(screen.getByRole('button', { name: /Cena/ })).toBeTruthy())
    expect(screen.getByRole('button', { name: /Copas/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Brunch/ })).toBeNull()
  })

  it('sends the shifts and the picked events in one request', async () => {
    const posts = stubApi()
    renderDialog()
    await waitFor(() => expect(screen.getByRole('button', { name: /Cena/ })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: /Cena/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Añadir 2 turnos' }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].url).toMatch(/\/worker-shifts\/with-events$/)
    expect(posts[0].body).toEqual({
      shifts: [
        { workerId: 1, zoneId: 7, date: day, startTime: '18:00', endTime: '23:00', notes: null },
        { workerId: 2, zoneId: 7, date: day, startTime: '18:00', endTime: '23:00', notes: null },
      ],
      assignments: [
        { workerId: 1, eventId: 9 },
        { workerId: 2, eventId: 9 },
      ],
    })
  })

  it('leaves out who is already on the event, and comes from the event panel with it picked', async () => {
    const posts = stubApi([{ workerId: 2, eventId: 10 }])
    renderDialog([10])
    await waitFor(() => expect(screen.getByRole('button', { name: /Copas/ }).getAttribute('aria-pressed')).toBe('true'))
    fireEvent.click(screen.getByRole('button', { name: 'Añadir 2 turnos' }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect((posts[0].body as { assignments: unknown }).assignments).toEqual([{ workerId: 1, eventId: 10 }])
  })

  it('sends plain shifts when no event is picked', async () => {
    const posts = stubApi()
    renderDialog()
    await waitFor(() => expect(screen.getByRole('button', { name: /Cena/ })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Añadir 2 turnos' }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0].url).toMatch(/\/worker-shifts$/)
  })
})

describe('EventDrawer', () => {
  const day = addDays(today(), 1)
  const shift = (id: number, workerId: number): Shift => ({
    id,
    workerId,
    zoneId: 7,
    date: day,
    startTime: '18:00:00',
    endTime: '23:59:00',
    endsNextDay: false,
    durationMinutes: 359,
    notes: null,
  })
  const event: KEvent = {
    id: 9,
    title: 'Cena de boda',
    dateTime: `${day}T23:30:00`,
    zoneId: 7,
    zoneName: 'Sala',
    global: false,
    peopleNumber: 80,
    establishmentId: 1,
    description: null,
  }

  function renderDrawer(onAddShift = vi.fn()) {
    wrap(
      <EventDrawer
        event={event}
        staff={[lucia, marco, tomas]}
        shifts={[shift(1, 1), shift(2, 2)]}
        assignments={[]}
        assignmentsLoading={false}
        timeZone={timeZone}
        onClose={() => {}}
        onEdit={() => {}}
        onAddShift={onAddShift}
      />,
    )
    return onAddShift
  }

  it('holds the lists and their actions until the assignments are in', () => {
    wrap(
      <EventDrawer
        event={event}
        staff={[lucia, marco, tomas]}
        shifts={[shift(1, 1), shift(2, 2)]}
        assignments={[]}
        assignmentsLoading
        timeZone={timeZone}
        onClose={() => {}}
        onEdit={() => {}}
        onAddShift={() => {}}
      />,
    )
    expect(screen.getByText('Cargando asignaciones…')).toBeTruthy()
    expect(screen.queryByText('Lucía Romero')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Asignar' })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Asignar a los/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Darle un turno' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Eliminar' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('never suggests a shift that ends when it starts', () => {
    const onAddShift = vi.fn()
    wrap(
      <EventDrawer
        event={{ ...event, dateTime: `${day}T23:59:00` }}
        staff={[lucia, marco, tomas]}
        shifts={[shift(1, 1), shift(2, 2)]}
        assignments={[]}
        assignmentsLoading={false}
        timeZone={timeZone}
        onClose={() => {}}
        onEdit={() => {}}
        onAddShift={onAddShift}
      />,
    )
    // Still listed, so the owner sees who is not on shift
    expect(screen.getByText('Tomás Vidal')).toBeTruthy()
    for (const button of screen.queryAllByRole('button', { name: 'Darle un turno' })) fireEvent.click(button)
    for (const [draft] of onAddShift.mock.calls) expect(draft.endTime).not.toBe(draft.startTime)
  })

  it('names the person a failed "assign all" stopped at, and offers to assign the rest', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(JSON.stringify({ status: 409, message: 'Assignment [1]: Worker is already assigned to this event' }), {
          status: 409,
        }),
      ),
    )
    renderDrawer()
    fireEvent.click(screen.getByRole('button', { name: 'Asignar a los 2' }))
    expect(await screen.findByText('Marco Bianchi: Esta persona ya está en este evento.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Asignar al resto (1)' })).toBeTruthy()
  })

  it('suggests four hours after a late event, ending the next day', () => {
    const onAddShift = renderDrawer()
    fireEvent.click(screen.getByRole('button', { name: 'Darle un turno' }))
    expect(onAddShift).toHaveBeenCalledWith(expect.objectContaining({ workerIds: [3], startTime: '23:30', endTime: '03:30' }))
  })

  it("counts last night's shift as cover for an event in the small hours", () => {
    const night: Shift = { ...shift(3, 3), date: addDays(day, -1), startTime: '20:00:00', endTime: '02:00:00', endsNextDay: true, durationMinutes: 360 }
    wrap(
      <EventDrawer
        event={{ ...event, dateTime: `${day}T01:00:00` }}
        staff={[lucia, marco, tomas]}
        shifts={[night]}
        assignments={[]}
        assignmentsLoading={false}
        timeZone={timeZone}
        onClose={() => {}}
        onEdit={() => {}}
        onAddShift={() => {}}
      />,
    )
    expect(screen.getByRole('button', { name: 'Asignar' })).toBeTruthy()
    expect(screen.getByText('Tomás Vidal')).toBeTruthy()
    expect(screen.getByText(/Turno 20:00–02:00/)).toBeTruthy()
  })
})

describe('EventFormDialog', () => {
  const day = addDays(today(), 1)
  const shift = (id: number, workerId: number, startTime: string, endTime: string): Shift => ({
    id,
    workerId,
    zoneId: 7,
    date: day,
    startTime,
    endTime,
    endsNextDay: false,
    durationMinutes: 0,
    notes: null,
  })
  // Lucía is on for the whole evening, Marco only from 21:00, Tomás not at all
  const shifts = [shift(1, 1, '18:00:00', '23:00:00'), shift(2, 2, '21:00:00', '23:59:00')]

  function stubApi(assignStatus = 201) {
    const assignments: unknown[] = []
    const eventPosts: unknown[] = []
    const globalPosts: { url: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const json = (body: unknown, status = 200) =>
          new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
        if (url.includes('/worker-shifts/owner/')) return json(shifts)
        if (url.includes('/events/establishment/') && init?.method === 'POST') {
          const sent = JSON.parse(String(init.body)) as object[]
          globalPosts.push({ url, body: sent })
          return json(sent.map((e, i) => ({ ...e, id: 201 + i, zoneId: null, zoneName: null, global: true, establishmentId: 1 })), 201)
        }
        if (url.endsWith('/events') && init?.method === 'POST') {
          const sent = JSON.parse(String(init.body)) as object[]
          eventPosts.push(sent)
          return json(sent.map((e, i) => ({ ...e, id: 101 + i, zoneName: 'Sala', establishmentId: 1 })), 201)
        }
        if (url.endsWith('/worker-events') && init?.method === 'POST') {
          assignments.push(JSON.parse(String(init.body)))
          return assignStatus === 201 ? json([], 201) : json({ status: assignStatus, message: 'No' }, assignStatus)
        }
        return json([])
      }),
    )
    return { assignments, eventPosts, globalPosts }
  }

  async function fillTwoEvents() {
    wrap(
      <EventFormDialog
        venueId={1}
        zones={zones}
        defaultDate={day}
        timeZone={timeZone}
        ownerId={5}
        staff={[lucia, marco, tomas]}
        onClose={() => {}}
      />,
    )
    fireEvent.change(screen.getByLabelText('Título'), { target: { value: 'Cena' } })
    fireEvent.change(screen.getByLabelText('Comensales'), { target: { value: '50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Otro evento' }))
    fireEvent.change(screen.getAllByLabelText('Título')[1], { target: { value: 'Copas' } })
    fireEvent.change(screen.getAllByLabelText('Hora')[1], { target: { value: '22:00' } })
    fireEvent.change(screen.getAllByLabelText('Comensales')[1], { target: { value: '30' } })
    await waitFor(() => expect(screen.getByRole('button', { name: /Lucía Romero/ }).textContent).toContain('Los 2'))
  }

  it('puts each person picked on the events their shift covers, in one request', async () => {
    const { assignments } = stubApi()
    await fillTwoEvents()

    expect(screen.getByRole('button', { name: /Marco Bianchi/ }).textContent).toContain('1 de 2')
    expect((screen.getByRole('button', { name: /Tomás Vidal/ }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: /Lucía Romero/ }))
    fireEvent.click(screen.getByRole('button', { name: /Marco Bianchi/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Añadir 2 eventos' }))

    await waitFor(() => expect(assignments).toHaveLength(1))
    expect(assignments[0]).toEqual([
      { workerId: 1, eventId: 101 },
      { workerId: 1, eventId: 102 },
      { workerId: 2, eventId: 102 },
    ])
  })

  it('sends no assignments when nobody is picked', async () => {
    const { assignments, eventPosts } = stubApi()
    await fillTwoEvents()

    fireEvent.click(screen.getByRole('button', { name: 'Añadir 2 eventos' }))

    await waitFor(() => expect(eventPosts).toHaveLength(1))
    expect(assignments).toHaveLength(0)
  })

  it('says the events were saved when assigning them fails, and never saves them again', async () => {
    const { eventPosts } = stubApi(409)
    await fillTwoEvents()

    fireEvent.click(screen.getByRole('button', { name: /Lucía Romero/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Añadir 2 eventos' }))

    await waitFor(() => expect(screen.getByText(/Los 2 eventos se han guardado/)).toBeTruthy())
    expect(screen.queryByRole('button', { name: 'Añadir 2 eventos' })).toBeNull()
    expect(screen.getByText('Cerrar', { selector: '.dialog-foot button' })).toBeTruthy()
    expect(eventPosts).toHaveLength(1)
  })

  it('creates global events for the venue, without a zone, and a shift in any zone covers them', async () => {
    const { assignments, eventPosts, globalPosts } = stubApi()
    await fillTwoEvents()

    fireEvent.click(screen.getByRole('button', { name: 'Todas las zonas' }))
    expect(screen.queryByLabelText('Zona')).toBeNull()
    expect(screen.getByRole('button', { name: /Lucía Romero/ }).textContent).toContain('Los 2')

    fireEvent.click(screen.getByRole('button', { name: /Lucía Romero/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Añadir 2 eventos' }))

    await waitFor(() => expect(assignments).toHaveLength(1))
    expect(eventPosts).toHaveLength(0)
    expect(globalPosts).toHaveLength(1)
    expect(globalPosts[0].url).toContain('/events/establishment/1')
    expect((globalPosts[0].body as object[]).every((e) => !('zoneId' in e))).toBe(true)
    expect(assignments[0]).toEqual([
      { workerId: 1, eventId: 201 },
      { workerId: 1, eventId: 202 },
    ])
  })
})

describe('ResetPasswordDialog', () => {
  it('checks length and repeat before sending the new password', async () => {
    const calls: { url: string; init?: RequestInit }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        calls.push({ url: String(input), init })
        return new Response(null, { status: 204 })
      }),
    )
    const onClose = vi.fn()
    wrap(<ResetPasswordDialog userId={5} name="Lucía Romero" onClose={onClose} />)
    const submit = screen.getByRole('button', { name: 'Restablecer contraseña' }) as HTMLButtonElement
    const next = screen.getByLabelText('Nueva contraseña')
    const repeat = screen.getByLabelText('Repite la nueva contraseña')

    fireEvent.change(next, { target: { value: 'corta' } })
    fireEvent.change(repeat, { target: { value: 'corta' } })
    expect(screen.getByText('Tiene que tener al menos 8 caracteres')).toBeTruthy()
    expect(submit.disabled).toBe(true)

    const tooLong = /^Es demasiado larga/
    fireEvent.change(next, { target: { value: 'x'.repeat(73) } })
    expect(screen.getByText(tooLong)).toBeTruthy()

    // 40 characters, but 80 bytes: the API would refuse it
    fireEvent.change(next, { target: { value: 'ñ'.repeat(40) } })
    fireEvent.change(repeat, { target: { value: 'ñ'.repeat(40) } })
    expect(screen.getByText(tooLong)).toBeTruthy()
    expect(submit.disabled).toBe(true)

    fireEvent.change(next, { target: { value: 'nueva-clave-segura' } })
    fireEvent.change(repeat, { target: { value: 'otra-clave' } })
    expect(screen.getByText('No coincide')).toBeTruthy()
    expect(submit.disabled).toBe(true)

    fireEvent.change(repeat, { target: { value: 'nueva-clave-segura' } })
    expect(submit.disabled).toBe(false)
    fireEvent.click(submit)

    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(calls[0].url).toBe('/api/users/5/password/reset')
    expect(calls[0].init?.method).toBe('PUT')
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ newPassword: 'nueva-clave-segura' })
  })
})
