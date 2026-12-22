import { describe, expect, it } from 'vitest';
import { compareWindows, planMeasurement, postWindow, windowView, type PlanInput, type WindowMetrics } from '../src/services/measurement/windows.js';

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const baseline = { windowStart: d('2026-09-13'), windowEnd: d('2026-10-10'), propertyId: 'p1' }; // 28 days

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  verifiedAt: new Date('2026-10-15T14:30:00Z'),
  baseline,
  property: { id: 'p1', lastSyncedDate: d('2026-12-31') },
  connectionUsable: true,
  settleDays: 7,
  now: new Date('2027-01-05T12:00:00Z'),
  ...over,
});

describe('postWindow', () => {
  it('starts settleDays after the verification day, has the baseline length, and excludes the gap', () => {
    const { post, excluded } = postWindow(new Date('2026-10-15T23:59:00Z'), baseline, 7);
    expect(windowView(post)).toEqual({ start: '2026-10-22', end: '2026-11-18' });
    expect(windowView(excluded)).toEqual({ start: '2026-10-11', end: '2026-10-21' });
  });

  it('never overlaps the baseline, even with no settle period', () => {
    const { post, excluded } = postWindow(new Date('2026-10-11T08:00:00Z'), baseline, 0);
    expect(windowView(post)).toEqual({ start: '2026-10-11', end: '2026-11-07' });
    expect(excluded).toBeNull();
  });
});

describe('planMeasurement', () => {
  it('is READY only when the whole post window is final and synced (inclusive boundaries)', () => {
    // post window ends 2026-11-18; latest final day = now − 3 days
    expect(planMeasurement(input({ now: new Date('2026-11-21T00:00:00Z'), property: { id: 'p1', lastSyncedDate: d('2026-11-18') } })).state).toBe('READY');
    const early = planMeasurement(input({ now: new Date('2026-11-20T23:59:00Z') }));
    expect(early).toMatchObject({ state: 'PENDING', reason: 'AWAITING_FINAL_DATA' });
    expect(early.state === 'PENDING' && windowView({ start: early.readyOn, end: early.readyOn })!.start).toBe('2026-11-21');
  });

  it('waits for the sync, and says when no sync can come (disconnected or revoked)', () => {
    const behind = { id: 'p1', lastSyncedDate: d('2026-11-17') };
    expect(planMeasurement(input({ property: behind }))).toMatchObject({ state: 'PENDING', reason: 'SYNC_BEHIND' });
    expect(planMeasurement(input({ property: behind, connectionUsable: false }))).toMatchObject({ state: 'PENDING', reason: 'GSC_DISCONNECTED' });
    expect(planMeasurement(input({ property: { id: 'p1', lastSyncedDate: null } }))).toMatchObject({ state: 'PENDING', reason: 'SYNC_BEHIND' });
  });

  it('is never measurable across properties, without a baseline, or before verification', () => {
    expect(planMeasurement(input({ property: { id: 'p2', lastSyncedDate: d('2026-12-31') } }))).toEqual({ state: 'NOT_MEASURABLE', reason: 'PROPERTY_CHANGED' });
    expect(planMeasurement(input({ property: null }))).toEqual({ state: 'NOT_MEASURABLE', reason: 'PROPERTY_CHANGED' });
    expect(planMeasurement(input({ baseline: null }))).toEqual({ state: 'NOT_MEASURABLE', reason: 'NO_BASELINE' });
    expect(planMeasurement(input({ baseline: { ...baseline, propertyId: null } }))).toEqual({ state: 'NOT_MEASURABLE', reason: 'NO_BASELINE' });
    expect(planMeasurement(input({ verifiedAt: null }))).toEqual({ state: 'NOT_MEASURABLE', reason: 'NOT_VERIFIED' });
  });
});

const m = (over: Partial<WindowMetrics> = {}): WindowMetrics => ({
  windowStart: d('2026-09-13'),
  windowEnd: d('2026-10-10'),
  clicks: 40,
  impressions: 2000,
  ctr: 0.02,
  position: 6,
  daysWithData: 20,
  dataComplete: true,
  ...over,
});

describe('compareWindows', () => {
  it('reports absolute differences (post − baseline)', () => {
    expect(compareWindows(m(), m({ clicks: 60, ctr: 0.03, position: 4.75 }), 100)).toEqual({
      comparable: true,
      warnings: [],
      difference: { clicks: 20, impressions: 0, ctr: 0.01, position: -1.25 },
    });
  });

  it('withholds the difference when either window is incomplete', () => {
    expect(compareWindows(m({ dataComplete: false }), m(), 100)).toMatchObject({ comparable: false, difference: null, warnings: ['BASELINE_INCOMPLETE'] });
    expect(compareWindows(m(), m({ dataComplete: false }), 100)).toMatchObject({ comparable: false, difference: null, warnings: ['POST_INCOMPLETE'] });
  });

  it('does not invent CTR or position for a window without impressions, and flags low volume', () => {
    const r = compareWindows(m(), m({ clicks: 0, impressions: 0, ctr: 0, position: null }), 100);
    expect(r.difference).toEqual({ clicks: -40, impressions: -2000, ctr: null, position: null });
    expect(r.warnings).toEqual(['NO_IMPRESSIONS', 'LOW_VOLUME']);
    expect(compareWindows(m({ impressions: 50 }), m(), 100).warnings).toEqual(['LOW_VOLUME']);
  });
});
