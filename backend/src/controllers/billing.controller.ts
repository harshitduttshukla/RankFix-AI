import type { RequestHandler } from 'express';
import { billingService } from '../services/billing/billing.service.js';
import { publicCatalog } from '../services/billing/catalog.js';
import { BILLING_MESSAGES, billingStatus } from '../services/billing/config.js';
import { currentSubscription, resolveBillingOrganization } from '../services/billing/entitlements.js';
import { receiveWebhook } from '../services/billing/webhook.service.js';
import { AppError } from '../utils/errors.js';

const user = (req: Parameters<RequestHandler>[0]) => req.user!;

export const billingController = {
  /** Public: the pricing page reads plans, prices and listed features from here (no client-side price list). */
  plans: (async (_req, res) => {
    const status = billingStatus();
    res.set('Cache-Control', 'public, max-age=60');
    res.json({
      ...(await publicCatalog()),
      checkout: { enabled: status.enabled, autoRenewEnabled: status.autoRenewEnabled, mode: status.mode, message: status.reason ? BILLING_MESSAGES[status.reason] : null },
    });
  }) satisfies RequestHandler,

  subscription: (async (req, res) => {
    res.json(await billingService.subscription(user(req).id, res.locals.query?.organizationId));
  }) satisfies RequestHandler,

  usage: (async (req, res) => {
    res.json(await billingService.usage(user(req).id, res.locals.query?.organizationId));
  }) satisfies RequestHandler,

  payments: (async (req, res) => {
    res.json(await billingService.payments(user(req).id, res.locals.query?.organizationId));
  }) satisfies RequestHandler,

  receipt: (async (req, res) => {
    res.json(await billingService.receipt(user(req).id, res.locals.params.paymentId));
  }) satisfies RequestHandler,

  createOrder: (async (req, res) => {
    res.status(201).json(await billingService.createOrder(user(req), req.body));
  }) satisfies RequestHandler,

  createSubscription: (async (req, res) => {
    res.status(201).json(await billingService.createSubscription(user(req), req.body));
  }) satisfies RequestHandler,

  /** Manual renewal: a one-time order for the current plan (optionally switching interval). */
  renew: (async (req, res) => {
    const org = await resolveBillingOrganization(user(req).id, req.body.organizationId);
    const sub = await currentSubscription(org.organizationId);
    if (!sub || sub.source !== 'PURCHASE' || !sub.interval) throw new AppError('CONFLICT', 'There is no paid plan to renew. Choose a plan instead.');
    res.status(201).json(await billingService.createOrder(user(req), { organizationId: org.organizationId, planId: sub.planId, interval: req.body.interval ?? sub.interval }));
  }) satisfies RequestHandler,

  verifyPayment: (async (req, res) => {
    res.json(await billingService.verifyPayment(user(req).id, req.body));
  }) satisfies RequestHandler,

  cancel: (async (req, res) => {
    res.json(await billingService.cancel(user(req).id, req.body.organizationId));
  }) satisfies RequestHandler,

  resume: (async (req, res) => {
    res.json(await billingService.resume(user(req).id, req.body.organizationId));
  }) satisfies RequestHandler,

  changePlan: (async (req, res) => {
    res.json(await billingService.changePlan(user(req).id, req.body));
  }) satisfies RequestHandler,

  /** Raw body (Buffer) — mounted before the JSON parser so the signature is checked over the exact bytes received. */
  webhook: (async (req, res) => {
    const result = await receiveWebhook(req.body as Buffer, req.get('x-razorpay-signature'), req.get('x-razorpay-event-id'), { contentType: req.get('content-type'), contentEncoding: req.get('content-encoding'), log: req.log });
    res.json({ ok: true, duplicate: result.duplicate, status: result.status });
  }) satisfies RequestHandler,
};
