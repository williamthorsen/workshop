import { createHash } from 'node:crypto';
import { chmodSync, writeFileSync } from 'node:fs';
import net from 'node:net';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';

import type { CatalogueEntry } from '../../catalogue/catalogue.ts';

/**
 * A scratch machine whose `PATH` holds a fake `uv`, which downloads placeholder files and serves a fake decision
 * model on the requested port, and a fake `footprint`, which reports the footprint that the test sets.
 */
export interface FakeMachine extends Disposable {
  /** The variables that route `uv` and `footprint` to the fakes and keep state and config in the tree. */
  readonly env: Record<string, string>;
  /** The catalogue entry whose helper digests match the placeholder files that the fake downloads. */
  readonly entry: CatalogueEntry;
  /** Sets the footprint, in bytes, that the fake `footprint` reports for every process. */
  readonly setFootprint: (bytes: number) => void;
  readonly tree: TempTree;
}

/** Creates a fake machine whose helper digests derive from `base`'s pins. */
export function createFakeMachine(base: CatalogueEntry): FakeMachine {
  const tree = createTempTree({
    'bin/uv': `#!${process.execPath}\n${FAKE_UV_SOURCE}`,
    'bin/footprint': `#!${process.execPath}\n${FAKE_FOOTPRINT_SOURCE}`,
    'footprint-bytes': String(100 * 2 ** 20),
  });
  chmodSync(tree.resolve('bin/uv'), 0o755);
  chmodSync(tree.resolve('bin/footprint'), 0o755);
  return {
    env: {
      FAKE_FOOTPRINT_FILE: tree.resolve('footprint-bytes'),
      FAKE_HF: tree.resolve('hf'),
      PATH: `${tree.resolve('bin')}:/usr/bin:/bin`,
      XDG_CONFIG_HOME: tree.resolve('config'),
      XDG_STATE_HOME: tree.resolve('state'),
    },
    entry: {
      ...base,
      helper: {
        ...base.helper,
        shim: { ...base.helper.shim, sha256: hashPlaceholder(base.helper.shim.path) },
        shimMlx: { ...base.helper.shimMlx, sha256: hashPlaceholder(base.helper.shimMlx.path) },
      },
    },
    setFootprint: (bytes) => writeFileSync(tree.resolve('footprint-bytes'), String(bytes)),
    tree,
    [Symbol.dispose]: () => {
      tree[Symbol.dispose]();
    },
  };
}

/** Resolves to a loopback port that was free a moment ago. */
export async function findFreePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The probe server has no port.');
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return address.port;
}

// region | Helpers

// The fake `footprint`: writes the JSON shape of `footprint --json` with the bytes in the control file.
const FAKE_FOOTPRINT_SOURCE = `
const fs = require('node:fs');
const args = process.argv.slice(2);
const pid = Number(args[args.indexOf('--pid') + 1]);
const bytes = Number(fs.readFileSync(process.env.FAKE_FOOTPRINT_FILE, 'utf8'));
fs.writeFileSync(args[args.indexOf('--json') + 1], JSON.stringify({ processes: [{ pid, footprint: 0, auxiliary: { phys_footprint: bytes } }] }));
`;

// The fake `uv`: for "hf download", writes placeholder files and prints the snapshot directory as JSON; otherwise
// serves a fake decision model on the port that the server command names, answering every yes-no question with 0.25.
const FAKE_UV_SOURCE = `
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const args = process.argv.slice(2);
if (args.includes('download')) {
  const at = args.indexOf('download');
  const revisionAt = args.indexOf('--revision');
  const dir = path.join(process.env.FAKE_HF, args[at + 1].replace('/', '--'), args[revisionAt + 1]);
  for (const file of args.slice(at + 2, revisionAt)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), 'placeholder ' + file);
  }
  fs.mkdirSync(dir, { recursive: true });
  console.log(JSON.stringify({ path: dir }));
} else {
  const port = Number(args[args.indexOf('--port') + 1]);
  http.createServer((request, response) => {
    let text = '';
    request.on('data', (chunk) => { text += chunk; });
    request.on('end', () => {
      response.setHeader('content-type', 'application/json');
      if (request.url === '/v1/version') return response.end(JSON.stringify({ model: 'fake' }));
      const body = JSON.parse(text);
      const answers = Object.fromEntries(Object.keys(body.questions).map((id) => [id, { type: 'noul', noul: 0.25 }]));
      response.end(JSON.stringify({ id: 'fake', answers }));
    });
  }).listen(port, '127.0.0.1');
  console.log('fake server on ' + port);
}
`;

/** Returns the SHA-256 digest of the placeholder that the fake writes for a helper file. */
function hashPlaceholder(file: string): string {
  return createHash('sha256').update(`placeholder ${file}`).digest('hex');
}

// endregion | Helpers
