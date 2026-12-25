import fs from 'node:fs';

import { describe, expect, it } from 'vitest';

import { makeStubPath } from '../../test-utils/stub-path.ts';
import { composeProfileName } from '../profile-names.ts';
import { isBranchGone, resolveDefaultProfile, resolveProfileFacts } from '../profiles.ts';
import { makeFakeThorChrome } from '../test-utils/fake-thor-chrome.ts';

describe(composeProfileName, () => {
  it('kebab-cases the repository and branch into one segment, dropping characters that a name may not contain', () => {
    expect(composeProfileName('macos', '321')).toBe('macos-321');
    expect(composeProfileName('widget', 'MAC-42/feat/Widget+x')).toBe('widget-mac-42-feat-widgetx');
  });
});

describe(isBranchGone, () => {
  it('reports a branch gone only when git read the repository and found no such branch', () => {
    const fake = makeFakeThorChrome({ results: { 'git -C': { status: 1 } } });
    expect(isBranchGone(fake.makeInvocation(), fake.home, '9')).toBe(false);

    const readable = makeFakeThorChrome({ results: { [`git -C`]: { status: 0 } } });
    expect(isBranchGone(readable.makeInvocation(), readable.home, '9')).toBe(false);

    const gone = makeFakeThorChrome({ results: {} });
    gone.deps.run = (_program, args) => ({ status: args.includes('show-ref') ? 1 : 0, stderr: '', stdout: '' });
    expect(isBranchGone(gone.makeInvocation(), gone.home, '9')).toBe(true);
  });

  it('reports a repository gone only when its parent can be searched and lacks it', () => {
    const fake = makeFakeThorChrome();
    expect(isBranchGone(fake.makeInvocation(), `${fake.home}/gone`, '9')).toBe(true);

    fs.mkdirSync(`${fake.home}/locked`);
    fs.chmodSync(`${fake.home}/locked`, 0o000);
    try {
      expect(isBranchGone(fake.makeInvocation(), `${fake.home}/locked/repo`, '9')).toBe(false);
    } finally {
      fs.chmodSync(`${fake.home}/locked`, 0o755);
    }
  });
});

describe(resolveDefaultProfile, () => {
  it('refuses with missing-command and status 127 when git is not on PATH and an override leaves a value to it', () => {
    const fake = makeFakeThorChrome();
    fake.env['PATH'] = makeStubPath({ curl: 'exit 0', lsof: 'exit 0', pgrep: 'exit 0' }, '');
    expect(() => resolveDefaultProfile(fake.makeInvocation(), '', { branch: '9' })).toThrow(
      expect.objectContaining({ code: 'missing-command', exitCode: 127 }),
    );
    expect(fake.calls).toStrictEqual([]);
  });

  it('resolves without git when the overrides give both the repository and the branch', () => {
    const fake = makeFakeThorChrome();
    fake.env['PATH'] = makeStubPath({ curl: 'exit 0', lsof: 'exit 0', pgrep: 'exit 0' }, '');
    const invocation = fake.makeInvocation();
    expect(resolveDefaultProfile(invocation, '', { branch: '9', repo: 'widget' }).name).toBe('widget-9');
    expect(invocation.origin).toBe('derived');
    expect(fake.calls).toStrictEqual([]);
  });
});

describe(resolveProfileFacts, () => {
  it('reads a derived record and its staleness, and the directory mtime as its last use', () => {
    const fake = makeFakeThorChrome();
    const dir = fake.makeProfile('widget-9', {
      origin: 'derived',
      branch: '9',
      repo: 'widget',
      repo_dir: `${fake.home}/gone`,
    });
    fs.utimesSync(dir, 1000, 1000);
    expect(resolveProfileFacts(fake.makeInvocation(), dir)).toStrictEqual({
      branch: '9',
      lastUsed: 1000,
      origin: 'derived',
      port: undefined,
      repo: 'widget',
      repoDir: `${fake.home}/gone`,
      stale: true,
    });
  });

  it('reads the port that a named record holds, and ignores one in a derived record', () => {
    const fake = makeFakeThorChrome();
    const named = fake.makeProfile('named', { origin: 'named', port: '9333' });
    const derived = fake.makeProfile('widget-9', {
      origin: 'derived',
      branch: '9',
      port: '9333',
      repo: 'widget',
      repo_dir: fake.home,
    });
    expect(resolveProfileFacts(fake.makeInvocation(), named)).toMatchObject({ origin: 'named', port: 9333 });
    expect(resolveProfileFacts(fake.makeInvocation(), derived)).toMatchObject({ origin: 'derived', port: undefined });
  });

  it.each(['0', '65536', 'abc', '93.3'])('ignores the invalid recorded port %s', (value) => {
    const fake = makeFakeThorChrome();
    const dir = fake.makeProfile('named', { origin: 'named', port: value });
    expect(resolveProfileFacts(fake.makeInvocation(), dir)).toMatchObject({ origin: 'named', port: undefined });
  });

  it('reports a derived record without a branch as unrecorded, and a named one as never stale', () => {
    const fake = makeFakeThorChrome();
    const partial = fake.makeProfile('partial', { origin: 'derived' });
    const named = fake.makeProfile('named', { origin: 'named' });
    expect(resolveProfileFacts(fake.makeInvocation(), partial)).toMatchObject({ origin: undefined, stale: undefined });
    expect(resolveProfileFacts(fake.makeInvocation(), named)).toMatchObject({ origin: 'named', stale: false });
  });

  it('reports nothing for a directory that does not exist', () => {
    const fake = makeFakeThorChrome();
    expect(resolveProfileFacts(fake.makeInvocation(), `${fake.profilesDir}/absent`)).toMatchObject({
      lastUsed: undefined,
      origin: undefined,
    });
  });
});
