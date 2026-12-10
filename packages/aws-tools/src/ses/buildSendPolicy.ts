import { isRecord } from '@williamthorsen/toolbelt.objects';

/**
 * Returns the inline policy that lets a user send through one SES identity from one address, named for the
 * address's local part.
 */
export function buildSendPolicy({ accountId, from, identity, region }: SendPolicyInput): SendPolicy {
  const localPart = from.slice(0, from.lastIndexOf('@'));

  return {
    document: {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Action: 'ses:SendEmail',
          Resource: `arn:aws:ses:${region}:${accountId}:identity/${identity}`,
          Condition: { StringEquals: { 'ses:FromAddress': from } },
        },
      ],
    },
    name: `ses-send-${localPart}`,
  };
}

/**
 * Reports whether two policy documents grant the same permissions, ignoring the order of object keys, the
 * whitespace, and each statement's `Sid`, which only labels the statement.
 */
export function arePoliciesEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(sortKeys(stripSids(left))) === JSON.stringify(sortKeys(stripSids(right)));
}

/** An inline IAM policy: its name and its document. */
export interface SendPolicy {
  readonly document: Record<string, unknown>;
  readonly name: string;
}

/** What the send policy is built from. */
export interface SendPolicyInput {
  readonly accountId: string;
  readonly from: string;
  readonly identity: string;
  readonly region: string;
}

// region | Helpers

/** Returns a copy of a JSON value whose objects have their keys in sorted order, at every depth. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isRecord(value)) return value;

  return Object.fromEntries(
    Object.keys(value)
      .toSorted()
      .map((key) => [key, sortKeys(value[key])]),
  );
}

/** Returns a copy of a policy document whose statements do not have a `Sid`. */
function stripSids(document: unknown): unknown {
  if (!isRecord(document) || !Array.isArray(document['Statement'])) return document;

  const statements = document['Statement'].map((statement: unknown) => {
    if (!isRecord(statement)) return statement;
    const { Sid: _sid, ...rest } = statement;
    return rest;
  });
  return { ...document, Statement: statements };
}

// endregion | Helpers
