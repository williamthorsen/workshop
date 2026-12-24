import { isRecord } from '@williamthorsen/toolbelt.objects';

/**
 * Applies metadata to an item's JSON, returning a new item: The expiry and the username replace the values of the
 * category's built-in `expires` and `username` fields, each setting replaces the field with its name in the `settings`
 * section, and each other value replaces the field with its label in the `metadata` section. A section is added when
 * the item does not have it. Every field and section that the metadata does not name is kept.
 */
export function applySecretMetadata(item: Record<string, unknown>, metadata: SecretMetadata): Record<string, unknown> {
  let fields = readFields(item);
  const existingSections: unknown = item['sections'];
  let sections: readonly unknown[] = Array.isArray(existingSections) ? existingSections : [];

  if (metadata.expiresOn !== undefined) {
    fields = upsertField(fields, isExpiresField, {
      id: EXPIRES_FIELD_ID,
      type: 'DATE',
      label: 'expires',
      value: formatExpiryEpoch(metadata.expiresOn),
    });
  }
  if (metadata.username !== undefined) {
    fields = upsertField(fields, isUsernameField, {
      id: USERNAME_FIELD_ID,
      type: 'STRING',
      label: 'username',
      value: metadata.username,
    });
  }
  for (const { key, label, type } of SECTION_FIELDS) {
    const value = metadata[key];
    if (value === undefined) continue;

    fields = upsertField(fields, (field) => isSectionField(field, METADATA_SECTION.id, label), {
      section: METADATA_SECTION,
      type,
      label,
      value,
    });
    sections = withSection(sections, METADATA_SECTION);
  }
  const settings = Object.entries(metadata.settings ?? {});
  const settingsSection = findSettingsSection(sections);
  for (const [name, value] of settings) {
    fields = upsertField(fields, (field) => isSettingsSection(field['section']) && field['label'] === name, {
      section: settingsSection,
      type: 'STRING',
      label: name,
      value,
    });
    sections = withSection(sections, settingsSection);
  }

  return sections.length === 0 ? { ...item, fields } : { ...item, fields, sections };
}

/**
 * Clears one metadata value from an item's JSON, returning a new item: The category's own `expires` and `username`
 * fields are kept with an empty value, as a new item has them, and a field of the `metadata` section is removed.
 */
export function clearSecretMetadata(item: Record<string, unknown>, key: keyof SecretMetadata): Record<string, unknown> {
  const fields = readFields(item);
  if (key === 'expiresOn' || key === 'username') {
    const matches = key === 'expiresOn' ? isExpiresField : isUsernameField;
    return { ...item, fields: fields.map((field) => (matches(field) ? { ...field, value: '' } : field)) };
  }

  const label = SECTION_FIELDS.find((field) => field.key === key)?.label ?? '';
  return { ...item, fields: fields.filter((field) => !isSectionField(field, METADATA_SECTION.id, label)) };
}

/**
 * Reads the metadata of an item's JSON. A value that cannot be read, such as an expiry that is not a positive epoch,
 * is left unset, since a person may edit the item in the 1Password app.
 */
export function readSecretMetadata(item: Record<string, unknown>): SecretMetadata {
  const fields = readFields(item);
  const metadata: { -readonly [Key in keyof SecretMetadata]: SecretMetadata[Key] } = {};

  const expiresOn = parseExpiryEpoch(fields.find(isExpiresField)?.['value']);
  if (expiresOn !== undefined) metadata.expiresOn = expiresOn;
  const username = fields.find(isUsernameField)?.['value'];
  if (typeof username === 'string' && username !== '') metadata.username = username;
  for (const { key, label } of SECTION_FIELDS) {
    const value = fields.find((field) => isSectionField(field, METADATA_SECTION.id, label))?.['value'];
    if (typeof value === 'string' && value !== '') metadata[key] = value;
  }
  const settings = readSettings(fields);
  if (settings !== undefined) metadata.settings = settings;

  return metadata;
}

/** What `thor-secret` records about a secret besides its value. */
export interface SecretMetadata {
  /** The expiry date, as `YYYY-MM-DD`. */
  readonly expiresOn?: string;
  /** The vendor that issued the secret. */
  readonly issuer?: string;
  /** The issuer's identifier of a value that a rotation replaced and that is not yet revoked. */
  readonly pendingRevocation?: string;
  readonly renewalUrl?: string;
  /** The address of the secret whose value authenticates the creation of this one's successor. */
  readonly rotatedWith?: string;
  readonly scope?: string;
  /** The values that the issuer's route needs to reach the issuer, such as an account profile, keyed by name. */
  readonly settings?: Readonly<Record<string, string>>;
  /** The label by which the issuer identifies the token that holds the current value. */
  readonly tokenLabel?: string;
  /** The value of the category's `username` field, such as the ID of a key whose secret is the credential. */
  readonly username?: string;
}

// region | Helpers

const EXPIRES_FIELD_ID = 'expires';

const USERNAME_FIELD_ID = 'username';

/** The section that holds every metadata value except the expiry, which the category has a field of its own for. */
const METADATA_SECTION = { id: 'metadata', label: 'Metadata' } as const;

/** The section that holds the settings of the issuer's route, one field per setting, labelled by its name. */
const SETTINGS_SECTION = { id: 'settings', label: 'Settings' } as const;

/** The metadata values that live in the `metadata` section, each matched by its label. */
const SECTION_FIELDS = [
  { key: 'issuer', label: 'issuer', type: 'STRING' },
  { key: 'pendingRevocation', label: 'pending revocation', type: 'STRING' },
  { key: 'renewalUrl', label: 'renewal url', type: 'URL' },
  { key: 'rotatedWith', label: 'rotated with', type: 'STRING' },
  { key: 'scope', label: 'scope', type: 'STRING' },
  { key: 'tokenLabel', label: 'token label', type: 'STRING' },
] as const;

/** Returns the item's settings section, or the section to add when the item does not have one. */
function findSettingsSection(sections: readonly unknown[]): Record<string, unknown> {
  return sections.find(isSettingsSection) ?? SETTINGS_SECTION;
}

/**
 * Converts a `YYYY-MM-DD` date to the epoch, in seconds, of its local midnight, which is what `op` itself stores for
 * the assignment `expires[date]=YYYY-MM-DD`.
 */
function formatExpiryEpoch(date: string): string {
  const [year, month, day] = date.split('-').map(Number);

  return String(new Date(year ?? 0, (month ?? 1) - 1, day ?? 1).getTime() / 1000);
}

/** Returns whether a field is the category's built-in expiry. */
function isExpiresField(field: Record<string, unknown>): boolean {
  return field['id'] === EXPIRES_FIELD_ID && field['section'] === undefined;
}

/** Returns whether a field is the one with the label in the section whose ID is `sectionId`. */
function isSectionField(field: Record<string, unknown>, sectionId: string, label: string): boolean {
  const section = field['section'];

  return isRecord(section) && section['id'] === sectionId && field['label'] === label;
}

/**
 * Returns whether a section, or a field's reference to one, is the settings section, matched by its ID or by its
 * label, since a section that the 1Password app creates has a generated ID.
 */
function isSettingsSection(section: unknown): section is Record<string, unknown> {
  return isRecord(section) && (section['id'] === SETTINGS_SECTION.id || section['label'] === SETTINGS_SECTION.label);
}

/** Returns whether a field is the category's built-in username. */
function isUsernameField(field: Record<string, unknown>): boolean {
  return field['id'] === USERNAME_FIELD_ID && field['section'] === undefined;
}

/** Converts a stored epoch, in seconds, to its local `YYYY-MM-DD` date. `op` stores `0` for an unset date. */
function parseExpiryEpoch(value: unknown): string | undefined {
  const seconds = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : 0;
  if (seconds <= 0) return undefined;

  const date = new Date(seconds * 1000);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${date.getFullYear()}-${month}-${day}`;
}

/** Returns an item's fields that are objects. */
function readFields(item: Record<string, unknown>): Array<Record<string, unknown>> {
  const fields = item['fields'];

  return Array.isArray(fields) ? fields.filter(isRecord) : [];
}

/** Reads the non-empty fields of the settings section by label, or returns `undefined` when there are none. */
function readSettings(fields: ReadonlyArray<Record<string, unknown>>): Record<string, string> | undefined {
  const settings: Record<string, string> = {};
  for (const field of fields) {
    const { label, section, value } = field;
    if (!isSettingsSection(section)) continue;
    if (typeof label === 'string' && label !== '' && typeof value === 'string' && value !== '') {
      settings[label] = value;
    }
  }

  return Object.keys(settings).length === 0 ? undefined : settings;
}

/** Replaces the value of the first field that matches, or appends the field when none does. */
function upsertField(
  fields: ReadonlyArray<Record<string, unknown>>,
  matches: (field: Record<string, unknown>) => boolean,
  field: Record<string, unknown>,
): Array<Record<string, unknown>> {
  const index = fields.findIndex(matches);
  if (index === -1) return [...fields, field];

  return fields.map((existing, position) => (position === index ? { ...existing, value: field['value'] } : existing));
}

/** Returns the sections with `section` appended, unless a section with its ID is already among them. */
function withSection(sections: readonly unknown[], section: Readonly<Record<string, unknown>>): readonly unknown[] {
  return sections.some((existing) => isRecord(existing) && existing['id'] === section['id'])
    ? sections
    : [...sections, section];
}

// endregion | Helpers
