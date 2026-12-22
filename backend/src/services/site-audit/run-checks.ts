import { logger } from '../../utils/logger.js';
import { CHECKS } from './checks/index.js';
import type { AffectedItem, AuditContext, Check, Severity } from './types.js';

export interface CheckOutcome {
  type: string;
  status: 'PASSED' | 'FAILED' | 'NOT_APPLICABLE' | 'ERROR';
  severity: Severity;
  unit: Check['unit'];
  affected: AffectedItem[];
  skipped: { url: string; reason: string }[];
  note: string | null;
  extra: Record<string, unknown> | null;
}

/** Runs every check against the context. A check that throws is recorded as ERROR; the audit continues. */
export function runChecks(ctx: AuditContext, checks: Check[] = CHECKS): CheckOutcome[] {
  return checks.map((check) => {
    try {
      const r = check.run(ctx);
      return {
        type: check.type,
        status: r.notApplicable ? 'NOT_APPLICABLE' : r.affected.length ? 'FAILED' : 'PASSED',
        severity: check.severity,
        unit: check.unit,
        affected: r.affected,
        skipped: r.skipped ?? [],
        note: r.notApplicable ?? r.note ?? null,
        extra: r.extra ?? null,
      } satisfies CheckOutcome;
    } catch (err) {
      logger.error({ check: check.type, err }, 'Audit check failed');
      return { type: check.type, status: 'ERROR', severity: check.severity, unit: check.unit, affected: [], skipped: [], note: `Check failed: ${(err as Error).message}`.slice(0, 500), extra: null };
    }
  });
}
