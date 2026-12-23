import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { describe, expect, it } from 'vitest';

import { formatConsumerForms, parseConsumerAddress } from '../parseConsumerAddress.ts';

describe(parseConsumerAddress, () => {
  it.each([
    ['github:williamthorsen/workshop/NPM_TOKEN', 'github', 'williamthorsen', 'workshop', 'NPM_TOKEN'],
    ['github:my-org/my.repo_2/_TOKEN', 'github', 'my-org', 'my.repo_2', '_TOKEN'],
    ['vercel:my-team/web-app/DATABASE_URL', 'vercel', 'my-team', 'web-app', 'DATABASE_URL'],
  ])('parses %s as a %s consumer with its segments', (address, type, owner, container, name) => {
    expect(parseConsumerAddress(address)).toStrictEqual({ address, container, name, owner, type });
  });

  it.each([
    ['an unknown prefix', 'gitlab:owner/repo/TOKEN'],
    ['a missing prefix', 'owner/repo/TOKEN'],
    ['a missing segment', 'github:owner/TOKEN'],
    ['an extra segment', 'github:owner/repo/env/TOKEN'],
    ['an empty segment', 'vercel:team//TOKEN'],
    ['a name that starts with a digit', 'github:owner/repo/1TOKEN'],
    ['a name with a hyphen', 'vercel:team/project/MY-TOKEN'],
    ['surrounding whitespace', ' github:owner/repo/TOKEN'],
  ])('refuses %s, naming both forms', (_label, address) => {
    expect(() => parseConsumerAddress(address)).toThrow(UsageError);
    expect(() => parseConsumerAddress(address)).toThrow(
      `"${address}" is not a consumer address. A consumer is addressed in one of these forms:\n${formatConsumerForms('  ')}`,
    );
  });
});

describe(formatConsumerForms, () => {
  it('lists every form with its description, aligned', () => {
    expect(formatConsumerForms('  ')).toBe(
      [
        "  github:<owner>/<repo>/<NAME>    A repository's Actions secret",
        "  vercel:<team>/<project>/<NAME>  A project's sensitive environment variable, in Production and Preview",
      ].join('\n'),
    );
  });
});
