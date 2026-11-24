import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react'
import type { HoursReport, HoursReportRow } from '../api/types'
import { useFmt, useT } from '../lib/i18n'
import { defaultDirection, rowName, sortHoursRows, type HoursSort, type HoursSortKey } from '../lib/hours'
import { initials } from '../lib/queries'
import { minutesLabel } from '../lib/time'
import { Cost, Difference } from './TimeEntries'
import { Avatar } from './ui'

/**
 * Worked against each person's own plan: the full bar is what was planned, with the percentage
 * beside it. Past the plan the bar stays full and turns accent; with no plan there is no bar.
 */
function HoursBar({ planned, worked }: { planned: number; worked: number }) {
  const t = useT()
  const fmt = useFmt()
  if (planned === 0) return worked > 0 ? <span className="muted cell-sub">{t.hours.noPlan}</span> : null
  const ratio = worked / planned
  const percent = t.hours.percent(fmt.number(Math.round(ratio * 100)))
  const state = ratio > 1 ? 'over' : ratio === 1 ? 'done' : 'under'
  return (
    <div className={`hours-progress ${state}`} role="img" aria-label={t.hours.bar(minutesLabel(worked), minutesLabel(planned), percent)}>
      <span className="hours-bar">
        <span className="hours-bar-fill" style={{ width: `${Math.min(ratio, 1) * 100}%` }} />
      </span>
      <span className="hours-percent mono">{percent}</span>
    </div>
  )
}

/** A count that only stands out when it is not zero */
function Count({ value, tone }: { value: number; tone?: 'warn' | 'bad' }) {
  return <span className={value === 0 ? 'muted' : tone === 'bad' ? 'count-bad' : tone === 'warn' ? 'count-warn' : ''}>{value}</span>
}

/**
 * One row per person: planned, worked, the difference, punctuality, rate and cost. Every
 * column sorts. On phones it stays a table that scrolls sideways, with the names fixed.
 */
export function HoursTable({ report, personHref }: { report: HoursReport; personHref: (workerId: number) => string }) {
  const t = useT()
  const fmt = useFmt()
  const [sort, setSort] = useState<HoursSort>({ key: 'name', direction: 'asc' })
  const rows = useMemo(() => sortHoursRows(report.workers, sort, fmt.locale), [report.workers, sort, fmt.locale])
  const sum = (pick: (r: HoursReportRow) => number) => report.workers.reduce((n, r) => n + pick(r), 0)
  const label = t.hours.columns

  const toggle = (key: HoursSortKey) =>
    setSort((s) =>
      s.key === key ? { key, direction: s.direction === 'asc' ? 'desc' : 'asc' } : { key, direction: defaultDirection(key) },
    )

  const header = (key: HoursSortKey, className = '') => {
    const active = sort.key === key
    const Icon = !active ? ChevronsUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown
    return (
      <th className={className} aria-sort={active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
        <button className={active ? 'sort-button active' : 'sort-button'} onClick={() => toggle(key)}>
          {label[key]}
          <Icon size={12} strokeWidth={1.5} aria-hidden />
        </button>
      </th>
    )
  }

  return (
    <>
      <p className="hours-scroll-hint muted">{t.hours.scrollHint}</p>
      <div className="hours-scroll">
        <table className="table hours-table">
          <thead>
            <tr>
              {header('name', 'cell-person')}
              {header('planned', 'right')}
              {header('worked', 'right')}
              <th className="cell-bar">{t.hours.progress}</th>
              {header('difference', 'right')}
              {header('late', 'right')}
              {header('missed', 'right')}
              {header('unplanned', 'right')}
              {header('open', 'right')}
              {header('rate', 'right')}
              {header('cost', 'right')}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const name = rowName(row)
              return (
                <tr key={row.workerId}>
                  <td className="cell-person">
                    <div className={row.isActive ? 'person' : 'person inactive'}>
                      <Avatar initials={initials({ firstName: row.firstName, lastName: row.lastName, username: name })} />
                      <div className="person-text">
                        <Link className="name person-link" to={personHref(row.workerId)} title={t.hours.openPerson(name)}>
                          {name}
                        </Link>
                        {!row.isActive && <span className="tag">{t.hours.inactive}</span>}
                      </div>
                    </div>
                  </td>
                  <td className="right mono">
                    {minutesLabel(row.plannedMinutes)}
                  </td>
                  <td className="right mono">
                    {minutesLabel(row.workedMinutes)}
                  </td>
                  <td className="cell-bar">
                    <HoursBar planned={row.plannedMinutes} worked={row.workedMinutes} />
                  </td>
                  <td className="right mono">
                    <Difference minutes={row.differenceMinutes} />
                  </td>
                  <td className="right mono">
                    <Count value={row.lateCount} tone="warn" />
                  </td>
                  <td className="right mono">
                    <Count value={row.missedShiftsCount} tone="bad" />
                  </td>
                  <td className="right mono">
                    <Count value={row.unplannedCount} />
                  </td>
                  <td className="right mono">
                    <Count value={row.openEntriesCount} />
                  </td>
                  <td className="right mono">
                    {row.currentHourlyRate === null ? (
                      <Link className="muted" to={personHref(row.workerId)}>
                        {t.hours.addRate}
                      </Link>
                    ) : (
                      t.hours.perHour(fmt.money(row.currentHourlyRate))
                    )}
                  </td>
                  <td className="right mono">
                    <div>
                      <Cost value={row.actualCost} />
                    </div>
                    {row.actualCost === null && row.currentHourlyRate !== null && (
                      <div className="muted cell-sub" aria-hidden>
                        {t.hours.missingRate}
                      </div>
                    )}
                    {row.plannedCost !== null && <div className="muted cell-sub">{t.hours.plannedCost(fmt.money(row.plannedCost))}</div>}
                  </td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="cell-person">
                {t.hours.total}
              </th>
              <td className="right mono">
                {minutesLabel(report.totals.plannedMinutes)}
              </td>
              <td className="right mono">
                {minutesLabel(report.totals.workedMinutes)}
              </td>
              <td className="cell-bar">
                <HoursBar planned={report.totals.plannedMinutes} worked={report.totals.workedMinutes} />
              </td>
              <td className="right mono">
                <Difference minutes={report.totals.differenceMinutes} />
              </td>
              <td className="right mono">
                {sum((r) => r.lateCount)}
              </td>
              <td className="right mono">
                {sum((r) => r.missedShiftsCount)}
              </td>
              <td className="right mono">
                {sum((r) => r.unplannedCount)}
              </td>
              <td className="right mono">
                {sum((r) => r.openEntriesCount)}
              </td>
              <td className="right" />
              <td className="right mono">
                <div>
                  <Cost value={report.totals.actualCost} />
                </div>
                {report.totals.plannedCost !== null && (
                  <div className="muted cell-sub">{t.hours.plannedCost(fmt.money(report.totals.plannedCost))}</div>
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  )
}
