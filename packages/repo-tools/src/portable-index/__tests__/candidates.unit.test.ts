import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { deriveCandidates } from '../candidates.ts';
import type { CandidateRecord } from '../index-schema.ts';
import { buildFactsReader } from '../source-tree.ts';

const HEAD = { commit: 'c'.repeat(40), repository: 'owner/app', visibility: 'public' };

const MANIFEST = JSON.stringify({
  name: '@owner/lib',
  dependencies: { '@owner/errors': '1.0.0', tailwindcss: '4.0.0' },
  devDependencies: { vitest: '5.0.0' },
  peerDependencies: { react: '19.0.0' },
});

describe(deriveCandidates, () => {
  it('derives a flat file unit, counting the tests in portable/__tests__', () => {
    const { candidates } = derive({
      'packages/lib/package.json': MANIFEST,
      'packages/lib/src/portable/toError.ts': `
        import { describeError } from '@owner/errors';
        /** Converts an unknown thrown value to an Error. */
        export function toError(value: unknown): Error { return new Error(describeError(value)); }
      `,
      'packages/lib/src/portable/__tests__/toError.unit.test.ts': '',
      'packages/lib/src/portable/__tests__/toError.edge.unit.test.ts': '',
      'packages/lib/src/portable/test-utils/fixtures.ts': 'export const fixture = 1;',
    });

    expect(candidates).toStrictEqual([
      {
        constraints: { directive: null, repoImports: [], styling: null },
        dependencies: ['@owner/errors'],
        description: 'Converts an unknown thrown value to an Error.',
        exports: [
          {
            description: 'Converts an unknown thrown value to an Error.',
            kind: 'function',
            name: 'toError',
            signature: 'toError(value: unknown): Error',
          },
        ],
        kind: 'candidate',
        lines: 5,
        name: 'toError',
        peerDependencies: [],
        requires: [],
        runtime: 'universal',
        source: { ...HEAD, package: '@owner/lib', path: 'packages/lib/src/portable/toError.ts' },
        tests: 2,
      } satisfies CandidateRecord,
    ]);
  });

  it('derives a directory unit from every file beneath it, apart from its tests', () => {
    const { candidates } = derive({
      'package.json': MANIFEST,
      'src/portable/button/index.ts': "export { Button } from './Button.tsx';",
      'src/portable/button/Button.tsx':
        '/** A button. */\nexport function Button() { return <button className="p-2" />; }',
      'src/portable/button/__tests__/Button.unit.test.tsx': '',
    });

    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      constraints: { styling: 'tailwind' },
      description: 'A button.',
      exports: [{ kind: 'function', name: 'Button' }],
      name: 'button',
      runtime: 'react',
      source: { path: 'src/portable/button' },
      tests: 1,
    });
  });

  it('lists the units that a unit requires and gives it their most specific runtime, transitively', () => {
    const { candidates } = derive({
      'package.json': MANIFEST,
      'src/portable/hashValue.ts': "import { digest } from './digest.ts';\nexport const hashValue = () => digest();",
      'src/portable/digest.ts': "import { hash } from './sha.ts';\nexport function digest() { return hash(); }",
      'src/portable/sha.ts':
        "import crypto from 'node:crypto';\nexport function hash() { return crypto.randomUUID(); }",
      'src/portable/pure.ts': "import type { Shape } from './sha.ts';\nexport const pure = 1;",
    });

    expect(summarize(candidates)).toStrictEqual([
      { name: 'digest', requires: ['sha'], runtime: 'node' },
      { name: 'hashValue', requires: ['digest'], runtime: 'node' },
      { name: 'pure', requires: [], runtime: 'universal' },
      { name: 'sha', requires: [], runtime: 'node' },
    ]);
  });

  it('applies each runtime rule', () => {
    const { candidates } = derive({
      'package.json': MANIFEST,
      'src/portable/native.ts': "import { View } from 'react-native';\nexport const native = View;",
      'src/portable/typedReact.ts':
        "import type { ReactNode } from 'react';\nexport const typedReact = (node: ReactNode) => node;",
      'src/portable/useTitle.ts':
        "import { useEffect } from 'react';\nexport function useTitle() { useEffect(() => {}); }",
      'src/portable/home.ts': 'export const home = () => process.env.HOME;',
      'src/portable/scroll.ts': 'export function scroll() { window.scrollTo(0, 0); }',
      'src/portable/turnstile.ts': 'export function render(root: HTMLElement) { root.append(""); }',
    });

    expect(Object.fromEntries(candidates.map((unit) => [unit.name, unit.runtime]))).toStrictEqual({
      home: 'node',
      native: 'react-native',
      scroll: 'browser',
      turnstile: 'browser',
      typedReact: 'universal',
      useTitle: 'react',
    });
  });

  it('records imports of in-repository code as constraints', () => {
    const { candidates } = derive({
      'package.json': MANIFEST,
      'tsconfig.json': JSON.stringify({ extends: './tsconfig.base.json' }),
      'tsconfig.base.json': '{ // comment\n "compilerOptions": { "paths": { "~/*": ["./src/*"] } } }',
      'src/shared/errors.ts': 'export class AppError {}',
      'src/portable/run.ts': `
        import { AppError } from '../shared/errors.ts';
        import type { Schema } from '#src/schemas.ts';
        import { config } from '~/config.ts';
        import { self } from '@owner/lib/other';
        export const run = () => [AppError, config, self];
      `,
    });

    expect(candidates[0]?.constraints.repoImports).toStrictEqual([
      { isTypeOnly: false, specifier: '../shared/errors.ts' },
      { isTypeOnly: true, specifier: '#src/schemas.ts' },
      { isTypeOnly: false, specifier: '~/config.ts' },
      { isTypeOnly: false, specifier: '@owner/lib/other' },
    ]);
  });

  it('classifies a `#` subpath or path-alias import by the file that it resolves to', () => {
    const { candidates } = derive({
      'package.json': JSON.stringify({ name: '@owner/lib', imports: { '#src/*': './src/*' } }),
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths: { '~/*': ['./src/*'] } } }),
      'src/shared/errors.ts': 'export class AppError {}',
      'src/portable/sha.ts': "import crypto from 'node:crypto';\nexport const hash = () => crypto.randomUUID();",
      'src/portable/field/field-class.ts': 'export class Field {}',
      'src/portable/field/index.ts': "import { Field } from '#src/portable/field/field-class.ts';\nexport { Field };",
      'src/portable/run.ts': `
        import { hash } from '~/portable/sha.ts';
        import type { Field } from '#src/portable/field/field-class.ts';
        import { AppError } from '#src/shared/errors.ts';
        import { missing } from '#src/missing.ts';
        export const run = () => [hash, AppError, missing];
      `,
    });

    expect(summarize(candidates)).toStrictEqual([
      { name: 'field', requires: [], runtime: 'universal' },
      { name: 'run', requires: ['sha'], runtime: 'node' },
      { name: 'sha', requires: [], runtime: 'node' },
    ]);
    expect(candidates.map(({ constraints }) => constraints.repoImports)).toStrictEqual([
      [],
      [
        { isTypeOnly: false, specifier: '#src/shared/errors.ts' },
        { isTypeOnly: false, specifier: '#src/missing.ts' },
      ],
      [],
    ]);
  });

  it('resolves a conditional `#` target and an alias of an extended config, past an extends that it cannot read', () => {
    const { candidates } = derive({
      'packages/lib/package.json': JSON.stringify({
        name: '@owner/lib',
        imports: { '#digest': { types: './src/portable/digest.ts', default: './src/portable/digest.ts' } },
      }),
      'packages/lib/tsconfig.json': JSON.stringify({ extends: ['@tsconfig/strictest', '../../tsconfig.base.json'] }),
      'tsconfig.base.json': JSON.stringify({ compilerOptions: { paths: { '@lib/*': ['./packages/lib/src/*'] } } }),
      'packages/lib/src/portable/digest.ts': 'export const digest = () => 1;',
      'packages/lib/src/portable/sha.ts': 'export const sha = () => 2;',
      'packages/lib/src/portable/hashValue.ts': `
        import { digest } from '#digest';
        import { sha } from '@lib/portable/sha.ts';
        export const hashValue = () => [digest(), sha()];
      `,
    });

    expect(candidates.find(({ name }) => name === 'hashValue')).toMatchObject({
      constraints: { repoImports: [] },
      requires: ['digest', 'sha'],
    });
  });

  it('reports an import of a development dependency or an undeclared package, and does not record it', () => {
    const { candidates, problems } = derive({
      'package.json': MANIFEST,
      'src/portable/probe.ts':
        "import { vi } from 'vitest';\nimport { x } from 'left-pad';\nexport const probe = [vi, x];",
    });

    expect(candidates[0]?.dependencies).toStrictEqual([]);
    expect(problems).toStrictEqual([
      { kind: 'dev-dependency', package: 'vitest', path: 'src/portable/probe.ts', repository: 'owner/app' },
      { kind: 'undeclared', package: 'left-pad', path: 'src/portable/probe.ts', repository: 'owner/app' },
    ]);
  });

  it('records peer dependencies, the component directive, and a string-constant styling export', () => {
    const { candidates } = derive({
      'package.json': MANIFEST,
      'src/portable/field.ts':
        "'use client';\nimport { useId } from 'react';\nexport const fieldClass = 'rounded border';\nexport const useField = useId;",
    });

    expect(candidates[0]).toMatchObject({
      constraints: { directive: 'use client', styling: 'tailwind' },
      peerDependencies: ['react'],
    });
  });

  it('finds a manifest above the src directory, and skips build output and dependencies', () => {
    const { candidates } = derive({
      'package.json': MANIFEST,
      'apps/web/src/portable/clamp.ts': 'export const clamp = (n: number) => n;',
      'dist/src/portable/stale.ts': 'export const stale = 1;',
      'node_modules/dep/src/portable/vendored.ts': 'export const vendored = 1;',
    });

    expect(candidates.map((unit) => [unit.name, unit.source.package])).toStrictEqual([['clamp', '@owner/lib']]);
  });

  it('omits the package and reports every bare import when the repository lacks a manifest', () => {
    const { candidates, problems } = derive({
      'src/portable/use.ts': "import { useId } from 'react';\nexport const use = useId;",
    });

    expect(candidates[0]?.source).not.toHaveProperty('package');
    expect(problems.map((problem) => problem.kind)).toStrictEqual(['undeclared']);
  });
});

// region | Helpers

/** Derives the candidates of a fixture tree. */
function derive(files: Record<string, string>): ReturnType<typeof deriveCandidates> {
  using tree = createTempTree(files, { prefix: 'repo-tools-candidates-' });
  return deriveCandidates(ts, buildFactsReader(ts), tree.dir, HEAD);
}

/** Reduces candidates to their names, required units, and runtimes. */
function summarize(
  candidates: readonly CandidateRecord[],
): Array<Pick<CandidateRecord, 'name' | 'requires' | 'runtime'>> {
  return candidates.map(({ name, requires, runtime }) => ({ name, requires, runtime }));
}

// endregion | Helpers
