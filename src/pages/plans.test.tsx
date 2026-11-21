import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen, within } from '@testing-library/react'
import type { Plan, PlanUsage } from '../api/types'
import { planRefusalMessage } from '../lib/apiMessages'
import { es } from '../lib/i18n/es'
import { MAX_ACTIVE_WORKERS, planIncludes, planOf } from '../lib/plan'
import { json, ownerApi, renderApp, user, type Route } from '../test/helpers'

const emptySummary = {
  from: '2026-11-16',
  to: '2026-11-22',
  currency: 'EUR',
  totals: {
    sales: 0, cashSales: 0, cardSales: 0, otherSales: 0, tips: 0, expenses: 0, payrollExpenses: 0, laborCost: null,
    laborCostPartial: false, workersWithoutCost: 0, plannedLaborCost: null, grossMargin: 0, laborCostSource: 'PAYROLL_EXPENSES',
    laborCostPercent: null, cashDifference: 0, draftCashDifference: 0, closedDays: 0, draftDays: 0, missingClosingDays: 0,
  },
  days: [],
  expensesByCategory: [],
  previous: { from: '2026-11-09', to: '2026-11-15', sales: 0, expenses: 0, laborCost: null, grossMargin: 0, laborCostSource: 'PAYROLL_EXPENSES' },
}

/** Ana Gil (id 2) on `plan`, with the summary answered; `extra` answers first */
function ownerOn(plan: Plan, extra: Route = () => undefined) {
  return ownerApi(async (call) => {
    const answer = await extra(call)
    if (answer) return answer
    if (call.path === '/users/me') return json(200, { ...user(2, 'OWNER', 'Ana', 'Gil'), plan })
    if (call.path.startsWith('/reports/establishment/1/summary?')) return json(200, emptySummary)
    return undefined
  })
}

const usage = (plan: Plan, activeWorkers: number): PlanUsage => ({
  plan,
  maxActiveWorkers: MAX_ACTIVE_WORKERS[plan],
  activeWorkers,
  features: plan === 'BASIC' ? [] : plan === 'PLUS' ? ['CASH'] : ['CASH', 'INVENTORY'],
})

const menu = () => within(screen.getByRole('navigation', { name: 'Principal' })).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])

const askedForCash = (paths: string[]) => paths.some((p) => /^\/(cash-closings|expenses|reports\/establishment\/1\/summary)/.test(p))
const askedForInventory = (paths: string[]) => paths.some((p) => /^\/(products|suppliers|stock-movements|stock-counts|purchase-orders)/.test(p))

beforeEach(() => sessionStorage.clear())

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('what each plan includes', () => {
  it('adds the cash with Plus and the inventory with Ultra', () => {
    expect(planIncludes('BASIC', 'CASH')).toBe(false)
    expect(planIncludes('PLUS', 'CASH')).toBe(true)
    expect(planIncludes('PLUS', 'INVENTORY')).toBe(false)
    expect(planIncludes('ULTRA', 'INVENTORY')).toBe(true)
    expect(MAX_ACTIVE_WORKERS).toEqual({ BASIC: 50, PLUS: 100, ULTRA: null })
  })

  it('shows everything for an API older than plans, which limits nothing', () => {
    expect(planOf(user(2, 'OWNER'))).toBe('ULTRA')
  })

  it('words the plan refusals by their code', () => {
    expect(planRefusalMessage({ message: 'x', code: 'WORKER_LIMIT_REACHED', details: { maxActiveWorkers: '50' } }, es)).toBe(
      es.planErrors.workerLimit(50),
    )
    expect(planRefusalMessage({ message: 'x', code: 'PLAN_FEATURE_UNAVAILABLE' }, es)).toBe(es.planErrors.feature)
    expect(planRefusalMessage({ message: 'x', code: 'CASH_CLOSING_EXISTS' }, es)).toBeNull()
  })
})

describe('the owner menu and pages by plan', () => {
  it('starts a Khronos owner on the schedule, with no cash or inventory', async () => {
    const calls = ownerOn('BASIC')
    renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Cuadrante' })).toBeTruthy()
    expect(menu()).toEqual([
      ['Cuadrante', '/schedule'],
      ['Horas', '/hours'],
      ['Eventos', '/events'],
      ['Equipo', '/team'],
      ['Local y zonas', '/venue'],
    ])
    const paths = calls.map((c) => c.path)
    expect(askedForCash(paths)).toBe(false)
    expect(askedForInventory(paths)).toBe(false)
  })

  it.each(['/cash', '/expenses', '/inventory', '/inventory/orders/3'])('takes a Khronos owner from %s back to the schedule', async (path) => {
    const calls = ownerOn('BASIC')
    renderApp(path)
    expect(await screen.findByRole('heading', { name: 'Cuadrante' })).toBeTruthy()
    const paths = calls.map((c) => c.path)
    expect(askedForCash(paths)).toBe(false)
    expect(askedForInventory(paths)).toBe(false)
  })

  it('gives a Plus owner the summary and the cash, but not the inventory', async () => {
    const calls = ownerOn('PLUS')
    renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Resumen' })).toBeTruthy()
    expect(menu()).toEqual([
      ['Resumen', '/'],
      ['Cuadrante', '/schedule'],
      ['Horas', '/hours'],
      ['Caja', '/cash'],
      ['Gastos', '/expenses'],
      ['Eventos', '/events'],
      ['Equipo', '/team'],
      ['Local y zonas', '/venue'],
    ])
    // The summary's low-stock alert reads the products, which Plus does not have
    expect(askedForInventory(calls.map((c) => c.path))).toBe(false)
  })

  it('gives an Ultra owner the inventory too', async () => {
    ownerOn('ULTRA', (call) => (call.path.startsWith('/products/establishment/1') ? json(200, []) : undefined))
    renderApp('/')
    expect(await screen.findByRole('heading', { name: 'Resumen' })).toBeTruthy()
    expect(menu().map(([label]) => label)).toContain('Inventario')
  })
})

describe('the team and the plan limit', () => {
  it('counts the active people of all venues against the limit', async () => {
    ownerOn('BASIC', (call) => (call.path === '/users/2/plan' ? json(200, usage('BASIC', 12)) : undefined))
    renderApp('/team')
    expect(await screen.findByText(es.team.seats(12, 50))).toBeTruthy()
    for (const button of screen.getAllByRole('button', { name: 'Añadir persona' })) {
      expect((button as HTMLButtonElement).disabled).toBe(false)
    }
  })

  it('stops adding people once the plan is full', async () => {
    ownerOn('BASIC', (call) => (call.path === '/users/2/plan' ? json(200, usage('BASIC', 50)) : undefined))
    renderApp('/team')
    expect(await screen.findByText(es.team.seatsFull('Khronos'))).toBeTruthy()
    for (const button of screen.getAllByRole('button', { name: 'Añadir persona' })) {
      expect((button as HTMLButtonElement).disabled).toBe(true)
    }
  })

  it('shows no limit for Ultra', async () => {
    ownerOn('ULTRA', (call) => (call.path === '/users/2/plan' ? json(200, usage('ULTRA', 140)) : undefined))
    renderApp('/team')
    expect(await screen.findByRole('heading', { name: 'Equipo' })).toBeTruthy()
    expect(screen.queryByText(/personas activas en tus locales/)).toBeNull()
  })
})

describe('the plan on the account page', () => {
  it('shows the owner which plan they have and how much of it is used', async () => {
    ownerOn('PLUS', (call) => (call.path === '/users/2/plan' ? json(200, usage('PLUS', 30)) : undefined))
    renderApp('/account')
    expect(await screen.findByText(es.account.activeWorkers(30, 100))).toBeTruthy()
    const current = document.querySelector('[aria-current="true"]')
    expect(current?.textContent).toContain('Khronos Plus')
  })
})
