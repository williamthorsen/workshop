import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir, uptime } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { findPackageRoot } from '@williamthorsen/toolbelt.packaging';

import { type DownloadEffects, downloadEntry } from './download-entry.ts';
import type { StatusEffects } from './read-server-status.ts';
import { type FootprintEffects, sampleFootprint } from './sample-footprint.ts';
import { readServerState, writeServerState } from './server-state.ts';
import type { StartEffects } from './start-server.ts';
import type { StatePaths } from './state-paths.ts';
import type { SupervisorSpec } from './supervise.ts';

/** The launch wrapper that ships with the package. */
export const WORKER_PATH = path.join(findPackageRoot(import.meta.url), 'worker', 'serve.py');

/**
 * The supervisor's entry point, beside this module and with its extension, so that a run from source spawns the
 * TypeScript supervisor and a run from the build spawns the compiled one.
 */
const SUPERVISOR_ENTRY = fileURLToPath(
  new URL(`supervise-main${path.extname(fileURLToPath(import.meta.url))}`, import.meta.url),
);

/** Returns the effects of `start`, `stop`, and `status` on this machine, recording state under `paths`. */
export function buildRunnerEffects(paths: StatePaths): StartEffects & StatusEffects {
  return {
    readState: () => readServerState(paths.stateFile),
    writeState: (state) => writeServerState(paths.stateFile, state),
    isAlive: isProcessAlive,
    bootTime: readBootTime,
    signal: signalProcess,
    now: () => new Date(),
    sleep: (ms) => sleep(ms),
    download: (entry) => downloadEntry(entry, DOWNLOAD_EFFECTS),
    spawnSupervisor: (spec) => spawnSupervisor(spec, paths),
    probe: probeUrl,
    workerPath: WORKER_PATH,
    sampleFootprint: (pgid) => sampleFootprint(pgid, FOOTPRINT_EFFECTS),
  };
}

/** Returns true while a process with the PID exists, including one that this user may not signal. */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/**
 * Returns when the machine last booted, or the epoch when a sandbox denies reading the uptime, which leaves a record's
 * supervisor checked by its PID alone.
 */
export function readBootTime(): Date {
  try {
    return new Date(Date.now() - uptime() * 1000);
  } catch {
    return new Date(0);
  }
}

/** Sends a signal to a PID, or to a process group when the PID is negative, ignoring a process that is gone. */
export function signalProcess(pid: number, signal: 'SIGTERM' | 'SIGKILL'): void {
  try {
    process.kill(pid, signal);
  } catch {
    // The process or group has already exited
  }
}

/** The effects with which a footprint sample runs `pgrep` and `footprint`. */
export const FOOTPRINT_EFFECTS: FootprintEffects = {
  runCommand,
  withTempFile: async (callback) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'decision-tools-footprint-'));
    try {
      return await callback(path.join(dir, 'footprint.json'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
  readFile: (filePath) => {
    try {
      return readFileSync(filePath, 'utf8');
    } catch {
      return undefined;
    }
  },
};

// region | Helpers

const DOWNLOAD_EFFECTS: DownloadEffects = {
  runUv: (args) =>
    new Promise((resolve) => {
      const child = spawn('uv', args, { stdio: ['ignore', 'pipe', 'inherit'] });
      let stdout = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
      });
      child.on('error', (error) => {
        if ('code' in error && error.code === 'ENOENT') resolve({ missing: true });
        else resolve({ missing: false, exitCode: 1, stdout });
      });
      child.on('close', (code) => resolve({ missing: false, exitCode: code ?? 1, stdout }));
    }),
  hashFile: (filePath) => {
    try {
      return createHash('sha256').update(readFileSync(filePath)).digest('hex');
    } catch {
      return undefined;
    }
  },
};

/** Resolves to true when a GET of the URL answers 200 within two seconds. */
async function probeUrl(url: string): Promise<boolean> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
    await response.body?.cancel();
    return response.ok;
  } catch {
    return false;
  }
}

/** Runs a command and resolves to its exit code and stdout; a command that cannot start resolves to exit 127. */
function runCommand(command: string, args: readonly string[]): Promise<{ exitCode: number; stdout: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'] });
    let stdout = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.on('error', () => resolve({ exitCode: 127, stdout }));
    child.on('close', (code) => resolve({ exitCode: code ?? 1, stdout }));
  });
}

/** Spawns the detached supervisor with the spec, its output in a truncated server log, and returns its PID. */
function spawnSupervisor(spec: SupervisorSpec, paths: StatePaths): number {
  mkdirSync(path.dirname(paths.logFile), { recursive: true });
  const logFd = openSync(paths.logFile, 'w');
  try {
    // eslint-disable-next-line sky-pilot/no-floating-disposable -- disposing a ChildProcess kills it, and the supervisor outlives this command
    const child = spawn(process.execPath, [SUPERVISOR_ENTRY, JSON.stringify(spec)], {
      detached: true,
      stdio: ['ignore', logFd, logFd],
    });
    child.unref();
    if (child.pid === undefined) throw new Error(`the supervisor did not start: ${SUPERVISOR_ENTRY}`);
    return child.pid;
  } finally {
    closeSync(logFd);
  }
}

// endregion | Helpers
