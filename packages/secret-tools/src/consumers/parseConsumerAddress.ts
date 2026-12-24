import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

/**
 * The consumer types, each with the form of its address and the pattern that validates it. A new type is added
 * here.
 */
export const CONSUMER_TYPES = [
  {
    type: 'github',
    form: 'github:<owner>/<repo>/<NAME>',
    description: "A repository's Actions secret",
    pattern: buildPattern('github'),
  },
  {
    type: 'vercel',
    form: 'vercel:<team>/<project>/<NAME>',
    description: "A project's sensitive environment variable, in Production and Preview",
    pattern: buildPattern('vercel'),
  },
] as const;

/** A consumer's address with the type of place that it names, its three segments, and the field that it receives. */
export interface ConsumerAddress {
  readonly address: string;
  /** The repository on GitHub, or the project on Vercel. */
  readonly container: string;
  readonly field: ConsumerField;
  /** The name of the secret or the variable. */
  readonly name: string;
  /** The owner of the repository on GitHub, or the team on Vercel. */
  readonly owner: string;
  readonly type: ConsumerType;
}

/** The field of a secret's item that a consumer receives: `username` for an address that ends in `#username`. */
export type ConsumerField = 'credential' | 'username';

/** The kinds of place to which a secret's value can be copied. */
export type ConsumerType = (typeof CONSUMER_TYPES)[number]['type'];

/**
 * Renders every address form with its description, one per line, each indented by `indent`, followed by a line that
 * states the suffix.
 */
export function formatConsumerForms(indent: string): string {
  const width = Math.max(...CONSUMER_TYPES.map(({ form }) => form.length));
  const forms = CONSUMER_TYPES.map(({ description, form }) => `${indent}${form.padEnd(width)}  ${description}`);

  return [...forms, `${indent}${USERNAME_SUFFIX_NOTE}`].join('\n');
}

/**
 * Validates a consumer's address against the forms of `CONSUMER_TYPES`, returning it with its type, segments, and
 * field. An address that matches none of them, or ends in a suffix other than `#username`, is a usage error.
 */
export function parseConsumerAddress(address: string): ConsumerAddress {
  const [base, suffix] = splitSuffix(address);
  if (suffix !== undefined && suffix !== USERNAME_SUFFIX) {
    throw new UsageError(`"${address}" ends in "#${suffix}"; a consumer address may end in #${USERNAME_SUFFIX} alone.`);
  }

  const field: ConsumerField = suffix === undefined ? 'credential' : 'username';
  for (const { pattern, type } of CONSUMER_TYPES) {
    const [, owner, container, name] = pattern.exec(base) ?? [];
    if (owner !== undefined && container !== undefined && name !== undefined) {
      return { address, container, field, name, owner, type };
    }
  }

  throw new UsageError(
    `"${address}" is not a consumer address. A consumer is addressed in one of these forms:\n${formatConsumerForms('  ')}`,
  );
}

/**
 * Returns the value that the consumer at `address` receives: the value of its field, `undefined` when that field is
 * empty. An address that does not parse receives the credential, so that its push fails with the form's error.
 */
export function selectConsumerValue(
  address: string,
  values: Readonly<Record<ConsumerField, string | undefined>>,
): string | undefined {
  try {
    return values[parseConsumerAddress(address).field];
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;

    return values.credential;
  }
}

// region | Helpers

/** The one suffix that an address accepts, which names the item's field. */
const USERNAME_SUFFIX = 'username';

/** The line of `formatConsumerForms` that states the suffix. */
const USERNAME_SUFFIX_NOTE = `Append #${USERNAME_SUFFIX} to either form to copy the item's username in place of its credential`;

/**
 * Builds the pattern of `<prefix>:<owner>/<container>/<NAME>`, whose first two segments are names as GitHub and Vercel
 * accept them and whose last is a name that both accept for a secret or a variable.
 */
function buildPattern(prefix: string): RegExp {
  return new RegExp(`^${prefix}:([A-Za-z0-9._-]+)/([A-Za-z0-9._-]+)/([A-Za-z_][A-Za-z0-9_]*)$`);
}

/** Splits an address at its first `#`, returning the part before it and the suffix after it, if any. */
function splitSuffix(address: string): [string, string | undefined] {
  const index = address.indexOf('#');

  return index === -1 ? [address, undefined] : [address.slice(0, index), address.slice(index + 1)];
}

// endregion | Helpers
