/**
 * Returns the creation route for the issuer that a secret's metadata names, matched without regard to case or
 * surrounding whitespace, or `undefined` for an issuer without one or a secret that does not name its issuer.
 */
export function findIssuerRoute(issuer: string | undefined): IssuerRoute | undefined {
  const name = issuer?.trim().toLowerCase();

  return ISSUER_ROUTES.find((route) => route.name.toLowerCase() === name);
}

/** The issuers whose API creates a secret's successor without a person. A new route is added here. */
export const ISSUER_ROUTES = [{ id: 'vercel', name: 'Vercel' }] as const;

/** An issuer that has a creation route. */
export type IssuerRoute = (typeof ISSUER_ROUTES)[number];
