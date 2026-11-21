// What each plan includes, mirroring the API (Plan in khronos-demo). The menu and the routes only
// show what the owner's plan includes; the API refuses the rest with 403 PLAN_FEATURE_UNAVAILABLE.
import { useMe } from '../auth/AuthContext'
import type { Plan, PlanFeature, User } from '../api/types'

export const PLANS: Plan[] = ['BASIC', 'PLUS', 'ULTRA']

const FEATURES: Record<Plan, PlanFeature[]> = {
  BASIC: [],
  PLUS: ['CASH'],
  ULTRA: ['CASH', 'INVENTORY'],
}

/** Active workers each plan allows across all the owner's venues; null when there is no limit */
export const MAX_ACTIVE_WORKERS: Record<Plan, number | null> = {
  BASIC: 50,
  PLUS: 100,
  ULTRA: null,
}

export function planIncludes(plan: Plan, feature: PlanFeature): boolean {
  return FEATURES[plan].includes(feature)
}

/**
 * The owner's plan. An API older than plans sends none and limits nothing, so the app shows
 * everything then, as it did before plans.
 */
export function planOf(user: User): Plan {
  return user.plan ?? 'ULTRA'
}

/** Whether the signed-in owner's plan includes the feature; always true for anyone who is not an owner */
export function useHasFeature(feature: PlanFeature): boolean {
  const me = useMe()
  return me.role !== 'OWNER' || planIncludes(planOf(me), feature)
}
