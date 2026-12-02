// Run with: npm run test:unit. The browser's side of WorkEasy360 sign-in: messages, the start address, and when a page
// visit with no session starts a sign-in by itself (loop guard, signed-out marker, launcher).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  workeasy360ErrorMessage, workeasy360StartUrl, accessEndedMessage, offersStore, isUuid, safeNext, signedOutMarked,
  shouldAutoStart, lastAutoStart, recordAutoStart, clearAutoStart, LOOP_GUARD_MS, AUTO_START_KEY, type Workeasy360Config,
} from '../../src/lib/workeasy360.ts';

const START = '/api/auth/workeasy360/start';
const CONFIG: Workeasy360Config = { enabled: true, ssoOnly: false, startUrl: START, signedOutMarker: 'we360_signed_out', storeUrl: 'https://store.workeasy360.com' };
const HTTPS: Workeasy360Config = { ...CONFIG, signedOutMarker: '__Host-we360_signed_out' };
const visit = (over: Partial<Parameters<typeof shouldAutoStart>[0]> = {}) =>
  shouldAutoStart({ config: CONFIG, pathname: '/appointments', cookie: '', protocol: 'http:', now: 1_000_000, lastAttempt: 0, ...over });

test('every code the server sends has its own message, and an unknown one a neutral message', () => {
  const codes = ['expired', 'unavailable', 'rate_limited', 'cancelled', 'refused', 'invalid_token', 'wrong_product', 'no_organization',
    'email_unverified', 'wrong_organization', 'not_entitled', 'no_seat', 'membership_inactive', 'organization_inactive', 'integration_suspended',
    'access_policy_denied', 'access_unverified', 'account_conflict', 'other_organization', 'identity_conflict', 'account_disabled',
    'no_business', 'business_unavailable', 'session_ended'];
  const messages = new Set(codes.map(c => workeasy360ErrorMessage(c)));
  assert.equal(messages.size, codes.length);
  assert.equal(workeasy360ErrorMessage('<script>'), workeasy360ErrorMessage('refused'));
  assert.equal(workeasy360ErrorMessage(null), null);
  assert.ok(!/WorkeasyBooking/.test([...messages].join(' ')), 'the product is WorkEasy360 Booking');
});

test('a denial says why, with the reason the server passed on', () => {
  assert.match(workeasy360ErrorMessage('not_entitled', 'expired')!, /subscription has ended/);
  assert.match(workeasy360ErrorMessage('not_entitled', 'no_seat')!, /seat/);
  assert.equal(workeasy360ErrorMessage('not_entitled', 'made-up'), workeasy360ErrorMessage('not_entitled'));
});

test('no product and no seat explain the way forward and offer the WorkEasy360 Store; other refusals do not', () => {
  assert.match(workeasy360ErrorMessage('not_entitled')!, /WorkEasy360 Store/);
  assert.match(workeasy360ErrorMessage('no_seat')!, /seat/);
  for (const [code, reason] of [['not_entitled', null], ['no_seat', null], ['not_entitled', 'expired'], [null, 'no_seat'], [null, 'expired']] as const) {
    assert.equal(offersStore(code, reason), true, `${code}/${reason}`);
  }
  for (const [code, reason] of [['expired', null], ['account_conflict', null], [null, 'suspended'], [null, 'membership_inactive'], [null, null]] as const) {
    assert.equal(offersStore(code, reason), false, `${code}/${reason}`);
  }
  assert.match(accessEndedMessage('no_seat'), /seat/);
  assert.match(accessEndedMessage('made-up'), /access to WorkEasy360 Booking has ended/);
});

test('the start address only carries a page of this app as next, the launcher\'s organization as a UUID, and auto', () => {
  assert.equal(workeasy360StartUrl(START, '/appointments'), `${START}?next=%2Fappointments`);
  for (const bad of ['//evil.example', 'https://evil.example', '/api/auth/me', '/x?y=1', 'customers', null, undefined]) {
    assert.equal(workeasy360StartUrl(START, bad), START);
  }
  assert.equal(workeasy360StartUrl(START, '/'), START);
  assert.equal(workeasy360StartUrl(START, '/customers', { auto: true }), `${START}?next=%2Fcustomers&auto=1`);
  const org = '2B9C1E52-7A3F-4C11-9D0E-5F6A7B8C9D0E';
  assert.equal(workeasy360StartUrl(START, '/', { organization: org }), `${START}?organization=${org.toLowerCase()}`);
  // The launcher is never silent, and only a UUID is passed on.
  assert.equal(workeasy360StartUrl(START, '/', { organization: org, auto: true }), `${START}?organization=${org.toLowerCase()}`);
  assert.equal(workeasy360StartUrl(START, '/', { organization: 'not-a-uuid' }), START);
  assert.equal(isUuid(org), true);
  for (const bad of ['', 'x', `${org}x`, null, 7]) assert.equal(isUuid(bad), false);
  assert.equal(safeNext('/settings/team'), '/settings/team');
  assert.equal(safeNext('//evil.example'), null);
});

test('a page visit with no session starts a sign-in by itself when WorkEasy360 sign-in is on', () => {
  assert.equal(visit(), true);
  assert.equal(visit({ config: { ...CONFIG, enabled: false } }), false);
  assert.equal(visit({ config: { ...CONFIG, startUrl: null } }), false);
  assert.equal(visit({ config: null }), false);
});

test('never on the sign-in page or the other pages that need no session', () => {
  for (const pathname of ['/login', '/signup', '/accept-invite', '/forgot-password', '/reset-password', '/verify-email', '/book/glow-studio']) {
    assert.equal(visit({ pathname }), false, pathname);
  }
  for (const pathname of ['/', '/appointments', '/customers/c-1', '/settings/team', '/booking']) assert.equal(visit({ pathname }), true, pathname);
});

test('loop guard: no second automatic start within 60 seconds, one after', () => {
  const last = 1_000_000;
  assert.equal(visit({ lastAttempt: last, now: last + 1 }), false);
  assert.equal(visit({ lastAttempt: last, now: last + LOOP_GUARD_MS - 1 }), false);
  assert.equal(visit({ lastAttempt: last, now: last + LOOP_GUARD_MS }), true);
});

test('the loop guard lives in the tab, and a sign-in clears it; unusable storage never throws', () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  assert.equal(lastAutoStart(storage), 0);
  recordAutoStart(storage, 1234);
  assert.equal(data.get(AUTO_START_KEY), '1234');
  assert.equal(lastAutoStart(storage), 1234);
  clearAutoStart(storage);
  assert.equal(lastAutoStart(storage), 0);
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
  assert.equal(lastAutoStart(broken), 0);
  recordAutoStart(broken, 1);
  clearAutoStart(broken);
  assert.equal(lastAutoStart(undefined), 0);
});

test('signed-out marker: after a sign-out of Booking, nothing starts by itself', () => {
  assert.equal(visit({ cookie: 'a=1; we360_signed_out=1; b=2' }), false);
  // Cleared by a sign-in (empty value), or another cookie of a similar name: no effect.
  assert.equal(visit({ cookie: 'we360_signed_out=' }), true);
  assert.equal(visit({ cookie: 'x_we360_signed_out=1' }), true);
  assert.equal(signedOutMarked('we360_signed_out=1', null, 'http:'), false);
});

test('over https only the __Host- marker counts (a sibling site can plant a plain cookie, never a __Host- one)', () => {
  assert.equal(shouldAutoStart({ config: HTTPS, pathname: '/appointments', cookie: '__Host-we360_signed_out=1', protocol: 'https:', now: 1e6, lastAttempt: 0 }), false);
  assert.equal(shouldAutoStart({ config: HTTPS, pathname: '/appointments', cookie: 'we360_signed_out=1', protocol: 'https:', now: 1e6, lastAttempt: 0 }), true);
  // A server that names a plain marker over https is not trusted for it either.
  assert.equal(signedOutMarked('we360_signed_out=1', 'we360_signed_out', 'https:'), false);
  assert.equal(signedOutMarked('we360_signed_out=1', 'we360_signed_out', 'http:'), true);
});
