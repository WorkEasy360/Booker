import { createPrivateKey, createPublicKey, randomUUID, type KeyObject } from 'crypto';
import { Router } from 'express';
import { importPKCS8, SignJWT } from 'jose';
import { BACKCHANNEL_PATH, START_PATH, WELL_KNOWN_PATH } from './config';
import { workeasy360 } from './runtime';
import { log } from './log';

// Automatic sign-in setup (ADR-074 section 3): GET /.well-known/workeasy360-sso, schema workeasy360-sso/1.
// Super Admin reads it to register this product's addresses and public key without manual identity-provider work, and
// keeps re-reading it so keys and addresses follow it (docs/workeasy360-sso.md, "Automatic setup").
//
// It names the product code, client id, issuer and private_key_jwt; the launch, callback, sign-out-return and
// back-channel-logout addresses, all on this app's own origin; and the PUBLIC half of the client key. Every value comes
// from the WORKEASY360_* settings, never from the request. With ?challenge= it adds a proof that this origin holds the
// private key: a JWT signed with it, typ w360-sso-setup+jwt, iss = sub = the client id, aud = <issuer>/sso-setup, nonce =
// the challenge and 120 s of life. Its audience is never the token endpoint, so a proof can never act as a client
// assertion. 404 until sign-in is configured (Super Admin shows "Pending Configuration"); no network call is made.

export const SCHEMA = 'workeasy360-sso/1';
export const PROOF_TYPE = 'w360-sso-setup+jwt';
export const CONNECTOR = { name: 'workeasy360-booking-express', version: '1.0.0' } as const;
/** The platform accepts at most 300 s; its reference connector issues 120. */
export const PROOF_SECONDS = 120;
/** A challenge is the platform's fresh random token: URL-safe characters only, bounded. */
const CHALLENGE = /^[A-Za-z0-9._~-]{8,256}$/;
/** JWK members that belong to a private (or symmetric) key; none of them may ever be published. */
const PRIVATE_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'] as const;

type Alg = 'RS256' | 'ES256';

/** The client key, as the token exchange uses it: RS256 for RSA, ES256 for P-256. */
function clientKey(pem: string): { key: KeyObject; alg: Alg } {
  const key = createPrivateKey(pem);
  if (key.asymmetricKeyType === 'rsa') return { key, alg: 'RS256' };
  if (key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1') return { key, alg: 'ES256' };
  throw new Error('the client key must be RSA or EC P-256');
}

/** The public half only, as a JWK with the registered kid. */
export function publicJwk(key: KeyObject, keyId: string, alg: Alg): Record<string, unknown> {
  const jwk = createPublicKey(key).export({ format: 'jwk' }) as Record<string, unknown>;
  for (const member of PRIVATE_MEMBERS) delete jwk[member];
  return { ...jwk, kid: keyId, alg, use: 'sig' };
}

export function wellKnownRouter(): Router {
  const router = Router();
  router.get(WELL_KNOWN_PATH, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const settings = workeasy360()?.settings;
    if (!settings) { res.status(404).json({ error: 'not_configured' }); return; }

    const challenge = req.query.challenge;
    if (challenge !== undefined && (typeof challenge !== 'string' || !CHALLENGE.test(challenge))) {
      res.status(400).json({ error: 'invalid_challenge' });
      return;
    }

    let key: KeyObject;
    let alg: Alg;
    try {
      ({ key, alg } = clientKey(settings.privateKeyPem));
    } catch (err) {
      // The message never carries key material.
      log.warn({ detail: err instanceof Error ? err.message : 'unknown' }, 'setup document: client key unusable');
      res.status(503).json({ error: 'key_unavailable' });
      return;
    }

    const origin = new URL(settings.redirectUri).origin;
    const document: Record<string, unknown> = {
      schema: SCHEMA,
      connector: CONNECTOR,
      product_code: settings.productCode,
      client_id: settings.clientId,
      issuer: settings.issuer,
      token_endpoint_auth_method: 'private_key_jwt',
      // The launcher appends ?organization=<uuid>; this address always starts a sign-in for it.
      launch_url: `${origin}${START_PATH}`,
      redirect_uris: [settings.redirectUri],
      post_logout_redirect_uris: settings.postLogoutRedirectUri ? [settings.postLogoutRedirectUri] : [],
      backchannel_logout_uri: `${origin}${BACKCHANNEL_PATH}`,
      jwks: { keys: [publicJwk(key, settings.keyId, alg)] },
    };

    if (typeof challenge === 'string') {
      try {
        const now = Math.floor(Date.now() / 1000);
        const signingKey = await importPKCS8(key.export({ type: 'pkcs8', format: 'pem' }).toString(), alg);
        document.proof = await new SignJWT({ nonce: challenge })
          .setProtectedHeader({ alg, kid: settings.keyId, typ: PROOF_TYPE })
          .setIssuer(settings.clientId)
          .setSubject(settings.clientId)
          .setAudience(`${settings.issuer.replace(/\/+$/, '')}/sso-setup`)
          .setIssuedAt(now)
          .setExpirationTime(now + PROOF_SECONDS)
          .setJti(randomUUID())
          .sign(signingKey);
      } catch (err) {
        log.warn({ detail: err instanceof Error ? err.name : 'unknown' }, 'setup document: proof could not be signed');
        res.status(503).json({ error: 'key_unavailable' });
        return;
      }
    }
    res.json(document);
  });
  return router;
}
