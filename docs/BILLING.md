# Billing, plans and entitlements

RankFix sells four plans through Razorpay, in Indian rupees only. This document covers how billing works, how to run it in test mode, and how to change it safely.

Code: `backend/src/services/billing/`. Frontend: `rankfix_Ai_frontend/app/settings/billing`, `app/admin/billing` and `components/landing/pricing-plans.tsx`.

---

## 1. Plans and prices

| Plan | Monthly | Yearly | Yearly saving vs 12 × monthly |
|---|---|---|---|
| Free | ₹0 | ₹0 | – |
| Basic | ₹99 | ₹999 | ₹189 (15%) |
| Pro | ₹999 | ₹9,999 | ₹1,989 (16%) |
| Agency | ₹2,499 | ₹24,999 | ₹4,989 (16%) |

- Amounts are stored as integer paise (`amountMinor`), for example ₹999 is `99900`. Floats are never used for money.
- The pricing page computes savings from the two live prices and rounds the percentage down, so it never overstates.
- There are no fake "was" prices and no countdowns.
- Prices live in the database (`PlanPrice`), not in frontend code. The pricing page reads `GET /api/billing/plans`.
- These prices were set by the owner. Change them only with the owner's approval (see §17).

## 2. Limits per plan

| Feature (key) | Kind | Free | Basic | Pro | Agency |
|---|---|---|---|---|---|
| Free one-page check (`free_page_check`) | on/off | ✓ | ✓ | ✓ | ✓ |
| Projects (`projects`) | count | 1 | 3 | 10 | 30 |
| Websites (`websites`) | count | 1 | 3 | 10 | 30 |
| Site audits / month (`site_audits`) | quota | 4 | 20 | 60 | 150 |
| Pages per audit (`audit_max_pages`) | cap | 100 | 500 | 2,000 | 3,000 |
| Content crawls / month (`content_crawls`) | quota | 4 | 20 | 60 | 150 |
| Pages per crawl (`crawl_max_pages`) | cap | 100 | 500 | 1,000 | 2,000 |
| Search Console syncs / month (`gsc_syncs`) | quota | 8 | 60 | 240 | 600 |
| Search Console history days (`gsc_history_days`) | cap | 90 | 180 | 480 | 480 |
| Opportunity scans / month (`opportunity_scans`) | quota | 10 | 60 | 300 | 1,000 |
| CSV exports / month (`exports`) | quota | 10 | 100 | 500 | 2,000 |
| AI analysis and drafts (`ai_requests`) | quota | **never** | off | off | off |

- **Count limits** (projects, websites) are checked when something is created. Lowering a limit never deletes anything: an account above the limit keeps its data but can't add more.
- **Quotas** reset on the 1st of each calendar month (UTC). Yearly plans also get monthly quotas.
- **Caps** limit the size of one run.
- **Server ceilings.** The effective cap is `min(plan value, server ceiling)`. The ceilings are `CRAWLER_MAX_PAGES` (default 2000) and `AUDIT_MAX_PAGES` (default 3000). If you set a ceiling lower in `.env`, every plan above it is cut down to it.
- **Unlimited is not allowed.** Every limit is a whole number from 0 to 1,000,000.
- **What paid plans add.** Paid plans differ from Free only in capacity. Every working non-AI feature is on every plan. That is deliberate: Free keeps all working tools.

## 3. AI policy

AI features (opportunity analysis, re-analysis, draft regeneration, and the approval, apply and measure flow built on them) are unfinished. They are:

- **Off for everyone.** `AI_FEATURES_ENABLED=false` on the backend and `NEXT_PUBLIC_AI_FEATURES_ENABLED=false` on the frontend.
- **Never on the Free plan, even later.** This is enforced in four places:
  1. `featureUsable()` returns false for any AI feature on a free plan.
  2. `assertAiAllowed()` rejects free plans explicitly before any provider call.
  3. The admin API refuses to enable AI on Free (403).
  4. The database trigger `billing_no_ai_on_free_plan` blocks the row. It also blocks marking a plan free while it has AI enabled, and blocking a feature's `isAi` flag being turned off to get around this.
- **Not advertised anywhere.** No AI on the pricing cards, checkout, billing page, landing copy, structured data or footer. The landing page's timeline, approvals and fix-example sections are hidden while the flag is off. The opportunity page hides the Analyze and Regenerate buttons unless `aiAvailable` is true. Analyses that already exist are still shown, so no data is hidden.
- The AI code is kept, behind the flag. No new AI was built.

**Before** enabling AI later, all of these must hold:

1. The AI features are finished and tested.
2. Set `ai_requests` to production-ready (admin → Features).
3. Give each paid plan a limit above 0 (admin → Plans and limits).
4. Set `AI_FEATURES_ENABLED=true` on the backend and `NEXT_PUBLIC_AI_FEATURES_ENABLED=true` on the frontend, then redeploy the frontend.
5. Turn on "Shown on pricing" for the feature only when you want it marketed.

## 4. How the code is organised

```
services/billing/
  config.ts          billingStatus(): is checkout on, and why not; customer-safe messages
  periods.ts         month/year arithmetic (month-end safe), UTC usage months
  catalog.ts         plans, prices, features from the DB; featureUsable(); publicCatalog()
  entitlements.ts    current subscription, effective plan, limits; enforceCountLimit(); assertAiAllowed()
  usage.ts           consumeUsage() / releaseUsage() (atomic), usageSummary()
  billing.service.ts checkout, verification, fulfilment, cancel/resume/change plan, receipts
  webhook.service.ts webhook intake, idempotency, event handling, retries
  maintenance.ts     expiry, grace, abandoned checkouts, reconciliation, webhook retries (every 10 min)
  subscription-reconcile.ts  recovers automatic-renewal charges whose checkout callback and webhook were both missed
  admin.service.ts   admin changes (audited) and read-only reports
  provider/          PaymentProvider interface + Razorpay implementation (official SDK), HMAC helpers
```

The provider layer is an interface (`provider/types.ts`). Another gateway can be added without touching the billing logic.

## 5. Data model

All billing data is scoped to an **Organization**, which is the billing customer. Financial rows use `onDelete: Restrict`, so an organization with payments can't be deleted by accident.

| Model | Purpose |
|---|---|
| `Plan` | free, basic, pro, agency; rank (`sortOrder`), public/active/highlighted |
| `PlanPrice` | versioned price per plan and interval. One active version per plan+interval (partial unique index) |
| `PlanPriceProviderRef` | Razorpay plan id per price, per mode (test/live) |
| `Feature`, `PlanFeature` | what each plan includes and its limit |
| `Subscription` | an org's plan period: status, renewal mode, period, grace, scheduled change, snapshot of amount and currency |
| `PaymentOrder` | a one-time Razorpay order created by checkout |
| `Payment` | a Razorpay payment; unique per provider payment id; receipt number |
| `Refund` | a refund reported by Razorpay |
| `WebhookEvent` | every webhook, unique per Razorpay event id; payload stored with personal data removed |
| `UsageCounter`, `UsageRecord` | monthly usage per org and feature; one record per metered action (idempotency key) |
| `BillingAuditLog` | every billing change, by whom, before and after |

**Database guarantees:**

- CHECK constraints keep amounts, limits and usage non-negative, and keep period start before end.
- A paid subscription must have a price.
- An organization has at most one ACTIVE or PAST_DUE subscription (partial unique index).

**Migration:** `backend/prisma/migrations/20261224140728_billing`.

- It is additive: new tables, plus one new column `User.isPlatformAdmin` defaulting to false.
- It seeds the catalogue above.
- Existing users have no subscription row, which means Free. No data migration is needed.

## 6. Subscription lifecycle

| Action | What happens |
|---|---|
| **Buy (from Free)** | Checkout creates a Razorpay order for one period. Once the payment is captured and verified, an ACTIVE subscription starts now and runs one month or one year. |
| **Upgrade** | Starts immediately for a full new period at the new price. The old subscription is CANCELLED with reason "upgraded". **No proration:** the unused part is not credited. The customer is told this before paying. |
| **Downgrade** | Scheduled. The current plan stays until the period ends, then the lower plan applies (`scheduledPlanId` plus `cancelAtPeriodEnd`). With automatic renewal, the Razorpay subscription is cancelled at cycle end. |
| **Manual renewal** | Available from one period before the end. It pays for one more period, which starts at the current end, so time is never lost. At most one period can be paid ahead. |
| **Automatic renewal** | Only when `RAZORPAY_SUBSCRIPTIONS_ENABLED=true` and the plans are synced (§10). Each `subscription.charged` webhook extends the period. A period end is never moved backwards. |
| **Cancel** | Stops renewal. Access continues until the paid period ends, then the org is on Free. A manual-renewal plan can be resumed before then. A cancelled Razorpay mandate can't be restarted, so the customer subscribes again later. |
| **Failed automatic renewal** | PAST_DUE with a grace period of `BILLING_GRACE_DAYS` (default 3) after the period end. Paid access continues in grace. After grace the org is on Free. |
| **Expiry** | The org falls back to Free. **No data is deleted.** Anything above the Free limits keeps working; adding more is blocked until under the limit or upgraded. |
| **Refund** | Recorded from Razorpay's refund webhooks. A full refund ends access immediately when `BILLING_REFUND_REVOKES_ACCESS=true`. |
| **Complimentary plan** | An admin grants a plan for N days with a reason (PROMO source, no charge). It ends on its own. It is not allowed while a paid plan is active. |

**How cancellation looks at Razorpay.** With automatic renewal, RankFix calls Razorpay's cancel with `cancel_at_cycle_end: 1` and records the cancellation only after Razorpay confirms it.

What Razorpay documents:
- With `cancel_at_cycle_end`, the subscription's status "changes to `cancelled` only at the end of the current billing cycle".
- `has_scheduled_changes` and `change_scheduled_at` are described for scheduled plan updates. The docs don't say whether a cycle-end cancellation sets them.
- `subscription.cancelled` is sent when the subscription moves to the `cancelled` state.
- An email and SMS go out when the subscription moves to the `cancelled` state.
- Cancelling an already-cancelled subscription is refused with "Subscription is not cancellable in cancelled status". A cycle-end cancel in the final cycle is refused as well.

Seen in Test Mode (not stated in the docs):
- After a cycle-end cancel, the API and Dashboard still showed the subscription `active`, with its next `charge_at`, `has_scheduled_changes: false` and `change_scheduled_at: null`. Treat an active status with a next charge date as expected until the cycle ends, not as a failed cancellation.
- The customer received an SMS saying no further charges would be made right after the cancel request, not at cycle end.

How RankFix handles it:
- The request is serialized per subscription, so a repeat or a double click makes no second request.
- Razorpay's answer must be for the same subscription. An immediate cancel must come back `cancelled`.
- The two documented refusals above count as done only after a fetch confirms that no further charge can happen. Any other failure is shown as a failure, and nothing is recorded.
- A subscription is never changed through the other payment mode's Razorpay account.

After a new purchase or upgrade, the replaced automatic-renewal subscription is cancelled at Razorpay immediately. If that call fails, the maintenance job retries (this server's payment mode only, for 30 days, up to 25 per run) until Razorpay reports it cancelled. To match one cancellation with its subscription, run `npm run billing:reconcile-subscription -- sub_…` (read-only by default). It lists the audit entries with times, including `subscription.cancel_at_period_end` with the provider id and status. The API log also has "Subscription renewal stopped at Razorpay".

Access is evaluated from the stored period at each request (`currentSubscription()`), so it is correct even if the maintenance job is late. The job (every 10 minutes) tidies statuses.

## 7. Entitlements and usage metering

- Services call `getEntitlements(orgId)`, then:
  - `enforceCountLimit()` takes a per-org advisory lock and counts, so two parallel creates can't both slip past the limit.
  - `consumeUsage()` runs one conditional upsert: `INSERT … ON CONFLICT DO UPDATE … WHERE used + amount <= limit`. It runs in the same transaction that creates the job, so concurrent requests can't exceed the quota.
  - Each consumption has an idempotency key (`crawl:<id>`, `site_audit:<id>`, …), so a retry never charges twice.
- Usage is released when a job fails to enqueue or is cancelled before it starts.
- These are not metered:
  - detection that runs automatically after a Search Console sync
  - the recrawl that verifies an applied change
  - a sync requested while the same property is already syncing
- Errors:
  - `402 PLAN_LIMIT_REACHED` (with `feature`, `limit`, `used`, `planId` in the details)
  - `403 PLAN_FEATURE_UNAVAILABLE`

Where limits are enforced:

| Limit | Service |
|---|---|
| projects | `project.service.ts` |
| websites | `website.service.ts` |
| content crawls and crawl page cap | `crawl.service.ts` |
| site audits, audit page cap, exports | `site-audit.service.ts` |
| opportunity scans | `opportunity.service.ts` |
| Search Console syncs and history days | `gsc.service.ts`, `gsc-sync.service.ts` |
| AI | `opportunity-analysis.service.ts`, `review.service.ts` (also re-checked in the worker) |

## 8. API

Public: `GET /api/billing/plans` returns plans, prices, listed features and checkout availability.

Signed-in endpoints. Billing actions need the OWNER or ADMIN role; viewing the plan and usage needs any role. Actions are rate-limited to 15 a minute per user.

| Method | Path | |
|---|---|---|
| GET | `/api/billing/subscription` | plan, status, period, renewal, scheduled change, `aiAvailable`, features |
| GET | `/api/billing/usage` | used / limit per feature this month |
| GET | `/api/billing/payments` (alias `/invoices`) | payments with receipt numbers |
| GET | `/api/billing/payments/:id/receipt` | printable receipt data |
| POST | `/api/billing/create-order` | `{planId, interval}`: one-time checkout. Amount and currency always come from the server |
| POST | `/api/billing/create-subscription` | `{planId, interval}`: automatic-renewal checkout |
| POST | `/api/billing/renew` | manual renewal of the current plan |
| POST | `/api/billing/verify-payment` | Razorpay checkout result. Verified server-side |
| POST | `/api/billing/cancel-subscription` | stop renewal (access until period end) |
| POST | `/api/billing/resume-subscription` | undo a scheduled cancel/downgrade (manual renewal only) |
| POST | `/api/billing/change-plan` | `{planId}`: schedule a downgrade. Upgrades go through checkout |
| POST | `/api/billing/webhook` | Razorpay webhooks (raw body; no auth, no CSRF; signature required) |

Admin (platform admins only; everyone else gets 404): `/api/admin/billing`, plus `/plans/:id`, `/plans/:id/features/:key`, `/features/:key`, `/prices`, `/grants`, `/grants/:id/revoke`, `/subscriptions`, `/payments`, `/refunds`, `/webhooks`, `/audit-logs`, `/revenue`.

## 9. Payment flow and verification

1. The browser asks the backend for a checkout session. The backend creates the Razorpay order or subscription with the price from the database and returns the **public key id only**.
2. `checkout.js` opens. The customer pays on Razorpay. RankFix never sees card, UPI or bank details.
3. The browser posts `razorpay_payment_id`, `razorpay_signature` and the order or subscription id to `/verify-payment`.
4. The backend verifies the HMAC-SHA256 signature with the key secret:
   - orders: `order_id|payment_id`
   - subscriptions: `payment_id|subscription_id`
   The comparison is constant-time.
5. The backend fetches the payment from Razorpay and checks the order id, amount and currency.
6. It captures the payment if it is only authorized, and activates the plan only on a captured payment of the full price.
7. Fulfilment locks the order row (`FOR UPDATE`) and the organization (advisory lock). Verify, webhook and reconciliation can all arrive for the same payment, but the plan is granted exactly once.

Webhooks confirm the same payment independently, so a closed browser does not lose a purchase. A reconciliation job checks unpaid orders between 10 minutes and 3 days old with Razorpay.

### Subscription reconciliation

If the checkout callback fails and the webhook is lost or rejected, Razorpay still holds the charge. The maintenance job (every 10 minutes) asks Razorpay about:
- incomplete subscription checkouts older than 2 minutes, before any is marked abandoned (an incomplete checkout is abandoned after 24 hours only once Razorpay confirms it unpaid);
- automatic renewals whose period ended more than 15 minutes ago without a recorded charge, before they are marked past due or expired.

A charge is applied only when every check passes:
- same provider and payment mode;
- the subscription's notes name this organization and price;
- its Razorpay plan is the one linked to the price;
- the invoice belongs to this subscription and is paid in full;
- the payment is captured, has nothing refunded, and matches the amount and currency exactly;
- the payment is not already recorded anywhere.

"Active at Razorpay" alone grants nothing. Charges go through `applySubscriptionCharge()`, the row-locked, idempotent path the webhook uses, with the invoice's own billing period, so the period never moves backwards. Each run checks at most 25 subscriptions of each kind, oldest first, 250 ms apart, and stops at a 429.

When the checkout signature for a subscription does not verify, the request is still refused and recorded (`payment.signature_invalid`, with the reason but never the signature). The backend then runs the same reconciliation for that subscription, using our own key and the subscription id we stored. If Razorpay shows a verified captured charge, the plan activates. Nothing the browser sent is used to grant anything.

One subscription, by hand (a dry run unless `--apply` is given; it never creates anything at Razorpay):

```bash
cd backend
npm run billing:reconcile-subscription -- sub_XXXXXXXX           # shows the database, Razorpay, every check and the exact changes
npm run billing:reconcile-subscription -- sub_XXXXXXXX --apply   # applies them through the same verified path
```

## 10. Razorpay setup (Test Mode)

1. Razorpay Dashboard → switch to **Test Mode** → Account & Settings → API Keys → generate a key. The key id starts with `rzp_test_`.
2. Set on the backend:
   ```
   BILLING_ENABLED=true
   PAYMENT_MODE=test
   RAZORPAY_KEY_ID=rzp_test_…
   RAZORPAY_KEY_SECRET=…
   RAZORPAY_WEBHOOK_SECRET=…        # any long random string; the same value goes into the dashboard
   ```
3. Webhook (Dashboard → Webhooks → Add):
   - **URL:** `https://rankfix.vrumo.in/api/billing/webhooks/razorpay`. The frontend's `/api` rewrite forwards the body byte-for-byte to the API. The API also accepts the same path directly (`https://rankapi.tesoap.com/api/billing/webhooks/razorpay`) and the older `/api/billing/webhook`.
   - **Secret** is the same as `RAZORPAY_WEBHOOK_SECRET`.
   - **Events:**
     - `payment.authorized`, `payment.captured`, `payment.failed`
     - `order.paid`
     - `refund.created`, `refund.processed`, `refund.failed`
     - for automatic renewal: all `subscription.*` events
4. Restart the API and worker: `pm2 restart rankfix-api rankfix-worker`.
5. Test cards: Mastercard `5104 0600 0000 0008` or Visa `4718 6091 0820 4366`, any future expiry, any CVV. Test UPI: `success@razorpay`.

**Automatic renewal (Razorpay Subscriptions):**

1. The Subscriptions product must be enabled on the account. Without it, the API answers "requested URL was not found".
2. Create one plan per paid price in the dashboard: 6 plans, period monthly or yearly, interval 1, INR, amount exactly the price. Put their ids in `RAZORPAY_BASIC_MONTHLY_PLAN_ID` … `RAZORPAY_AGENCY_YEARLY_PLAN_ID`.
3. Run `cd backend && npm run billing:link-plans`. It fetches each plan from Razorpay (read-only) and checks the amount, currency, period and interval against the database price.
4. Run `npm run billing:link-plans -- --apply` to record the matching plans. This has to be done once per database (local, server) and again after a price change.
5. Set `RAZORPAY_SUBSCRIPTIONS_ENABLED=true` and restart.

`npm run billing:sync-plans` creates plans through the API instead. It skips any price whose `RAZORPAY_*_PLAN_ID` is set, so it can't duplicate dashboard plans.

If keys are missing, or the key prefix doesn't match `PAYMENT_MODE`, checkout stays off and customers see "Paid plans are not on sale yet. Everything on the Free plan keeps working." Free keeps working.

## 11. Webhooks: what is handled

| Event | Effect |
|---|---|
| `payment.authorized`, `payment.captured`, `order.paid` | settle the matching order (capture if needed, grant the plan once) |
| `payment.failed` | record the failure; the order stays payable |
| `subscription.activated`, `subscription.charged` | extend the period, only when a captured payment is included |
| `subscription.authenticated`, `updated`, `paused`, `resumed` | provider status only |
| `subscription.pending`, `halted` | PAST_DUE with grace |
| `subscription.cancelled`, `completed` | ends at period end (or expires if it never started) |
| `refund.*` | record the refund; a full refund can end access |

- **Signature.** HMAC-SHA256 of the raw request bytes with `RAZORPAY_WEBHOOK_SECRET`, compared in constant time before the body is parsed. A body re-serialised by a proxy fails the check.
- **Acknowledgement.** An event that can never be applied, such as an amount mismatch or an unknown order, is stored as FAILED with the reason and answered 200, so Razorpay doesn't retry it forever or disable the webhook. Nothing is granted.
- **Refund order.** A late `refund.created` never undoes a refund already marked processed or failed.
- **Idempotent.** Each event id is stored once. Repeats are acknowledged without re-processing.
- **Out-of-order safe.** Older events never overwrite newer state, and periods never move backwards.
- **Retries.** Failed events are retried every 10 minutes, up to 6 attempts.
- **Responses.** A bad signature gets 400 and is not stored. An event we don't handle is stored as IGNORED.

## 12. Receipts and GST

- Each captured payment gets a receipt number `RF-YYYYMMDD-XXXXXXXX` and a printable receipt page.
- Receipts are **never** GST tax invoices (`isTaxInvoice: false`). The page says so.
- Seller details come from `BILLING_SELLER_NAME`, `BILLING_SUPPORT_EMAIL` and `BILLING_SELLER_ADDRESS`. A GSTIN is printed only if `BILLING_GSTIN` is set.
- Proper GST invoicing would need valid GST registration plus work this release does not include: tax calculation, place of supply, invoice series. Prices are charged exactly as listed.

## 13. Admin

1. Make someone a platform admin. This must run on the server; there is no default admin and no UI to grant it:
   ```
   cd backend && npm run billing:make-admin -- someone@example.com        # --revoke to remove
   ```
2. They see **Admin → Billing admin** in the app. Tabs:
   - plans and limits
   - prices (with version history and Razorpay plan ids)
   - features
   - complimentary plans
   - subscriptions
   - payments and refunds
   - webhook events
   - audit log
   - revenue (captured minus refunded, per month, test and live kept apart)

## 14. Changing limits

Use Admin → Plans and limits: edit the number, then Save. Each change is audited and takes effect on the next request; there is no deploy.

- Lowering a limit never deletes data.
- To raise a page cap above the server ceiling, also raise `CRAWLER_MAX_PAGES` or `AUDIT_MAX_PAGES`.

## 15. Changing prices (owner approval required)

1. Admin → Prices → New price version → pick a plan and interval, enter rupees → Review → Confirm.
2. The old version is retired and the new one is used for new purchases and manual renewals.
3. Periods already paid are never changed.
4. With automatic renewal:
   - Existing Razorpay subscriptions keep their original plan price.
   - Run `npm run billing:sync-plans` so new subscriptions use a Razorpay plan with the new price.
5. The pricing page updates on its own; it caches for 60 seconds.

## 16. Switching to live payments (owner only)

Do this only after Razorpay KYC is approved and the legal pages are complete. Nobody else should do it on the owner's behalf.

1. Fill in the legal-page variables on Vercel (§19) and review the text with a lawyer.
2. Razorpay Dashboard → Live Mode → generate live keys and create a live webhook. Use the same URL, a new secret, and the same events.
3. On the server:
   - set `PAYMENT_MODE=live`
   - set the live `RAZORPAY_KEY_ID` (`rzp_live_…`), `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`
   - set the seller details
   - restart
4. For automatic renewal, run `npm run billing:sync-plans -- --live`. The `--live` flag is required as a safety check.
5. Make one small real purchase, check it in Razorpay and in Admin → Payments, then refund it from the Razorpay Dashboard.

Test and live records are kept apart (`mode` on every payment, order and subscription).

- A purchased subscription grants access only while the server runs in the mode it was bought in. On a live server, Test Mode subscriptions are ignored; complimentary plans have no mode.
- A test order can't be verified by a live server.
- Test webhooks are signed with the test webhook secret, so a live server rejects them.

## 17. International payments

International payments are off. `INTERNATIONAL_PAYMENTS_ENABLED=true` is refused at startup.

Enabling them would need all of the following:

1. Razorpay's international approval.
2. Multi-currency prices, which are new `PlanPrice` rows per currency.
3. Currency selection at checkout.
4. Tax handling for exports.
5. Removing the INR-only rules (`BILLING_CURRENCY` in `config.ts`, price creation in `admin.service.ts`).

## 18. Environment variables

Backend (`backend/.env.example`, `deploy/env.production.example`):

| Variable | Default | |
|---|---|---|
| `BILLING_ENABLED` | false | master switch for checkout |
| `PAYMENT_PROVIDER` | razorpay | |
| `PAYMENT_MODE` | test | `test` or `live`; must match the key prefix |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` | – | secret values: never commit, never send to the frontend, never logged |
| `RAZORPAY_SUBSCRIPTIONS_ENABLED` | false | automatic renewal |
| `RAZORPAY_BASIC_MONTHLY_PLAN_ID` … `RAZORPAY_AGENCY_YEARLY_PLAN_ID` | – | the six dashboard plans; recorded with `npm run billing:link-plans -- --apply` |
| `INTERNATIONAL_PAYMENTS_ENABLED` | false | must stay false |
| `AI_FEATURES_ENABLED` | false | unfinished AI stays off |
| `BILLING_GRACE_DAYS` | 3 | grace after a failed automatic renewal |
| `BILLING_REFUND_REVOKES_ACCESS` | true | a full refund ends access |
| `BILLING_SELLER_NAME` / `BILLING_SUPPORT_EMAIL` / `BILLING_SELLER_ADDRESS` / `BILLING_GSTIN` | – | shown on receipts |
| `CRAWLER_MAX_PAGES` / `AUDIT_MAX_PAGES` | 2000 / 3000 | server ceilings over plan caps |

Frontend (`rankfix_Ai_frontend/.env.example`):

- `NEXT_PUBLIC_AI_FEATURES_ENABLED`
- the legal-page details (§19)

## 19. Legal pages

The pages are `/terms`, `/privacy`, `/refund-policy`, `/cancellation-policy`, `/digital-delivery` and `/contact`. They are linked in the footer and listed in the sitemap.

- Nothing is invented. Business name, address, phone, support email, grievance officer, governing law, hosting providers, data retention, **refund terms** and the last-updated date all come from `NEXT_PUBLIC_*` variables.
- Anything missing shows as a highlighted [placeholder], and the page carries a "Draft" notice.
- The refund window and eligibility are the owner's decision.
- Statements about how billing works (cancel at period end, no proration, data kept on Free, Razorpay processing) match the implementation.

## 20. Security notes

- Secrets exist only in backend env. The browser receives the key id only. The `.env` files are git-ignored.
- Webhook bodies are verified over the raw bytes before parsing. Stored payloads have card, email, contact, VPA, bank and token fields removed.
- Checkout bodies are strict schemas. The client cannot send an amount, currency or price id.
- Every billing route checks organization membership and role. Admin routes check `isPlatformAdmin` in the database on every request and answer 404 otherwise. There are no hardcoded admins.
- Payment endpoints are rate-limited per user. The webhook is covered by the global limiter.
- Every state change writes `BillingAuditLog`.

## 21. Tests

Run: `cd backend && npx vitest run`.

- `test/billing.test.ts` (38 integration tests against a real Postgres, Razorpay replaced by a fake that uses the real signature code) covers:
  - plans and pricing
  - Free entitlements and limits, including concurrent creates and quota races
  - monthly quotas on yearly plans
  - the AI rules (API, admin and database trigger)
  - checkout amount tampering
  - signature verification
  - duplicate, redelivered and out-of-order webhooks
  - upgrade, downgrade, cancel, renewal and expiry
  - full and partial refunds
  - reconciliation
  - automatic renewal, including the grace period after a failed renewal
  - admin authorization and the audit log
  - promotional grants
  - checkout with billing off
- `test/billing-razorpay.test.ts` (10 tests) covers:
  - linking the six dashboard plans without creating any
  - refusing mismatched or missing plans
  - subscription checkout with the configured plan
  - the dashboard webhook URL with raw-body signatures
  - every configured event type delivered out of order and again as duplicates
  - acknowledgement of events that can't be applied
  - test/live isolation
  - forged checkout responses and webhooks
  - Free limits
  - subscription cancellation
- `test/billing-reconcile.test.ts` (17 tests) covers:
  - missed first charges and renewals recovered without checkout or webhook
  - abandonment only after Razorpay confirms an unpaid checkout
  - "active at Razorpay" alone granting nothing
  - wrong amount, currency, partial invoice, refunded or uncaptured payments
  - invalid checkout signatures
  - cross-tenant access, test/live isolation, payments recorded elsewhere
  - out-of-order cycles
  - concurrent verify, webhook and reconciliation
  - provider errors and rate limits
  - raw-body webhook signatures
  - signatures kept out of logs
- `test/billing-signatures.test.ts` (8 tests) covers:
  - valid and invalid checkout signatures and what the diagnostics record (never the signature or a secret)
  - webhook rejection reasons in the log
  - redelivery and concurrent delivery of one event (applied once)
  - renewal, cancellation and refund events
  - the configuration check
- `test/billing-cancel.test.ts` (10 tests) covers:
  - cancel at cycle end with access to the period end, then expiry to Free
  - provider failures that record nothing, then a retry
  - an answer for the wrong subscription
  - repeated and concurrent cancels (one request)
  - "already cancelled" and "final cycle" refusals
  - downgrades
  - retrying the cancellation of a subscription replaced by an upgrade, including one whose period had lapsed
  - never using one payment mode's Razorpay account for another mode's subscription
- `test/billing-unit.test.ts` covers:
  - month-end period arithmetic
  - Razorpay signature formulas
  - webhook parsing
  - payload redaction
  - checkout configuration states
  - the AI usability rules

## 22. Troubleshooting

| Symptom | Check |
|---|---|
| "Paid plans are not on sale yet" | `BILLING_ENABLED`, all three Razorpay values, key prefix matches `PAYMENT_MODE`; restart |
| Paid but plan not active | Admin → Webhooks (failed events and their error), Admin → Payments; reconciliation runs every 10 min (is the worker running?); for one subscription, `npm run billing:reconcile-subscription -- sub_… ` shows why |
| "We could not verify this payment" after a subscription checkout | the audit log entry `payment.signature_invalid` records the reason; the plan still activates if Razorpay holds a verified charge (immediately, or on the next maintenance run) |
| Webhook 403 "Missing CSRF token" | the deployed API is an old version without the billing routes: deploy, then restart |
| create-subscription says automatic renewal is not set up | run `npm run billing:link-plans -- --apply` on that server's database |
| Webhook 503 | payments are not configured on the server (Razorpay retries later) |
| Webhook 400 | the webhook secret differs between the dashboard and `.env`, or a proxy rewrote the body (the URL must go straight to the API). The API log line "Rejected webhook with an invalid signature" gives `reason`, `event.ageSeconds` (an old age means a retry of an event sent before a secret change: Razorpay signs retries with the old secret, so only new events will pass), `bodySha256` (compare with the payload in the Dashboard), `signedWithKeySecret`, and the fingerprint of the secret in use |
| Checkout "could not verify" but the API works | `payment.signature_invalid` in the audit log: `signedReversed`, `signedAsInvoiceOrder` and `signedWithWebhookSecret` all false means Razorpay signed with a key secret this server does not have. That happens when the key secret was regenerated (with the 24-hour overlap the old secret keeps authenticating API calls). Put the current secret in `.env` and restart |
| Not sure which values the server runs with | `npm run billing:check-config` on the server: key id, secret lengths, fingerprints, whether PM2's saved environment overrides `.env`, `#` truncation, and an API check. `npm run billing:check-config -- --fingerprint` fingerprints a value you paste, for comparison |
| "requested URL was not found" on create-subscription | the Subscriptions product is not enabled on the Razorpay account |
| 402 PLAN_LIMIT_REACHED | expected: the plan's limit; see Settings → Billing → Usage |
