import fs from 'node:fs';
import path from 'node:path';

import type { SourceFacts } from './analyze-source.ts';
import { normalizeName } from './export-names.ts';
import { type CandidateRecord, type Runtime, RUNTIMES } from './index-schema.ts';
import { mergeExports } from './read-exports.ts';
import {
  buildRepoResolver,
  collectModuleExports,
  type FactsReader,
  findPackageDirectory,
  findPortableDirectories,
  isInside,
  isNodeBuiltin,
  isNonSourceFile,
  listFiles,
  type Manifest,
  readManifest,
  type RepoResolver,
  toPackageName,
  toRelativePath,
} from './source-tree.ts';
import type { TypeScriptModule } from './typescript-module.ts';

/**
 * Derives a candidate record for every top-level entry of every `src/portable/` directory in a repository's tree, with
 * the imports that resolve to a development dependency or to none.
 */
export function deriveCandidates(
  ts: TypeScriptModule,
  readFacts: FactsReader,
  root: string,
  head: RepositoryAtCommit,
): { candidates: CandidateRecord[]; problems: ImportProblem[] } {
  const candidates: CandidateRecord[] = [];
  const problems: ImportProblem[] = [];
  for (const portableDir of findPortableDirectories(root)) {
    const packageDir = findPackageDirectory(root, path.dirname(path.dirname(portableDir)));
    const context: PortableContext = {
      head,
      manifest: packageDir === undefined ? undefined : readManifest(packageDir),
      portableDir,
      readFacts,
      resolver: buildRepoResolver(ts, root, packageDir),
      root,
    };
    const units = listUnits(portableDir).map((unit) => deriveUnit(context, unit, problems));
    candidates.push(...inheritRuntimes(units));
  }
  return { candidates: candidates.toSorted((a, b) => a.source.path.localeCompare(b.source.path)), problems };
}

/** An import that resolves to a development dependency of its package, or to none of its dependencies. */
export interface ImportProblem {
  kind: 'dev-dependency' | 'undeclared';
  package: string;
  /** The unit's path, relative to the repository root. */
  path: string;
  repository: string;
}

/** A repository read at one commit, with the visibility that GitHub reports. */
export interface RepositoryAtCommit {
  commit: string;
  repository: string;
  visibility: string;
}

/** Returns the most specific of two runtimes. */
export function selectMostSpecificRuntime(a: Runtime, b: Runtime): Runtime {
  return RUNTIMES.indexOf(a) <= RUNTIMES.indexOf(b) ? a : b;
}

// region | Helpers

/** Classifies a unit's imports into dependencies, required units, in-repository imports, and runtime signals. */
function classifyImports(
  context: PortableContext,
  unit: UnitLayout,
  factsByFile: ReadonlyArray<[string, SourceFacts]>,
  problems: ImportProblem[],
): ImportTally {
  const tally: ImportTally = {
    dependencies: new Set(),
    peerDependencies: new Set(),
    repoImports: [],
    requires: new Set(),
    runtimePackages: new Set(),
    usesNodeBuiltin: false,
  };
  const reported = new Set<string>();
  for (const [file, facts] of factsByFile) {
    for (const { isTypeOnly, specifier } of facts.imports) {
      if (specifier.startsWith('.')) {
        recordTargetImport(context, unit, tally, path.resolve(path.dirname(file), specifier), specifier, isTypeOnly);
      } else if (isResolvableSpecifier(context, specifier)) {
        const target = context.resolver.resolve(specifier, file);
        if (target === undefined) recordRepoImport(tally.repoImports, specifier, isTypeOnly);
        else recordTargetImport(context, unit, tally, target, specifier, isTypeOnly);
      } else if (isOwnPackageSpecifier(context, specifier)) {
        recordRepoImport(tally.repoImports, specifier, isTypeOnly);
      } else if (!isTypeOnly && isNodeBuiltin(specifier)) {
        tally.usesNodeBuiltin = true;
      } else if (!isTypeOnly) {
        const problem = recordPackageImport(context, tally, toPackageName(specifier));
        if (problem === undefined || reported.has(problem)) continue;
        reported.add(problem);
        problems.push({
          kind: context.manifest?.devDependencies[problem] === undefined ? 'undeclared' : 'dev-dependency',
          package: problem,
          path: toRelativePath(context.root, unit.path),
          repository: context.head.repository,
        });
      }
    }
  }
  return tally;
}

/** Derives one unit's record, before its runtime inherits from the units that it requires. */
function deriveUnit(context: PortableContext, unit: UnitLayout, problems: ImportProblem[]): CandidateRecord {
  const factsByFile = unit.sources.map((file): [string, SourceFacts] => [file, context.readFacts(file)]);
  const facts = factsByFile.map(([, fileFacts]) => fileFacts);
  const imports = classifyImports(context, unit, factsByFile, problems);
  const exports = mergeExports(unit.sources.flatMap((file) => collectModuleExports(context.readFacts, file)));
  const main = selectMainExport(unit.name, exports);
  const dependsOnTailwind = context.manifest !== undefined && hasTailwind(context.manifest);
  const runtime = deriveUnitRuntime(facts, imports.runtimePackages, imports.usesNodeBuiltin);
  const packageName = context.manifest?.name;
  imports.requires.delete(unit.name);
  return {
    constraints: {
      directive: facts.find((fileFacts) => fileFacts.directive !== undefined)?.directive ?? null,
      repoImports: imports.repoImports,
      styling:
        dependsOnTailwind &&
        facts.some((fileFacts) => fileFacts.hasClassNameAttribute || fileFacts.exportsStringConstant)
          ? 'tailwind'
          : null,
    },
    dependencies: [...imports.dependencies].toSorted(),
    ...(main?.description !== undefined && { description: main.description }),
    exports,
    kind: 'candidate',
    lines: facts.reduce((sum, fileFacts) => sum + fileFacts.lines, 0),
    name: unit.name,
    peerDependencies: [...imports.peerDependencies].toSorted(),
    requires: [...imports.requires].toSorted(),
    runtime,
    source: {
      commit: context.head.commit,
      ...(packageName !== undefined && { package: packageName }),
      path: toRelativePath(context.root, unit.path),
      repository: context.head.repository,
      visibility: context.head.visibility,
    },
    tests: unit.tests,
  };
}

/** Returns a unit's own runtime, from the packages that it imports at run time and the globals that it references. */
function deriveUnitRuntime(
  facts: readonly SourceFacts[],
  packages: ReadonlySet<string>,
  usesNodeBuiltin: boolean,
): Runtime {
  if (packages.has('react-native')) return 'react-native';
  if (packages.has('react') || packages.has('react-dom') || facts.some((fileFacts) => fileFacts.hasJsx)) return 'react';
  if (usesNodeBuiltin || facts.some((fileFacts) => fileFacts.nodeGlobals.length > 0)) return 'node';
  if (facts.some((fileFacts) => fileFacts.browserGlobals.length > 0 || fileFacts.domTypes.length > 0)) return 'browser';
  return 'universal';
}

/** Reports whether a manifest depends on Tailwind in any dependency field. */
function hasTailwind(manifest: Manifest): boolean {
  return [manifest.dependencies, manifest.devDependencies, manifest.peerDependencies].some(
    (field) => field['tailwindcss'] !== undefined,
  );
}

/** What a unit's imports contribute to its record. */
interface ImportTally {
  dependencies: Set<string>;
  peerDependencies: Set<string>;
  repoImports: CandidateRecord['constraints']['repoImports'];
  requires: Set<string>;
  runtimePackages: Set<string>;
  usesNodeBuiltin: boolean;
}

/** Gives each unit the most specific runtime among itself and every unit that it requires, transitively. */
function inheritRuntimes(units: CandidateRecord[]): CandidateRecord[] {
  const byName = new Map(units.map((unit) => [unit.name, unit]));
  let isChanged = true;
  while (isChanged) {
    isChanged = false;
    for (const unit of units) {
      for (const required of unit.requires) {
        const other = byName.get(required);
        if (other === undefined) continue;
        const runtime = selectMostSpecificRuntime(unit.runtime, other.runtime);
        if (runtime === unit.runtime) continue;
        unit.runtime = runtime;
        isChanged = true;
      }
    }
  }
  return units;
}

/** Reports whether an import's resolved path lies in the unit itself. */
function isInsideUnit(unit: UnitLayout, target: string): boolean {
  if (unit.sources.length > 1 || fs.statSync(unit.path, { throwIfNoEntry: false })?.isDirectory()) {
    return isInside(unit.path, target) || target === unit.path;
  }
  return stripExtension(target) === stripExtension(unit.path);
}

/** Reports whether a bare specifier names the unit's own package, which the index does not resolve. */
function isOwnPackageSpecifier(context: PortableContext, specifier: string): boolean {
  return context.manifest?.name !== undefined && toPackageName(specifier) === context.manifest.name;
}

/** Reports whether a bare specifier is a `#` subpath or a path alias, which the package's resolver resolves. */
function isResolvableSpecifier(context: PortableContext, specifier: string): boolean {
  return specifier.startsWith('#') || context.resolver.aliasPrefixes.some((prefix) => specifier.startsWith(prefix));
}

/** Reports whether a file of a directory unit is a test: named `*.test.ts(x)` or under a `__tests__` directory. */
function isTestFile(unitDir: string, file: string): boolean {
  return /\.test\.tsx?$/.test(file) || isUnder(unitDir, file, '__tests__');
}

/** Reports whether a file lies under a directory of the given name, below `dir`. */
function isUnder(dir: string, file: string, name: string): boolean {
  return path.relative(dir, file).split(path.sep).includes(name);
}

/** Lists the units of a `portable/` directory, with their source files and the number of their test files. */
function listUnits(portableDir: string): UnitLayout[] {
  const sharedTests = fs.existsSync(path.join(portableDir, '__tests__'))
    ? listFiles(path.join(portableDir, '__tests__'))
    : [];
  const units: UnitLayout[] = [];
  const entries = fs.readdirSync(portableDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '__tests__' || entry.name === 'test-utils') continue;
    const entryPath = path.join(portableDir, entry.name);
    let sources: string[];
    let ownTests = 0;
    if (entry.isDirectory()) {
      const files = listFiles(entryPath, (name) => name === 'node_modules' || name.startsWith('.'));
      sources = files.filter(
        (file) => !isTestFile(entryPath, file) && !isUnder(entryPath, file, 'test-utils') && !isNonSourceFile(file),
      );
      ownTests = files.filter((file) => isTestFile(entryPath, file) && /\.tsx?$/.test(file)).length;
    } else if (entry.isFile() && !isNonSourceFile(entry.name)) {
      sources = [entryPath];
    } else {
      continue;
    }
    if (sources.length === 0) continue;
    const name = entry.isDirectory() ? entry.name : stripExtension(entry.name);
    const tests = ownTests + sharedTests.filter((file) => path.basename(file).split('.', 1)[0] === name).length;
    units.push({ name, path: entryPath, sources, tests });
  }
  return units.toSorted((a, b) => a.name.localeCompare(b.name));
}

/** What the units of one `portable/` directory share. */
interface PortableContext {
  head: RepositoryAtCommit;
  manifest: Manifest | undefined;
  portableDir: string;
  readFacts: FactsReader;
  resolver: RepoResolver;
  root: string;
}

/**
 * Records a runtime import of a package as a peer or regular dependency, returning the package's name when its
 * manifest declares it as neither.
 */
function recordPackageImport(context: PortableContext, tally: ImportTally, packageName: string): string | undefined {
  tally.runtimePackages.add(packageName);
  if (context.manifest?.peerDependencies[packageName] !== undefined) tally.peerDependencies.add(packageName);
  else if (context.manifest?.dependencies[packageName] !== undefined) tally.dependencies.add(packageName);
  else return packageName;
  return undefined;
}

/** Adds an in-repository import once, keeping it as a runtime import when any occurrence is one. */
function recordRepoImport(
  repoImports: CandidateRecord['constraints']['repoImports'],
  specifier: string,
  isTypeOnly: boolean,
): void {
  const existing = repoImports.find((entry) => entry.specifier === specifier);
  if (existing === undefined) repoImports.push({ isTypeOnly, specifier });
  else if (!isTypeOnly) existing.isTypeOnly = false;
}

/**
 * Records an import by the path that it names: nothing inside the unit, a required unit inside `portable/`, and a
 * constraint, under its specifier, outside it.
 */
function recordTargetImport(
  context: PortableContext,
  unit: UnitLayout,
  tally: ImportTally,
  target: string,
  specifier: string,
  isTypeOnly: boolean,
): void {
  if (isInsideUnit(unit, target)) return;
  if (!isInside(context.portableDir, target)) {
    recordRepoImport(tally.repoImports, specifier, isTypeOnly);
    return;
  }
  if (!isTypeOnly) tally.requires.add(toEntryName(path.relative(context.portableDir, target)));
}

/**
 * Returns a unit's main export: the value export named like the unit, ignoring case, `-`, and `_`; else the first
 * value export with a description; else the first export.
 */
function selectMainExport(
  unitName: string,
  exports: CandidateRecord['exports'],
): CandidateRecord['exports'][number] | undefined {
  const values = exports.filter((fact) => fact.kind !== 'type');
  return (
    values.find((fact) => normalizeName(fact.name) === normalizeName(unitName)) ??
    values.find((fact) => fact.description !== undefined) ??
    exports[0]
  );
}

/** Removes a TypeScript or JavaScript extension from a path. */
function stripExtension(target: string): string {
  return target.replace(/\.(?:[cm]?js|jsx|tsx?)$/, '');
}

/** Returns the name of the top-level entry of `portable/` that a relative path from it falls in. */
function toEntryName(relativePath: string): string {
  return stripExtension(relativePath.split(path.sep, 1)[0] ?? relativePath);
}

/** One top-level entry of a `portable/` directory, before analysis. */
interface UnitLayout {
  name: string;
  /** The entry's file or directory. */
  path: string;
  sources: string[];
  tests: number;
}

// endregion | Helpers
