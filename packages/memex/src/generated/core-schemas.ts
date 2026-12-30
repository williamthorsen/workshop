// Generated from schemas/v1 by `pnpm run generate:types`. Do not edit; edit the schemas and regenerate.

/** The shipped version-1 schemas, keyed by name. */
export const CORE_SCHEMAS = {
  common: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json',
    title: 'Common record fields',
    description:
      "The fields that a record of any type may contain. A record is validated against this schema composed with its type's schema.",
    type: 'object',
    required: ['id', 'record-type', 'title', 'created-at'],
    properties: {
      id: {
        title: 'ID',
        description: "The record's identity, a ULID, permanent across moves and renames.",
        $ref: '#/$defs/ulid',
      },
      'record-type': {
        title: 'Record type',
        description: "One of the record types that the store's store.yaml declares.",
        type: 'string',
        minLength: 1,
      },
      title: { title: 'Title', description: 'A one-line description of the record.', type: 'string', minLength: 1 },
      'created-at': {
        title: 'Created at',
        description:
          'When the record was written: a UTC timestamp, or a calendar date when the time of day is not known.',
        $ref: '#/$defs/timestamp',
      },
      tags: { title: 'Tags', description: 'Free-form tags.', type: 'array', items: { type: 'string', minLength: 1 } },
      supersedes: {
        title: 'Supersedes',
        description: 'The record that this one replaces.',
        $ref: '#/$defs/reference',
        'x-memex-ref': {},
      },
      sources: {
        title: 'Sources',
        description:
          'The evidence for what the record states: references to records, normally documents, or material outside every store.',
        type: 'array',
        items: { $ref: '#/$defs/source' },
      },
      'external-refs': {
        title: 'External refs',
        description: 'The same thing as another system holds it, such as an entry in the books or a ticket.',
        type: 'array',
        items: { $ref: '#/$defs/external-ref' },
      },
    },
    'x-memex-order': [
      'id',
      'record-type',
      'kind',
      'title',
      'created-at',
      'tags',
      'supersedes',
      'sources',
      'external-refs',
    ],
    $defs: {
      ulid: {
        title: 'ULID',
        description: 'A ULID in canonical upper-case Crockford base32.',
        type: 'string',
        pattern: '^[0-7][0-9A-HJKMNP-TV-Z]{25}$',
      },
      reference: {
        title: 'Reference',
        description:
          "The target record's filename stem: <slug>--<ulid>, or the bare <ulid> for a record of a type without a slug.",
        type: 'string',
        pattern: '^([a-z0-9]+(-[a-z0-9]+)*--)?[0-7][0-9A-HJKMNP-TV-Z]{25}$',
      },
      timestamp: {
        title: 'Timestamp',
        description: 'A UTC timestamp, YYYY-MM-DDTHH:MM:SSZ, or a calendar date, YYYY-MM-DD.',
        anyOf: [
          { type: 'string', format: 'date' },
          { type: 'string', format: 'date-time', pattern: 'Z$' },
        ],
      },
      date: { title: 'Date', description: 'A calendar date, YYYY-MM-DD.', type: 'string', format: 'date' },
      when: {
        title: 'When',
        description:
          'A UTC timestamp, YYYY-MM-DDTHH:MM:SSZ, a calendar date, YYYY-MM-DD, a month, YYYY-MM, or a year, YYYY. A date, a month, or a year is read in UTC and stands for its whole span.',
        anyOf: [
          { type: 'string', format: 'date-time', pattern: 'Z$' },
          { type: 'string', format: 'date' },
          { type: 'string', pattern: '^[0-9]{4}-(0[1-9]|1[0-2])$' },
          { type: 'string', pattern: '^[0-9]{4}$' },
        ],
      },
      source: {
        title: 'Source',
        description:
          'A reference to a record, or material outside every store, named by at least one of kind, ref, and url.',
        oneOf: [
          { $ref: '#/$defs/reference', 'x-memex-ref': {} },
          {
            type: 'object',
            minProperties: 1,
            additionalProperties: false,
            properties: {
              kind: {
                title: 'Kind',
                description: 'What the material is, such as web-page or email-thread.',
                type: 'string',
                minLength: 1,
              },
              ref: {
                title: 'Ref',
                description: 'An identifier of the material in its own system.',
                type: 'string',
                minLength: 1,
              },
              url: { title: 'URL', description: 'Where the material can be read.', type: 'string', format: 'uri' },
            },
          },
        ],
      },
      'external-ref': {
        title: 'External ref',
        description: 'An item in another system that corresponds to the record. It needs a ref or a url.',
        type: 'object',
        required: ['system'],
        anyOf: [{ required: ['ref'] }, { required: ['url'] }],
        additionalProperties: false,
        properties: {
          system: {
            title: 'System',
            description: 'The system that holds the item, such as books or registry.',
            type: 'string',
            minLength: 1,
          },
          kind: {
            title: 'Kind',
            description: 'What the item is to the record, which tells apart several items of one system.',
            type: 'string',
            minLength: 1,
          },
          ref: { title: 'Ref', description: "The item's identifier in the system.", type: 'string', minLength: 1 },
          url: { title: 'URL', description: 'Where the item can be read.', type: 'string', format: 'uri' },
        },
      },
      participant: {
        title: 'Participant',
        description: 'An entity involved in a record, with the part that it plays.',
        type: 'object',
        required: ['entity'],
        additionalProperties: false,
        properties: {
          entity: {
            title: 'Entity',
            description: 'The entity involved.',
            $ref: '#/$defs/reference',
            'x-memex-ref': { 'record-type': 'entity' },
          },
          role: {
            title: 'Role',
            description: 'The part that the entity plays, such as filer or obligor.',
            type: 'string',
            minLength: 1,
          },
        },
      },
    },
  },
  store: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/store.schema.json',
    title: 'memex store manifest',
    description: "The store.yaml at a store's root.",
    type: 'object',
    additionalProperties: false,
    required: ['spec-version', 'id', 'title', 'scope', 'visibility', 'record-types'],
    properties: {
      'spec-version': {
        title: 'Spec version',
        description: 'The version of the memex format to which the store conforms.',
        type: 'integer',
        minimum: 1,
      },
      id: {
        title: 'ID',
        description: "The store's name, unique among the stores that a caller opens together.",
        type: 'string',
        pattern: '^[a-z0-9]+(-[a-z0-9]+)*$',
      },
      title: { title: 'Title', description: 'A human-readable name.', type: 'string', minLength: 1 },
      scope: {
        title: 'Scope',
        description: 'What belongs in the store, in one sentence.',
        type: 'string',
        minLength: 1,
      },
      visibility: {
        title: 'Visibility',
        description: 'How widely the store is shared.',
        enum: ['private', 'shared', 'public'],
      },
      sidecars: {
        title: 'Sidecars',
        description: 'Glob patterns, relative to records/, of the files that are not records.',
        type: 'array',
        items: { type: 'string', minLength: 1 },
      },
      'record-types': {
        title: 'Record types',
        description: 'Each record type that the store uses. A store-local type requires a schema.',
        type: 'object',
        minProperties: 1,
        properties: {
          assertion: { $ref: '#/$defs/type-entry' },
          document: { $ref: '#/$defs/type-entry' },
          entity: { $ref: '#/$defs/type-entry' },
          event: { $ref: '#/$defs/type-entry' },
          task: { $ref: '#/$defs/type-entry' },
        },
        additionalProperties: { allOf: [{ $ref: '#/$defs/type-entry' }, { required: ['schema'] }] },
        propertyNames: { pattern: '^[a-z0-9]+(-[a-z0-9]+)*$' },
      },
    },
    $defs: {
      'type-entry': {
        type: 'object',
        additionalProperties: false,
        properties: {
          schema: {
            title: 'Schema',
            description:
              'A JSON Schema, relative to the store root. It defines a store-local type, and it constrains a core type as an overlay.',
            type: 'string',
            minLength: 1,
          },
          directory: {
            title: 'Directory',
            description:
              'The folder under records/ into which create writes a record of the type when the caller does not name one.',
            type: 'string',
            minLength: 1,
          },
          kinds: {
            title: 'Kinds',
            description:
              'The kinds of the type that the store declares. When a type declares kinds, a record of any other kind is an error.',
            type: 'object',
            additionalProperties: { $ref: '#/$defs/kind-entry' },
          },
          'has-slug': {
            title: 'Has slug',
            description: 'Whether a record of the type has a slug in its filename.',
            type: 'boolean',
            default: true,
          },
          verbatim: {
            title: 'Verbatim',
            description:
              "Whether a record's body is stored as received, so that memex does not read any body link in it.",
            type: 'boolean',
            default: false,
          },
        },
      },
      'kind-entry': {
        type: 'object',
        additionalProperties: false,
        properties: {
          schema: {
            title: 'Schema',
            description:
              'A JSON Schema, relative to the store root. It defines a store-local type, and it constrains a core type as an overlay.',
            type: 'string',
            minLength: 1,
          },
          directory: {
            title: 'Directory',
            description:
              'The folder under records/ into which create writes a record of the type when the caller does not name one.',
            type: 'string',
            minLength: 1,
          },
          verbatim: {
            title: 'Verbatim',
            description:
              "Whether a record's body is stored as received, so that memex does not read any body link in it.",
            type: 'boolean',
            default: false,
          },
        },
      },
    },
  },
  assertion: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/assertion.schema.json',
    title: 'Assertion',
    description: 'A piece of knowledge.',
    type: 'object',
    properties: {
      'applies-to': {
        title: 'Applies to',
        description: 'The contexts in which the assertion holds.',
        type: 'array',
        items: { type: 'string', minLength: 1 },
      },
      'verified-at': {
        title: 'Verified at',
        description: 'When the assertion was last checked against its sources: a UTC timestamp, or a calendar date.',
        $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/timestamp',
      },
    },
    'x-memex-order': ['applies-to', 'verified-at'],
  },
  document: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/document.schema.json',
    title: 'Document',
    description: 'A file, such as a contract, an email, a filed return, or a resolution.',
    type: 'object',
    required: ['kind'],
    properties: {
      kind: {
        title: 'Kind',
        description: 'Such as contract, email, tax-return, or resolution.',
        type: 'string',
        minLength: 1,
      },
      file: {
        title: 'File',
        description: 'The attachment, relative to the store root, under files/.',
        type: 'string',
        pattern: '^files/[^/].*$',
      },
      date: {
        title: 'Date',
        description:
          "The document's date: signed, issued, sent, or filed. A UTC timestamp, a calendar date, a month, or a year.",
        $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/when',
      },
    },
    'x-memex-order': ['kind', 'date', 'file'],
  },
  entity: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/entity.schema.json',
    title: 'Entity',
    description: 'A person or an organization.',
    type: 'object',
    required: ['kind'],
    properties: {
      kind: {
        title: 'Kind',
        description: 'person, company, government, or another kind that the store uses.',
        type: 'string',
        minLength: 1,
      },
      identifiers: {
        title: 'Identifiers',
        description:
          'The values by which a scheme identifies the entity, such as a registration number, an email domain, or a chat channel.',
        type: 'array',
        items: {
          type: 'object',
          required: ['scheme', 'value'],
          additionalProperties: false,
          properties: {
            scheme: {
              title: 'Scheme',
              description: 'The scheme that issues the identifier.',
              type: 'string',
              minLength: 1,
            },
            value: { title: 'Value', description: 'The identifier.', type: 'string', minLength: 1 },
          },
        },
      },
      contacts: {
        title: 'Contacts',
        description: 'Email addresses, phone numbers, postal addresses, and websites.',
        type: 'array',
        items: {
          type: 'object',
          required: ['kind', 'value'],
          additionalProperties: false,
          properties: {
            kind: {
              title: 'Kind',
              description: 'email, phone, postal-address, website, or another kind.',
              type: 'string',
              minLength: 1,
            },
            value: { title: 'Value', description: 'The contact detail.', type: 'string', minLength: 1 },
          },
        },
      },
      relations: {
        title: 'Relations',
        description:
          "This entity's relations to others, such as employee-of or director-of. The inverse of each is derived, not stored.",
        type: 'array',
        items: {
          type: 'object',
          required: ['kind', 'entity'],
          additionalProperties: false,
          properties: {
            kind: {
              title: 'Kind',
              description: 'The relation, such as employee-of, director-of, or accountant-for.',
              type: 'string',
              minLength: 1,
            },
            entity: {
              title: 'Entity',
              description: 'The entity to which this one is related.',
              $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/reference',
              'x-memex-ref': { 'record-type': 'entity' },
            },
            from: {
              title: 'From',
              description: 'When the relation began. A UTC timestamp, a calendar date, a month, or a year.',
              $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/when',
            },
            to: {
              title: 'To',
              description:
                'When the relation ended. A UTC timestamp, a calendar date, a month, or a year. A date, a month, or a year includes its whole span.',
              $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/when',
            },
          },
        },
      },
    },
    'x-memex-order': ['kind', 'identifiers', 'contacts', 'relations'],
  },
  event: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/event.schema.json',
    title: 'Event',
    description: 'Something that happens at a time or on a date.',
    type: 'object',
    required: ['kind', 'date'],
    properties: {
      kind: {
        title: 'Kind',
        description: 'What happens, such as meeting, tax-filing, or dividend.',
        type: 'string',
        minLength: 1,
      },
      date: {
        title: 'Date',
        description: 'When it happens or begins. A UTC timestamp, a calendar date, a month, or a year.',
        $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/when',
      },
      end: {
        title: 'End',
        description:
          'When it ends. A UTC timestamp, a calendar date, a month, or a year. A date, a month, or a year includes its whole span.',
        $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/when',
      },
      participants: {
        title: 'Participants',
        description: 'The entities involved, each with the part that it played in the event.',
        type: 'array',
        items: {
          $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/participant',
        },
      },
    },
    'x-memex-order': ['kind', 'date', 'end', 'participants'],
  },
  task: {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    $id: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/task.schema.json',
    title: 'Task',
    description: 'Something to be done, when it is due if a date applies, its state, and what settled it.',
    type: 'object',
    required: ['kind', 'status'],
    properties: {
      kind: {
        title: 'Kind',
        description: 'What is to be done, such as tax-filing, payment, or customer-request.',
        type: 'string',
        minLength: 1,
      },
      status: {
        title: 'Status',
        description:
          'The state of the task. open: not yet settled. done: the intended outcome was reached or the decision was made, including a decision against; a partly done task closes as done, with a new task for the remainder. cancelled: closed without being done, for any reason, such as withdrawn, waived, failed, or no longer relevant.',
        type: 'string',
        enum: ['open', 'done', 'cancelled'],
      },
      progress: {
        title: 'Progress',
        description:
          'Where an open task stands; absent means not started, including a task postponed before it starts. in-progress: the owner is working on it. waiting: the next step belongs to someone or something else. paused: the owner set aside work that had started. Allowed only while the status is open.',
        type: 'string',
        enum: ['in-progress', 'waiting', 'paused'],
      },
      'due-at': {
        title: 'Due at',
        description:
          'When it is due, if a date applies. A UTC timestamp, a calendar date, a month, or a year. A date, a month, or a year includes its whole span.',
        $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/when',
      },
      'closed-at': {
        title: 'Closed at',
        description:
          'When the task stopped being open. A UTC timestamp or a calendar date. Not allowed while the status is open.',
        $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/timestamp',
      },
      'closed-by': {
        title: 'Closed by',
        description:
          'The records that settled the task, normally events or documents. Required when the status is done; on a cancelled task, what ended it, such as a waiver or a withdrawal, when a record of it exists. Not allowed while the status is open.',
        type: 'array',
        items: {
          $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/reference',
          'x-memex-ref': {},
        },
      },
      participants: {
        title: 'Participants',
        description: 'The entities involved, each with its part, such as owner, requester, or authority.',
        type: 'array',
        items: {
          $ref: 'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/common.schema.json#/$defs/participant',
        },
      },
    },
    allOf: [
      {
        if: { required: ['status'], properties: { status: { const: 'done' } } },
        then: { required: ['closed-by'], properties: { 'closed-by': { minItems: 1 } } },
      },
      {
        if: { required: ['status'], properties: { status: { const: 'open' } } },
        then: { properties: { 'closed-at': false, 'closed-by': false } },
      },
      {
        if: { required: ['status'], properties: { status: { not: { const: 'open' } } } },
        then: { properties: { progress: false } },
      },
    ],
    'x-memex-order': ['kind', 'status', 'progress', 'due-at', 'closed-at', 'closed-by', 'participants'],
  },
};
