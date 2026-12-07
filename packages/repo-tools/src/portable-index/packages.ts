import fs from 'node:fs';
import path from 'node:path';

import { isRecord } from '@williamthorsen/toolbelt.objects';
import { parse } from 'yaml';

import type { RepositoryAtCommit } from './candidates.ts';
import type { PackageRecord, Runtime } from './index-schema.ts';
import { mergeExports } from './read-exports.ts';
import {
  collectModuleExports,
  type FactsReader,
  isNodeBuiltin,
  isNonSourceFile,
  listFiles,
  type Manifest,
  readManifest,
  toRelativePath,
} from './source-tree.ts';

/**
 * Derives a package record for every workspace package of a repository's tree that is publishable: not private, with a
 * name, a version, and an entry point.
 */
export function derivePackages(readFacts: FactsReader, root: string, head: RepositoryAtCommit): PackageRecord[] {
  const records: PackageRecord[] = [];
  for (const packageDir of listWorkspaceDirectories(root)) {
    const manifest = readManifest(packageDir);
    if (manifest?.name === undefined || manifest.version === undefined) continue;
    if (manifest.isPrivate || !manifest.hasEntryPoint) continue;
    records.push(
      buildRecord(readFacts, root, packageDir, { ...manifest, name: manifest.name, version: manifest.version }, head),
    );
  }
  return records.toSorted((a, b) => a.source.path.localeCompare(b.source.path));
}

/**
 * Returns the directories of a repository's workspace packages: the root, and the directories that the globs of
 * `pnpm-workspace.yaml`, or else of the root manifest's `workspaces`, match and that contain a `package.json`.
 */
export function listWorkspaceDirectories(root: string): string[] {
  const globs = readWorkspaceGlobs(root);
  const included = new Set<string>();
  const excluded = new Set<string>();
  for (const glob of globs) {
    const isNegated = glob.startsWith('!');
    const matches = fs.globSync(isNegated ? glob.slice(1) : glob, {
      cwd: root,
      exclude: (name) => path.basename(name) === 'node_modules',
    });
    for (const match of matches) (isNegated ? excluded : included).add(path.resolve(root, match));
  }
  const packageDirs = [...included].filter(
    (dir) => !excluded.has(dir) && fs.existsSync(path.join(dir, 'package.json')),
  );
  return [root, ...packageDirs.filter((dir) => dir !== root).toSorted()];
}

// region | Helpers

const NON_SOURCE_DIRECTORIES = new Set(['__tests__', 'node_modules', 'test-utils']);

/** Builds one package's record from its manifest and its sources. */
function buildRecord(
  readFacts: FactsReader,
  root: string,
  packageDir: string,
  manifest: Manifest & { name: string; version: string },
  head: RepositoryAtCommit,
): PackageRecord {
  const entryFiles = new Set(
    manifest.entryTargets
      .filter((target) => /\.(?:[cm]?js|tsx?)$/.test(target))
      .map((target) => toSourceFile(packageDir, target))
      .filter((file) => file !== undefined),
  );
  const exports = mergeExports([...entryFiles].flatMap((file) => collectModuleExports(readFacts, file)));
  return {
    bin: manifest.bin,
    dependencies: Object.keys(manifest.dependencies).toSorted(),
    ...(manifest.description !== undefined && { description: manifest.description }),
    exports,
    kind: 'package',
    name: manifest.name,
    peerDependencies: Object.keys(manifest.peerDependencies).toSorted(),
    runtime: derivePackageRuntime(readFacts, packageDir, manifest),
    source: {
      commit: head.commit,
      path: toRelativePath(root, packageDir) || '.',
      repository: head.repository,
      visibility: head.visibility,
    },
    version: manifest.version,
  };
}

/**
 * Returns a package's runtime, the first that applies: `react-native` as a peer dependency, `react` as a peer or
 * regular dependency, `node` for a Node import or global in its non-test sources or a `bin`, else `universal`.
 */
function derivePackageRuntime(readFacts: FactsReader, packageDir: string, manifest: Manifest): Runtime {
  if (manifest.peerDependencies['react-native'] !== undefined) return 'react-native';
  if (manifest.peerDependencies['react'] !== undefined || manifest.dependencies['react'] !== undefined) return 'react';
  if (manifest.bin.length > 0 || usesNode(readFacts, path.join(packageDir, 'src'))) return 'node';
  return 'universal';
}

/** Returns the workspace globs of a repository: `pnpm-workspace.yaml`'s `packages`, else the root manifest's. */
function readWorkspaceGlobs(root: string): string[] {
  const workspaceFile = path.join(root, 'pnpm-workspace.yaml');
  if (fs.existsSync(workspaceFile)) {
    let parsed: unknown;
    try {
      parsed = parse(fs.readFileSync(workspaceFile, 'utf8'));
    } catch {
      return [];
    }
    const packages = isRecord(parsed) ? parsed['packages'] : undefined;
    return Array.isArray(packages) ? packages.filter((item): item is string => typeof item === 'string') : [];
  }
  return readManifest(root)?.workspaces ?? [];
}

/**
 * Returns the source file behind an entry target, mapping build output such as `./dist/esm/index.js` to
 * `src/index.ts`, or `undefined` when no source file matches.
 */
function toSourceFile(packageDir: string, target: string): string | undefined {
  const rest = target
    .replace(/^\.\//, '')
    .replace(/^(?:dist|build|lib)\/(?:esm\/|cjs\/)?/, '')
    .replace(/^src\//, '')
    .replace(/\.(?:d\.ts|[cm]?js|tsx?)$/, '');
  const candidates = [`src/${rest}.ts`, `src/${rest}.tsx`, `src/${rest}/index.ts`, 'src/index.ts'];
  return candidates
    .map((candidate) => path.join(packageDir, candidate))
    .find((candidate) => fs.statSync(candidate, { throwIfNoEntry: false })?.isFile());
}

/** Reports whether any non-test source under a directory imports a Node built-in or references a Node global. */
function usesNode(readFacts: FactsReader, srcDir: string): boolean {
  if (!fs.existsSync(srcDir)) return false;
  const files = listFiles(srcDir, (name) => NON_SOURCE_DIRECTORIES.has(name));
  return files
    .filter((file) => !isNonSourceFile(file))
    .some((file) => {
      const facts = readFacts(file);
      return (
        facts.nodeGlobals.length > 0 || facts.imports.some((fact) => !fact.isTypeOnly && isNodeBuiltin(fact.specifier))
      );
    });
}

// endregion | Helpers
