import { describe, expect, it } from 'vitest';

import { readRepoFieldValue } from '../readRepoFieldValue.ts';

describe(readRepoFieldValue, () => {
  it.each([
    ['a string, split on whitespace and commas', ' workshop, toolbelt\nreadyup ', ['workshop', 'toolbelt', 'readyup']],
    ['a select option', { id: '1', value: 'workshop' }, ['workshop']],
    ['an array of options', [{ value: 'workshop' }, { value: 'toolbelt' }], ['workshop', 'toolbelt']],
    ['an array of labels', ['workshop', 'toolbelt'], ['workshop', 'toolbelt']],
  ])('reads %s', (_label, value, expected) => {
    expect(readRepoFieldValue(value)).toStrictEqual(expected);
  });

  it.each([
    ['an https URL', 'https://bitbucket.org/acme/workshop'],
    ['an https URL ending in .git', 'https://bitbucket.org/acme/workshop.git'],
    ['an https URL with a trailing slash', 'https://bitbucket.org/acme/workshop/'],
    ['an SSH URL', 'git@bitbucket.org:acme/workshop.git'],
    ['an ssh:// URL', 'ssh://git@bitbucket.org/acme/workshop'],
    ['a URL in a select option', { value: 'https://bitbucket.org/acme/workshop' }],
  ])('reads %s as its last path segment', (_label, value) => {
    expect(readRepoFieldValue(value)).toStrictEqual(['workshop']);
  });

  it('reads a URL and its bare name as one name', () => {
    expect(readRepoFieldValue('https://bitbucket.org/acme/workshop workshop')).toStrictEqual(['workshop']);
  });

  it('drops repeated names', () => {
    expect(readRepoFieldValue(['workshop', 'workshop, toolbelt'])).toStrictEqual(['workshop', 'toolbelt']);
  });

  it('drops an option value that is not a repo name', () => {
    expect(readRepoFieldValue([{ value: 'two words' }, { value: 'toolbelt' }])).toStrictEqual(['toolbelt']);
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a number', 42],
    ['an object without a string value', { value: 1 }],
    ['a blank string', ' , '],
  ])('yields nothing for %s', (_label, value) => {
    expect(readRepoFieldValue(value)).toStrictEqual([]);
  });
});
