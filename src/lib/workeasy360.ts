// Sign-in with WorkEasy360 Accounts, the browser's side (docs/workeasy360-sso.md). The browser never holds a WorkEasy360
// token: the server runs the whole OpenID Connect flow and keeps the session behind an httpOnly cookie. The app only
// sends the person to the start address, explains a sign-in that did not complete (/login?sso_error=<code>&reason=), and
// starts a sign-in by itself for a page visit with no session (one login across products), except:
//  - on the sign-in page and the other public pages;
//  - after a sign-out of this product (the signed-out marker cookie);
//  - within 60 s of the last automatic start (the loop guard: a lost cookie must not loop).
// API calls are never redirected: only a page the router guards starts a sign-in.

import { PRODUCT_NAME } from './brand.ts';

const MESSAGES: Record<string, string> = {
  expired: 'That sign-in took too long or was already used. Please try again.',
  unavailable: 'WorkEasy360 could not be reached. Please try again in a moment.',
  rate_limited: 'Too many sign-ins were started just now. Please wait a minute and try again.',
  cancelled: 'Sign-in with WorkEasy360 was cancelled.',
  refused: 'WorkEasy360 did not complete the sign-in. Please try again.',
  invalid_token: 'The sign-in could not be verified. Please try again.',
  wrong_product: 'That WorkEasy360 sign-in was for another product.',
  no_organization: 'Choose an organization in WorkEasy360 to sign in.',
  email_unverified: 'Confirm your email address in WorkEasy360 first, then sign in again.',
  wrong_organization: 'The sign-in was for a different organization than the one you chose. Please try again.',
  not_entitled: `Your organization does not have ${PRODUCT_NAME} yet. An owner can add it in the WorkEasy360 Store.`,
  no_seat: `You do not have a ${PRODUCT_NAME} seat yet. Ask an administrator of your organization for one, or add seats in the WorkEasy360 Store.`,
  membership_inactive: 'Your access to this organization has ended. Ask an administrator.',
  organization_inactive: 'This organization is not active in WorkEasy360.',
  integration_suspended: `Sign-in with WorkEasy360 is suspended for ${PRODUCT_NAME} right now.`,
  access_policy_denied: 'Your organization’s sign-in policy does not allow this sign-in.',
  access_unverified: `${PRODUCT_NAME} cannot confirm your access with WorkEasy360 right now. Try again in a few minutes.`,
  account_conflict: 'An account with your email address already exists here. Ask the administrator to link it to WorkEasy360.',
  other_organization: `Your ${PRODUCT_NAME} account belongs to another organization. Sign in with that organization.`,
  identity_conflict: 'Your account is being moved to the new WorkEasy360 sign-in. Please try again later or contact support.',
  account_disabled: `Your ${PRODUCT_NAME} account is turned off. Ask an administrator.`,
  no_business: `Your organization has not been set up in ${PRODUCT_NAME} yet. Contact support.`,
  business_unavailable: 'Your organization’s business is not available. Contact support.',
  session_ended: 'You signed out of WorkEasy360 while signing in. Please sign in again.',
};

/** Entitlement reasons (WorkEasy360's entitlement answer), at sign-in and during a session. */
const REASONS: Record<string, string> = {
  not_entitled: MESSAGES.not_entitled,
  expired: `Your organization’s ${PRODUCT_NAME} subscription has ended. An owner can renew it in the WorkEasy360 Store.`,
  suspended: `Your organization’s access to ${PRODUCT_NAME} is suspended. Contact your administrator.`,
  membership_inactive: 'Your access to this organization has ended. Ask an administrator.',
  no_seat: MESSAGES.no_seat,
};

/** Codes and reasons whose way forward is the WorkEasy360 Store. */
const STORE_CODES = new Set(['not_entitled', 'no_seat']);
const STORE_REASONS = new Set(['not_entitled', 'expired', 'no_seat']);

/** The message for `?sso_error=<code>[&reason=<reason>]`, or null when there is none. */
export function workeasy360ErrorMessage(code: string | null, reason?: string | null): string | null {
  if (!code) return null;
  if (code === 'not_entitled' && reason && REASONS[reason]) return REASONS[reason];
  return MESSAGES[code] ?? MESSAGES.refused;
}

/** What to say when WorkEasy360 ends access during a session (403 WORKEASY360_ACCESS_ENDED with a reason). */
export function accessEndedMessage(reason: string | null | undefined): string {
  return (reason && REASONS[reason]) || `Your organization’s access to ${PRODUCT_NAME} has ended.`;
}

/** Whether the page for this refusal offers the WorkEasy360 Store (no product, no seat, an ended subscription). */
export function offersStore(code: string | null | undefined, reason?: string | null): boolean {
  return (!!code && STORE_CODES.has(code)) || (!!reason && STORE_REASONS.has(reason));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The launcher's `?organization=` counts only as a UUID. */
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** A page of this app to return to: a same-site path, never another site, never the API. */
const NEXT = /^\/(?!\/)(?!api(\/|$))[A-Za-z0-9/_.-]{0,300}$/;
export const safeNext = (path: string | null | undefined): string | null => (path && NEXT.test(path) ? path : null);

/** The address that starts a WorkEasy360 sign-in, returning to `next` (a page of this app) afterwards. */
export function workeasy360StartUrl(startUrl: string, next?: string | null, options: { auto?: boolean; organization?: string | null } = {}): string {
  const params = new URLSearchParams();
  if (options.organization && isUuid(options.organization)) params.set('organization', options.organization.toLowerCase());
  const page = safeNext(next);
  if (page && page !== '/') params.set('next', page);
  if (options.auto && !params.has('organization')) params.set('auto', '1');
  const query = params.toString();
  return query ? `${startUrl}?${query}` : startUrl;
}

/** What the server says about WorkEasy360 sign-in (GET /api/auth/workeasy360/config). */
export interface Workeasy360Config {
  enabled: boolean;
  ssoOnly: boolean;
  startUrl: string | null;
  signedOutMarker?: string | null;
  storeUrl?: string | null;
}

/**
 * The signed-out marker is set by both sign-outs and cleared by a sign-in. Over https only the __Host- cookie counts: a
 * sibling site can plant a plain cookie for this host, never a __Host- one.
 */
export function signedOutMarked(cookie: string, name: string | null | undefined, protocol: string): boolean {
  if (!name) return false;
  if (protocol === 'https:' && !name.startsWith('__Host-')) return false;
  return cookie.split(';').some(c => c.trim() === `${name}=1`);
}

/** Pages where a sign-in never starts by itself: the sign-in page and the other pages that need no session. */
const NO_AUTO_START = /^\/(login|signup|accept-invite|forgot-password|reset-password|verify-email|book)(\/|$)/;

/** The loop guard: one automatic start per tab per minute. */
export const LOOP_GUARD_MS = 60_000;
export const AUTO_START_KEY = 'we360.w360.autostart';

/** Whether a page visit with no session should start a WorkEasy360 sign-in by itself now. */
export function shouldAutoStart(input: {
  config: Workeasy360Config | null | undefined;
  pathname: string;
  cookie: string;
  protocol: string;
  now: number;
  lastAttempt: number;
}): boolean {
  const { config } = input;
  if (!config?.enabled || !config.startUrl) return false;
  if (NO_AUTO_START.test(input.pathname)) return false;
  if (signedOutMarked(input.cookie, config.signedOutMarker, input.protocol)) return false;
  return input.now - input.lastAttempt >= LOOP_GUARD_MS;
}

type TabStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function lastAutoStart(storage: TabStorage | undefined): number {
  try { return Number(storage?.getItem(AUTO_START_KEY) ?? 0) || 0; } catch { return 0; }
}

export function recordAutoStart(storage: TabStorage | undefined, now: number): void {
  try { storage?.setItem(AUTO_START_KEY, String(now)); } catch { /* private mode: the guard is per page load then */ }
}

/** A completed sign-in clears the guard, so the next lost session may start one again at once. */
export function clearAutoStart(storage: TabStorage | undefined): void {
  try { storage?.removeItem(AUTO_START_KEY); } catch { /* ignore */ }
}

/** The tab's storage, when the browser allows it. */
export function tabStorage(): TabStorage | undefined {
  try { return window.sessionStorage; } catch { return undefined; }
}
