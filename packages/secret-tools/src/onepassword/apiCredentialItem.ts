import { isRecord } from '@williamthorsen/toolbelt.objects';

import type { ConsumerField } from '../consumers/parseConsumerAddress.ts';
import { readConsumers } from './secretConsumers.ts';
import { readSecretMetadata } from './secretMetadata.ts';

/** Builds the JSON template of a new API Credential item, in the shape that `op item template get` prints. */
export function buildItemTemplate(title: string, secret: string): Record<string, unknown> {
  return {
    title,
    category: 'API_CREDENTIAL',
    fields: TEMPLATE_FIELDS.map((field) => ({ ...field, value: field.id === CREDENTIAL_FIELD_ID ? secret : '' })),
  };
}

/** Returns the field that holds an API Credential item's value. */
export function findCredentialField(item: Record<string, unknown>): Record<string, unknown> | undefined {
  return readFields(item).find(
    (field): field is Record<string, unknown> => isRecord(field) && field['id'] === CREDENTIAL_FIELD_ID,
  );
}

/** Returns whether an item has the consumer whose address is exactly `address`. */
export function hasConsumer(item: Record<string, unknown>, address: string): boolean {
  return readConsumers(item).some((consumer) => consumer.address === address);
}

/** Returns the value of each field that a consumer can receive, `undefined` for an empty one. */
export function readFieldValues(item: Record<string, unknown>): Record<ConsumerField, string | undefined> {
  const credential = findCredentialField(item)?.['value'];

  return {
    credential: typeof credential === 'string' && credential !== '' ? credential : undefined,
    username: readSecretMetadata(item).username,
  };
}

/** Returns the item with its credential field's value replaced, keeping every other field. */
export function replaceCredential(item: Record<string, unknown>, value: string): Record<string, unknown> {
  const fields = readFields(item).map((field) =>
    isRecord(field) && field['id'] === CREDENTIAL_FIELD_ID ? { ...field, value } : field,
  );

  return { ...item, fields };
}

// region | Helpers

const CREDENTIAL_FIELD_ID = 'credential';

/** The fields of the API Credential category, as `op item template get "API Credential"` prints them. */
const TEMPLATE_FIELDS = [
  { id: 'notesPlain', type: 'STRING', purpose: 'NOTES', label: 'notesPlain' },
  { id: 'username', type: 'STRING', label: 'username' },
  { id: CREDENTIAL_FIELD_ID, type: 'CONCEALED', label: 'credential' },
  { id: 'type', type: 'MENU', label: 'type' },
  { id: 'filename', type: 'STRING', label: 'filename' },
  { id: 'validFrom', type: 'DATE', label: 'valid from' },
  { id: 'expires', type: 'DATE', label: 'expires' },
  { id: 'hostname', type: 'STRING', label: 'hostname' },
] as const;

/** Returns an item's fields, or an empty list for an item without a list of them. */
function readFields(item: Record<string, unknown>): readonly unknown[] {
  const fields = item['fields'];

  return Array.isArray(fields) ? fields : [];
}

// endregion | Helpers
