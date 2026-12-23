import { z } from 'zod';

export const StartFreeAuditBody = z.object({ url: z.string().trim().min(3).max(2000) });
export const FreeAuditParams = z.object({ id: z.string().min(10).max(40).regex(/^[a-z0-9]+$/) });
