import { describe, expect, it } from 'vitest';

import type { SecretRecord } from '../../onepassword/createOnePasswordStore.ts';
import { buildSecretList, renderSecretListJson, renderSecretListText } from '../listSecrets.ts';

const TODAY = new Date(2027, 0, 10, 23, 30);

const GITHUB = 'github:owner/repo/TOKEN';
const VERCEL = 'vercel:team/project/TOKEN';

const RECORDS: SecretRecord[] = [
  { consumers: [], metadata: {}, title: 'unexpiring' },
  { consumers: [], metadata: { expiresOn: '2027-03-01', issuer: 'Example Inc.' }, title: 'later:me' },
  { consumers: [], metadata: { expiresOn: '2027-01-08' }, title: 'expired' },
  { consumers: [], metadata: { expiresOn: '2027-01-10' }, title: 'today' },
  { consumers: [], metadata: { expiresOn: '2027-01-20' }, title: 'soon' },
];

describe(buildSecretList, () => {
  it('orders the secrets by days left, with the secrets without an expiry last', () => {
    const { secrets } = buildSecretList(RECORDS, TODAY);

    expect(secrets.map(({ address, daysLeft }) => [address, daysLeft])).toStrictEqual([
      ['expired', -2],
      ['today', 0],
      ['soon', 10],
      ['later:me', 50],
      ['unexpiring', null],
    ]);
  });

  it("reports the token's label", () => {
    const records = [{ consumers: [], metadata: { tokenLabel: 'deploy 2026-12' }, title: 'labelled' }];

    expect(buildSecretList(records, TODAY).secrets[0]?.tokenLabel).toBe('deploy 2026-12');
  });

  it('orders secrets with the same days left by address', () => {
    const records = [
      { consumers: [], metadata: { expiresOn: '2027-01-20' }, title: 'b' },
      { consumers: [], metadata: { expiresOn: '2027-01-20' }, title: 'a' },
    ];

    expect(buildSecretList(records, TODAY).secrets.map(({ address }) => address)).toStrictEqual(['a', 'b']);
  });

  it('builds each entry from the title and metadata, with null for what is unset and without consumers', () => {
    const { secrets } = buildSecretList(RECORDS, TODAY);

    expect(secrets.find(({ address }) => address === 'later:me')).toStrictEqual({
      address: 'later:me',
      service: 'later',
      account: 'me',
      expiresOn: '2027-03-01',
      daysLeft: 50,
      issuer: 'Example Inc.',
      renewalUrl: null,
      scope: null,
      tokenLabel: null,
      consumers: [],
    });
    expect(secrets.find(({ address }) => address === 'unexpiring')).toMatchObject({
      account: null,
      expiresOn: null,
      service: 'unexpiring',
    });
  });

  it('lists each consumer in address order with its last push and whether it is behind', () => {
    const consumers = [
      { address: VERCEL, behind: true, pushedAt: null },
      { address: GITHUB, behind: false, pushedAt: '2026-12-23T12:00:00Z' },
    ];

    const { secrets } = buildSecretList([{ consumers, metadata: {}, title: 'token' }], TODAY);

    expect(secrets[0]?.consumers).toStrictEqual([
      { address: GITHUB, pushedAt: '2026-12-23T12:00:00Z', behind: false },
      { address: VERCEL, pushedAt: null, behind: true },
    ]);
  });

  it('splits a title at its first colon, since a service cannot contain one', () => {
    const { secrets } = buildSecretList([{ consumers: [], metadata: {}, title: 'token:me:work' }], TODAY);

    expect(secrets[0]).toMatchObject({ account: 'me:work', service: 'token' });
  });

  it.each([
    [0, ['expired', 'today']],
    [10, ['expired', 'today', 'soon']],
  ])('keeps, within %i days, the expired secrets and those that expire by then', (days, addresses) => {
    const { secrets } = buildSecretList(RECORDS, TODAY, days);

    expect(secrets.map(({ address }) => address)).toStrictEqual(addresses);
  });

  it('counts calendar days across a change of daylight saving time', () => {
    const { secrets } = buildSecretList([{ consumers: [], metadata: { expiresOn: '2027-04-01' }, title: 't' }], TODAY);

    expect(secrets[0]?.daysLeft).toBe(81);
  });
});

describe(renderSecretListText, () => {
  it('prints a table of the address, expiry, and days left, padded to the widest cell', () => {
    const result = buildSecretList(RECORDS.slice(0, 3), TODAY);

    expect(renderSecretListText(result, { expiringWithin: undefined, vault: 'work' })).toBe(
      [
        'SECRET      EXPIRES     DAYS LEFT',
        'expired     2027-01-08  -2',
        'later:me    2027-03-01  50',
        'unexpiring  -           -',
        '',
      ].join('\n'),
    );
  });

  it('prints a line per consumer under its secret, padded to the widest across every consumer', () => {
    const records: SecretRecord[] = [
      {
        consumers: [
          { address: GITHUB, behind: false, pushedAt: '2026-12-23T12:00:00Z' },
          { address: 'vercel:t/p/TOKEN', behind: true, pushedAt: '2026-12-01T08:30:00Z' },
        ],
        metadata: { expiresOn: '2027-01-20' },
        title: 'soon',
      },
      { consumers: [], metadata: {}, title: 'unexpiring' },
      { consumers: [{ address: VERCEL, behind: true, pushedAt: null }], metadata: {}, title: 'unpushed' },
    ];

    expect(renderSecretListText(buildSecretList(records, TODAY), { expiringWithin: undefined, vault: 'work' })).toBe(
      [
        'SECRET      EXPIRES     DAYS LEFT',
        'soon        2027-01-20  10',
        `  ${GITHUB}    2026-12-23T12:00:00Z`,
        '  vercel:t/p/TOKEN           2026-12-01T08:30:00Z  behind',
        'unexpiring  -           -',
        'unpushed    -           -',
        `  ${VERCEL}  never                 behind`,
        '',
      ].join('\n'),
    );
  });

  it('names the vault when it does not hold any secrets', () => {
    expect(renderSecretListText({ secrets: [] }, { expiringWithin: undefined, vault: 'work' })).toBe(
      'The vault "work" does not hold any secrets.\n',
    );
  });

  it('names the window when no secret expires within it', () => {
    expect(renderSecretListText({ secrets: [] }, { expiringWithin: 7, vault: 'work' })).toBe(
      'No secret in the vault "work" expires within 7 days.\n',
    );
  });
});

describe(renderSecretListJson, () => {
  it('prints the result as one JSON document', () => {
    const result = buildSecretList(RECORDS, TODAY);

    expect(JSON.parse(renderSecretListJson(result))).toStrictEqual(result);
  });
});
