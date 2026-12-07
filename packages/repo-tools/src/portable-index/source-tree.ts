import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';

import { isRecord } from '@williamthorsen/toolbelt.objects';

import { analyzeSource, type SourceFacts } from './analyze-source.ts';
import { type ExportFact, mergeExports } from './read-exports.ts';
import type { TypeScriptModule } from './typescript-module.ts';

/** Builds a reader that analyzes each source file once. */
export function buildFactsReader(ts: TypeScriptModule): FactsReader {
  const cache = new Map<string, SourceFacts>();
  return (file) => {
    let facts = cache.get(file);
    if (facts === undefined) {
      facts = analyzeSource(ts, file, fs.readFileSync(file, 'utf8'));
      cache.set(file, facts);
    }
    return facts;
  };
}

/**
 * Returns the exports of a module, following its `export … from` statements to the files that they name. A re-export
 * from a file that cannot be resolved keeps its listed names, as `type` or `const`, and drops a `*`.
 */
export function collectModuleExports(readFacts: FactsReader, file: string, seen = new Set<string>()): ExportFact[] {
  if (seen.has(file)) return [];
  seen.add(file);
  const facts = readFacts(file);
  const exports = [...facts.exports];
  for (const reexport of facts.reexports) {
    const target = reexport.specifier.startsWith('.') ? resolveModuleFile(file, reexport.specifier) : undefined;
    const targetExports = target === undefined ? [] : collectModuleExports(readFacts, target, new Set(seen));
    if (reexport.names === '*') {
      exports.push(...targetExports);
      continue;
    }
    for (const name of reexport.names) {
      const found = targetExports.find((fact) => fact.name === name.imported);
      const isTypeOnly = reexport.isTypeOnly || name.isTypeOnly;
      exports.push({
        ...(found ?? { kind: 'const' }),
        name: name.exported,
        ...(isTypeOnly && { kind: 'type' }),
        ...(name.imported === '*' && { kind: 'const' }),
      });
    }
  }
  return mergeExports(exports);
}

/** Returns a file's facts, analyzing it on first request. */
export type FactsReader = (file: string) => SourceFacts;

/** Returns the nearest directory, from `start` up to the repository root, that contains a `package.json`. */
export function findPackageDirectory(root: string, start: string): string | undefined {
  for (let dir = start; isInside(root, dir) || dir === root; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    if (dir === root) break;
  }
  return undefined;
}

/** Returns every `src/portable/` directory in a tree, not descending into one that it finds. */
export function findPortableDirectories(dir: string): string[] {
  const found: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory() || isSkippedDirectory(entry.name)) continue;
    const entryPath = path.join(dir, entry.name);
    if (entry.name === 'portable' && path.basename(dir) === 'src') found.push(entryPath);
    else found.push(...findPortableDirectories(entryPath));
  }
  return found.toSorted();
}

/** Reports whether a path lies strictly below a directory. */
export function isInside(dir: string, target: string): boolean {
  return target.startsWith(`${dir}${path.sep}`);
}

/** Reports whether a specifier names a Node built-in module. */
export function isNodeBuiltin(specifier: string): boolean {
  return specifier.startsWith('node:') || BUILTINS.has(specifier) || BUILTINS.has(specifier.split('/', 1)[0] ?? '');
}

/** Reports whether a source path is a test or a declaration file, which the index does not read as source. */
export function isNonSourceFile(fileName: string): boolean {
  return !/\.tsx?$/.test(fileName) || fileName.endsWith('.d.ts') || /\.test\.tsx?$/.test(fileName);
}

/** Reports whether a directory is one that the index never reads: dependencies, build output, or a dot directory. */
export function isSkippedDirectory(name: string): boolean {
  return name === 'node_modules' || name === 'dist' || name === 'build' || name.startsWith('.');
}

/** Returns every file beneath a directory, skipping the directories that `isSkippedDirectory` names. */
export function listFiles(dir: string, skip: (name: string) => boolean = isSkippedDirectory): string[] {
  const files: string[] = [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skip(entry.name)) files.push(...listFiles(entryPath, skip));
    } else if (entry.isFile()) {
      files.push(entryPath);
    }
  }
  return files.toSorted();
}

/** A package manifest's fields that the index reads. */
export interface Manifest {
  bin: string[];
  dependencies: Record<string, string>;
  description?: string;
  devDependencies: Record<string, string>;
  /** The targets named by `exports`, or else by `main`. */
  entryTargets: string[];
  hasEntryPoint: boolean;
  isPrivate: boolean;
  name?: string;
  peerDependencies: Record<string, string>;
  version?: string;
  workspaces: string[];
}

/**
 * Returns the prefixes of the path aliases that a package's `tsconfig.json` declares, following each relative
 * `extends` inside the repository.
 */
export function readAliasPrefixes(ts: TypeScriptModule, root: string, packageDir: string): string[] {
  const prefixes = new Set<string>();
  const seen = new Set<string>();
  const pending = [path.join(packageDir, 'tsconfig.json')];
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (seen.has(file) || !isInside(root, file) || !fs.existsSync(file)) continue;
    seen.add(file);
    const config: unknown = ts.parseConfigFileTextToJson(file, fs.readFileSync(file, 'utf8')).config;
    if (!isRecord(config)) continue;
    const options = config['compilerOptions'];
    const paths = isRecord(options) ? options['paths'] : undefined;
    if (isRecord(paths)) for (const key of Object.keys(paths)) prefixes.add(key.replace(/\*$/, ''));
    const extendsValue = config['extends'];
    const parents = Array.isArray(extendsValue) ? extendsValue : [extendsValue];
    for (const parent of parents) {
      if (typeof parent === 'string' && parent.startsWith('.')) pending.push(path.resolve(path.dirname(file), parent));
    }
  }
  return [...prefixes].filter((prefix) => prefix !== '');
}

/** Reads the manifest in a directory, or returns `undefined` when it is absent or not a JSON object. */
export function readManifest(dir: string): Manifest | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  } catch {
    return undefined;
  }
  if (!isRecord(raw)) return undefined;
  const name = readString(raw['name']);
  const description = readString(raw['description']);
  const version = readString(raw['version']);
  const entrySource = raw['exports'] ?? raw['main'];
  return {
    bin: readBinNames(raw['bin'], name),
    dependencies: readStringMap(raw['dependencies']),
    devDependencies: readStringMap(raw['devDependencies']),
    entryTargets: collectStrings(entrySource),
    hasEntryPoint: raw['exports'] !== undefined || raw['main'] !== undefined || raw['bin'] !== undefined,
    isPrivate: raw['private'] === true,
    peerDependencies: readStringMap(raw['peerDependencies']),
    workspaces: readWorkspaces(raw['workspaces']),
    ...(name !== undefined && { name }),
    ...(description !== undefined && { description }),
    ...(version !== undefined && { version }),
  };
}

/** Returns the source file that a relative specifier names from a file, trying TypeScript's extensions and `index`. */
export function resolveModuleFile(fromFile: string, specifier: string): string | undefined {
  const base = path.resolve(path.dirname(fromFile), specifier);
  const stem = base.replace(/\.(?:[cm]?js|jsx|tsx?)$/, '');
  const candidates = [base, `${stem}.ts`, `${stem}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')];
  return candidates.find(
    (candidate) => /\.tsx?$/.test(candidate) && fs.statSync(candidate, { throwIfNoEntry: false })?.isFile(),
  );
}

/** Returns the package name of a bare specifier: `@scope/name` or `name`. */
export function toPackageName(specifier: string): string {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? specifier);
}

/** Returns a path relative to a root, with `/` separators. */
export function toRelativePath(root: string, target: string): string {
  return path.relative(root, target).split(path.sep).join('/');
}

// region | Helpers

const BUILTINS = new Set(builtinModules);

/** Returns every string inside a value, depth-first, as `exports` maps nest their targets. */
function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap((item) => collectStrings(item));
  if (isRecord(value)) return Object.values(value).flatMap((item) => collectStrings(item));
  return [];
}

/** Returns the command names of a manifest's `bin`: its keys, or the package's unscoped name for a string. */
function readBinNames(bin: unknown, name: string | undefined): string[] {
  if (typeof bin === 'string') return name === undefined ? [] : [name.replace(/^@[^/]+\//, '')];
  return isRecord(bin) ? Object.keys(bin).toSorted() : [];
}

/** Returns a value when it is a string. */
function readString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

/** Returns the string-valued entries of an object. */
function readStringMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
  );
}

/** Returns the globs of a manifest's `workspaces`, given as an array or as `{ packages }`. */
function readWorkspaces(value: unknown): string[] {
  const list = isRecord(value) ? value['packages'] : value;
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : [];
}

// endregion | Helpers
