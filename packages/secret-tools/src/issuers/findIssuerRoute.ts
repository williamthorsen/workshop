import type { IssuerRoute } from './issuerRoute.ts';

/**
 * Returns the route of the issuer that a secret's metadata names, matched without regard to case or surrounding
 * whitespace, or `undefined` for an issuer without one or a secret that does not name its issuer.
 */
export function findIssuerRoute(routes: readonly IssuerRoute[], issuer: string | undefined): IssuerRoute | undefined {
  const name = issuer?.trim().toLowerCase();

  return routes.find((route) => route.name.toLowerCase() === name);
}
