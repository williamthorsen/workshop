import http from 'node:http';

import { GoogleOAuthError } from './GoogleOAuthError.ts';

/** What `listenForRedirect` needs: the `state` that the redirect must carry, and how long to wait for it. */
export interface ListenForRedirectOptions {
  readonly state: string;
  readonly timeoutMs: number;
}

/** A listener waiting for Google's redirect: the URI to register as `redirect_uri`, and the code that it receives. */
export interface RedirectListener {
  readonly redirectUri: string;
  /** Resolves to the authorization code, or rejects with `GoogleOAuthError` for a failed or missing redirect. */
  readonly result: Promise<string>;
}

/**
 * Listens on an ephemeral loopback port for the redirect that ends Google's consent. The first redirect to `/`
 * settles the result and closes the listener: its code, or a rejection for an `error` parameter, a missing code, or
 * a `state` other than the one given. The listener also closes when the timeout passes without a redirect.
 */
export async function listenForRedirect(options: ListenForRedirectOptions): Promise<RedirectListener> {
  const server = http.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('the loopback listener did not report a port');
  }
  const redirectUri = `http://127.0.0.1:${address.port}/`;

  const result = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      close();
      reject(new GoogleOAuthError(undefined, `No redirect arrived within ${describeTimeout(options.timeoutMs)}.`));
    }, options.timeoutMs);

    /** Stops waiting and closes the listener with its connections, so that the process can exit. */
    function close(): void {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
    }

    server.on('request', (request, response) => {
      const url = new URL(request.url ?? '/', redirectUri);
      // A browser also asks for `/favicon.ico`, which must not settle the result.
      if (url.pathname !== '/') {
        response.writeHead(404, { Connection: 'close' }).end();
        return;
      }
      const outcome = readRedirect(url, options.state);
      const page = outcome.kind === 'code' ? 'memex-ingest received the consent.' : outcome.error.message;
      response
        .writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', Connection: 'close' })
        .end(`${page} You can close this tab.\n`);
      close();
      if (outcome.kind === 'code') resolve(outcome.code);
      else reject(outcome.error);
    });
  });

  return { redirectUri, result };
}

// region | Helpers

/** Describes a timeout in whole minutes when it is one, and in seconds otherwise. */
function describeTimeout(timeoutMs: number): string {
  if (timeoutMs % 60_000 === 0) return `${timeoutMs / 60_000} minutes`;
  return `${timeoutMs / 1000} seconds`;
}

/** Reads the code of a redirect, or the error that it carries. */
function readRedirect(
  url: URL,
  state: string,
): { readonly kind: 'code'; readonly code: string } | { readonly kind: 'error'; readonly error: GoogleOAuthError } {
  const error = url.searchParams.get('error');
  if (error !== null) {
    return { kind: 'error', error: new GoogleOAuthError(error, `Google did not grant access: ${error}.`) };
  }
  if (url.searchParams.get('state') !== state) {
    const message = "The redirect's state does not match the request, so it was not answered.";
    return { kind: 'error', error: new GoogleOAuthError(undefined, message) };
  }
  const code = url.searchParams.get('code');
  if (code === null || code === '') {
    return { kind: 'error', error: new GoogleOAuthError(undefined, 'The redirect does not carry a code.') };
  }
  return { kind: 'code', code };
}

// endregion | Helpers
