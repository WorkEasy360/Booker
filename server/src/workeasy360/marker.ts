import type { Response } from 'express';
import { securityConfig } from '../config/security';
import { signedOutMarkerName } from './config';

// The signed-out marker (docs/workeasy360-sso.md, "Automatic sign-in"). After someone signs out of WorkEasy360 Booking,
// a page visit must not start a WorkEasy360 sign-in by itself and sign them straight back in. Both sign-outs set it; a
// sign-in (WorkEasy360 or password) clears it. It grants nothing, so the app may read it (not httpOnly). Host-only
// (no Domain), Path=/, and __Host- with Secure in production, so a sibling site under workeasy360.com cannot plant it.

/** Browsers keep a cookie at most 400 days; half a year is plenty for "you signed out here". */
const MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;

export function signedOutMarker(): string {
  return signedOutMarkerName(securityConfig().production);
}

function options() {
  return { httpOnly: false, secure: securityConfig().cookieSecure, sameSite: 'lax' as const, path: '/' };
}

export function markSignedOut(res: Response): void {
  res.cookie(signedOutMarker(), '1', { ...options(), maxAge: MAX_AGE_MS });
}

export function clearSignedOut(res: Response): void {
  res.clearCookie(signedOutMarker(), options());
}
