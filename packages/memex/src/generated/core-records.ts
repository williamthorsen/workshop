// Generated from schemas/v1 by `pnpm run generate:types`. Do not edit; edit the schemas and regenerate.

/**
 * A piece of knowledge.
 */
export interface AssertionFields {
  /**
   * The record's identity, a ULID, permanent across moves and renames.
   */
  id: string;
  /**
   * One of the record types that the store's store.yaml declares.
   */
  'record-type': string;
  /**
   * A one-line description of the record.
   */
  title: string;
  /**
   * When the record was written: a UTC timestamp, or a calendar date when the time of day is not known.
   */
  'created-at': string;
  /**
   * Free-form tags.
   */
  tags?: string[];
  /**
   * The record that this one replaces.
   */
  supersedes?: string;
  /**
   * The evidence for what the record states: references to records, normally documents, or material outside every store.
   *
   * Items: A reference to a record, or material outside every store, named by at least one of kind, ref, and url.
   */
  sources?: (
    | string
    | {
        /**
         * What the material is, such as web-page or email-thread.
         */
        kind?: string;
        /**
         * An identifier of the material in its own system.
         */
        ref?: string;
        /**
         * Where the material can be read.
         */
        url?: string;
      }
  )[];
  /**
   * The same thing as another system holds it, such as an entry in the books or a ticket.
   *
   * Items: An item in another system that corresponds to the record. It needs a ref or a url.
   */
  'external-refs'?: ((
    | {
        /**
         * The item's identifier in the system.
         */
        ref: string;
      }
    | {
        /**
         * Where the item can be read.
         */
        url: string;
      }
  ) & {
    /**
     * The system that holds the item, such as books or registry.
     */
    system: string;
    /**
     * What the item is to the record, which tells apart several items of one system.
     */
    kind?: string;
    /**
     * The item's identifier in the system.
     */
    ref?: string;
    /**
     * Where the item can be read.
     */
    url?: string;
  })[];
  /**
   * The contexts in which the assertion holds.
   */
  'applies-to'?: string[];
  /**
   * When the assertion was last checked against its sources: a UTC timestamp, or a calendar date.
   */
  'verified-at'?: string;
  [k: string]: unknown;
}

/**
 * An obligation due by a time or a date, with whether it was met and what met it.
 */
export interface DeadlineFields {
  /**
   * The record's identity, a ULID, permanent across moves and renames.
   */
  id: string;
  /**
   * One of the record types that the store's store.yaml declares.
   */
  'record-type': string;
  /**
   * A one-line description of the record.
   */
  title: string;
  /**
   * When the record was written: a UTC timestamp, or a calendar date when the time of day is not known.
   */
  'created-at': string;
  /**
   * Free-form tags.
   */
  tags?: string[];
  /**
   * The record that this one replaces.
   */
  supersedes?: string;
  /**
   * The evidence for what the record states: references to records, normally documents, or material outside every store.
   *
   * Items: A reference to a record, or material outside every store, named by at least one of kind, ref, and url.
   */
  sources?: (
    | string
    | {
        /**
         * What the material is, such as web-page or email-thread.
         */
        kind?: string;
        /**
         * An identifier of the material in its own system.
         */
        ref?: string;
        /**
         * Where the material can be read.
         */
        url?: string;
      }
  )[];
  /**
   * The same thing as another system holds it, such as an entry in the books or a ticket.
   *
   * Items: An item in another system that corresponds to the record. It needs a ref or a url.
   */
  'external-refs'?: ((
    | {
        /**
         * The item's identifier in the system.
         */
        ref: string;
      }
    | {
        /**
         * Where the item can be read.
         */
        url: string;
      }
  ) & {
    /**
     * The system that holds the item, such as books or registry.
     */
    system: string;
    /**
     * What the item is to the record, which tells apart several items of one system.
     */
    kind?: string;
    /**
     * The item's identifier in the system.
     */
    ref?: string;
    /**
     * Where the item can be read.
     */
    url?: string;
  })[];
  /**
   * What is due, such as tax-filing or payment.
   */
  kind: string;
  /**
   * When it is due. A UTC timestamp, a calendar date, a month, or a year. A date, a month, or a year includes its whole span.
   */
  due: string;
  /**
   * The state of the obligation: open (not yet met, missed, or waived), met, missed (not met by its due date; a met-by records a late fulfilment), or waived (released, with the waiver among the sources).
   */
  status: 'open' | 'met' | 'missed' | 'waived';
  /**
   * The records that met the obligation, normally events or documents. Required when the status is met.
   *
   * Items: The target record's filename stem: <slug>--<ulid>, or the bare <ulid> for a record of a type without a slug.
   */
  'met-by'?: string[];
  /**
   * The entities involved, each with its part, such as obligor or authority.
   *
   * Items: An entity involved in a record, with the part that it plays.
   */
  participants?: {
    /**
     * The entity involved.
     */
    entity: string;
    /**
     * The part that the entity plays, such as filer or obligor.
     */
    role?: string;
  }[];
  [k: string]: unknown;
}

/**
 * A file, such as a contract, an email, a filed return, or a resolution.
 */
export interface DocumentFields {
  /**
   * The record's identity, a ULID, permanent across moves and renames.
   */
  id: string;
  /**
   * One of the record types that the store's store.yaml declares.
   */
  'record-type': string;
  /**
   * A one-line description of the record.
   */
  title: string;
  /**
   * When the record was written: a UTC timestamp, or a calendar date when the time of day is not known.
   */
  'created-at': string;
  /**
   * Free-form tags.
   */
  tags?: string[];
  /**
   * The record that this one replaces.
   */
  supersedes?: string;
  /**
   * The evidence for what the record states: references to records, normally documents, or material outside every store.
   *
   * Items: A reference to a record, or material outside every store, named by at least one of kind, ref, and url.
   */
  sources?: (
    | string
    | {
        /**
         * What the material is, such as web-page or email-thread.
         */
        kind?: string;
        /**
         * An identifier of the material in its own system.
         */
        ref?: string;
        /**
         * Where the material can be read.
         */
        url?: string;
      }
  )[];
  /**
   * The same thing as another system holds it, such as an entry in the books or a ticket.
   *
   * Items: An item in another system that corresponds to the record. It needs a ref or a url.
   */
  'external-refs'?: ((
    | {
        /**
         * The item's identifier in the system.
         */
        ref: string;
      }
    | {
        /**
         * Where the item can be read.
         */
        url: string;
      }
  ) & {
    /**
     * The system that holds the item, such as books or registry.
     */
    system: string;
    /**
     * What the item is to the record, which tells apart several items of one system.
     */
    kind?: string;
    /**
     * The item's identifier in the system.
     */
    ref?: string;
    /**
     * Where the item can be read.
     */
    url?: string;
  })[];
  /**
   * Such as contract, email, tax-return, or resolution.
   */
  kind: string;
  /**
   * The attachment, relative to the store root, under files/.
   */
  file?: string;
  /**
   * The document's date: signed, issued, sent, or filed. A UTC timestamp, a calendar date, a month, or a year.
   */
  date?: string;
  [k: string]: unknown;
}

/**
 * A person or an organization.
 */
export interface EntityFields {
  /**
   * The record's identity, a ULID, permanent across moves and renames.
   */
  id: string;
  /**
   * One of the record types that the store's store.yaml declares.
   */
  'record-type': string;
  /**
   * A one-line description of the record.
   */
  title: string;
  /**
   * When the record was written: a UTC timestamp, or a calendar date when the time of day is not known.
   */
  'created-at': string;
  /**
   * Free-form tags.
   */
  tags?: string[];
  /**
   * The record that this one replaces.
   */
  supersedes?: string;
  /**
   * The evidence for what the record states: references to records, normally documents, or material outside every store.
   *
   * Items: A reference to a record, or material outside every store, named by at least one of kind, ref, and url.
   */
  sources?: (
    | string
    | {
        /**
         * What the material is, such as web-page or email-thread.
         */
        kind?: string;
        /**
         * An identifier of the material in its own system.
         */
        ref?: string;
        /**
         * Where the material can be read.
         */
        url?: string;
      }
  )[];
  /**
   * The same thing as another system holds it, such as an entry in the books or a ticket.
   *
   * Items: An item in another system that corresponds to the record. It needs a ref or a url.
   */
  'external-refs'?: ((
    | {
        /**
         * The item's identifier in the system.
         */
        ref: string;
      }
    | {
        /**
         * Where the item can be read.
         */
        url: string;
      }
  ) & {
    /**
     * The system that holds the item, such as books or registry.
     */
    system: string;
    /**
     * What the item is to the record, which tells apart several items of one system.
     */
    kind?: string;
    /**
     * The item's identifier in the system.
     */
    ref?: string;
    /**
     * Where the item can be read.
     */
    url?: string;
  })[];
  /**
   * person, company, government, or another kind that the store uses.
   */
  kind: string;
  /**
   * The values by which a scheme identifies the entity, such as a registration number, an email domain, or a chat channel.
   */
  identifiers?: {
    /**
     * The scheme that issues the identifier.
     */
    scheme: string;
    /**
     * The identifier.
     */
    value: string;
  }[];
  /**
   * Email addresses, phone numbers, postal addresses, and websites.
   */
  contacts?: {
    /**
     * email, phone, postal-address, website, or another kind.
     */
    kind: string;
    /**
     * The contact detail.
     */
    value: string;
  }[];
  /**
   * This entity's relations to others, such as employee-of or director-of. The inverse of each is derived, not stored.
   */
  relations?: {
    /**
     * The relation, such as employee-of, director-of, or accountant-for.
     */
    kind: string;
    /**
     * The entity to which this one is related.
     */
    entity: string;
    /**
     * When the relation began. A UTC timestamp, a calendar date, a month, or a year.
     */
    from?: string;
    /**
     * When the relation ended. A UTC timestamp, a calendar date, a month, or a year. A date, a month, or a year includes its whole span.
     */
    to?: string;
  }[];
  [k: string]: unknown;
}

/**
 * Something that happens at a time or on a date.
 */
export interface EventFields {
  /**
   * The record's identity, a ULID, permanent across moves and renames.
   */
  id: string;
  /**
   * One of the record types that the store's store.yaml declares.
   */
  'record-type': string;
  /**
   * A one-line description of the record.
   */
  title: string;
  /**
   * When the record was written: a UTC timestamp, or a calendar date when the time of day is not known.
   */
  'created-at': string;
  /**
   * Free-form tags.
   */
  tags?: string[];
  /**
   * The record that this one replaces.
   */
  supersedes?: string;
  /**
   * The evidence for what the record states: references to records, normally documents, or material outside every store.
   *
   * Items: A reference to a record, or material outside every store, named by at least one of kind, ref, and url.
   */
  sources?: (
    | string
    | {
        /**
         * What the material is, such as web-page or email-thread.
         */
        kind?: string;
        /**
         * An identifier of the material in its own system.
         */
        ref?: string;
        /**
         * Where the material can be read.
         */
        url?: string;
      }
  )[];
  /**
   * The same thing as another system holds it, such as an entry in the books or a ticket.
   *
   * Items: An item in another system that corresponds to the record. It needs a ref or a url.
   */
  'external-refs'?: ((
    | {
        /**
         * The item's identifier in the system.
         */
        ref: string;
      }
    | {
        /**
         * Where the item can be read.
         */
        url: string;
      }
  ) & {
    /**
     * The system that holds the item, such as books or registry.
     */
    system: string;
    /**
     * What the item is to the record, which tells apart several items of one system.
     */
    kind?: string;
    /**
     * The item's identifier in the system.
     */
    ref?: string;
    /**
     * Where the item can be read.
     */
    url?: string;
  })[];
  /**
   * What happens, such as meeting, tax-filing, or dividend.
   */
  kind: string;
  /**
   * When it happens or begins. A UTC timestamp, a calendar date, a month, or a year.
   */
  date: string;
  /**
   * When it ends. A UTC timestamp, a calendar date, a month, or a year. A date, a month, or a year includes its whole span.
   */
  end?: string;
  /**
   * The entities involved, each with the part that it played in the event.
   *
   * Items: An entity involved in a record, with the part that it plays.
   */
  participants?: {
    /**
     * The entity involved.
     */
    entity: string;
    /**
     * The part that the entity plays, such as filer or obligor.
     */
    role?: string;
  }[];
  [k: string]: unknown;
}
