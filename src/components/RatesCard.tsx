import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { api } from '../api/endpoints'
import type { WorkerRate } from '../api/types'
import { parseRate } from '../lib/hours'
import { useFmt, useT } from '../lib/i18n'
import { useInvalidate, usePayroll, useRates } from '../lib/queries'
import { Button, ConfirmDialog, Dialog, ErrorNote, Field, Loading, useToast } from './ui'

/**
 * A person's hourly rate and its history. A rate applies from its date until the next one
 * starts; a pay change is a new one. A new one from a past date changes the cost of the days
 * worked since then, so the owner confirms it first. Any rate can be edited, and removed while
 * there is another: its days fall back to the rate before it. Costs are worked out from the
 * rates on every read, so the hours and reports follow straight away. Once the venue's payroll is
 * closed through a day, the rates in force on or before it are locked: they can't be edited or removed,
 * and a new one has to start after that day. Owner only.
 */
export function RatesCard({ workerId, venueId, today }: { workerId: number; venueId: number | undefined; today: string }) {
  const t = useT()
  const fmt = useFmt()
  const toast = useToast()
  const invalidate = useInvalidate()
  const rates = useRates(workerId)
  const closedThrough = usePayroll(venueId).data?.closedThrough ?? null
  const [amount, setAmount] = useState('')
  const [from, setFrom] = useState(today)
  const [removing, setRemoving] = useState<WorkerRate | null>(null)
  const [editing, setEditing] = useState<WorkerRate | null>(null)
  const [confirmingPast, setConfirmingPast] = useState(false)

  const list = rates.data ?? []
  const current = list.find((r) => r.effectiveFrom <= today) ?? null
  const hourlyRate = parseRate(amount)
  const amountError = amount.trim() && hourlyRate === null ? t.rates.amountError : undefined
  const closedDay = closedThrough !== null && from <= closedThrough ? t.rates.closedDay(fmt.longInSentence(closedThrough)) : undefined
  const duplicate = list.some((r) => r.effectiveFrom === from) ? t.rates.duplicate : undefined
  // A rate is locked when it starts on a closed day: editing or removing it would reprice those days
  const locked = (r: WorkerRate) => closedThrough !== null && r.effectiveFrom <= closedThrough
  const perHour = (r: WorkerRate) => t.hours.perHour(fmt.money(r.hourlyRate))

  const add = useMutation({
    mutationFn: () => api.rates.create(workerId, { hourlyRate: hourlyRate!, effectiveFrom: from }),
    onSuccess: async () => {
      setAmount('')
      await invalidate.rates()
      toast(t.rates.added)
    },
  })
  const canAdd = hourlyRate !== null && !!from && !duplicate && !closedDay

  return (
    <section className="card">
      <div className="card-head">
        <h2>{t.rates.title}</h2>
        <span className="mono" style={{ fontSize: 13 }}>
          {current ? perHour(current) : <span className="muted">{t.rates.none}</span>}
        </span>
      </div>
      {closedThrough && (
        <p className="card-body muted" style={{ margin: 0, fontSize: 13 }}>
          {t.rates.closedThrough(fmt.longInSentence(closedThrough))}
        </p>
      )}
      {rates.isLoading ? (
        <div className="card-body">
          <Loading rows={1} />
        </div>
      ) : rates.error ? (
        <div className="card-body">
          <ErrorNote error={rates.error} />
        </div>
      ) : list.length === 0 ? (
        <p className="card-body muted" style={{ margin: 0 }}>
          {t.rates.empty}
        </p>
      ) : (
        <div className="list">
          {list.map((r) => (
            <div key={r.id} className="list-row">
              <span className="mono" style={{ fontWeight: 500 }}>
                {perHour(r)}
              </span>
              <span className="muted" style={{ flex: 1 }}>
                {t.rates.from(fmt.longInSentence(r.effectiveFrom))}
              </span>
              {r === current && <span className="tag good">{t.rates.current}</span>}
              {r.effectiveFrom > today && <span className="tag">{t.rates.upcoming}</span>}
              {locked(r) && <span className="tag">{t.rates.closed}</span>}
              {!locked(r) && (
                <div className="actions entry-actions">
                  <Button
                    size="sm"
                    variant="ghost"
                    icon={Pencil}
                    className="btn-compact"
                    aria-label={t.rates.editLabel(perHour(r), fmt.longInSentence(r.effectiveFrom))}
                    title={t.rates.edit}
                    onClick={() => setEditing(r)}
                  >
                    <span className="btn-label">{t.rates.edit}</span>
                  </Button>
                  {/* The only rate is edited, never removed: every cost would turn unknown */}
                  {list.length > 1 && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Trash2}
                      className="btn-compact"
                      aria-label={t.rates.remove(perHour(r), fmt.longInSentence(r.effectiveFrom))}
                      title={t.rates.removeAction}
                      onClick={() => setRemoving(r)}
                    >
                      <span className="btn-label">{t.rates.removeAction}</span>
                    </Button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <form
        className="card-body form"
        style={{ borderTop: '1px solid var(--line)' }}
        onSubmit={(e) => {
          e.preventDefault()
          if (!canAdd) return
          // Today is the venue's; from an earlier day the cost already worked out changes
          if (from < today) setConfirmingPast(true)
          else add.mutate()
        }}
      >
        <div className="rate-form">
          <Field label={t.rates.amount} error={amountError}>
            {(id) => (
              <input
                id={id}
                className="input mono"
                inputMode="decimal"
                autoComplete="off"
                placeholder={t.rates.amountPlaceholder}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            )}
          </Field>
          <Field label={t.rates.effectiveFrom} error={closedDay ?? duplicate}>
            {(id) => <input id={id} type="date" className="input mono" value={from} onChange={(e) => setFrom(e.target.value)} />}
          </Field>
          <Button type="submit" icon={Plus} disabled={!canAdd} loading={add.isPending}>
            {t.rates.add}
          </Button>
        </div>
        <span className="hint muted" style={{ fontSize: 12 }}>
          {t.rates.hint}
        </span>
        <ErrorNote error={add.error} />
      </form>

      {confirmingPast && hourlyRate !== null && (
        <ConfirmDialog
          title={t.rates.pastTitle}
          confirmLabel={t.rates.add}
          onClose={() => setConfirmingPast(false)}
          onConfirm={() => add.mutateAsync()}
        >
          {t.rates.pastBody(t.hours.perHour(fmt.money(hourlyRate)), fmt.longInSentence(from))}
        </ConfirmDialog>
      )}

      {editing && (
        <EditRateDialog
          workerId={workerId}
          rate={editing}
          taken={list.filter((r) => r.id !== editing.id).map((r) => r.effectiveFrom)}
          onClose={() => setEditing(null)}
        />
      )}

      {removing && (
        <ConfirmDialog
          title={t.rates.removeTitle}
          confirmLabel={t.rates.removeConfirm}
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await api.rates.remove(workerId, removing.id)
            await invalidate.rates()
            toast(t.rates.removed)
          }}
        >
          {t.rates.remove(perHour(removing), fmt.longInSentence(removing.effectiveFrom))}. {t.rates.removeBody}
        </ConfirmDialog>
      )}
    </section>
  )
}

function EditRateDialog({
  workerId,
  rate,
  taken,
  onClose,
}: {
  workerId: number
  rate: WorkerRate
  /** The start days of the person's other rates */
  taken: string[]
  onClose: () => void
}) {
  const t = useT()
  const toast = useToast()
  const invalidate = useInvalidate()
  const [amount, setAmount] = useState(rate.hourlyRate.toFixed(2))
  const [from, setFrom] = useState(rate.effectiveFrom)
  const hourlyRate = parseRate(amount)
  const amountError = amount.trim() && hourlyRate === null ? t.rates.amountError : undefined
  const duplicate = taken.includes(from) ? t.rates.duplicate : undefined
  const valid = hourlyRate !== null && !!from && !duplicate

  const save = useMutation({
    mutationFn: () => api.rates.update(workerId, rate.id, { hourlyRate: hourlyRate!, effectiveFrom: from }),
    onSuccess: async () => {
      // Also refetches the reports, so the costs follow the edit
      await invalidate.rates()
      toast(t.rates.saved)
      onClose()
    },
  })

  return (
    <Dialog
      title={t.rates.editTitle}
      sub={t.rates.editBody}
      onClose={onClose}
      busy={save.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button variant="primary" disabled={!valid} loading={save.isPending} onClick={() => save.mutate()}>
            {t.common.save}
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => (e.preventDefault(), valid && save.mutate())}>
        <div className="row-2">
          <Field label={t.rates.amount} error={amountError}>
            {(id) => (
              <input
                id={id}
                className="input mono"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            )}
          </Field>
          <Field label={t.rates.effectiveFrom} error={duplicate}>
            {(id) => <input id={id} type="date" className="input mono" value={from} onChange={(e) => setFrom(e.target.value)} />}
          </Field>
        </div>
        <ErrorNote error={save.error} />
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}
