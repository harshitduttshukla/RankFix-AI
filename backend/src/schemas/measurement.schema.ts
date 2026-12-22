import { z } from 'zod';
import { Id } from './project.schema.js';

export const MeasurementsQuery = z.object({
  websiteId: Id.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
