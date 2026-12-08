import fs from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';

import { isRecord } from '@williamthorsen/toolbelt.objects';
import type TypeScript from 'typescript';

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
 * Builds the resolver of a package's `#` subpath and path-alias specifiers, from the `imports` of its `package.json`
 * and the `paths` of its `tsconfig.json`, reading only files inside the repository.
 */
export function buildRepoResolver(ts: TypeScriptModule, root: string, packageDir: string | undefined): RepoResolver {
  const host = buildRepositoryHost(ts, root);
  const options = packageDir === undefined ? {} : readCompilerOptions(ts, host, packageDir);
  const resolutionOptions: TypeScript.CompilerOptions = {
    ...options,
    allowImportingTsExtensions: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    // Keep resolved paths in the root's spelling, against which the caller compares them; a realpath can differ.
    preserveSymlinks: true,
    resolvePackageJsonImports: true,
  };
  const cache = ts.createModuleResolutionCache(root, (fileName) => fileName, resolutionOptions);
  return {
    aliasPrefixes: Object.keys(options.paths ?? {})
      .map((key) => key.replace(/\*$/, ''))
      .filter((prefix) => prefix !== ''),
    resolve(specifier, fromFile) {
      const resolved = ts.resolveModuleName(specifier, fromFile, resolutionOptions, host, cache).resolvedModule;
      return resolved === undefined || resolved.isExternalLibraryImport === true
        ? undefined
        : resolved.resolvedFileName;
    },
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

/** A package's resolver of the specifiers that name code in its repository. */
export interface RepoResolver {
  /** The prefixes of the package's path aliases. */
  aliasPrefixes: string[];
  /** Returns the file that a `#` or path-alias specifier names from a file, or `undefined` when it names none. */
  resolve(specifier: string, fromFile: string): string | undefined;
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

/**
 * Builds a host for TypeScript's config parser and module resolver that sees only the files inside the repository and
 * does not enumerate a config's `include`.
 */
function buildRepositoryHost(
  ts: TypeScriptModule,
  root: string,
): TypeScript.ModuleResolutionHost & TypeScript.ParseConfigFileHost {
  /** Reports whether a path is the repository root or inside it. */
  function isReadable(target: string): boolean {
    return target === root || isInside(root, target);
  }
  return {
    directoryExists: (dir) => isReadable(dir) && ts.sys.directoryExists(dir),
    fileExists: (file) => isReadable(file) && ts.sys.fileExists(file),
    getCurrentDirectory: () => root,
    onUnRecoverableConfigFileDiagnostic: () => {},
    readDirectory: () => [],
    readFile: (file) => (isReadable(file) ? ts.sys.readFile(file) : undefined),
    useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames,
  };
}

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

/**
 * Returns the compiler options of a package's `tsconfig.json`, or none when it lacks one. A config that the host cannot
 * read, such as a package-named `extends` in a tree without `node_modules`, is skipped and the rest still apply.
 */
function readCompilerOptions(
  ts: TypeScriptModule,
  host: TypeScript.ParseConfigFileHost,
  packageDir: string,
): TypeScript.CompilerOptions {
  const configFile = path.join(packageDir, 'tsconfig.json');
  if (!host.fileExists(configFile)) return {};
  return ts.getParsedCommandLineOfConfigFile(configFile, undefined, host)?.options ?? {};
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
