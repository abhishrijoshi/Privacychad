import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type {
  BillingByokCheckoutRequest,
  BillingCheckoutRequest,
  BillingPlanPayment,
  BillingPrice,
  BillingProvider,
  BillingSubscriptionSnapshot,
  BillingSubscriptionStatus,
} from "@rakazo/adapter-kit";
import { BILLING_PROVIDER_PAGES_PATH, BillingCheckoutCompletedError } from "@rakazo/adapter-kit";
import type { ByokTier } from "@rakazo/contracts";
import {
  BYOK_TIERS,
  ByokTierSchema,
  PLAN_CURRENCY,
  sandboxAllowanceHours,
} from "@rakazo/contracts";
import { readBoundedJsonResponse } from "@rakazo/core";
import { z } from "zod";
import {
  holdsBillingSubscription,
  pickBillingSubscription,
} from "../../../billing/subscription-choice.js";

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const PAGE_SIZE = 100;
/** Monthly cycles a subscription runs before it completes: ten years. */
const TOTAL_CYCLES = 120;
/** How long a checkout can still be paid. */
const CHECKOUT_TTL_SECONDS = 24 * 60 * 60;
/** How long a link to the billing page works. */
const MANAGE_TTL_SECONDS = 60 * 60;
const MAX_FORM_BYTES = 4096;
/** Statuses after which a subscription never charges again. */
const ENDED = new Set(["cancelled", "completed", "expired"]);

/** Note keys on Razorpay plans and subscriptions. */
const NOTE = {
  customer: "privacychad_customer",
  plan: "privacychad_plan",
  tier: "privacychad_tier",
  amount: "privacychad_amount",
  success: "privacychad_success",
  cancel: "privacychad_cancel",
} as const;

interface RazorpayBillingConfig {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  /** The web origin, which proxies `/api` to this server. */
  publicUrl: string;
  apiBase?: string;
  fetch?: typeof fetch;
  now?: () => number;
}

const notesSchema = z
  .union([z.record(z.string(), z.unknown()), z.array(z.unknown())])
  .transform((notes) => (Array.isArray(notes) ? {} : notes))
  .optional()
  .transform((notes) => notes ?? {});

const subscriptionSchema = z.object({
  id: z.string().min(1),
  plan_id: z.string(),
  status: z.string(),
  current_start: z.number().nullish(),
  current_end: z.number().nullish(),
  ended_at: z.number().nullish(),
  created_at: z.number(),
  payment_method: z.string().nullish(),
  notes: notesSchema,
});
type RazorpaySubscription = z.infer<typeof subscriptionSchema>;

const collection = <T extends z.ZodType>(item: T) =>
  z.object({ count: z.number(), items: z.array(item) });

const planSchema = z.object({
  id: z.string().min(1),
  period: z.string(),
  interval: z.number(),
  item: z.object({ amount: z.number(), currency: z.string() }),
  notes: notesSchema,
});

const invoiceSchema = z.object({
  id: z.string(),
  status: z.string(),
  amount_paid: z.number().nullish(),
  paid_at: z.number().nullish(),
  billing_end: z.number().nullish(),
  payment_id: z.string().nullish(),
  subscription_id: z.string().nullish(),
});

const paymentSchema = z.object({
  amount_refunded: z.number().nullish(),
  invoice_id: z.string().nullish(),
});

const errorSchema = z.object({
  error: z.object({ description: z.string().optional(), code: z.string().optional() }),
});

class RazorpayRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "RazorpayRequestError";
  }
}

/**
 * Own-key plans billed through Razorpay Subscriptions, in rupees, monthly. Razorpay has no
 * customer object a subscription is created under and no hosted billing portal, so a customer is
 * an id this adapter makes up and writes into each subscription's notes, and checkout and plan
 * management are pages served under `BILLING_PROVIDER_PAGES_PATH`. Cancelling ends the
 * subscription in Razorpay at once, so it charges nothing more, and the plan keeps access until
 * the end of the period its paid invoices cover.
 */
export class RazorpayBillingProvider implements BillingProvider {
  private readonly config: RazorpayBillingConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly apiBase: string;
  private readonly now: () => number;
  private readonly plans = new Map<string, string>();

  constructor(config: RazorpayBillingConfig) {
    this.config = config;
    this.fetchImpl = config.fetch ?? fetch;
    this.apiBase = config.apiBase ?? "https://api.razorpay.com";
    this.now = config.now ?? Date.now;
  }

  describe() {
    return {
      id: "razorpay",
      contractVersion: "1",
      adapterVersion: "0.1.0",
      // `modelCredits` is what turns on own-key plans and their access. Credits themselves are never
      // sold here: there is no `createCreditCheckout`, so no app offers them.
      capabilities: { trials: false, portal: true, modelCredits: true },
    };
  }

  async getPrice(): Promise<BillingPrice> {
    throw new Error("Razorpay bills own-key plans only");
  }

  async createCustomer(_input: { email: string; organizationId: string }) {
    return { customerId: `pcus_${randomUUID().replaceAll("-", "")}` };
  }

  async createCheckout(_input: BillingCheckoutRequest): Promise<{ id: string; url: string }> {
    throw new Error("Razorpay bills own-key plans only");
  }

  async createByokCheckout(input: BillingByokCheckoutRequest) {
    if ((input.interval ?? "month") !== "month") throw new Error("Razorpay plans bill monthly");
    await this.expireOpenCheckouts(input.customerId);
    const subscriptions = await this.listSubscriptions(input.customerId);
    if (subscriptions.some((s) => holdsBillingSubscription(this.status(s).status)))
      throw new BillingCheckoutCompletedError();
    const tier = input.tier ?? "standard";
    const subscription = subscriptionSchema.parse(
      await this.request("POST", "/v1/subscriptions", {
        plan_id: await this.plan(tier, input.amountCents),
        // A once-only tier is one paid month that ends by itself.
        total_count: BYOK_TIERS[tier].once ? 1 : TOTAL_CYCLES,
        quantity: 1,
        customer_notify: true,
        expire_by: Math.floor(this.now() / 1000) + CHECKOUT_TTL_SECONDS,
        notes: {
          [NOTE.customer]: input.customerId,
          [NOTE.tier]: tier,
          [NOTE.amount]: String(input.amountCents),
          [NOTE.success]: input.successUrl,
          [NOTE.cancel]: input.cancelUrl,
        },
      }),
    );
    return { id: subscription.id, url: this.pageUrl(`checkout/${subscription.id}`) };
  }

  /** Plans are found by their notes, so one is created per tier and price, once. */
  private async plan(tier: ByokTier, amount: number): Promise<string> {
    const key = `${tier}_${amount}`;
    const cached = this.plans.get(key);
    if (cached) return cached;
    for (let skip = 0; ; skip += PAGE_SIZE) {
      const page = collection(planSchema).parse(
        await this.request("GET", `/v1/plans?count=${PAGE_SIZE}&skip=${skip}`),
      );
      const found = page.items.find(
        (plan) =>
          plan.notes[NOTE.plan] === key &&
          plan.period === "monthly" &&
          plan.interval === 1 &&
          plan.item.amount === amount &&
          plan.item.currency.toLowerCase() === PLAN_CURRENCY,
      );
      if (found) {
        this.plans.set(key, found.id);
        return found.id;
      }
      if (page.items.length < PAGE_SIZE) break;
    }
    const created = planSchema.parse(
      await this.request("POST", "/v1/plans", {
        period: "monthly",
        interval: 1,
        item: {
          name: `privacychad ${BYOK_TIERS[tier].name}`,
          amount,
          currency: PLAN_CURRENCY.toUpperCase(),
        },
        notes: { [NOTE.plan]: key },
      }),
    );
    this.plans.set(key, created.id);
    return created.id;
  }

  async expireOpenCheckouts(customerId: string): Promise<void> {
    for (const subscription of await this.listSubscriptions(customerId))
      if (subscription.status === "created") await this.expireCheckout(subscription.id);
  }

  async expireCheckout(id: string): Promise<void> {
    // A subscription nobody paid for may not be cancellable; the checkout page refuses one
    // that is no longer the customer's newest open checkout, so it cannot be paid either way.
    try {
      await this.request("POST", `/v1/subscriptions/${encodeURIComponent(id)}/cancel`, {
        cancel_at_cycle_end: false,
      });
    } catch (error) {
      if (!(error instanceof RazorpayRequestError) || error.status >= 500) throw error;
    }
  }

  async createPortal(input: { customerId: string; returnUrl: string }) {
    const expires = Math.floor(this.now() / 1000) + MANAGE_TTL_SECONDS;
    const query = new URLSearchParams({
      c: input.customerId,
      r: input.returnUrl,
      e: String(expires),
    });
    query.set("s", this.sign(query));
    return { url: this.pageUrl(`manage?${query}`) };
  }

  async getCustomerSubscription(customerId: string): Promise<BillingSubscriptionSnapshot | null> {
    const subscriptions = (await this.listSubscriptions(customerId)).filter(
      (s) => s.status !== "created" && s.status !== "expired",
    );
    const paid = await Promise.all(
      subscriptions.map(async (subscription) => ({
        subscription,
        invoices: await this.paidInvoices(subscription.id),
      })),
    );
    const chosen = pickBillingSubscription(
      // A checkout that was never paid and then closed is not a plan the customer had.
      paid
        .filter(
          ({ subscription, invoices }) => invoices.length > 0 || !ENDED.has(subscription.status),
        )
        .map(({ subscription, invoices }) => ({
          subscription,
          invoices,
          ...this.status(subscription, invoices),
          created: subscription.created_at,
        })),
    );
    if (!chosen) return null;
    return this.snapshot(chosen.subscription, chosen.invoices);
  }

  async updateSeats(_customerId: string, _seats: number): Promise<void> {}

  async cancelCustomerSubscriptions(customerId: string): Promise<void> {
    await this.cancelLive(customerId);
  }

  async endByokPlans(customerId: string): Promise<void> {
    await this.cancelLive(customerId);
  }

  private async cancelLive(customerId: string) {
    for (const subscription of await this.listSubscriptions(customerId)) {
      if (subscription.status === "created") await this.expireCheckout(subscription.id);
      else if (
        ["authenticated", "active", "pending", "halted", "paused"].includes(subscription.status)
      )
        await this.request(
          "POST",
          `/v1/subscriptions/${encodeURIComponent(subscription.id)}/cancel`,
          { cancel_at_cycle_end: false },
        );
    }
  }

  async customerForPayment(paymentId: string): Promise<string | null> {
    const { invoice_id: invoiceId } = await this.payment(paymentId);
    if (!invoiceId) return null;
    const invoice = invoiceSchema.parse(
      await this.request("GET", `/v1/invoices/${encodeURIComponent(invoiceId)}`),
    );
    const subscription =
      invoice.subscription_id && (await this.fetchSubscription(invoice.subscription_id));
    const customerId = subscription ? subscription.notes[NOTE.customer] : null;
    return typeof customerId === "string" && customerId ? customerId : null;
  }

  async listPlanPayments(customerId: string, since: Date): Promise<BillingPlanPayment[]> {
    const payments: BillingPlanPayment[] = [];
    for (const subscription of await this.listSubscriptions(customerId))
      for (const invoice of await this.paidInvoices(subscription.id)) {
        if (!invoice.paid_at || invoice.paid_at * 1000 < since.getTime()) continue;
        const refunded = invoice.payment_id
          ? ((await this.payment(invoice.payment_id)).amount_refunded ?? 0)
          : 0;
        const left = (invoice.amount_paid ?? 0) - refunded;
        payments.push({
          invoiceId: invoice.id,
          amountCents: Math.max(0, left),
          currency: PLAN_CURRENCY,
          createdAt: new Date(invoice.paid_at * 1000),
          reversed: left <= 0,
        });
      }
    return payments;
  }

  private async payment(id: string) {
    return paymentSchema.parse(await this.request("GET", `/v1/payments/${encodeURIComponent(id)}`));
  }

  parseWebhook(rawBody: string, headers: Headers) {
    const signature = headers.get("x-razorpay-signature");
    if (!signature || !this.verify(this.config.webhookSecret, rawBody, signature)) return null;
    const event = z
      .object({
        event: z.string(),
        payload: z
          .object({
            subscription: z.object({ entity: z.object({ notes: notesSchema }) }).optional(),
            refund: z.object({ entity: z.object({ payment_id: z.string() }) }).optional(),
          })
          .optional(),
      })
      .safeParse(parseJson(rawBody));
    if (!event.success) return "ignored";
    const refund = event.data.payload?.refund;
    if (event.data.event === "refund.processed" && refund)
      return { paymentId: refund.entity.payment_id };
    if (!event.data.event.startsWith("subscription.")) return "ignored";
    const customerId = event.data.payload?.subscription?.entity.notes[NOTE.customer];
    return typeof customerId === "string" && customerId ? { customerId } : "ignored";
  }

  async handlePage(request: Request): Promise<{ response: Response; customerId?: string }> {
    const url = new URL(request.url);
    const path = url.pathname.slice(BILLING_PROVIDER_PAGES_PATH.length + 1);
    const checkout = /^checkout\/(sub_[A-Za-z0-9]+)$/.exec(path)?.[1];
    if (checkout && request.method === "GET")
      return { response: await this.checkoutPage(checkout) };
    if (path === "manage" && request.method === "GET")
      return { response: await this.managePage(url.searchParams) };
    if (path === "manage" && request.method === "POST") return this.cancelFromPage(request);
    return { response: new Response("Not found", { status: 404 }) };
  }

  private async checkoutPage(id: string): Promise<Response> {
    const subscription = await this.fetchSubscription(id);
    const customerId = subscription?.notes[NOTE.customer];
    if (!subscription || typeof customerId !== "string")
      return page(
        "Checkout not found",
        `${heading("Checkout not found")}<p>This payment link doesn't exist. Open Billing in privacychad to start again.</p>`,
        { status: 404 },
      );
    const done = stringNote(subscription, NOTE.success) ?? this.config.publicUrl;
    const back = stringNote(subscription, NOTE.cancel) ?? this.config.publicUrl;
    // Only the customer's newest unpaid checkout can be paid, so an older link never starts a
    // second subscription.
    const others = await this.listSubscriptions(customerId);
    const newest = others
      .filter((s) => s.status === "created")
      .sort((a, b) => b.created_at - a.created_at)[0];
    if (
      subscription.status !== "created" ||
      newest?.id !== id ||
      others.some((s) => s.id !== id && holdsBillingSubscription(this.status(s).status))
    )
      return page(
        "Checkout closed",
        `${heading("This checkout has closed")}
<p class="muted">It was paid, replaced by a newer one, or expired. Nothing more will be charged through it.</p>
<div class="actions"><a class="button primary" href="${escapeHtml(back)}">Back to privacychad</a></div>`,
      );
    const tier = ByokTierSchema.safeParse(subscription.notes[NOTE.tier]).data ?? "standard";
    const terms = BYOK_TIERS[tier];
    const amount = Number(subscription.notes[NOTE.amount]);
    const charge = Number.isSafeInteger(amount) && amount > 0 ? rupees(amount) : null;
    const price = charge && `${charge}${terms.once ? "" : " / month"}`;
    const options = {
      key: this.config.keyId,
      subscription_id: id,
      name: "privacychad",
      description: `${terms.name} plan, monthly`,
      theme: { color: "#1c1c1c" },
    };
    const summary = planSummary(terms.name, price, terms);
    return page(
      "Checkout",
      `<section id="ready">
${heading(`Subscribe to ${terms.name}`)}
${summary}
<p class="muted">${terms.once ? "One month, once per account. It doesn't renew, so you're never charged again for it." : "Renews monthly until you cancel. Cancel anytime from Billing."}</p>
<div class="actions"><button id="pay" class="button primary" type="button">${charge ? `Pay ${escapeHtml(charge)}` : "Pay now"}</button><a class="button" href="${escapeHtml(back)}">Back to plans</a></div>
</section>
<section id="paid" hidden>
${heading("Payment received")}
<p class="muted">Your ${escapeHtml(terms.name)} plan is starting. Taking you back to privacychad…</p>
<div class="actions"><a class="button primary" href="${escapeHtml(done)}">Continue</a></div>
</section>
<section id="failed" hidden>
<div class="status error" role="alert"><strong>Payment failed</strong><span id="reason">The payment didn't go through.</span></div>
${heading("Your plan hasn't started")}
<p class="muted">Try again with the same or another payment method, or pick a different plan. If money left your account, your bank returns it automatically, usually within 5–7 working days.</p>
<div class="actions"><button id="retry" class="button primary" type="button">Try again</button><a class="button" href="${escapeHtml(back)}">Choose another plan</a></div>
</section>
<section id="unavailable" hidden>
<div class="status error" role="alert"><strong>Couldn't load the payment window</strong><span>Check your connection or turn off content blockers for this page, then reload.</span></div>
<div class="actions"><a class="button primary" href="">Reload</a><a class="button" href="${escapeHtml(back)}">Back to plans</a></div>
</section>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
const options = ${scriptJson(options)};
const done = ${scriptJson(done)};
const show = (name) => {
  for (const section of document.querySelectorAll("section")) section.hidden = section.id !== name;
};
let failure = null;
options.handler = () => {
  show("paid");
  setTimeout(() => location.assign(done), 1500);
};
options.modal = { ondismiss: () => show(failure ? "failed" : "ready") };
const open = () => {
  if (typeof Razorpay !== "function") return show("unavailable");
  failure = null;
  const checkout = new Razorpay(options);
  checkout.on("payment.failed", (response) => {
    failure = response && response.error;
    const reason = failure && failure.description;
    if (reason) document.getElementById("reason").textContent = reason;
    show("failed");
  });
  checkout.open();
};
document.getElementById("pay").addEventListener("click", open);
document.getElementById("retry").addEventListener("click", open);
open();
</script>`,
      {
        // Razorpay's checkout script loads its own frames, styles, images and requests.
        policy:
          "default-src 'none'; script-src https://checkout.razorpay.com 'unsafe-inline'; frame-src https://*.razorpay.com; connect-src https://*.razorpay.com; img-src https: data:; style-src 'unsafe-inline' https://*.razorpay.com; font-src https://*.razorpay.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      },
    );
  }

  private async managePage(params: URLSearchParams): Promise<Response> {
    const link = this.verifiedLink(params);
    if (!link) return expiredLink();
    const plan = await this.getCustomerSubscription(link.customerId);
    const back = `<a class="button" href="${escapeHtml(link.returnUrl)}">Back to privacychad</a>`;
    if (!plan || plan.status === "canceled")
      return page(
        "Billing",
        `${heading("No active plan")}<p class="muted">Choose a plan in privacychad to subscribe.</p><div class="actions">${back}</div>`,
      );
    const terms = BYOK_TIERS[plan.byokTier ?? "standard"];
    const price = plan.byokPriceCents
      ? `${rupees(plan.byokPriceCents)}${terms.once ? "" : " / month"}`
      : null;
    const until = plan.currentPeriodEndsAt ? longDate(plan.currentPeriodEndsAt) : null;
    const summary = planSummary(terms.name, price, terms, [
      [plan.cancelAtPeriodEnd ? "Active until" : "Renews on", until ?? "—"],
    ]);
    if (plan.cancelAtPeriodEnd)
      return page(
        "Billing",
        `${heading("Billing")}${summary}
<div class="status"><strong>${terms.once ? "Doesn't renew" : "Cancelled"}</strong><span>Your plan stays active${until ? ` until ${escapeHtml(until)}` : ""}, and you won't be charged again.</span></div>
<div class="actions">${back}</div>`,
      );
    const hidden = [...params]
      .map(
        ([key, value]) =>
          `<input type="hidden" name="${escapeHtml(key)}" value="${escapeHtml(value)}">`,
      )
      .join("");
    const overdue = plan.status === "past_due" || plan.status === "unpaid";
    return page(
      "Billing",
      `${heading("Billing")}
${overdue ? `<div class="status error" role="alert"><strong>Last payment failed</strong><span>Razorpay will retry it. To pay another way, cancel and subscribe again.</span></div>` : ""}
${summary}
<div class="actions">${back}</div>
<form method="post" class="danger">${hidden}
<h2>Cancel plan</h2>
<p class="muted">Stops future payments. You keep your plan until the end of the period you've paid for.</p>
<button class="button destructive" type="submit">Cancel plan</button>
</form>`,
    );
  }

  private async cancelFromPage(
    request: Request,
  ): Promise<{ response: Response; customerId?: string }> {
    const length = Number(request.headers.get("content-length") ?? "0");
    if (length > MAX_FORM_BYTES) return { response: new Response("Too large", { status: 413 }) };
    const body = await request.text();
    if (body.length > MAX_FORM_BYTES)
      return { response: new Response("Too large", { status: 413 }) };
    const link = this.verifiedLink(new URLSearchParams(body));
    if (!link) return { response: expiredLink() };
    await this.cancelLive(link.customerId);
    return {
      customerId: link.customerId,
      response: page(
        "Plan cancelled",
        `${heading("Plan cancelled")}<p class="muted">You won't be charged again. Your plan stays active until the end of the period you've paid for.</p><div class="actions"><a class="button primary" href="${escapeHtml(link.returnUrl)}">Back to privacychad</a></div>`,
      ),
    };
  }

  private verifiedLink(params: URLSearchParams) {
    const customerId = params.get("c");
    const returnUrl = params.get("r");
    const expires = Number(params.get("e"));
    const signature = params.get("s");
    if (!customerId || !returnUrl || !signature || !Number.isFinite(expires)) return null;
    if (expires * 1000 < this.now()) return null;
    const signed = new URLSearchParams({ c: customerId, r: returnUrl, e: String(expires) });
    if (!safeEqual(this.sign(signed), signature)) return null;
    return { customerId, returnUrl };
  }

  private sign(params: URLSearchParams) {
    return createHmac("sha256", this.config.keySecret)
      .update(`manage\n${params.get("c")}\n${params.get("r")}\n${params.get("e")}`)
      .digest("hex");
  }

  private verify(secret: string, body: string, signature: string) {
    return safeEqual(createHmac("sha256", secret).update(body).digest("hex"), signature);
  }

  private pageUrl(path: string) {
    return `${this.config.publicUrl.replace(/\/$/, "")}${BILLING_PROVIDER_PAGES_PATH}/${path}`;
  }

  /**
   * The provider-neutral state. A subscription cancelled in Razorpay still grants access until
   * the period its paid invoices cover ends, as a plan set to cancel at period end.
   */
  private status(
    subscription: RazorpaySubscription,
    invoices: PaidInvoice[] = [],
  ): { status: BillingSubscriptionStatus; paidThrough: number | null } {
    const paidThrough = invoices.reduce<number | null>(
      (latest, invoice) =>
        invoice.billing_end && (latest === null || invoice.billing_end > latest)
          ? invoice.billing_end
          : latest,
      null,
    );
    switch (subscription.status) {
      case "active":
        return { status: "active", paidThrough };
      case "authenticated":
        return { status: "incomplete", paidThrough };
      case "pending":
        return { status: "past_due", paidThrough };
      case "halted":
        return { status: "unpaid", paidThrough };
      case "paused":
        return { status: "paused", paidThrough };
      case "cancelled":
      case "completed":
        return {
          status: paidThrough !== null && paidThrough * 1000 > this.now() ? "active" : "canceled",
          paidThrough,
        };
      default:
        return { status: "canceled", paidThrough };
    }
  }

  private snapshot(
    subscription: RazorpaySubscription,
    invoices: PaidInvoice[],
  ): BillingSubscriptionSnapshot {
    const { status, paidThrough } = this.status(subscription, invoices);
    const amount = Number(subscription.notes[NOTE.amount]);
    const tier = ByokTierSchema.safeParse(subscription.notes[NOTE.tier]).data ?? "standard";
    const ended = subscription.status === "cancelled" || subscription.status === "completed";
    // A once-only tier never renews, so it is always ending.
    const ending = ended || (BYOK_TIERS[tier].once === true && status === "active");
    const lastPaid = invoices
      .map((invoice) => invoice.paid_at)
      .filter((at): at is number => typeof at === "number")
      .sort((a, b) => b - a)[0];
    const periodEnd = ended ? paidThrough : (subscription.current_end ?? null);
    return {
      subscriptionId: subscription.id,
      subscriptionItemId: subscription.id,
      priceId: subscription.plan_id,
      status,
      seats: 1,
      trialEndsAt: null,
      currentPeriodStartsAt: fromSeconds(subscription.current_start),
      currentPeriodEndsAt: fromSeconds(periodEnd),
      cancelAtPeriodEnd: ending && status === "active",
      endedAt:
        status === "canceled"
          ? (fromSeconds(paidThrough) ?? fromSeconds(subscription.ended_at))
          : null,
      ...(lastPaid ? { paidAt: new Date(lastPaid * 1000) } : {}),
      byokPlan: true,
      byokTier: tier,
      byokInterval: "month",
      ...(Number.isSafeInteger(amount) && amount > 0 ? { byokPriceCents: amount } : {}),
    };
  }

  /** Every subscription this deployment created for the customer, newest first. */
  private async listSubscriptions(customerId: string): Promise<RazorpaySubscription[]> {
    const found: RazorpaySubscription[] = [];
    for (let skip = 0; ; skip += PAGE_SIZE) {
      const page = collection(subscriptionSchema).parse(
        await this.request("GET", `/v1/subscriptions?count=${PAGE_SIZE}&skip=${skip}`),
      );
      found.push(...page.items.filter((s) => s.notes[NOTE.customer] === customerId));
      if (page.items.length < PAGE_SIZE) break;
    }
    return found.sort((a, b) => b.created_at - a.created_at);
  }

  private async fetchSubscription(id: string): Promise<RazorpaySubscription | null> {
    try {
      return subscriptionSchema.parse(
        await this.request("GET", `/v1/subscriptions/${encodeURIComponent(id)}`),
      );
    } catch (error) {
      if (error instanceof RazorpayRequestError && error.status === 400) return null;
      throw error;
    }
  }

  private async paidInvoices(subscriptionId: string): Promise<PaidInvoice[]> {
    const invoices = collection(invoiceSchema).parse(
      await this.request(
        "GET",
        `/v1/invoices?subscription_id=${encodeURIComponent(subscriptionId)}&count=${PAGE_SIZE}`,
      ),
    );
    return invoices.items.filter(
      (invoice) => invoice.status === "paid" && (invoice.amount_paid ?? 0) > 0,
    );
  }

  private async request(method: "GET" | "POST", path: string, body?: unknown): Promise<unknown> {
    const response = await this.fetchImpl(`${this.apiBase}${path}`, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.config.keyId}:${this.config.keySecret}`).toString("base64")}`,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    // An error response may carry no JSON; its status is reported either way.
    let json: unknown;
    try {
      json = await readBoundedJsonResponse(response, MAX_RESPONSE_BYTES);
    } catch {
      json = undefined;
    }
    if (response.ok) {
      if (json === undefined) throw new Error("Invalid Razorpay response");
      return json;
    }
    const description = errorSchema.safeParse(json).data?.error.description;
    throw new RazorpayRequestError(
      `Razorpay request failed (${response.status})${description ? `: ${description.replaceAll(this.config.keySecret, "[redacted]")}` : ""}`,
      response.status,
    );
  }
}

type PaidInvoice = z.infer<typeof invoiceSchema>;

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function stringNote(subscription: RazorpaySubscription, key: string) {
  const value = subscription.notes[key];
  return typeof value === "string" && value ? value : undefined;
}

function fromSeconds(value: number | null | undefined) {
  return typeof value === "number" && value > 0 ? new Date(value * 1000) : null;
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/** JSON safe inside a script element. */
function scriptJson(value: unknown) {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}

function heading(text: string) {
  return `<h1>${escapeHtml(text)}</h1>`;
}

function rupees(paise: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: PLAN_CURRENCY.toUpperCase(),
    maximumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100);
}

function longDate(date: Date) {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(date);
}

/** The plan as rows of what it is and what it includes. */
function planSummary(
  name: string,
  price: string | null,
  terms: (typeof BYOK_TIERS)[ByokTier],
  extra: [string, string][] = [],
) {
  const hours = new Intl.NumberFormat("en-IN").format(
    sandboxAllowanceHours(terms.computerAllowanceCents),
  );
  const rows: [string, string][] = [
    ["Plan", name],
    ...(price ? ([["Price", price]] as [string, string][]) : []),
    ["Computer hours", `${hours} a month`],
    ...extra,
  ];
  return `<dl class="summary">${rows
    .map(
      ([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`,
    )
    .join("")}</dl>`;
}

function expiredLink() {
  return page(
    "Link expired",
    `${heading("This link has expired")}<p class="muted">Billing links work for an hour. Open Billing in privacychad again to get a new one.</p>`,
    { status: 403 },
  );
}

/** The app's colour tokens, dark by default and light when the system asks for it. */
const PAGE_STYLE = `
:root{color-scheme:dark;--background:#0a0a0a;--card:#161616;--foreground:#f5f5f5;--muted-foreground:#f5f5f5a8;--border:#f5f5f51a;--input:#f5f5f538;--primary:#f5f5f5;--primary-foreground:#121212;--destructive:#ff6463;--accent:#f5f5f514}
@media (prefers-color-scheme:light){:root{color-scheme:light;--background:#f7f7f7;--card:#ffffff;--foreground:#1c1c1c;--muted-foreground:#1c1c1cad;--border:#1c1c1c1f;--input:#1c1c1c3d;--primary:#1c1c1c;--primary-foreground:#fcfcfc;--destructive:#cd2834;--accent:#1c1c1c0d}}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1.5rem;padding:3rem 1.5rem;background:var(--background);color:var(--foreground);font:420 15px/1.5 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
.brand{font-weight:600;letter-spacing:-.01em;font-size:15px;margin:0}
main{width:100%;max-width:28rem;background:var(--card);border:1px solid var(--border);border-radius:.75rem;padding:1.75rem}
section[hidden]{display:none}
h1{font-size:20px;line-height:1.3;font-weight:500;margin:0 0 .5rem}
h2{font-size:15px;font-weight:500;margin:0 0 .25rem}
p{margin:0 0 1rem}
.muted{color:var(--muted-foreground)}
.summary{margin:1.25rem 0;border:1px solid var(--border);border-radius:.75rem}
.summary div{display:flex;justify-content:space-between;gap:1rem;padding:.625rem .875rem}
.summary div+div{border-top:1px solid var(--border)}
.summary dt{color:var(--muted-foreground)}
.summary dd{margin:0;text-align:right;font-weight:500}
.actions{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1.25rem}
.button{display:inline-flex;align-items:center;justify-content:center;height:2.25rem;padding:0 1rem;border-radius:.625rem;border:1px solid var(--input);background:transparent;color:var(--foreground);font:inherit;font-weight:500;text-decoration:none;cursor:pointer}
.button:hover{background:var(--accent)}
.button:focus-visible{outline:3px solid color-mix(in srgb,var(--foreground) 40%,transparent);outline-offset:1px}
.button.primary{flex:1;background:var(--primary);border-color:var(--primary);color:var(--primary-foreground)}
.button.primary:hover{opacity:.9}
.button.destructive{color:var(--destructive);border-color:color-mix(in srgb,var(--destructive) 45%,transparent)}
.status{display:flex;flex-direction:column;gap:.125rem;padding:.75rem .875rem;margin:0 0 1.25rem;border:1px solid var(--border);border-radius:.75rem}
.status span{color:var(--muted-foreground)}
.status.error{border-color:color-mix(in srgb,var(--destructive) 45%,transparent)}
.status.error strong{color:var(--destructive)}
.danger{margin-top:1.75rem;padding-top:1.25rem;border-top:1px solid var(--border)}
.danger p{margin-bottom:.75rem}
`;

function page(
  title: string,
  content: string,
  {
    status = 200,
    policy = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  }: { status?: number; policy?: string } = {},
) {
  return new Response(
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · privacychad</title>
<style>${PAGE_STYLE}</style>
</head><body><p class="brand">privacychad</p><main>${content}</main></body></html>`,
    {
      status,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "referrer-policy": "no-referrer",
        "x-frame-options": "DENY",
        "content-security-policy": policy,
      },
    },
  );
}

export function razorpayBillingConfigFromEnv(
  source: NodeJS.ProcessEnv,
  publicUrl: string,
): RazorpayBillingConfig | undefined {
  const values = {
    RAZORPAY_KEY_ID: source.RAZORPAY_KEY_ID?.trim(),
    RAZORPAY_KEY_SECRET: source.RAZORPAY_KEY_SECRET?.trim(),
    RAZORPAY_WEBHOOK_SECRET: source.RAZORPAY_WEBHOOK_SECRET?.trim(),
  };
  if (!Object.values(values).some(Boolean)) return undefined;
  const missing = Object.entries(values)
    .filter(([, value]) => !value)
    .map(([name]) => name);
  if (missing.length)
    throw new Error(`Razorpay billing is partially configured; set ${missing.join(", ")}`);
  return {
    keyId: values.RAZORPAY_KEY_ID!,
    keySecret: values.RAZORPAY_KEY_SECRET!,
    webhookSecret: values.RAZORPAY_WEBHOOK_SECRET!,
    publicUrl,
  };
}
