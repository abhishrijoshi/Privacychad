import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type {
  BillingByokCheckoutRequest,
  BillingCheckoutRequest,
  BillingPrice,
  BillingProvider,
  BillingSubscriptionSnapshot,
  BillingSubscriptionStatus,
} from "@rakazo/adapter-kit";
import { BILLING_PROVIDER_PAGES_PATH, BillingCheckoutCompletedError } from "@rakazo/adapter-kit";
import type { ByokTier } from "@rakazo/contracts";
import { BYOK_TIERS, ByokTierSchema, PLAN_CURRENCY } from "@rakazo/contracts";
import { readBoundedJsonResponse } from "@rakazo/core";
import { z } from "zod";
import { holdsBillingSubscription, pickBillingSubscription } from "../stripe/stripe-billing.js";

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;
const PAGE_SIZE = 100;
/** Monthly cycles a subscription runs before it completes: ten years. */
const TOTAL_CYCLES = 120;
/** How long a checkout can still be paid. */
const CHECKOUT_TTL_SECONDS = 24 * 60 * 60;
/** How long a link to the billing page works. */
const MANAGE_TTL_SECONDS = 60 * 60;
const MAX_FORM_BYTES = 4096;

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
        total_count: TOTAL_CYCLES,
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
      paid.map(({ subscription, invoices }) => ({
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

  async customerForPayment(_paymentId: string): Promise<string | null> {
    return null;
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
          })
          .optional(),
      })
      .safeParse(parseJson(rawBody));
    if (!event.success || !event.data.event.startsWith("subscription.")) return "ignored";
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
      return page("Not found", "<p>This checkout does not exist.</p>", 404);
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
        `<p>This checkout can no longer be paid.</p><p><a href="${escapeHtml(back)}">Back to privacychad</a></p>`,
      );
    const tier = ByokTierSchema.safeParse(subscription.notes[NOTE.tier]).data ?? "standard";
    const options = {
      key: this.config.keyId,
      subscription_id: id,
      name: "privacychad",
      description: `${BYOK_TIERS[tier].name} plan, monthly`,
      theme: { color: "#1fa7a6" },
    };
    return page(
      "Pay for privacychad",
      `<p>Opening Razorpay checkout for the ${escapeHtml(BYOK_TIERS[tier].name)} plan…</p>
<p><button id="pay" type="button">Pay now</button> <a href="${escapeHtml(back)}">Cancel</a></p>
<script src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script>
const options = ${scriptJson(options)};
options.handler = () => location.assign(${scriptJson(done)});
options.modal = { ondismiss: () => {} };
const open = () => new Razorpay(options).open();
document.getElementById("pay").addEventListener("click", open);
open();
</script>`,
      200,
      // Razorpay's checkout script loads its own frames, styles, images and requests.
      "default-src 'none'; script-src https://checkout.razorpay.com 'unsafe-inline'; frame-src https://*.razorpay.com; connect-src https://*.razorpay.com; img-src https: data:; style-src 'unsafe-inline' https://*.razorpay.com; font-src https://*.razorpay.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    );
  }

  private async managePage(params: URLSearchParams): Promise<Response> {
    const link = this.verifiedLink(params);
    if (!link)
      return page(
        "Link expired",
        "<p>This link has expired. Open Billing in privacychad again.</p>",
        403,
      );
    const plan = await this.getCustomerSubscription(link.customerId);
    const back = `<p><a href="${escapeHtml(link.returnUrl)}">Back to privacychad</a></p>`;
    if (!plan || plan.status === "canceled")
      return page("Billing", `<p>You have no active plan.</p>${back}`);
    const name = BYOK_TIERS[plan.byokTier ?? "standard"].name;
    const until = plan.currentPeriodEndsAt?.toISOString().slice(0, 10) ?? "";
    if (plan.cancelAtPeriodEnd)
      return page(
        "Billing",
        `<p>Your ${escapeHtml(name)} plan is cancelled. It stays active until ${escapeHtml(until)}, and you won't be charged again.</p>${back}`,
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
      `<p>${escapeHtml(name)} plan, renews monthly${until ? ` (current period ends ${escapeHtml(until)})` : ""}.</p>
${overdue ? "<p>Your last payment failed. Razorpay retries it; you can also cancel and subscribe again with another payment method.</p>" : ""}
<form method="post">${hidden}<button type="submit">Cancel plan</button></form>
<p>Cancelling stops future payments. Your plan stays active until the end of the period you paid for.</p>${back}`,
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
    if (!link)
      return {
        response: page(
          "Link expired",
          "<p>This link has expired. Open Billing in privacychad again.</p>",
          403,
        ),
      };
    await this.cancelLive(link.customerId);
    return {
      customerId: link.customerId,
      response: page(
        "Plan cancelled",
        `<p>Your plan is cancelled and you won't be charged again. It stays active until the end of the period you paid for.</p><p><a href="${escapeHtml(link.returnUrl)}">Back to privacychad</a></p>`,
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
    const ending = subscription.status === "cancelled";
    const amount = Number(subscription.notes[NOTE.amount]);
    const tier = ByokTierSchema.safeParse(subscription.notes[NOTE.tier]).data ?? "standard";
    const lastPaid = invoices
      .map((invoice) => invoice.paid_at)
      .filter((at): at is number => typeof at === "number")
      .sort((a, b) => b - a)[0];
    const periodEnd = ending ? paidThrough : (subscription.current_end ?? null);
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

function page(
  title: string,
  body: string,
  status = 200,
  policy = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
) {
  return new Response(
    `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · privacychad</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;color:#1a1a1a}button{font:inherit;padding:.5rem 1rem;border-radius:.5rem;border:1px solid #1fa7a6;background:#1fa7a6;color:#fff;cursor:pointer}a{color:#13706f}</style>
</head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`,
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
