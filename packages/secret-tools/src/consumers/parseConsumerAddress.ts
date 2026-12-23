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

/** A consumer's address with the type of place that it names and its three segments. */
export interface ConsumerAddress {
  readonly address: string;
  /** The repository on GitHub, or the project on Vercel. */
  readonly container: string;
  /** The name of the secret or the variable. */
  readonly name: string;
  /** The owner of the repository on GitHub, or the team on Vercel. */
  readonly owner: string;
  readonly type: ConsumerType;
}

/** The kinds of place to which a secret's value can be copied. */
export type ConsumerType = (typeof CONSUMER_TYPES)[number]['type'];

/** Renders every address form with its description, one per line, each indented by `indent`. */
export function formatConsumerForms(indent: string): string {
  const width = Math.max(...CONSUMER_TYPES.map(({ form }) => form.length));

  return CONSUMER_TYPES.map(({ description, form }) => `${indent}${form.padEnd(width)}  ${description}`).join('\n');
}

/**
 * Validates a consumer's address against the forms of `CONSUMER_TYPES`, returning it with its type and segments. An
 * address that matches none of them is a usage error that names every form.
 */
export function parseConsumerAddress(address: string): ConsumerAddress {
  for (const { pattern, type } of CONSUMER_TYPES) {
    const [, owner, container, name] = pattern.exec(address) ?? [];
    if (owner !== undefined && container !== undefined && name !== undefined) {
      return { address, container, name, owner, type };
    }
  }

  throw new UsageError(
    `"${address}" is not a consumer address. A consumer is addressed in one of these forms:\n${formatConsumerForms('  ')}`,
  );
}

// region | Helpers

/**
 * Builds the pattern of `<prefix>:<owner>/<container>/<NAME>`, whose first two segments are names as GitHub and Vercel
 * accept them and whose last is a name that both accept for a secret or a variable.
 */
function buildPattern(prefix: string): RegExp {
  return new RegExp(`^${prefix}:([A-Za-z0-9._-]+)/([A-Za-z0-9._-]+)/([A-Za-z_][A-Za-z0-9_]*)$`);
}

// endregion | Helpers
