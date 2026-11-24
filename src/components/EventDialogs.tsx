import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Pencil, Plus, Trash2, X } from 'lucide-react'
import { ApiError } from '../api/client'
import { api } from '../api/endpoints'
import type { Assignment, EventInput, GlobalEventInput, KEvent, Shift, Zone } from '../api/types'
import { useFmt, useT } from '../lib/i18n'
import { keys, useInvalidate, useShifts, type StaffMember } from '../lib/queries'
import { addDays, eventDate, eventTime, fromMinutes, minutes, shiftCovers, toDateTime, zonedToday } from '../lib/time'
import { Avatar, Button, ConfirmDialog, Dialog, Drawer, ErrorNote, Field, ShiftTimes, errorMessage, useToast } from './ui'
import type { ShiftDraft } from './ShiftDialogs'

/**
 * One event, who is on it, and who could be. "Can work it" mirrors the API rule: an active
 * person with a shift in the event's zone (any zone, for a global event), on its date, running
 * at its start time.
 */
export function EventDrawer({
  event,
  staff,
  shifts,
  assignments,
  assignmentsLoading: isLoading,
  timeZone,
  onClose,
  onEdit,
  onAddShift,
}: {
  event: KEvent
  staff: StaffMember[]
  shifts: Shift[]
  /** Who is on this event, from the page's assignments for the venue */
  assignments: Assignment[]
  assignmentsLoading: boolean
  /** The venue's, which says what today is */
  timeZone: string
  onClose: () => void
  onEdit: () => void
  onAddShift: (draft: ShiftDraft) => void
}) {
  const t = useT()
  const fmt = useFmt()
  const invalidate = useInvalidate()
  const toast = useToast()
  const [confirmDelete, setConfirmDelete] = useState(false)

  const assignedIds = new Set(assignments.map((a) => a.workerId))
  const coveringShift = (workerId: number) => shifts.find((s) => s.workerId === workerId && shiftCovers(s, event))
  const assigned = assignments.map((a) => ({ a, person: staff.find((s) => s.userId === a.workerId) }))
  const available = staff.filter((s) => s.isActive && !assignedIds.has(s.userId) && coveringShift(s.userId))
  const notOnShift = staff.filter((s) => s.isActive && !assignedIds.has(s.userId) && !coveringShift(s.userId))
  const day = zonedToday(timeZone)
  const isPast = eventDate(event.dateTime) < day

  const assign = useMutation({
    mutationFn: (workerIds: number[]) =>
      api.assignments.create(workerIds.map((workerId) => ({ workerId, eventId: event.id }))),
    onSuccess: async (created) => {
      await invalidate.schedule()
      toast(t.eventDrawer.assigned(created.length))
    },
  })

  const unassign = useMutation({
    mutationFn: (id: number) => api.assignments.remove(id),
    onSuccess: () => invalidate.schedule(),
  })

  // Assignments are saved all or nothing; the error's batch index says whose one failed
  const failedId =
    assign.error instanceof ApiError && assign.error.batchIndex !== null
      ? (assign.variables?.[assign.error.batchIndex] ?? null)
      : null
  const failedName =
    failedId === null ? null : (staff.find((s) => s.userId === failedId)?.name ?? t.common.unknownPerson(failedId))
  const assignError = failedName ? t.eventDrawer.failedFor(failedName, errorMessage(assign.error, t)) : assign.error
  const rest =
    failedId === null ? [] : available.filter((s) => s.userId !== failedId && assign.variables?.includes(s.userId))

  if (confirmDelete) {
    return (
      <ConfirmDialog
        title={t.eventDrawer.deleteTitle(event.title)}
        confirmLabel={t.eventDrawer.deleteConfirm}
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await api.events.remove(event.id)
          await invalidate.schedule()
          toast(t.eventDrawer.deleted)
          onClose()
        }}
      >
        {t.eventDrawer.deleteBody(assignments.length)}
      </ConfirmDialog>
    )
  }

  const time = eventTime(event.dateTime)
  // Four hours from the event; past midnight the shift simply ends the next day
  const suggestedEnd = fromMinutes((minutes(time) + 4 * 60) % (24 * 60))

  return (
    <Drawer
      title={event.title}
      sub={`${fmt.relative(eventDate(event.dateTime), day)} · ${time} · ${event.zoneName ?? t.common.allZones}`}
      onClose={onClose}
      busy={assign.isPending || unassign.isPending}
      footer={
        <>
          {/* The confirmation says who will be told, so it waits for the assignments */}
          <Button variant="danger" icon={Trash2} className="spacer" onClick={() => setConfirmDelete(true)} disabled={isLoading}>
            {t.eventDrawer.delete}
          </Button>
          <Button icon={Pencil} onClick={onEdit}>
            {t.eventDrawer.edit}
          </Button>
        </>
      }
    >
      <dl className="kv">
        <dt>{t.eventDrawer.guests}</dt>
        <dd className="num">{event.peopleNumber}</dd>
        {event.description && (
          <>
            <dt>{t.eventDrawer.notes}</dt>
            <dd>{event.description}</dd>
          </>
        )}
      </dl>

      <section>
        <div className="group-label">
          {t.eventDrawer.onEvent} <span className="mono">{isLoading ? '…' : assignments.length}</span>
        </div>
        {isLoading ? null : assigned.length === 0 ? (
          <p className="unstaffed" style={{ margin: 0 }}>
            {t.eventDrawer.nobodyYet}
          </p>
        ) : (
          assigned.map(({ a, person }) => {
            const s = coveringShift(a.workerId)
            return (
              <div key={a.id} className="pick-row">
                <Avatar size="sm" initials={person?.initials ?? '?'} />
                <span className="grow">
                  {person?.name ?? t.common.unknownPerson(a.workerId)}
                  {s && <ShiftSub shift={s} />}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={X}
                  loading={unassign.isPending && unassign.variables === a.id}
                  onClick={() => unassign.mutate(a.id)}
                >
                  {t.eventDrawer.takeOff}
                </Button>
              </div>
            )
          })
        )}
      </section>

      <section>
        <div className="group-label">
          <span>{t.eventDrawer.onShiftAt(time)}</span>
          {available.length > 1 && !isLoading && (
            <Button size="sm" variant="ghost" onClick={() => assign.mutate(available.map((s) => s.userId))} disabled={assign.isPending}>
              {t.eventDrawer.assignAll(available.length)}
            </Button>
          )}
        </div>
        {/* Until the assignments are in, people already on the event would be listed here too */}
        {isLoading ? (
          <p className="muted" style={{ margin: 0 }} aria-busy="true">
            {t.schedule.loadingAssignments}
          </p>
        ) : available.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            {event.zoneName ? t.eventDrawer.nobodyElse(event.zoneName, time) : t.eventDrawer.nobodyElseAnyZone(time)}
          </p>
        ) : (
          available.map((s) => {
            const shift = coveringShift(s.userId)!
            return (
              <div key={s.userId} className="pick-row">
                <Avatar size="sm" initials={s.initials} />
                <span className="grow">
                  {s.name}
                  <ShiftSub shift={shift} />
                </span>
                <Button
                  size="sm"
                  icon={Plus}
                  loading={assign.isPending && assign.variables?.length === 1 && assign.variables[0] === s.userId}
                  onClick={() => assign.mutate([s.userId])}
                >
                  {t.eventDrawer.assign}
                </Button>
              </div>
            )
          })
        )}
        <ErrorNote error={assignError ?? unassign.error} />
        {rest.length > 0 && !assign.isPending && (
          <div>
            <Button size="sm" onClick={() => assign.mutate(rest.map((s) => s.userId))}>
              {t.eventDrawer.assignRest} ({rest.length})
            </Button>
          </div>
        )}
      </section>

      {notOnShift.length > 0 && !isPast && !isLoading && (
        <section>
          <div className="group-label">
            <span>{t.eventDrawer.notOnShift}</span>
            <span className="mono">{notOnShift.length}</span>
          </div>
          {notOnShift.map((s) => (
            <div key={s.userId} className="pick-row">
              <Avatar size="sm" initials={s.initials} />
              <span className="grow secondary">{s.name}</span>
              {/* At 23:59 no same-day shift can run past the event, so an empty one is not suggested */}
              {suggestedEnd !== time && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    onAddShift({
                      workerIds: [s.userId],
                      // A global event leaves the zone to pick: a shift in any of them covers it
                      zoneId: event.zoneId ?? undefined,
                      dates: [eventDate(event.dateTime)],
                      startTime: time,
                      endTime: suggestedEnd,
                      eventIds: [event.id],
                    })
                  }
                >
                  {t.eventDrawer.addShift}
                </Button>
              )}
            </div>
          ))}
        </section>
      )}
    </Drawer>
  )
}

/**
 * What a worker sees of an event they are on: its details, their shift and how many people are
 * on it, with nothing to change. The API only lets the owner edit events or assignments, and a
 * worker gets ids for the rest of the people on it, not names, so they are counted, not listed.
 */
export function EventDetailsDrawer({
  event,
  shift,
  timeZone,
  onClose,
}: {
  event: KEvent
  /** The worker's own shift covering the event */
  shift: Shift
  /** The venue's, which says what today is */
  timeZone: string
  onClose: () => void
}) {
  const t = useT()
  const fmt = useFmt()
  const onIt = useQuery({
    queryKey: keys.eventAssignments(event.id),
    queryFn: () => api.assignments.byEvent(event.id),
  })
  const others = (onIt.data?.length ?? 1) - 1

  return (
    <Drawer
      title={event.title}
      sub={`${fmt.relative(eventDate(event.dateTime), zonedToday(timeZone))} · ${eventTime(event.dateTime)} · ${event.zoneName ?? t.common.allZones}`}
      onClose={onClose}
    >
      <dl className="kv">
        <dt>{t.eventDrawer.guests}</dt>
        <dd className="num">{event.peopleNumber}</dd>
        {event.description && (
          <>
            <dt>{t.eventDrawer.notes}</dt>
            <dd style={{ whiteSpace: 'pre-line' }}>{event.description}</dd>
          </>
        )}
        <dt>{t.eventDetails.yourShift}</dt>
        <dd className="mono">
          <ShiftTimes startTime={shift.startTime} endTime={shift.endTime} />
        </dd>
        <dt>{t.eventDetails.onEvent}</dt>
        <dd aria-busy={onIt.isLoading || undefined}>
          {onIt.isLoading ? '…' : onIt.error ? '—' : others > 0 ? t.eventDetails.youAnd(others) : t.eventDetails.onlyYou}
        </dd>
      </dl>
      <p className="muted" style={{ margin: 0, fontSize: 13 }}>
        {t.eventDetails.readOnly}
      </p>
    </Drawer>
  )
}

/** "Turno 18:00–02:00+1" under a person's name */
function ShiftSub({ shift }: { shift: Shift }) {
  const t = useT()
  return (
    <span className="sub">
      {t.eventDrawer.shift} <ShiftTimes startTime={shift.startTime} endTime={shift.endTime} />
    </span>
  )
}

interface EventRow {
  title: string
  date: string
  time: string
  zoneId: number | ''
  peopleNumber: string
  description: string
}

function emptyRow(date: string, zoneId: number | ''): EventRow {
  return { title: '', date, time: '19:00', zoneId, peopleNumber: '', description: '' }
}

/** The events were saved but assigning the staff to them failed; they are not saved again */
class AssignAfterSaveError extends Error {
  constructor(
    readonly saved: number,
    readonly reason: unknown,
  ) {
    super('Events saved, assignments failed')
  }
}

/**
 * Creates several events in one request, or edits one when an event is passed in. New events can
 * be given staff right away: each person picked is put on the events their shifts cover, all in one
 * request after the events are saved, so they get a single notification listing every one.
 * The events are either each in one zone or all global, in every zone of the venue: the API saves
 * each kind in its own request, and one request keeps the batch all or nothing.
 */
export function EventFormDialog({
  venueId,
  zones,
  event,
  defaultDate,
  timeZone,
  ownerId,
  staff = [],
  onClose,
}: {
  /** Where global events are created */
  venueId: number
  zones: Zone[]
  event?: KEvent
  defaultDate: string
  /** The venue's: a new event starts on its today at the earliest */
  timeZone: string
  /** Whose shifts say who can work the new events */
  ownerId: number
  staff?: StaffMember[]
  onClose: () => void
}) {
  const t = useT()
  const invalidate = useInvalidate()
  const toast = useToast()
  const [rows, setRows] = useState<EventRow[]>(() =>
    event
      ? [
          {
            title: event.title,
            date: eventDate(event.dateTime),
            time: eventTime(event.dateTime),
            zoneId: event.zoneId ?? zones[0]?.id ?? '',
            peopleNumber: String(event.peopleNumber),
            description: event.description ?? '',
          },
        ]
      : [emptyRow(defaultDate < zonedToday(timeZone) ? zonedToday(timeZone) : defaultDate, zones[0]?.id ?? '')],
  )

  const [global, setGlobal] = useState(event?.global ?? false)
  const [workerIds, setWorkerIds] = useState<number[]>([])
  const active = staff.filter((s) => s.isActive)

  // A night shift of the day before can cover an event in the small hours, hence the extra day
  const dates = rows.map((r) => r.date).filter(Boolean).sort()
  const shiftRange = { from: addDays(dates[0] ?? defaultDate, -1), to: dates[dates.length - 1] ?? defaultDate }
  const shifts = useShifts(ownerId, zones.map((z) => z.id), shiftRange, !event && active.length > 0)

  // Which rows a person's shifts cover, by row index; the API refuses an assignment without one
  const coveredRows = (workerId: number) =>
    rows.flatMap((r, i) =>
      r.date && r.time && (global || r.zoneId) &&
      shifts.data?.some(
        (s) =>
          s.workerId === workerId &&
          shiftCovers(s, { zoneId: global ? null : Number(r.zoneId), dateTime: toDateTime(r.date, r.time) }),
      )
        ? [i]
        : [],
    )

  const toGlobalInput = (r: EventRow): GlobalEventInput => ({
    title: r.title.trim(),
    dateTime: toDateTime(r.date, r.time),
    peopleNumber: Number(r.peopleNumber),
    description: r.description.trim() || null,
  })
  const toInput = (r: EventRow): EventInput => ({ ...toGlobalInput(r), zoneId: Number(r.zoneId) })

  const save = (): Promise<KEvent[]> =>
    global ? api.events.createGlobal(venueId, rows.map(toGlobalInput)) : api.events.create(rows.map(toInput))
  const update = (id: number): Promise<KEvent> =>
    global ? api.events.updateGlobal(id, toGlobalInput(rows[0])) : api.events.update(id, toInput(rows[0]))

  const mutation = useMutation({
    mutationFn: async () => {
      if (event) return { saved: [await update(event.id)], people: 0 }
      const saved = await save()
      // The API returns the events in the order they were sent, so row i is saved[i]
      const pairs = workerIds.flatMap((workerId) => coveredRows(workerId).map((i) => ({ workerId, eventId: saved[i].id })))
      if (pairs.length === 0) return { saved, people: 0 }
      try {
        await api.assignments.create(pairs)
      } catch (e) {
        throw new AssignAfterSaveError(saved.length, e)
      }
      return { saved, people: new Set(pairs.map((p) => p.workerId)).size }
    },
    onSuccess: async ({ saved, people }) => {
      await invalidate.schedule()
      toast(
        event
          ? t.eventForm.updated
          : people
            ? t.eventForm.addedAndAssigned(saved.length, people)
            : t.eventForm.added(saved.length),
      )
      onClose()
    },
    // The events exist now: show them on the page, and don't offer to save them a second time
    onError: async (e) => {
      if (e instanceof AssignAfterSaveError) await invalidate.schedule()
    },
  })
  const savedOnly = mutation.error instanceof AssignAfterSaveError ? mutation.error : null

  const err = mutation.error instanceof ApiError ? mutation.error : null
  const failedIndex = err?.batchIndex ?? null
  const fieldError = (i: number, field: string) =>
    err?.fieldErrors[`[${i}].${field}`] ?? (rows.length === 1 ? err?.fieldErrors[field] : undefined)

  const set = (i: number, patch: Partial<EventRow>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const valid =
    rows.every((r) => r.title.trim() && r.date && r.time && (global || r.zoneId) && Number(r.peopleNumber) > 0) &&
    // Who covers what is worked out from the shifts of the rows' dates, so wait for them
    !(workerIds.length > 0 && (shifts.isFetching || shifts.isPlaceholderData))
  const single = rows.length === 1

  return (
    <Dialog
      title={event ? t.eventForm.editTitle : t.eventForm.newTitle}
      sub={event ? t.eventForm.editSub : t.eventForm.newSub}
      onClose={onClose}
      busy={mutation.isPending}
      wide
      footer={
        savedOnly ? (
          <Button variant="primary" onClick={onClose}>
            {t.common.close}
          </Button>
        ) : (
          <>
            {!event && (
              <Button
                variant="ghost"
                icon={Plus}
                className="spacer"
                onClick={() => {
                  const last = rows[rows.length - 1]
                  setRows((rs) => [...rs, { ...emptyRow(last.date, last.zoneId), time: last.time }])
                }}
              >
                {t.eventForm.another}
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button variant="primary" disabled={!valid} loading={mutation.isPending} onClick={() => mutation.mutate()}>
              {event ? t.common.save : t.eventForm.submit(rows.length)}
            </Button>
          </>
        )
      }
    >
      {savedOnly ? (
        <div className="form">
          <p style={{ margin: 0 }}>{t.eventForm.savedNotAssigned(savedOnly.saved)}</p>
          <ErrorNote error={savedOnly.reason} />
        </div>
      ) : (
        <div className="form">
          <div className="field">
            <span className="label">{t.eventForm.where}</span>
            <div className="segmented" role="group" aria-label={t.eventForm.where}>
              <button type="button" aria-pressed={!global} onClick={() => setGlobal(false)}>
                {t.eventForm.inOneZone}
              </button>
              <button type="button" aria-pressed={global} onClick={() => setGlobal(true)}>
                {t.common.allZones}
              </button>
            </div>
            {global && <span className="hint">{t.eventForm.allZonesHint}</span>}
          </div>
          {single ? (
            <SingleEventFields
              row={rows[0]}
              zones={zones}
              global={global}
              onChange={(p) => set(0, p)}
              error={(f) => fieldError(0, f)}
            />
          ) : (
            <div className={global ? 'batch-rows no-zone' : 'batch-rows'}>
              <div className="batch-head">
                <span>{t.eventForm.title}</span>
                <span>{t.eventForm.date}</span>
                <span>{t.eventForm.time}</span>
                {!global && <span>{t.eventForm.zone}</span>}
                <span>{t.eventForm.guests}</span>
                <span />
              </div>
              {rows.map((r, i) => (
                <div key={i} className={i === failedIndex ? 'batch-row failed' : 'batch-row'}>
                  <input
                    className="input"
                    placeholder={t.eventForm.title}
                    aria-label={t.eventForm.title}
                    value={r.title}
                    onChange={(e) => set(i, { title: e.target.value })}
                    aria-invalid={!!fieldError(i, 'title')}
                  />
                  <input
                    className="input mono"
                    type="date"
                    aria-label={t.eventForm.date}
                    value={r.date}
                    onChange={(e) => set(i, { date: e.target.value })}
                  />
                  <input
                    className="input mono"
                    type="time"
                    aria-label={t.eventForm.time}
                    value={r.time}
                    onChange={(e) => set(i, { time: e.target.value })}
                  />
                  {!global && (
                    <select
                      className="select"
                      aria-label={t.eventForm.zone}
                      value={r.zoneId}
                      onChange={(e) => set(i, { zoneId: Number(e.target.value) })}
                    >
                      {zones.map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    className="input mono"
                    type="number"
                    min={1}
                    aria-label={t.eventForm.guests}
                    placeholder="0"
                    value={r.peopleNumber}
                    onChange={(e) => set(i, { peopleNumber: e.target.value })}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    iconOnly
                    icon={X}
                    aria-label={t.eventForm.removeRow}
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                    style={{ marginTop: 3 }}
                  />
                </div>
              ))}
            </div>
          )}
          {!event && (
            <div className="field">
              <span className="label">{t.eventForm.assignTo}</span>
              {active.length === 0 ? (
                <span className="hint">{t.eventForm.nobodyActive}</span>
              ) : shifts.isLoading || shifts.isPlaceholderData ? (
                <span className="hint" aria-busy="true">
                  {t.eventForm.checkingShifts}
                </span>
              ) : (
                <>
                  <div className="chips">
                    {active.map((s) => {
                      const covered = coveredRows(s.userId).length
                      const picked = workerIds.includes(s.userId)
                      return (
                        <button
                          key={s.userId}
                          className="chip"
                          aria-pressed={picked && covered > 0}
                          disabled={covered === 0}
                          title={covered === 0 ? t.eventForm.noShift : undefined}
                          onClick={() =>
                            setWorkerIds((w) => (picked ? w.filter((id) => id !== s.userId) : [...w, s.userId]))
                          }
                        >
                          <Avatar size="sm" initials={s.initials} />
                          {s.name}
                          <span className="mono muted" style={{ fontSize: 12 }}>
                            {covered === 0 ? t.eventForm.noShift : t.eventForm.covers(covered, rows.length)}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <span className="hint">{t.eventForm.assignHint}</span>
                </>
              )}
            </div>
          )}
          <ErrorNote error={mutation.error} />
        </div>
      )}
    </Dialog>
  )
}

function SingleEventFields({
  row,
  zones,
  global,
  onChange,
  error,
}: {
  row: EventRow
  zones: Zone[]
  /** A global event has no zone to pick */
  global: boolean
  onChange: (patch: Partial<EventRow>) => void
  error: (field: string) => string | undefined
}) {
  const t = useT()
  return (
    <>
      <Field label={t.eventForm.title} error={error('title')}>
        {(id) => (
          <input
            id={id}
            className="input"
            placeholder={t.eventForm.titlePlaceholder}
            value={row.title}
            maxLength={100}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        )}
      </Field>
      <div className="row-2">
        <Field label={t.eventForm.date} error={error('dateTime')}>
          {(id) => <input id={id} type="date" className="input mono" value={row.date} onChange={(e) => onChange({ date: e.target.value })} />}
        </Field>
        <Field label={t.eventForm.starts} hint={t.eventForm.startsHint}>
          {(id) => <input id={id} type="time" className="input mono" value={row.time} onChange={(e) => onChange({ time: e.target.value })} />}
        </Field>
      </div>
      <div className="row-2">
        {!global && (
          <Field label={t.eventForm.zone}>
            {(id) => (
              <select id={id} className="select" value={row.zoneId} onChange={(e) => onChange({ zoneId: Number(e.target.value) })}>
                {zones.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field label={t.eventForm.guests} error={error('peopleNumber')}>
          {(id) => (
            <input
              id={id}
              type="number"
              min={1}
              className="input mono"
              placeholder="120"
              value={row.peopleNumber}
              onChange={(e) => onChange({ peopleNumber: e.target.value })}
            />
          )}
        </Field>
      </div>
      <Field label={t.eventForm.notes} hint={t.eventForm.notesHint} error={error('description')}>
        {(id) => (
          <textarea
            id={id}
            className="textarea"
            maxLength={500}
            placeholder={t.eventForm.notesPlaceholder}
            value={row.description}
            onChange={(e) => onChange({ description: e.target.value })}
          />
        )}
      </Field>
    </>
  )
}
