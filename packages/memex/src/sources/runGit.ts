import { execFile } from 'node:child_process';

const MAX_OUTPUT_BYTES = 256 * 1024 * 1024;

/** Runs git in the given directory and returns its standard output, or throws with the reason that git gave. */
export async function runGit(cwd: string, args: readonly string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    void execFile('git', args, { cwd, encoding: 'buffer', maxBuffer: MAX_OUTPUT_BYTES }, (error, stdout, stderr) => {
      if (error === null) {
        resolve(stdout);
        return;
      }
      const reason = stderr.toString('utf8').trim().split('\n', 1)[0] || error.message;
      reject(new Error(`git ${args[0] ?? ''} failed in ${cwd}: ${reason}`, { cause: error }));
    });
  });
}

/** Splits the NUL-separated output of a git listing into paths. */
export function splitNulSeparated(output: Buffer): string[] {
  return output
    .toString('utf8')
    .split('\0')
    .filter((entry) => entry !== '');
}
