import { createHmac } from "node:crypto";
import { BILLING_PROVIDER_PAGES_PATH, BillingCheckoutCompletedError } from "@rakazo/adapter-kit";
import { BYOK_TIERS } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { RazorpayBillingProvider } from "./razorpay-billing.js";

const ORIGIN = "https://app.example.test";
const DAY = 86_400;

type Subscription = {
  id: string;
  plan_id: string;
  status: string;
  current_start: number | null;
  current_end: number | null;
  ended_at: number | null;
  created_at: number;
  total_count: number;
  notes: Record<string, string>;
};
type Invoice = {
  id: string;
  subscription_id: string;
  status: string;
  amount_paid: number;
  payment_id: string;
  paid_at: number | null;
  billing_end: number | null;
};

/** An in-memory Razorpay API: plans, subscriptions and invoices. */
function fakeRazorpay(nowSeconds: () => number) {
  const plans: Array<{
    id: string;
    period: string;
    interval: number;
    item: { amount: number; currency: string };
    notes: Record<string, string>;
  }> = [];
  const subscriptions: Subscription[] = [];
  const invoices: Invoice[] = [];
  const refunds = new Map<string, number>();
  const calls: string[] = [];
  let sequence = 0;
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    calls.push(`${method} ${url.pathname}`);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    const skip = Number(url.searchParams.get("skip") ?? 0);
    const count = Number(url.searchParams.get("count") ?? 10);
    const page = <T>(items: T[]) => {
      const slice = items.slice(skip, skip + count);
      return json({ entity: "collection", count: slice.length, items: slice });
    };
    if (url.pathname === "/v1/plans" && method === "GET") return page(plans);
    if (url.pathname === "/v1/plans" && method === "POST") {
      const plan = { id: `plan_${++sequence}`, ...body, item: body.item };
      plans.push(plan);
      return json(plan);
    }
    if (url.pathname === "/v1/subscriptions" && method === "GET") return page(subscriptions);
    if (url.pathname === "/v1/subscriptions" && method === "POST") {
      const subscription: Subscription = {
        id: `sub_${++sequence}`,
        plan_id: body.plan_id,
        status: "created",
        current_start: null,
        current_end: null,
        ended_at: null,
        created_at: nowSeconds() + sequence,
        total_count: body.total_count,
        notes: body.notes,
      };
      subscriptions.push(subscription);
      return json(subscription);
    }
    const one = /^\/v1\/subscriptions\/([^/]+)(\/cancel)?$/.exec(url.pathname);
    if (one) {
      const subscription = subscriptions.find((s) => s.id === one[1]);
      if (!subscription)
        return json({ error: { description: "The id provided does not exist" } }, 400);
      if (!one[2]) return json(subscription);
      if (subscription.status === "cancelled" || subscription.status === "expired")
        return json({ error: { description: "Subscription is not cancellable" } }, 400);
      subscription.status = "cancelled";
      subscription.ended_at = nowSeconds();
      return json(subscription);
    }
    const record = /^\/v1\/(payments|invoices)\/([^/]+)$/.exec(url.pathname);
    if (record) {
      const invoice = invoices.find(
        (i) => (record[1] === "payments" ? i.payment_id : i.id) === record[2],
      );
      if (!invoice) return json({ error: { description: "Not found" } }, 400);
      if (record[1] === "invoices") return json(invoice);
      return json({
        id: record[2],
        invoice_id: invoice.id,
        amount_refunded: refunds.get(invoice.payment_id) ?? 0,
      });
    }
    if (url.pathname === "/v1/invoices")
      return page(
        invoices.filter((i) => i.subscription_id === url.searchParams.get("subscription_id")),
      );
    return json({ error: { description: "Not found" } }, 404);
  }) as typeof globalThis.fetch;

  /** The customer pays the checkout: the subscription starts and its first invoice is paid. */
  const pay = (id: string) => {
    const subscription = subscriptions.find((s) => s.id === id)!;
    subscription.status = "active";
    subscription.current_start = nowSeconds();
    subscription.current_end = nowSeconds() + 30 * DAY;
    invoices.push({
      id: `inv_${++sequence}`,
      subscription_id: id,
      status: "paid",
      amount_paid: 50_000,
      payment_id: `pay_${sequence}`,
      paid_at: nowSeconds(),
      billing_end: subscription.current_end,
    });
  };
  return { fetch, plans, subscriptions, invoices, refunds, calls, pay };
}

function setup() {
  let now = Date.UTC(2026, 11, 12);
  const seconds = () => Math.floor(now / 1000);
  const api = fakeRazorpay(seconds);
  const provider = new RazorpayBillingProvider({
    keyId: "rzp_test_key",
    keySecret: "test-key-secret",
    webhookSecret: "test-webhook-secret",
    publicUrl: ORIGIN,
    apiBase: "https://razorpay.test",
    fetch: api.fetch,
    now: () => now,
  });
  return {
    api,
    provider,
    advance: (days: number) => {
      now += days * DAY * 1000;
    },
  };
}

async function checkout(provider: RazorpayBillingProvider, customerId: string, tier = "standard") {
  return provider.createByokCheckout({
    customerId,
    amountCents: BYOK_TIERS[tier as "standard"].monthlyPriceCents!,
    tier: tier as "standard",
    successUrl: `${ORIGIN}/api/v1/billing/return`,
    cancelUrl: `${ORIGIN}/app`,
  });
}

describe("Razorpay billing", () => {
  it("bills a tier on a monthly plan it creates once, through a checkout page it serves", async () => {
    const { api, provider } = setup();
    const { customerId } = await provider.createCustomer({
      email: "a@example.test",
      organizationId: "o",
    });
    const first = await checkout(provider, customerId);
    expect(first.url).toBe(`${ORIGIN}${BILLING_PROVIDER_PAGES_PATH}/checkout/${first.id}`);
    await checkout(provider, customerId);
    expect(api.plans).toHaveLength(1);
    expect(api.plans[0]).toMatchObject({
      period: "monthly",
      interval: 1,
      item: { amount: 50_000, currency: "INR" },
    });
    // Starting again closes the earlier checkout, which was never a plan the customer had.
    expect(api.subscriptions.map((s) => s.status)).toEqual(["cancelled", "created"]);
    expect(await provider.getCustomerSubscription(customerId)).toBeNull();
  });

  it("sells a once-only tier as one month that ends by itself", async () => {
    const { api, provider, advance } = setup();
    const { id } = await checkout(provider, "pcus_1", "trial");
    expect(api.subscriptions[0]?.total_count).toBe(1);
    api.pay(id);
    expect(await provider.getCustomerSubscription("pcus_1")).toMatchObject({
      status: "active",
      byokTier: "trial",
      cancelAtPeriodEnd: true,
    });
    // Razorpay completes it after its only charge; access lasts to the end of the paid month.
    api.subscriptions[0]!.status = "completed";
    expect(await provider.getCustomerSubscription("pcus_1")).toMatchObject({
      status: "active",
      cancelAtPeriodEnd: true,
    });
    advance(31);
    expect(await provider.getCustomerSubscription("pcus_1")).toMatchObject({
      status: "canceled",
    });
  });

  it("reports a paid plan with its tier, price and period, and refuses a second checkout", async () => {
    const { api, provider } = setup();
    const { id } = await checkout(provider, "pcus_1", "pro");
    api.pay(id);
    const snapshot = await provider.getCustomerSubscription("pcus_1");
    expect(snapshot).toMatchObject({
      subscriptionId: id,
      status: "active",
      byokPlan: true,
      byokTier: "pro",
      byokInterval: "month",
      byokPriceCents: BYOK_TIERS.pro.monthlyPriceCents,
      cancelAtPeriodEnd: false,
      trialEndsAt: null,
    });
    expect(snapshot?.paidAt).toBeInstanceOf(Date);
    await expect(checkout(provider, "pcus_1")).rejects.toBeInstanceOf(
      BillingCheckoutCompletedError,
    );
    // Another customer's subscriptions are not this one's.
    expect(await provider.getCustomerSubscription("pcus_2")).toBeNull();
  });

  it("keeps a cancelled plan until the paid period ends, then ends it", async () => {
    const { api, provider, advance } = setup();
    const { id } = await checkout(provider, "pcus_1");
    api.pay(id);
    await provider.endByokPlans("pcus_1");
    expect(api.subscriptions[0]?.status).toBe("cancelled");
    const paidThrough = new Date(api.invoices[0]!.billing_end! * 1000);
    expect(await provider.getCustomerSubscription("pcus_1")).toMatchObject({
      status: "active",
      cancelAtPeriodEnd: true,
      currentPeriodEndsAt: paidThrough,
      endedAt: null,
    });
    advance(31);
    expect(await provider.getCustomerSubscription("pcus_1")).toMatchObject({
      status: "canceled",
      endedAt: paidThrough,
    });
    // Once it has ended, a new plan can be bought.
    await expect(checkout(provider, "pcus_1")).resolves.toMatchObject({ id: expect.any(String) });
  });

  it("maps failed renewals to overdue states that block a second checkout", async () => {
    const { api, provider } = setup();
    const { id } = await checkout(provider, "pcus_1");
    api.pay(id);
    api.subscriptions[0]!.status = "pending";
    expect((await provider.getCustomerSubscription("pcus_1"))?.status).toBe("past_due");
    api.subscriptions[0]!.status = "halted";
    expect((await provider.getCustomerSubscription("pcus_1"))?.status).toBe("unpaid");
    await expect(checkout(provider, "pcus_1")).rejects.toBeInstanceOf(
      BillingCheckoutCompletedError,
    );
  });

  it("accepts only webhooks signed with the webhook secret, naming the subscription's customer", () => {
    const { provider } = setup();
    const body = JSON.stringify({
      event: "subscription.charged",
      payload: { subscription: { entity: { notes: { privacychad_customer: "pcus_1" } } } },
    });
    const sign = (secret: string, raw = body) =>
      new Headers({
        "x-razorpay-signature": createHmac("sha256", secret).update(raw).digest("hex"),
      });
    expect(provider.parseWebhook(body, sign("test-webhook-secret"))).toEqual({
      customerId: "pcus_1",
    });
    expect(provider.parseWebhook(body, sign("wrong-secret"))).toBeNull();
    expect(provider.parseWebhook(body, new Headers())).toBeNull();
    const payment = JSON.stringify({ event: "payment.captured", payload: {} });
    expect(provider.parseWebhook(payment, sign("test-webhook-secret", payment))).toBe("ignored");
  });

  it("lists what a customer paid less refunds, and finds the customer a refund belongs to", async () => {
    const { api, provider, advance } = setup();
    const { id } = await checkout(provider, "pcus_1");
    api.pay(id);
    advance(30);
    api.pay(id);
    const [first, second] = api.invoices;
    api.refunds.set(first!.payment_id, 20_000);
    api.refunds.set(second!.payment_id, 50_000);
    expect(await provider.listPlanPayments("pcus_1", new Date(0))).toMatchObject([
      { invoiceId: first!.id, amountCents: 30_000, currency: "inr", reversed: false },
      { invoiceId: second!.id, amountCents: 0, reversed: true },
    ]);
    expect(
      await provider.listPlanPayments("pcus_1", new Date(second!.paid_at! * 1000)),
    ).toHaveLength(1);
    const body = JSON.stringify({
      event: "refund.processed",
      payload: { refund: { entity: { payment_id: first!.payment_id } } },
    });
    const signature = createHmac("sha256", "test-webhook-secret").update(body).digest("hex");
    expect(provider.parseWebhook(body, new Headers({ "x-razorpay-signature": signature }))).toEqual(
      { paymentId: first!.payment_id },
    );
    expect(await provider.customerForPayment(first!.payment_id)).toBe("pcus_1");
  });

  it("serves checkout only for the customer's newest unpaid subscription", async () => {
    const { api, provider } = setup();
    const first = await checkout(provider, "pcus_1");
    const open = async (url: string) => {
      const { response } = await provider.handlePage(new Request(url));
      return { status: response.status, html: await response.text(), headers: response.headers };
    };
    const page = await open(first.url);
    expect(page.status).toBe(200);
    expect(page.html).toContain(`"subscription_id":"${first.id}"`);
    expect(page.html).toContain('"key":"rzp_test_key"');
    expect(page.html).not.toContain("test-key-secret");
    expect(page.headers.get("content-security-policy")).toContain("https://checkout.razorpay.com");
    const second = await checkout(provider, "pcus_1");
    expect((await open(first.url)).html).toContain("This checkout has closed");
    api.pay(second.id);
    expect((await open(second.url)).html).toContain("This checkout has closed");
    expect(
      (await open(`${ORIGIN}${BILLING_PROVIDER_PAGES_PATH}/checkout/sub_missing`)).status,
    ).toBe(404);
  });

  it("lets the owner cancel from a signed billing link, and refuses a changed or expired one", async () => {
    const { api, provider, advance } = setup();
    const { id } = await checkout(provider, "pcus_1");
    api.pay(id);
    const { url } = await provider.createPortal({
      customerId: "pcus_1",
      returnUrl: `${ORIGIN}/app`,
    });
    const view = await provider.handlePage(new Request(url));
    expect(view.response.status).toBe(200);
    expect(await view.response.text()).toContain("Cancel plan");

    const params = new URL(url).searchParams;
    const tampered = new URLSearchParams(params);
    tampered.set("c", "pcus_2");
    const refused = await provider.handlePage(
      new Request(url.split("?")[0]!, { method: "POST", body: tampered }),
    );
    expect(refused.response.status).toBe(403);
    expect(refused.customerId).toBeUndefined();
    expect(api.subscriptions[0]?.status).toBe("active");

    const cancelled = await provider.handlePage(
      new Request(url.split("?")[0]!, { method: "POST", body: params }),
    );
    expect(cancelled.customerId).toBe("pcus_1");
    expect(api.subscriptions[0]?.status).toBe("cancelled");
    expect(await (await provider.handlePage(new Request(url))).response.text()).toContain(
      "stays active until",
    );

    advance(1);
    expect((await provider.handlePage(new Request(url))).response.status).toBe(403);
  });
});
