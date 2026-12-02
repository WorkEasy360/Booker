import type { JoinRole } from './config';

// WorkEasy360's default product role (ADR-078, docs/auto-trial/product-roles.md): the ID token's `product_role` claim,
// sent under the `organization` scope, mapped onto a WorkEasy360 Booking role for a person who signs in for the first
// time (docs/workeasy360-sso.md, "Roles").
//
// - The claim counts only as a lower-case identifier (^[a-z][a-z0-9_]{1,31}$); anything else is treated as absent.
// - Booking's roles are admin (shown as "Owner"), manager and staff. The Owner role belongs to the person whose sign-in
//   created the business, never to a claim: the platform's `admin` maps to manager, the most a claim can give here.
// - An absent or unknown claim (owner, super_admin, platform, anything new) gives WORKEASY360_DEFAULT_ROLE.
// - `organization_roles` is never read, and no claim grants anything beyond the business it signs in to.
// - Applied when the account is created only: a returning person keeps the role an Owner gave them here.

export const PRODUCT_ROLE_PATTERN = /^[a-z][a-z0-9_]{1,31}$/;

/**
 * Claim → Booking role. A Map, not an object literal, so a claim such as "constructor" cannot reach a prototype
 * member. Deliberately closed: nothing outside it grants a role.
 */
export const PRODUCT_ROLE_MAPPING: ReadonlyMap<string, JoinRole> = new Map<string, JoinRole>([
  // The platform's generic names.
  ['admin', 'manager'],
  ['member', 'staff'],
  ['viewer', 'staff'], // Booking has no read-only role; staff is its least privilege
  // Booking's own names, which Super Admin may also put in the policy.
  ['manager', 'manager'],
  ['staff', 'staff'],
]);

/** The claim when it is a well-formed product role name; otherwise undefined (treated as absent). */
export function readProductRole(raw: unknown): string | undefined {
  return typeof raw === 'string' && PRODUCT_ROLE_PATTERN.test(raw) ? raw : undefined;
}

/** The role of someone joining a business that already exists: the mapped claim, or the default. Never admin. */
export function roleForNewMember(claim: string | undefined, defaultRole: JoinRole): JoinRole {
  return (claim !== undefined ? PRODUCT_ROLE_MAPPING.get(claim) : undefined) ?? defaultRole;
}

/** Why a new account got its role, for the audit log. */
export function roleSource(claim: string | undefined, creator: boolean): string {
  if (creator) return 'creator of the business';
  if (claim === undefined) return 'default (no product_role)';
  return PRODUCT_ROLE_MAPPING.has(claim) ? `product_role ${claim}` : `default (unknown product_role ${claim})`;
}
