import type { PaymentStatus, SubscriptionStatus, WebhookEventStatus } from '@prisma/client';
import type { RequestHandler } from 'express';
import { adminBillingService as svc } from '../services/billing/admin.service.js';

const q = (res: Parameters<RequestHandler>[1]) => (res.locals.query ?? {}) as { status?: string; mode?: 'TEST' | 'LIVE'; take?: number };
const p = (res: Parameters<RequestHandler>[1]) => res.locals.params;

export const adminBillingController = {
  overview: (async (_req, res) => res.json(await svc.overview())) satisfies RequestHandler,
  updatePlanFeature: (async (req, res) => res.json(await svc.updatePlanFeature(req.user!.id, p(res).planId, p(res).featureKey, req.body))) satisfies RequestHandler,
  updateFeature: (async (req, res) => res.json(await svc.updateFeature(req.user!.id, p(res).key, req.body))) satisfies RequestHandler,
  updatePlan: (async (req, res) => res.json(await svc.updatePlan(req.user!.id, p(res).planId, req.body))) satisfies RequestHandler,
  setPrice: (async (req, res) => res.status(201).json(await svc.setPrice(req.user!.id, req.body))) satisfies RequestHandler,
  grant: (async (req, res) => res.status(201).json(await svc.grantPromo(req.user!.id, req.body))) satisfies RequestHandler,
  revokeGrant: (async (req, res) => res.json(await svc.revokePromo(req.user!.id, p(res).subscriptionId))) satisfies RequestHandler,
  subscriptions: (async (_req, res) => res.json({ items: await svc.subscriptions({ status: q(res).status as SubscriptionStatus | undefined, take: q(res).take }) })) satisfies RequestHandler,
  payments: (async (_req, res) => res.json({ items: await svc.payments({ status: q(res).status as PaymentStatus | undefined, mode: q(res).mode, take: q(res).take }) })) satisfies RequestHandler,
  refunds: (async (_req, res) => res.json({ items: await svc.refunds() })) satisfies RequestHandler,
  webhooks: (async (_req, res) => res.json({ items: await svc.webhooks({ status: q(res).status as WebhookEventStatus | undefined, take: q(res).take }) })) satisfies RequestHandler,
  auditLogs: (async (_req, res) => res.json({ items: await svc.auditLogs(q(res).take) })) satisfies RequestHandler,
  revenue: (async (_req, res) => res.json(await svc.revenue(q(res).mode ?? 'LIVE'))) satisfies RequestHandler,
};
