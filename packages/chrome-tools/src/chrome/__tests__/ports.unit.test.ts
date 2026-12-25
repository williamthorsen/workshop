import { describe, expect, it } from 'vitest';

import { DEFAULT_PORT, deriveNamedPort, derivePort, HASH_PORT_RANGE, NAMED_PORT_RANGE, resolvePort } from '../ports.ts';
import { makeFakeThorChrome } from '../test-utils/fake-thor-chrome.ts';

const PINNED_NAMED_PORT = 46_254;

describe(derivePort, () => {
  it.each([
    ['a bare ticket number', '701', 20_701],
    ['a ticket number of ten thousand or more, wrapped into the range', '12345', 22_345],
    ['a revisit, which shares its base ticket', '701.2', 20_701],
    ['an uppercase-keyed ref', 'MAC-42', 20_042],
    ['a ticket in a later segment', 'feature/701-ports', 20_701],
  ])('reads the ticket of %s', (_description, branch, port) => {
    expect(derivePort(branch, 'widget')).toBe(port);
  });

  it('gives a ticket the same port in every repository', () => {
    expect(derivePort('701', 'workshop')).toBe(derivePort('701', 'soulforge'));
  });

  // The values pin the hash, so that a change to its algorithm, which would move every non-ticket port, fails here
  it.each([
    ['workshop', 'main', 34_185],
    ['soulforge', 'main', 39_001],
    [undefined, 'main', 36_764],
  ])('hashes repository %s and branch %s', (repo, branch, port) => {
    expect(derivePort(branch, repo)).toBe(port);
  });

  it('hashes a branch that encodes no ticket within the hash range', () => {
    const port = derivePort('mac-42', 'widget');
    expect(port).toBeGreaterThanOrEqual(HASH_PORT_RANGE.min);
    expect(port).toBeLessThanOrEqual(HASH_PORT_RANGE.max);
  });

  it('does not read a digit-led repository name as a ticket', () => {
    expect(derivePort('main', '701-widgets')).toBe(36_972);
    expect(derivePort('42', '701-widgets')).toBe(20_042);
  });
});

describe(deriveNamedPort, () => {
  // The value pins the hash, so that an algorithm change, which would move every unrecorded named profile, fails here
  it('hashes the name within the named range', () => {
    const port = deriveNamedPort('secret-rotation');
    expect(port).toBe(PINNED_NAMED_PORT);
    expect(port).toBeGreaterThanOrEqual(NAMED_PORT_RANGE.min);
    expect(port).toBeLessThanOrEqual(NAMED_PORT_RANGE.max);
  });
});

describe(resolvePort, () => {
  it('prefers the given port, then the recorded one, then the derived one, then the default', () => {
    const invocation = makeFakeThorChrome().makeInvocation();
    invocation.origin = 'derived';
    invocation.work = { branch: '321', repo: 'widget', repoDir: undefined };
    expect(resolvePort(invocation, '9444', 9333)).toBe('9444');
    expect(resolvePort(invocation, undefined, 9333)).toBe('9333');
    expect(resolvePort(invocation, undefined, undefined)).toBe('20321');
    invocation.origin = 'underived';
    invocation.work = { branch: undefined, repo: undefined, repoDir: undefined };
    expect(resolvePort(invocation, undefined, undefined)).toBe(DEFAULT_PORT);
  });

  it("gives a named profile without a recorded port its name's port, whatever the working context", () => {
    const invocation = makeFakeThorChrome().makeInvocation();
    invocation.resolved = { dir: '/profiles/secret-rotation', name: 'secret-rotation' };
    invocation.work = { branch: '1121', repo: 'workshop', repoDir: undefined };
    expect(resolvePort(invocation, undefined, undefined)).toBe(String(PINNED_NAMED_PORT));
    invocation.work = { branch: 'main', repo: 'soulforge', repoDir: undefined };
    expect(resolvePort(invocation, undefined, undefined)).toBe(String(PINNED_NAMED_PORT));
  });

  it("gives a named profile whose name the working context derives that context's port", () => {
    const invocation = makeFakeThorChrome().makeInvocation();
    invocation.resolved = { dir: '/profiles/workshop-1135', name: 'workshop-1135' };
    invocation.work = { branch: '1135', repo: 'workshop', repoDir: undefined };
    expect(resolvePort(invocation, undefined, undefined)).toBe('21135');
  });

  it("prefers the given and recorded ports to a named profile's name", () => {
    const invocation = makeFakeThorChrome().makeInvocation();
    invocation.resolved = { dir: '/profiles/secret-rotation', name: 'secret-rotation' };
    expect(resolvePort(invocation, '9444', 9333)).toBe('9444');
    expect(resolvePort(invocation, undefined, 9333)).toBe('9333');
  });
});
