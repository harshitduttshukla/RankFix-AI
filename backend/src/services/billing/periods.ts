import type { BillingInterval } from '@prisma/client';

/** Adds one billing interval in UTC. Month-end safe: 31 Jan + 1 month = 28/29 Feb, not 2/3 Mar. */
export function addInterval(from: Date, interval: BillingInterval, count = 1): Date {
  const d = new Date(from.getTime());
  const months = interval === 'YEAR' ? 12 * count : count;
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d;
}

/** Usage quotas reset on the first instant of each UTC calendar month, for monthly and yearly plans alike. */
export function usagePeriodStart(at = new Date()): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1));
}

export function usagePeriodEnd(at = new Date()): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1));
}

export const addDays = (d: Date, days: number) => new Date(d.getTime() + days * 86_400_000);
