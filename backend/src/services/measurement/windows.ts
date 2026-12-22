import { addDays, daysBetween, GSC_LAG_DAYS, isoDate, latestFinalGscDate, utcDay } from '../../utils/dates.js';

/*
 * Phase 8 measurement windows (pure, deterministic).
 *
 *   baseline  [B.start … B.end]      stored when the change was marked applied (ends before that day)
 *   excluded  (B.end … P.start)      rollout + recrawl: from the day after the baseline through the verification day
 *                                     and MEASUREMENT_SETTLE_DAYS after it; never counted on either side
 *   post      [P.start … P.end]      P.start = max(verified day + settle days, B.end + 1); same length as the baseline
 *
 * The post window is measured only when it is entirely final in Search Console (P.end ≤ latest final day) and the
 * baseline's own property is still mapped to the website and synced through P.end. Nothing is ever estimated.
 */

export type PlanState = 'READY' | 'PENDING' | 'NOT_MEASURABLE';
export type PendingReason = 'AWAITING_FINAL_DATA' | 'SYNC_BEHIND' | 'GSC_DISCONNECTED';
export type NotMeasurableReason = 'NO_BASELINE' | 'PROPERTY_CHANGED' | 'NOT_VERIFIED';

export interface Window {
  start: Date;
  end: Date;
}

export interface PlanInput {
  verifiedAt: Date | null;
  baseline: { windowStart: Date; windowEnd: Date; propertyId: string | null } | null;
  /** The property currently mapped to the run's website (attached), if any. */
  property: { id: string; lastSyncedDate: Date | null } | null;
  /** False when the Search Console connection is revoked or disconnected (no new data will arrive). */
  connectionUsable: boolean;
  settleDays: number;
  now: Date;
}

export type Plan =
  | { state: 'READY'; post: Window; excluded: Window | null }
  | { state: 'PENDING'; reason: PendingReason; post: Window; excluded: Window | null; readyOn: Date }
  | { state: 'NOT_MEASURABLE'; reason: NotMeasurableReason };

export function postWindow(verifiedAt: Date, baseline: { windowStart: Date; windowEnd: Date }, settleDays: number) {
  const length = daysBetween(utcDay(baseline.windowStart), utcDay(baseline.windowEnd)) + 1;
  const afterSettle = addDays(utcDay(verifiedAt), settleDays);
  const firstAfterBaseline = addDays(utcDay(baseline.windowEnd), 1);
  const start = afterSettle > firstAfterBaseline ? afterSettle : firstAfterBaseline;
  const post = { start, end: addDays(start, length - 1) };
  const excluded = start > firstAfterBaseline ? { start: firstAfterBaseline, end: addDays(start, -1) } : null;
  return { post, excluded };
}

export function planMeasurement(i: PlanInput): Plan {
  if (!i.verifiedAt) return { state: 'NOT_MEASURABLE', reason: 'NOT_VERIFIED' };
  if (!i.baseline || !i.baseline.propertyId) return { state: 'NOT_MEASURABLE', reason: 'NO_BASELINE' };
  // Metrics are only ever compared within one property: if the website now maps elsewhere, there is no valid post.
  if (!i.property || i.property.id !== i.baseline.propertyId) return { state: 'NOT_MEASURABLE', reason: 'PROPERTY_CHANGED' };

  const { post, excluded } = postWindow(i.verifiedAt, i.baseline, i.settleDays);
  const finalDay = latestFinalGscDate(i.now);
  if (post.end > finalDay) return { state: 'PENDING', reason: 'AWAITING_FINAL_DATA', post, excluded, readyOn: addDays(post.end, GSC_LAG_DAYS) };
  const synced = i.property.lastSyncedDate ? utcDay(i.property.lastSyncedDate) : null;
  if (!synced || synced < post.end) {
    return { state: 'PENDING', reason: i.connectionUsable ? 'SYNC_BEHIND' : 'GSC_DISCONNECTED', post, excluded, readyOn: addDays(post.end, GSC_LAG_DAYS) };
  }
  return { state: 'READY', post, excluded };
}

export interface WindowMetrics {
  windowStart: Date;
  windowEnd: Date;
  clicks: number;
  impressions: number;
  ctr: number;
  position: number | null;
  daysWithData: number | null;
  dataComplete: boolean;
}

export type Warning = 'BASELINE_INCOMPLETE' | 'POST_INCOMPLETE' | 'LOW_VOLUME' | 'NO_IMPRESSIONS';

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * Absolute differences (post − baseline). Withheld entirely when either window is incomplete. CTR and position are
 * only compared when both windows had impressions (otherwise they don't exist). Position: lower is better.
 */
export function compareWindows(baseline: WindowMetrics, post: WindowMetrics, minImpressions: number) {
  const warnings: Warning[] = [];
  if (!baseline.dataComplete) warnings.push('BASELINE_INCOMPLETE');
  if (!post.dataComplete) warnings.push('POST_INCOMPLETE');
  if (baseline.impressions === 0 || post.impressions === 0) warnings.push('NO_IMPRESSIONS');
  if (baseline.impressions < minImpressions || post.impressions < minImpressions) warnings.push('LOW_VOLUME');
  const comparable = baseline.dataComplete && post.dataComplete;
  const both = baseline.impressions > 0 && post.impressions > 0;
  return {
    comparable,
    warnings,
    difference: comparable
      ? {
          clicks: post.clicks - baseline.clicks,
          impressions: post.impressions - baseline.impressions,
          ctr: both ? r6(post.ctr - baseline.ctr) : null,
          position: both && baseline.position != null && post.position != null ? r6(post.position - baseline.position) : null,
        }
      : null,
  };
}

export const windowView = (w: Window | null) => (w ? { start: isoDate(w.start), end: isoDate(w.end) } : null);
