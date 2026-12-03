/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import { ignoreBrokenPipes, installCrashHandler } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';

import { archiveTake } from '../archive/archive-take.ts';
import type { TakeDisposition } from '../archive/plan-take.ts';
import { findTrackedPaths } from '../clients/git/find-tracked-paths.ts';
import { findUnignoredPaths } from '../clients/git/find-unignored-paths.ts';
import { readSourceState } from '../clients/git/read-source-state.ts';
import { applyProfileSetup } from '../profiles/apply-profile-setup.ts';
import { performProfileRequest, type ProfileRequest } from '../profiles/perform-profile-request.ts';
import { runInvocation } from '../voice/invocation.ts';
import { performRevoice } from '../voice/perform-revoice.ts';
import { listMicrophones, performVoiceRecord, type VoiceCommandOutcome } from '../voice/perform-voice-record.ts';
import { performVoiceSetup } from '../voice/perform-voice-setup.ts';
import { requestFirstSpeech } from '../voice/request-first-speech.ts';
import type { RevoiceRequest } from '../voice/revoice-request.ts';
import type { VoiceRequest } from '../voice/voice-request.ts';
import { startVoiceServer } from '../voice/voice-server.ts';
import { type Launch, run } from './run.ts';

installCrashHandler('thor-demo');

ignoreBrokenPipes();

const { exitCode, request, stderr, stdout } = await run(process.argv.slice(2), {
  arch: process.arch,
  cwd: process.cwd(),
  env: process.env,
  findTrackedPaths,
  findUnignoredPaths,
  homeDir: os.homedir(),
  platform: process.platform,
  readSourceState,
  resolveVersion: () => resolveSelfVersion(import.meta.url),
  totalMemoryBytes: os.totalmem(),
});

// Wait for each write to flush, so that a warning reaches a pipe before anything that aidemo writes.
await writeFully(process.stdout, stdout);
await writeFully(process.stderr, stderr);

// Set rather than exit, so that buffered output reaches a pipe before the process ends.
process.exitCode = await completeRequest();

// region | Helpers

/**
 * Prepares the recording profile, runs aidemo, then, when it succeeds, does what the launch says to do with the
 * take, resolving to the exit code.
 */
async function completeLaunch(launch: Launch): Promise<number> {
  if (launch.profile !== undefined) {
    const outcome = applyProfileSetup(launch.profile);
    if (!outcome.ok) {
      await writeFully(process.stderr, `thor-demo: ${outcome.message}\n`);
      return 1;
    }
    if (outcome.notice !== undefined) await writeFully(process.stderr, `thor-demo: ${outcome.notice}\n`);
  }

  const aidemoExitCode = await runLaunch(launch);
  if (aidemoExitCode !== 0 || launch.take === undefined) return aidemoExitCode;

  return completeTake(launch.take, 'thor-demo render');
}

/** Prints or resets the recording profiles, resolving to the exit code. */
async function completeProfile(request: ProfileRequest): Promise<number> {
  const outcome = performProfileRequest(request);
  if (!outcome.ok) {
    await writeFully(process.stderr, `thor-demo profile: ${outcome.message}\n`);
    return 1;
  }
  await writeFully(process.stdout, outcome.output);
  return 0;
}

/** Performs what the run requested, resolving to the exit code. */
async function completeRequest(): Promise<number> {
  switch (request?.kind) {
    case 'launch':
      return completeLaunch(request.launch);
    case 'profile':
      return completeProfile(request.profile);
    case 'revoice':
      return completeRevoice(request.revoice);
    case 'voice':
      return completeVoice(request.voice);
    case undefined:
      return exitCode;
  }
}

/** Performs a revoice, reporting its steps on stderr, then archives the take, resolving to the exit code. */
async function completeRevoice(request: RevoiceRequest): Promise<number> {
  const prefix = 'thor-demo revoice';
  const outcome = await performRevoice(request, {
    report: (line) => process.stderr.write(`${prefix}: ${line}\n`),
    requestFirstSpeech,
    runStage: runLaunch,
    startServer: startVoiceServer,
  });
  if (!outcome.ok) {
    await writeFully(process.stderr, `${prefix}: ${outcome.message}\n`);
    return outcome.exitCode;
  }

  return completeTake(request.take, prefix);
}

/** Archives the take or reports why it is not archived, resolving to the exit code. */
async function completeTake(take: TakeDisposition, prefix: string): Promise<number> {
  if (take.kind === 'notice') {
    await writeFully(process.stderr, `${prefix}: ${take.message}\n`);
    return 0;
  }

  const outcome = await archiveTake(take.plan);
  if (outcome.ok) {
    await writeFully(process.stderr, `${prefix}: archived take to ${outcome.takeDir}\n`);
    return 0;
  }

  const outputDir = path.join(take.plan.demoDir, 'output');
  await writeFully(process.stderr, `${prefix}: ${outcome.message}; the take remains in ${outputDir}\n`);
  return 1;
}

/** Performs a voice command, reporting its steps on stderr and its result on stdout, and resolves to the exit code. */
async function completeVoice(request: VoiceRequest): Promise<number> {
  const prefix = `thor-demo voice ${request.kind}`;
  const effects = {
    report: (line: string) => process.stderr.write(`${prefix}: ${line}\n`),
    run: runInvocation,
    show: (text: string) => process.stderr.write(text),
    totalMemoryBytes: os.totalmem(),
  };

  let outcome: VoiceCommandOutcome;
  if (request.kind === 'microphones') {
    outcome = await listMicrophones(request.home, effects);
  } else if (request.kind === 'record') {
    outcome = await performVoiceRecord(request, effects);
  } else {
    const setup = await performVoiceSetup(request, effects);
    if (setup.ok) effects.report('listen to the verification recording to judge the clone');
    outcome = setup.ok ? { ok: true, output: `${setup.verifyPath}\n` } : setup;
  }

  if (!outcome.ok) {
    await writeFully(process.stderr, `${prefix}: ${outcome.message}\n`);
    return 1;
  }
  await writeFully(process.stdout, outcome.output);
  return 0;
}

/** Returns the exit code of a process killed by `signal`: 128 plus the signal's number, or 1 when it has none. */
function getSignalExitCode(signal: NodeJS.Signals | null): number {
  const number = signal === null ? undefined : os.constants.signals[signal];
  return number === undefined ? 1 : 128 + number;
}

/** Keeps this process alive on an interrupt that also reaches aidemo. */
function ignoreInterrupt(): void {}

/** Runs aidemo with inherited stdio, forwarding termination to it, and resolves to its exit code. */
async function runLaunch({ args, bin, cwd, env }: Pick<Launch, 'args' | 'bin' | 'cwd' | 'env'>): Promise<number> {
  const child = spawn(process.execPath, [bin, ...args], { cwd, env, stdio: 'inherit' });

  // A terminal delivers SIGINT to the whole process group, aidemo included, so this process only outlives it. A
  // supervisor such as an MCP client signals this process alone, so SIGTERM and SIGHUP are passed on.
  function forwardSignal(signal: NodeJS.Signals): void {
    child.kill(signal);
  }
  process.on('SIGINT', ignoreInterrupt);
  process.on('SIGTERM', forwardSignal);
  process.on('SIGHUP', forwardSignal);

  try {
    return await new Promise<number>((resolve) => {
      child.on('error', (error) => {
        process.stderr.write(`thor-demo: cannot start aidemo: ${describeError(error)}\n`);
        resolve(1);
      });
      child.on('exit', (code, signal) => {
        resolve(code ?? getSignalExitCode(signal));
      });
    });
  } finally {
    process.off('SIGINT', ignoreInterrupt);
    process.off('SIGTERM', forwardSignal);
    process.off('SIGHUP', forwardSignal);
  }
}

/** Writes `text` to `stream` and resolves once the stream has flushed it. */
async function writeFully(stream: NodeJS.WriteStream, text: string): Promise<void> {
  if (text === '') return;

  await new Promise<void>((resolve) => {
    stream.write(text, () => {
      resolve();
    });
  });
}

// endregion | Helpers
