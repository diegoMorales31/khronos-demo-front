import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Lock, LockOpen } from 'lucide-react'
import { api } from '../api/endpoints'
import type { Payroll } from '../api/types'
import { useFmt, useT } from '../lib/i18n'
import { useInvalidate, usePayroll } from '../lib/queries'
import { addDays, monthStart, zonedDate, zonedTime } from '../lib/time'
import { Button, Dialog, ErrorNote, Field, Loading, useToast } from './ui'

const REASON_MAX = 255

/**
 * The venue's payroll closing. Once a pay period is paid the owner closes the payroll through its last
 * day, and from then on no rate can start, change or be removed on those days, so their cost stays as it
 * was paid. Reopening moves the day back, or clears it, with a reason. Owner only.
 */
export function PayrollCard({ venueId, today, timeZone }: { venueId: number; today: string; timeZone: string }) {
  const t = useT()
  const fmt = useFmt()
  const payroll = usePayroll(venueId)
  const [modal, setModal] = useState<'close' | 'reopen' | null>(null)
  const p = t.payroll

  const data = payroll.data
  const closed = data?.closedThrough ?? null
  const last = data?.history[0]

  return (
    <section className="card">
      <div className="card-head">
        <h2>{p.title}</h2>
        <div className="actions">
          {closed && (
            <Button size="sm" variant="ghost" icon={LockOpen} onClick={() => setModal('reopen')}>
              {p.reopen}
            </Button>
          )}
          <Button size="sm" icon={Lock} disabled={!data || closed === today} onClick={() => setModal('close')}>
            {p.close}
          </Button>
        </div>
      </div>
      <div className="card-body">
        {payroll.isLoading ? (
          <Loading rows={1} />
        ) : payroll.error ? (
          <ErrorNote error={payroll.error} />
        ) : (
          <>
            <p style={{ margin: 0 }}>{closed ? p.closedThrough(fmt.longInSentence(closed)) : p.open}</p>
            {last && (
              <p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>
                {p.last(
                  last.action === 'CLOSED' ? p.actionClosed : p.actionReopened,
                  last.changedByName,
                  `${fmt.day(zonedDate(last.changedAt, timeZone))} ${zonedTime(last.changedAt, timeZone)}`,
                )}
                {last.reason && ` · ${last.reason}`}
              </p>
            )}
          </>
        )}
      </div>
      {modal === 'close' && data && <CloseDialog venueId={venueId} payroll={data} today={today} onClose={() => setModal(null)} />}
      {modal === 'reopen' && closed && <ReopenDialog venueId={venueId} closed={closed} onClose={() => setModal(null)} />}
    </section>
  )
}

function CloseDialog({ venueId, payroll, today, onClose }: { venueId: number; payroll: Payroll; today: string; onClose: () => void }) {
  const t = useT()
  const fmt = useFmt()
  const toast = useToast()
  const invalidate = useInvalidate()
  const p = t.payroll
  const closed = payroll.closedThrough
  // The end of last month: a monthly payroll is usually closed once it has been paid
  const suggested = addDays(monthStart(today), -1)
  const [day, setDay] = useState(closed === null || suggested > closed ? suggested : today)
  const invalidDay = !day || day > today || (closed !== null && day <= closed)

  const mutation = useMutation({
    mutationFn: () => api.payroll.close(venueId, day),
    onSuccess: async () => {
      await Promise.all([invalidate.payroll(), invalidate.rates()])
      toast(p.closed)
      onClose()
    },
  })

  return (
    <Dialog
      title={p.closeTitle}
      sub={p.closeBody}
      onClose={onClose}
      busy={mutation.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" icon={Lock} disabled={invalidDay} loading={mutation.isPending} onClick={() => mutation.mutate()}>
            {p.close}
          </Button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          if (!invalidDay) mutation.mutate()
        }}
      >
        <Field label={p.closeThrough} error={day && invalidDay ? p.closeDayError(closed && fmt.longInSentence(closed)) : undefined}>
          {(id) => (
            <input
              id={id}
              type="date"
              className="input mono"
              required
              min={closed ? addDays(closed, 1) : undefined}
              max={today}
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          )}
        </Field>
        <ErrorNote error={mutation.error} />
      </form>
    </Dialog>
  )
}

function ReopenDialog({ venueId, closed, onClose }: { venueId: number; closed: string; onClose: () => void }) {
  const t = useT()
  const fmt = useFmt()
  const toast = useToast()
  const invalidate = useInvalidate()
  const p = t.payroll
  const [day, setDay] = useState('')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const invalidDay = day !== '' && day >= closed
  const invalidReason = reason.trim().length < 3 || reason.trim().length > REASON_MAX

  const mutation = useMutation({
    mutationFn: () => api.payroll.reopen(venueId, day || null, reason.trim()),
    onSuccess: async () => {
      await Promise.all([invalidate.payroll(), invalidate.rates()])
      toast(p.reopened)
      onClose()
    },
  })
  const submit = () => {
    setTouched(true)
    if (!invalidDay && !invalidReason) mutation.mutate()
  }

  return (
    <Dialog
      title={p.reopenTitle}
      sub={p.reopenBody}
      onClose={onClose}
      busy={mutation.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" icon={LockOpen} disabled={invalidDay || invalidReason} loading={mutation.isPending} onClick={submit}>
            {p.reopen}
          </Button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Field label={p.reopenThrough} hint={p.reopenThroughHint} error={invalidDay ? p.reopenDayError(fmt.longInSentence(closed)) : undefined}>
          {(id) => (
            <input id={id} type="date" className="input mono" max={addDays(closed, -1)} value={day} onChange={(e) => setDay(e.target.value)} />
          )}
        </Field>
        <Field label={p.reason} hint={p.reasonHint} error={touched && invalidReason ? p.reasonError : undefined}>
          {(id) => (
            <textarea
              id={id}
              className="textarea"
              required
              maxLength={REASON_MAX}
              value={reason}
              onBlur={() => setTouched(true)}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
        <ErrorNote error={mutation.error} />
      </form>
    </Dialog>
  )
}
