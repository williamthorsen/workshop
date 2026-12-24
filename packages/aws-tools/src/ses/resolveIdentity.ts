// The characters that IAM allows in a policy name, which embeds the From address's local part.
const POLICY_NAME_PATTERN = /^[\w+=,.@-]+$/;

/**
 * Returns the SES identity from which `from` sends, defaulting to the domain of `from`, or the problem with either
 * value, worded with the names that `nameOf` gives them, such as `--from` for a flag.
 */
export function resolveIdentity(
  { from, identity }: { readonly from: string; readonly identity: string | undefined },
  nameOf: (field: 'from' | 'identity') => string,
): { readonly identity: string; readonly ok: true } | { readonly ok: false; readonly problem: string } {
  const at = from.lastIndexOf('@');
  const localPart = from.slice(0, at);
  const domain = from.slice(at + 1);
  if (at <= 0 || domain === '' || /\s/.test(from)) {
    return { ok: false, problem: `${nameOf('from')} takes an email address, not '${from}'` };
  }
  if (!POLICY_NAME_PATTERN.test(localPart)) {
    return {
      ok: false,
      problem:
        `${nameOf('from')}'s local part '${localPart}' names the policy, ` +
        'so it may contain only letters, digits, and +=,.@_-',
    };
  }

  const resolved = identity ?? domain;
  if (resolved.includes('@')) {
    return { ok: false, problem: `${nameOf('identity')} takes a domain, not an email address: '${resolved}'` };
  }

  return { identity: resolved, ok: true };
}
