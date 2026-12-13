import type { BillingSubscriptionStatus } from "@rakazo/adapter-kit";

/**
 * Prefers the newest subscription that grants access, then one that can still resume and charge
 * (so a later ended one cannot hide it), else the newest overall.
 */
export function pickBillingSubscription<
  T extends { status: BillingSubscriptionStatus; created: number },
>(subscriptions: T[]): T | undefined {
  const newestFirst = [...subscriptions].sort((a, b) => b.created - a.created);
  return (
    newestFirst.find((s) => grantsAccess(s.status)) ??
    newestFirst.find((s) => holdsBillingSubscription(s.status)) ??
    newestFirst[0]
  );
}

export function grantsAccess(status: BillingSubscriptionStatus) {
  return status === "trialing" || status === "active";
}

/** Grants access now or resumes once paid, so another checkout would bill twice. */
export function holdsBillingSubscription(status: BillingSubscriptionStatus) {
  return (
    grantsAccess(status) || status === "past_due" || status === "unpaid" || status === "paused"
  );
}
