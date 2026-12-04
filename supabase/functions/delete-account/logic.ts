// DAYMATE — pure account-deletion / subscription rules (no network, fully unit-tested).
// A deleted account must never leave a subscription that keeps charging. This file decides which subscriptions could still
// charge, which of them DAYMATE may cancel itself, and which only the person can cancel (App Store / Google Play).

export type Sub = { id: string; store: string; live: boolean; renewing: boolean; sandbox: boolean };

/** Stores whose subscriptions RevenueCat lets us cancel through its API (RevenueCat Web Billing). Everything else is the person's to cancel. */
export const CANCELLABLE_STORES = new Set(["rc_billing"]);

const LIVE_STATUSES = new Set(["active", "trialing", "in_grace_period", "in_billing_retry", "paused", "incomplete"]);

/** RevenueCat API v2 `GET /projects/{p}/customers/{c}/subscriptions` items → Sub[] */
export function fromV2(items: unknown): Sub[] {
  if (!Array.isArray(items)) return [];
  return items.filter((i) => i && typeof i === "object" && typeof (i as any).id === "string").map((i: any) => ({
    id: String(i.id),
    store: typeof i.store === "string" ? i.store.toLowerCase() : "unknown",
    live: i.gives_access === true || LIVE_STATUSES.has(String(i.status ?? "")),
    renewing: i.auto_renewal_status !== "will_not_renew",
    sandbox: i.environment === "sandbox",
  }));
}

/** RevenueCat API v1 `GET /v1/subscribers/{id}` → Sub[] (detection only; v1 cannot cancel Web Billing). */
export function fromV1(json: unknown, now = Date.now()): Sub[] {
  const subs = ((json as any)?.subscriber?.subscriptions ?? {}) as Record<string, any>;
  return Object.entries(subs).map(([product, s]) => {
    const exp = s?.expires_date ? Date.parse(s.expires_date) : null;
    return {
      id: product,
      store: typeof s?.store === "string" ? s.store.toLowerCase() : "unknown",
      live: exp === null || exp > now,
      renewing: !s?.unsubscribe_detected_at,
      sandbox: s?.is_sandbox === true,
    };
  });
}

/** Subscriptions that could still take a payment after the account is gone. Sandbox ones never charge real money. */
export function chargingRisk(subs: Sub[], opts: { allowSandbox?: boolean } = {}): Sub[] {
  return subs.filter((s) => s.live && s.renewing && (!s.sandbox || opts.allowSandbox === true));
}

/** Split what could charge into: ones we cancel ourselves, and ones the person must cancel in their store. */
export function planCancellation(subs: Sub[], opts: { allowSandbox?: boolean; canCancelViaApi: boolean }) {
  const risk = chargingRisk(subs, opts);
  const cancel = opts.canCancelViaApi ? risk.filter((s) => CANCELLABLE_STORES.has(s.store)) : [];
  const manual = risk.filter((s) => !cancel.includes(s));
  return { cancel, manual };
}

export const STORE_MANAGE_URL: Record<string, string> = {
  app_store: "https://apps.apple.com/account/subscriptions",
  play_store: "https://play.google.com/store/account/subscriptions",
};
const STORE_NAME: Record<string, string> = { app_store: "the App Store", play_store: "Google Play", rc_billing: "your card (web)", stripe: "your card (web)", amazon: "Amazon" };

/** Plain-English message + help link for a subscription the person has to cancel themselves. */
export function manualCancelHelp(manual: Sub[]) {
  const stores = [...new Set(manual.map((s) => s.store))];
  const names = stores.map((s) => STORE_NAME[s] ?? "the store you bought it in");
  const url = stores.length === 1 ? (STORE_MANAGE_URL[stores[0]] ?? "") : "";
  return {
    stores,
    manage_url: url,
    message: `Your account has an active Premium subscription billed through ${names.join(" and ")}. To make sure you're never charged after deleting, please cancel it first, then delete your account. Nothing has been deleted.`,
  };
}

/** Local-record fallback used only when RevenueCat is not configured on the server at all. */
export function localRecordSaysSubscribed(row: { source?: string | null; plan?: string | null; status?: string | null; will_renew?: boolean | null } | null): boolean {
  if (!row) return false;
  if (row.source !== "revenuecat" && row.source !== "stripe") return false;
  return row.plan === "premium" && ["active", "trialing", "past_due"].includes(String(row.status)) && row.will_renew !== false;
}
