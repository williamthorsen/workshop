import fs from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';

/**
 * Creates a store of pending keys in `dir`: one file per profile and user, readable only by the owner, that holds a
 * new key until every step that needs its secret has run.
 */
export function createPendingKeyStore(dir: string): PendingKeyStore {
  function resolvePath(profile: string, user: string): string {
    return path.join(dir, `${toFileSafe(profile)}--${toFileSafe(user)}.json`);
  }

  return {
    delete(profile, user) {
      try {
        fs.rmSync(resolvePath(profile, user), { force: true });
        return { kind: 'ok' };
      } catch (error) {
        return { kind: 'failed', detail: describeError(error) };
      }
    },

    read(profile, user) {
      const filePath = resolvePath(profile, user);
      let text: string;
      try {
        text = fs.readFileSync(filePath, 'utf8');
      } catch (error) {
        if (isMissingFileError(error)) return { kind: 'absent' };
        return { kind: 'failed', detail: describeError(error) };
      }

      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        return { kind: 'failed', detail: `${filePath} is not valid JSON` };
      }
      return isPendingKey(data)
        ? { kind: 'found', pending: { ...data, scope: data.scope } }
        : { kind: 'failed', detail: `${filePath} does not hold a pending key` };
    },

    resolvePath,

    write(profile, user, pending) {
      try {
        fs.mkdirSync(dir, { mode: 0o700, recursive: true });
        const filePath = resolvePath(profile, user);
        fs.writeFileSync(filePath, `${JSON.stringify(pending, undefined, 2)}\n`, { mode: 0o600 });
        // Narrow the mode of a file that an earlier run created more widely, which `writeFileSync` leaves alone.
        fs.chmodSync(filePath, 0o600);
        return { kind: 'ok' };
      } catch (error) {
        return { kind: 'failed', detail: describeError(error) };
      }
    },
  };
}

/** Returns the directory of pending keys: under `XDG_STATE_HOME`, or under `~/.local/state` when it is unset. */
export function resolvePendingKeyDir(env: NodeJS.ProcessEnv, homeDir: string): string {
  const stateHome = env['XDG_STATE_HOME'];
  const base = stateHome === undefined || stateHome === '' ? path.join(homeDir, '.local', 'state') : stateHome;

  return path.join(base, 'thor-aws', 'pending-keys');
}

/** A key whose secret has not reached every place that needs it, and the settings of the run that created it. */
export interface PendingKey {
  readonly accessKeyId: string;
  readonly from: string;
  readonly identity: string;
  readonly project: string;
  readonly region: string;
  readonly scope: string | undefined;
  readonly secretAccessKey: string;
}

/** Reads, writes, and deletes pending keys. Every method reports a failure as an outcome: Nothing throws. */
export interface PendingKeyStore {
  readonly delete: (profile: string, user: string) => PendingKeyOutcome;
  readonly read: (
    profile: string,
    user: string,
  ) => { kind: 'absent' } | { kind: 'failed'; detail: string } | { kind: 'found'; pending: PendingKey };
  readonly resolvePath: (profile: string, user: string) => string;
  readonly write: (profile: string, user: string, pending: PendingKey) => PendingKeyOutcome;
}

/** The outcome of a write or a deletion. */
export type PendingKeyOutcome = { kind: 'failed'; detail: string } | { kind: 'ok' };

// region | Helpers

/** Reports whether a thrown value reports a file that does not exist. */
function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** Reports whether a parsed value is a pending key. `scope` is absent from the JSON when the run did not set it. */
function isPendingKey(value: unknown): value is PendingKey {
  if (!isRecord(value)) return false;

  const required = ['accessKeyId', 'from', 'identity', 'project', 'region', 'secretAccessKey'];
  return (
    required.every((key) => typeof value[key] === 'string') &&
    (value['scope'] === undefined || typeof value['scope'] === 'string')
  );
}

/** Replaces each character that a file name should not contain with `_`. */
function toFileSafe(value: string): string {
  return value.replaceAll(/[^\w@.+=,-]/g, '_');
}

// endregion | Helpers
