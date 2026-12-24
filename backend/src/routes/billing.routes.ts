import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { adminBillingController as admin } from '../controllers/admin-billing.controller.js';
import { billingController as c } from '../controllers/billing.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { requirePlatformAdmin } from '../middleware/platform-admin.middleware.js';
import { validate } from '../middleware/validation.middleware.js';
import { AppError } from '../utils/errors.js';
import {
  AdminListQuery, ChangePlanBody, CheckoutBody, FeatureBody, FeatureParams, GrantBody, GrantParams, OrgBody, OrgQuery, PaymentParams,
  PlanBody, PlanFeatureBody, PlanFeatureParams, PlanParams, PriceBody, RenewBody, VerifyPaymentBody,
} from '../schemas/billing.schema.js';

/** Per-user limit on payment actions (creating orders, verifying, cancelling). */
const billingActionLimiter = rateLimit({
  windowMs: 60_000,
  limit: process.env.NODE_ENV === 'test' ? 1000 : 15,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `billing:${req.user?.id ?? 'anon'}`,
  handler: (_req, _res, next) => next(new AppError('RATE_LIMITED', 'Too many billing requests. Wait a minute and try again.')),
});

/** Mounted at /api/billing (the webhook is mounted separately, before the JSON parser). */
export const billingRoutes = Router();

billingRoutes.get('/plans', c.plans);

billingRoutes.use(requireAuth);
billingRoutes.get('/subscription', validate({ query: OrgQuery }), c.subscription);
billingRoutes.get('/usage', validate({ query: OrgQuery }), c.usage);
billingRoutes.get('/payments', validate({ query: OrgQuery }), c.payments);
billingRoutes.get('/invoices', validate({ query: OrgQuery }), c.payments); // receipts are per payment
billingRoutes.get('/payments/:paymentId/receipt', validate({ params: PaymentParams }), c.receipt);
billingRoutes.post('/create-order', billingActionLimiter, validate({ body: CheckoutBody }), c.createOrder);
billingRoutes.post('/create-subscription', billingActionLimiter, validate({ body: CheckoutBody }), c.createSubscription);
billingRoutes.post('/renew', billingActionLimiter, validate({ body: RenewBody }), c.renew);
billingRoutes.post('/verify-payment', billingActionLimiter, validate({ body: VerifyPaymentBody }), c.verifyPayment);
billingRoutes.post('/cancel-subscription', billingActionLimiter, validate({ body: OrgBody }), c.cancel);
billingRoutes.post('/resume-subscription', billingActionLimiter, validate({ body: OrgBody }), c.resume);
billingRoutes.post('/change-plan', billingActionLimiter, validate({ body: ChangePlanBody }), c.changePlan);

/** Mounted at /api/admin/billing. Platform admins only; every change is audited. */
export const adminBillingRoutes = Router();
adminBillingRoutes.use(requireAuth, requirePlatformAdmin);
adminBillingRoutes.get('/', admin.overview);
adminBillingRoutes.put('/plans/:planId/features/:featureKey', validate({ params: PlanFeatureParams, body: PlanFeatureBody }), admin.updatePlanFeature);
adminBillingRoutes.patch('/plans/:planId', validate({ params: PlanParams, body: PlanBody }), admin.updatePlan);
adminBillingRoutes.patch('/features/:key', validate({ params: FeatureParams, body: FeatureBody }), admin.updateFeature);
adminBillingRoutes.post('/prices', validate({ body: PriceBody }), admin.setPrice);
adminBillingRoutes.post('/grants', validate({ body: GrantBody }), admin.grant);
adminBillingRoutes.post('/grants/:subscriptionId/revoke', validate({ params: GrantParams }), admin.revokeGrant);
adminBillingRoutes.get('/subscriptions', validate({ query: AdminListQuery }), admin.subscriptions);
adminBillingRoutes.get('/payments', validate({ query: AdminListQuery }), admin.payments);
adminBillingRoutes.get('/refunds', admin.refunds);
adminBillingRoutes.get('/webhooks', validate({ query: AdminListQuery }), admin.webhooks);
adminBillingRoutes.get('/audit-logs', validate({ query: AdminListQuery }), admin.auditLogs);
adminBillingRoutes.get('/revenue', validate({ query: AdminListQuery }), admin.revenue);
