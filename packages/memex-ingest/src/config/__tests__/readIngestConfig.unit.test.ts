import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IngestConfigError, parseIngestConfig, readIngestConfig } from '../readIngestConfig.ts';

const FILE = 'ingest/config.yaml';

describe(parseIngestConfig, () => {
  it('reads every key and applies the defaults', () => {
    expect(parseIngestConfig('start: 2026-12-01T00:00:00Z\nbudget: 5\n', FILE)).toStrictEqual({
      start: '2026-12-01T00:00:00Z',
      sources: {},
      budget: 5,
      excludeLabels: [],
      excludeSenders: [],
      readTimeMaxAgeMs: 86_400_000,
      afterCommit: undefined,
      kinds: [],
      evidence: undefined,
      context: { maxRecords: 50, senderContact: 'email', linked: [] },
      judge: { model: 'claude-opus-5-5' },
      triage: undefined,
    });

    const config = parseIngestConfig(
      [
        'start: 2026-12-01T00:00:00+01:00',
        'sources:',
        '  mail:work:',
        '    start: 2026-11-01T00:00:00Z',
        'budget: 20',
        'exclude-labels: [CATEGORY_PROMOTIONS]',
        'exclude-senders: [news@example.com, "@ads.example"]',
        'read-time-max-age: 12h',
        'after-commit: [git, push, --quiet]',
        'judge: { model: claude-sonnet-5-5 }',
      ].join('\n'),
      FILE,
    );
    expect(config).toMatchObject({
      sources: { 'mail:work': { start: '2026-11-01T00:00:00Z' } },
      excludeLabels: ['CATEGORY_PROMOTIONS'],
      excludeSenders: ['news@example.com', '@ads.example'],
      readTimeMaxAgeMs: 43_200_000,
      afterCommit: ['git', 'push', '--quiet'],
      judge: { model: 'claude-sonnet-5-5' },
    });
  });

  it('reads a Gmail source beside a start override', () => {
    const config = parseIngestConfig(
      [
        'start: 2026-12-01T00:00:00Z',
        'budget: 5',
        'sources:',
        '  mail:',
        '    type: gmail',
        '    account: Me@Example.com',
        '    start: 2026-11-01T00:00:00Z',
        '  inbox:',
        '    type: gmail',
        '    account: other@example.com',
        '  feed:a:',
        '    start: 2026-10-01T00:00:00Z',
      ].join('\n'),
      FILE,
    );

    expect(config.sources).toStrictEqual({
      mail: { type: 'gmail', account: 'Me@Example.com', start: '2026-11-01T00:00:00Z' },
      inbox: { type: 'gmail', account: 'other@example.com' },
      'feed:a': { start: '2026-10-01T00:00:00Z' },
    });
  });

  it('reads the writable kinds, the evidence kind, and the context', () => {
    const config = parseIngestConfig(
      [
        'start: 2026-12-01T00:00:00Z',
        'budget: 5',
        'kinds:',
        '  - record-type: task',
        '    kind: payment',
        '    actions: [create, update]',
        '    guidance: An invoice that asks for payment.',
        '  - record-type: entity',
        '    kind: person',
        '    actions: [update]',
        'evidence:',
        '  kind: email',
        'context:',
        '  max-records: 10',
        '  sender-contact: work-email',
        '  linked:',
        '    - record-type: task',
        '      fields: { status: open }',
      ].join('\n'),
      FILE,
    );

    expect(config).toMatchObject({
      kinds: [
        {
          recordType: 'task',
          kind: 'payment',
          actions: ['create', 'update'],
          guidance: 'An invoice that asks for payment.',
        },
        { recordType: 'entity', kind: 'person', actions: ['update'] },
      ],
      evidence: { recordType: 'document', kind: 'email' },
      context: {
        maxRecords: 10,
        senderContact: 'work-email',
        linked: [{ recordType: 'task', fields: { status: 'open' } }],
      },
    });
  });

  it('reads the triage', () => {
    const config = parseIngestConfig(
      [
        'start: 2026-12-01T00:00:00Z',
        'budget: 5',
        'evidence: { kind: email }',
        'kinds: [{ record-type: task, actions: [create] }]',
        'triage:',
        '  endpoint: http://127.0.0.1:8765/v1/systemone',
        '  model: openjev',
        '  threshold: 0.05',
        '  max-chars: 5000',
      ].join('\n'),
      FILE,
    );

    expect(config.triage).toStrictEqual({
      endpoint: 'http://127.0.0.1:8765/v1/systemone',
      model: 'openjev',
      threshold: 0.05,
      maxChars: 5000,
    });
  });

  it.each([
    [
      'kinds without an evidence kind',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nkinds: [{ record-type: task, actions: [create] }]\n',
      '/: must have property evidence when property kinds is present',
    ],
    [
      'an entity kind that allows create',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nevidence: { kind: email }\nkinds: [{ record-type: entity, actions: [create] }]\n',
      '/kinds/0/actions',
    ],
    [
      'a kind without actions',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nevidence: { kind: email }\nkinds: [{ record-type: task, actions: [] }]\n',
      '/kinds/0/actions',
    ],
    [
      'a context bound of zero',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\ncontext: { max-records: 0 }\n',
      '/context/max-records',
    ],
    [
      'an unknown key',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nbugdet: 6\n',
      '/: must NOT have additional properties (bugdet)',
    ],
    ['a missing budget', 'start: 2026-12-01T00:00:00Z\n', "/: must have required property 'budget'"],
    ['a budget of zero', 'start: 2026-12-01T00:00:00Z\nbudget: 0\n', '/budget: must be >= 1'],
    ['a start without an offset', 'start: 2026-12-01T00:00:00\nbudget: 5\n', '/start: must match format "date-time"'],
    ['an empty label', 'start: 2026-12-01T00:00:00Z\nbudget: 5\nexclude-labels: [""]\n', '/exclude-labels/0'],
    ['a malformed duration', 'start: 2026-12-01T00:00:00Z\nbudget: 5\nread-time-max-age: 1w\n', '/read-time-max-age'],
    ['an empty after-commit', 'start: 2026-12-01T00:00:00Z\nbudget: 5\nafter-commit: []\n', '/after-commit'],
    ['an after-commit string', 'start: 2026-12-01T00:00:00Z\nbudget: 5\nafter-commit: git push\n', '/after-commit'],
    [
      'an after-commit with an empty argument',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nafter-commit: [git, ""]\n',
      '/after-commit/1',
    ],
    ['an empty judge model', 'start: 2026-12-01T00:00:00Z\nbudget: 5\njudge: { model: "" }\n', '/judge/model'],
    [
      'an unknown key under judge',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\njudge: { effort: high }\n',
      '/judge: must NOT have additional properties (effort)',
    ],
    [
      'an unknown key under a source',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nsources:\n  a:\n    from: x\n',
      '/sources/a',
    ],
    [
      'a source type without an account',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nsources:\n  mail:\n    type: gmail\n',
      '/sources/mail: must have property account when property type is present',
    ],
    [
      'a source account without a type',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nsources:\n  mail:\n    account: me@example.com\n',
      '/sources/mail: must have property type when property account is present',
    ],
    [
      'an unknown source type',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nsources:\n  mail:\n    type: imap\n    account: me@example.com\n',
      '/sources/mail/type',
    ],
    [
      'a source account that is not an address',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nsources:\n  mail:\n    type: gmail\n    account: me at example\n',
      '/sources/mail/account',
    ],
    [
      'a triage without kinds',
      "start: 2026-12-01T00:00:00Z\nbudget: 5\ntriage: { endpoint: 'http://127.0.0.1:8765/v1/systemone', model: openjev, threshold: 0.05, max-chars: 5000 }\n",
      '/: must have property kinds when property triage is present',
    ],
    [
      'a triage without a threshold',
      "start: 2026-12-01T00:00:00Z\nbudget: 5\nevidence: { kind: email }\nkinds: [{ record-type: task, actions: [create] }]\ntriage: { endpoint: 'http://127.0.0.1:8765/v1/systemone', model: openjev, max-chars: 5000 }\n",
      "/triage: must have required property 'threshold'",
    ],
    [
      'a triage threshold above 1',
      "start: 2026-12-01T00:00:00Z\nbudget: 5\nevidence: { kind: email }\nkinds: [{ record-type: task, actions: [create] }]\ntriage: { endpoint: 'http://127.0.0.1:8765/v1/systemone', model: openjev, threshold: 1.5, max-chars: 5000 }\n",
      '/triage/threshold: must be <= 1',
    ],
    [
      'a triage endpoint that is not an HTTP URL',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nevidence: { kind: email }\nkinds: [{ record-type: task, actions: [create] }]\ntriage: { endpoint: 127.0.0.1:8765, model: openjev, threshold: 0.05, max-chars: 5000 }\n',
      '/triage/endpoint',
    ],
    [
      'a triage text bound of zero',
      "start: 2026-12-01T00:00:00Z\nbudget: 5\nevidence: { kind: email }\nkinds: [{ record-type: task, actions: [create] }]\ntriage: { endpoint: 'http://127.0.0.1:8765/v1/systemone', model: openjev, threshold: 0.05, max-chars: 0 }\n",
      '/triage/max-chars',
    ],
    [
      'an unknown key under triage',
      "start: 2026-12-01T00:00:00Z\nbudget: 5\nevidence: { kind: email }\nkinds: [{ record-type: task, actions: [create] }]\ntriage: { endpoint: 'http://127.0.0.1:8765/v1/systemone', model: openjev, threshold: 0.05, max-chars: 5000, question: x }\n",
      '/triage: must NOT have additional properties (question)',
    ],
  ])('rejects %s, naming the path', (_label, text, violation) => {
    expect(() => parseIngestConfig(text, FILE)).toThrow(IngestConfigError);
    expect(() => parseIngestConfig(text, FILE)).toThrow(violation);
  });

  it('rejects text that is not YAML', () => {
    expect(() => parseIngestConfig('start: [', FILE)).toThrow(IngestConfigError);
  });
});

describe(readIngestConfig, () => {
  it('reads the config of the store at the given directory', async () => {
    using tree = createTempTree({ [FILE]: 'start: 2026-12-01T00:00:00Z\nbudget: 3\n' });

    await expect(readIngestConfig(tree.dir)).resolves.toMatchObject({ budget: 3 });
  });

  it('reports a missing config as an IngestConfigError that names the file', async () => {
    using tree = createTempTree({ 'store.yaml': '' });

    await expect(readIngestConfig(tree.dir)).rejects.toThrow(`${tree.dir}/${FILE} is invalid`);
  });
});
