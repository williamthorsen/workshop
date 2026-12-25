import fs from 'node:fs';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { allowDirenv, isDirenvInstalled } from '../direnv/direnv.ts';
import {
  listTrackedFiles,
  listWorktrees,
  readCloneRoot,
  readCurrentBranch,
  readOriginUrl,
  repairWorktrees,
} from '../git/git-clone.ts';
import type { CloneAdapters } from './verb-run.ts';

/** The adapters through which the commands reach the filesystem, git, and direnv. */
export const GIT_ADAPTERS: CloneAdapters = {
  allowDirenv,
  isDirectory: (dir) => fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory() ?? false,
  isDirenvInstalled,
  listDirectory: (dir) => {
    try {
      return fs.readdirSync(dir);
    } catch (error) {
      return describeError(error);
    }
  },
  listTrackedFiles,
  listWorktrees,
  makeDirectory: (dir) => describeFsFailure(() => fs.mkdirSync(dir, { recursive: true })),
  pathExists: (target) => fs.lstatSync(target, { throwIfNoEntry: false }) !== undefined,
  readCurrentBranch,
  readDeviceId: (target) => fs.statSync(target, { throwIfNoEntry: false })?.dev,
  readFile: (file) => fs.readFileSync(file, 'utf8'),
  readOriginUrl,
  readCloneRoot,
  removeDirectory: (dir) => describeFsFailure(() => fs.rmdirSync(dir)),
  removeFile: (file) => describeFsFailure(() => fs.unlinkSync(file)),
  renamePath: (from, to) => describeFsFailure(() => fs.renameSync(from, to)),
  resolvePath: (target) => (fs.existsSync(target) ? fs.realpathSync(target) : target),
  repairWorktrees,
};

// region | Helpers

/** Runs a filesystem operation, returning the message of the error that it throws, or `undefined`. */
function describeFsFailure(operation: () => unknown): string | undefined {
  try {
    operation();
    return undefined;
  } catch (error) {
    return describeError(error);
  }
}

// endregion | Helpers
