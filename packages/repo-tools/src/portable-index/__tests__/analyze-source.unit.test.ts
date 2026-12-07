import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { analyzeSource } from '../analyze-source.ts';

describe(analyzeSource, () => {
  describe('imports', () => {
    it('marks an import as type-only when every binding is a type', () => {
      const facts = analyze(`
        import type { A } from 'a';
        import { type B, type C } from 'b';
        import { type D, e } from 'd';
        import f, { type G } from 'f';
        import 'side-effect.css';
      `);

      expect(facts.imports).toStrictEqual([
        { isTypeOnly: true, specifier: 'a' },
        { isTypeOnly: true, specifier: 'b' },
        { isTypeOnly: false, specifier: 'd' },
        { isTypeOnly: false, specifier: 'f' },
        { isTypeOnly: false, specifier: 'side-effect.css' },
      ]);
    });

    it('records re-exports, dynamic imports, and import types', () => {
      const facts = analyze(`
        export { a } from './a.ts';
        export type { B } from './b.ts';
        const loaded = await import('./c.ts');
        let value: import('./d.ts').D;
      `);

      expect(facts.imports).toStrictEqual([
        { isTypeOnly: false, specifier: './a.ts' },
        { isTypeOnly: true, specifier: './b.ts' },
        { isTypeOnly: false, specifier: './c.ts' },
        { isTypeOnly: true, specifier: './d.ts' },
      ]);
    });
  });

  describe('exports', () => {
    it('records functions with their signature and first paragraph of description', () => {
      const facts = analyze(`
        /**
         * Converts a thrown value
         * to an Error.
         *
         * Second paragraph.
         */
        export function toError<T>(value: unknown, fallback?: T): Error {
          return new Error(String(value));
        }

        /** Doubles a number. */
        export const double = (value: number): number => value * 2;
      `);

      expect(facts.exports).toStrictEqual([
        {
          description: 'Converts a thrown value to an Error.',
          kind: 'function',
          name: 'toError',
          signature: 'toError<T>(value: unknown, fallback?: T): Error',
        },
        {
          description: 'Doubles a number.',
          kind: 'function',
          name: 'double',
          signature: 'double(value: number): number',
        },
      ]);
    });

    it('records each declaration kind', () => {
      const facts = analyze(`
        export class Store {}
        export const LIMIT = 3;
        export enum Mode { A }
        export interface Options {}
        export type Name = string;
      `);

      expect(facts.exports.map(({ kind, name }) => ({ kind, name }))).toStrictEqual([
        { kind: 'class', name: 'Store' },
        { kind: 'const', name: 'LIMIT' },
        { kind: 'enum', name: 'Mode' },
        { kind: 'type', name: 'Options' },
        { kind: 'type', name: 'Name' },
      ]);
    });

    it('gives a local export clause the facts of the local declaration', () => {
      const facts = analyze(`
        /** Adds one. */
        function increment(value: number): number { return value + 1; }
        type Shape = { side: number };
        export { increment as next, type Shape };
      `);

      expect(facts.exports).toStrictEqual([
        { description: 'Adds one.', kind: 'function', name: 'next', signature: 'increment(value: number): number' },
        { kind: 'type', name: 'Shape' },
      ]);
    });

    it('names a default export after its declaration, or default when it is anonymous', () => {
      expect(analyze('export default function render() {}').exports.map((fact) => fact.name)).toStrictEqual(['render']);
      expect(analyze('export default class {}').exports.map((fact) => fact.name)).toStrictEqual(['default']);
      expect(analyze('/** The config. */\nexport default { a: 1 };').exports).toStrictEqual([
        { description: 'The config.', kind: 'const', name: 'default' },
      ]);
    });

    it('lists re-exports apart from local exports', () => {
      const facts = analyze(`
        export * from './all.ts';
        export { a as b, type C } from './some.ts';
        export * as tools from './tools.ts';
      `);

      expect(facts.exports).toStrictEqual([]);
      expect(facts.reexports).toStrictEqual([
        { isTypeOnly: false, names: '*', specifier: './all.ts' },
        {
          isTypeOnly: false,
          names: [
            { exported: 'b', imported: 'a', isTypeOnly: false },
            { exported: 'C', imported: 'C', isTypeOnly: true },
          ],
          specifier: './some.ts',
        },
        {
          isTypeOnly: false,
          names: [{ exported: 'tools', imported: '*', isTypeOnly: false }],
          specifier: './tools.ts',
        },
      ]);
    });
  });

  describe('globals', () => {
    it('counts a browser global in value position and a DOM type in type position', () => {
      const facts = analyze(`
        export function focus(element: HTMLInputElement, root: Document): void {
          window.scrollTo(0, 0);
          element.focus();
        }
      `);

      expect(facts.browserGlobals).toStrictEqual(['window']);
      expect(facts.domTypes).toStrictEqual(['Document', 'HTMLInputElement']);
    });

    it('does not count a name that the file declares, a property name, or a typeof guard', () => {
      const facts = analyze(`
        const document = { title: '' };
        const options = { window: 1, navigator: 2 };
        export const hasWindow = typeof window !== 'undefined';
        export const title = document.title + options.window;
      `);

      expect(facts.browserGlobals).toStrictEqual([]);
    });

    it('counts Node globals, and leaves out names that Node also defines', () => {
      const facts = analyze(`
        export const home = process.env.HOME;
        export const bytes = Buffer.from('a');
        export const url = new URL('https://example.com');
      `);

      expect(facts.nodeGlobals).toStrictEqual(['Buffer', 'process']);
      expect(facts.browserGlobals).toStrictEqual([]);
    });
  });

  describe('markers', () => {
    it('detects JSX, a className attribute, and a directive', () => {
      const facts = analyze(`'use client';\nexport function Box() { return <div className="p-2" />; }\n`, 'Box.tsx');

      expect(facts).toMatchObject({ directive: 'use client', hasClassNameAttribute: true, hasJsx: true, lines: 2 });
    });

    it('detects an exported string constant', () => {
      expect(analyze('export const field = `rounded border`;').exportsStringConstant).toBe(true);
      expect(analyze('export const size = 3;').exportsStringConstant).toBe(false);
    });
  });
});

// region | Helpers

/** Analyzes a source text under a file name, `unit.ts` by default. */
function analyze(text: string, fileName = 'unit.ts'): ReturnType<typeof analyzeSource> {
  return analyzeSource(ts, fileName, text);
}

// endregion | Helpers
