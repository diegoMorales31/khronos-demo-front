// The words for an in-app notice. The API keeps only the facts (what changed, the shifts and events),
// so the list reads in the language the person chose.
import type { Notice, NoticeEvent, NoticeShift } from '../api/types'
import type { Messages } from './i18n'
import type { Fmt } from './time'

export interface NoticeText {
  title: string
  /** One line per shift or event, then the reason when there is one */
  lines: string[]
}

/** "lun, 10 may · 18:00–02:00 (+1) · Barra" */
export function shiftLine(shift: NoticeShift, fmt: Fmt): string {
  return `${fmt.day(shift.date)} · ${shift.startTime}–${shift.endTime}${shift.endsNextDay ? ' (+1)' : ''} · ${shift.zone}`
}

/** "lun, 10 may 19:00 · Cena de empresa · Salón"; a global event has no zone to name */
export function eventLine(event: NoticeEvent, fmt: Fmt): string {
  const [date, time] = event.dateTime.split('T')
  const line = `${fmt.day(date)} ${time.slice(0, 5)} · ${event.title}`
  return event.zone ? `${line} · ${event.zone}` : line
}

export function describeNotice(notice: Notice, t: Messages, fmt: Fmt): NoticeText {
  switch (notice.type) {
    case 'ASSIGNED':
      return {
        title: t.inbox.assigned(notice.data.shifts.length, notice.data.events.length),
        lines: [...notice.data.shifts.map((s) => shiftLine(s, fmt)), ...notice.data.events.map((e) => eventLine(e, fmt))],
      }
    case 'SHIFT_CHANGED': {
      const { before, after } = notice.data
      // An edit of only the notes leaves both lines alike, so the new notes are said after them
      const notesChanged = (before.notes ?? null) !== (after.notes ?? null)
      return {
        title: t.inbox.shiftChanged,
        lines: [
          `${t.inbox.before}: ${shiftLine(before, fmt)}`,
          `${t.inbox.now}: ${shiftLine(after, fmt)}`,
          ...(notesChanged ? [after.notes ? `${t.inbox.notes}: ${after.notes}` : t.inbox.notesRemoved] : []),
        ],
      }
    }
    case 'SHIFT_CANCELLED':
      return { title: t.inbox.shiftCancelled, lines: [shiftLine(notice.data.shift, fmt)] }
    case 'EVENT_CHANGED':
      return {
        title: t.inbox.eventChanged(notice.data.before.title),
        lines: [`${t.inbox.before}: ${eventLine(notice.data.before, fmt)}`, `${t.inbox.now}: ${eventLine(notice.data.after, fmt)}`],
      }
    case 'EVENT_UNASSIGNED': {
      const { event, reason } = notice.data
      return {
        title: t.inbox.eventUnassigned(event.title),
        lines: [eventLine(event, fmt), ...(reason ? [t.inbox.reasons[reason]] : [])],
      }
    }
    case 'EVENT_ANNOUNCED': {
      const { events } = notice.data
      return {
        title: t.inbox.eventsAnnounced(events.length, events[0]?.title ?? ''),
        lines: events.map((e) => eventLine(e, fmt)),
      }
    }
  }
}
