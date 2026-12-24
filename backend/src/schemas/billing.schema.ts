import { z } from 'zod';

const Interval = z.enum(['MONTH', 'YEAR']);
const PlanId = z.string().regex(/^[a-z][a-z0-9_-]{1,31}$/);
const Id = z.string().min(1).max(64);

/** The client names a plan and an interval only; amount and currency always come from the server. */
export const CheckoutBody = z.object({ organizationId: Id.optional(), planId: PlanId, interval: Interval }).strict();
export const RenewBody = z.object({ organizationId: Id.optional(), interval: Interval.optional() }).strict();
export const OrgBody = z.object({ organizationId: Id.optional() }).strict();
export const OrgQuery = z.object({ organizationId: Id.optional() });
export const ChangePlanBody = z.object({ organizationId: Id.optional(), planId: PlanId }).strict();

const RzpId = z.string().regex(/^[A-Za-z0-9_]{6,64}$/);
export const VerifyPaymentBody = z
  .object({
    razorpay_payment_id: RzpId,
    razorpay_signature: z.string().regex(/^[0-9a-fA-F]{64}$/),
    razorpay_order_id: RzpId.optional(),
    razorpay_subscription_id: RzpId.optional(),
  })
  .refine((b) => Boolean(b.razorpay_order_id) !== Boolean(b.razorpay_subscription_id), 'Send exactly one of razorpay_order_id or razorpay_subscription_id');

export const PaymentParams = z.object({ paymentId: Id });

// Admin
export const PlanFeatureParams = z.object({ planId: PlanId, featureKey: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/) });
export const PlanFeatureBody = z.object({ enabled: z.boolean().optional(), limit: z.number().int().min(0).max(1_000_000).nullable().optional() }).strict();
export const FeatureParams = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/) });
export const FeatureBody = z
  .object({ name: z.string().trim().min(2).max(80).optional(), description: z.string().trim().min(2).max(300).optional(), isEnabled: z.boolean().optional(), isPublic: z.boolean().optional(), isProductionReady: z.boolean().optional() })
  .strict();
export const PlanParams = z.object({ planId: PlanId });
export const PlanBody = z
  .object({ name: z.string().trim().min(2).max(40).optional(), tagline: z.string().trim().min(2).max(120).optional(), description: z.string().trim().min(2).max(300).optional(), isPublic: z.boolean().optional(), highlighted: z.boolean().optional() })
  .strict();
export const PriceBody = z.object({ planId: PlanId, interval: Interval, amountMinor: z.number().int().min(100).max(100_000_000) }).strict();
export const GrantBody = z
  .object({ organizationId: Id.optional(), email: z.string().email().optional(), planId: PlanId, days: z.number().int().min(1).max(366), note: z.string().trim().min(3).max(300) })
  .strict()
  .refine((b) => b.organizationId || b.email, 'Give an organization id or an owner email');
export const GrantParams = z.object({ subscriptionId: Id });
export const AdminListQuery = z.object({
  status: z.string().max(40).optional(),
  mode: z.enum(['TEST', 'LIVE']).optional(),
  take: z.coerce.number().int().min(1).max(1000).optional(),
});
