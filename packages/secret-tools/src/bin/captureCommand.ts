import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { type CaptureResult, captureSecret } from '../capture/captureSecret.ts';
import { SECRET_FLAGS, SERVICE_OPERAND } from './buildQuery.ts';
import { openSecretWriter } from './openSecretWriter.ts';
import { METADATA_FLAGS } from './parseMetadataFlags.ts';
import { renderCaptureFailure, renderCaptureJson, renderCaptureSuccess } from './renderCaptureResult.ts';
import { EXIT_BACKEND, EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME, reportFailures } from './reportFailures.ts';
import type { RunEffects } from './run.ts';
import { withholdValue } from './withholdValue.ts';

const { defineCommand } = createCli<RunEffects>();

/** How long to wait for the value after the click when `--timeout` is omitted. */
const DEFAULT_TIMEOUT_SECONDS = 10;

/** The `capture` command, which stores a token that an issuer's page creates and shows once. */
export const captureCommand: Command<RunEffects> = defineCommand({
  summary: 'Store a token that a page in a browser creates',
  description: `Click the element that creates a token in a page that is already open in a browser, read the token from the
page, store it, and reload the page. The token travels from the page to the store inside this process, so it never
reaches a terminal, a log, or an argument vector; the output names it only by a fingerprint.`,
  epilog: `Use it for an issuer, such as Atlassian or GitHub, that creates a token only in its web UI and shows the value
once. The browser runs with remote debugging, such as a \`thor-chrome\` profile, whose endpoint \`thor-chrome status
<profile> --json\` reports. An agent may bring the issuer's form to its last step and name the two elements; it does
not read the page from the click until \`capture\` reports that it reloaded the page.

Before it clicks, \`capture\` validates its options and asks the store whether the secret exists, so that a store that
cannot be reached refuses the command while no token exists yet. That check does not prove that the store will
accept this value: A 1Password service account without write access, or a value too long for the keychain, fails
only at the write. The page is reloaded only after the store succeeds, so a token that could not be stored stays on
screen, to copy by hand.

--page selects the page whose URL starts with the prefix; without it, the browser must have exactly one page.
--click-selector must match exactly one element. --value-selector names the element that shows the token once it
exists: Its value is read when it has one, such as an input's, and its text otherwise. Before the click, it must not
match any element that shows text, or the new token could not be told apart from that text. --timeout is how long to wait
for the value after the click. --expires, --issuer, --renewal-url, and --scope record metadata as \`set\` does and
require the 1password backend.

--label records the label under which the new token was created, which the agent typed into the issuer's form, as the
item's \`token label\`. When the item already records a label, that label is the old token's: \`capture\` adds it to
the item's \`pending revocation\`, for \`${PROGRAM_NAME} revoke\` to revoke in the browser, and refuses a --label equal to
it before the click. --label requires the 1password backend and refuses a label that contains a comma.

--json prints the secret, whether the click was made, whether the value was stored, whether the page was left, the
fingerprint, and the failed step with its reason.

Exit codes:
  0  The token was stored and the page reloaded
  1  The element to click was not found, the value selector already matched text before the click, the value did
     not appear after the click, or the value was stored and the page could not be reloaded
  2  Usage or validation error, including a browser that has no page, or several, that --page selects, and a
     --label that the item already records
  3  The store or the browser could not be reached before the click, or the store failed after it`,
  examples: [
    {
      command:
        '{invocation} atlassian-api-token --account me@example.com --endpoint http://127.0.0.1:19400 \\\n' +
        '  --page https://id.atlassian.com/ --click-selector \'[data-testid="submitLabel"]\' \\\n' +
        '  --value-selector \'[data-testid="apiTokenField"]\' --expires 2027-01-15 --issuer Atlassian \\\n' +
        "  --label 'atlassian-api-token 2026-12-24'",
      description: "Store the token that Atlassian's API-token dialog creates",
    },
  ],
  flags: {
    ...SECRET_FLAGS,
    ...METADATA_FLAGS,
    clickSelector: {
      type: 'string',
      description: 'CSS selector of the element whose click creates the token (required)',
      valueHint: 'selector',
    },
    endpoint: {
      type: 'string',
      description: "Browser's DevTools HTTP endpoint (required)",
      valueHint: 'url',
    },
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    label: {
      type: 'string',
      description: 'Record the label under which the issuer created the token (1password backend only)',
      valueHint: 'label',
    },
    page: {
      type: 'string',
      description: 'Act on the page whose URL starts with this prefix (default: the only page)',
      valueHint: 'url-prefix',
    },
    timeout: {
      type: 'string',
      description: `Seconds to wait for the value after the click (default: ${DEFAULT_TIMEOUT_SECONDS})`,
      valueHint: 'seconds',
    },
    valueSelector: {
      type: 'string',
      description: 'CSS selector of the element that shows the token after the click (required)',
      valueHint: 'selector',
    },
  },
  operands: [SERVICE_OPERAND],
  run: async ({ context, flags, operands, stderr, stdout }) => {
    const clickSelector = requireOption('--click-selector', flags.clickSelector);
    const valueSelector = requireOption('--value-selector', flags.valueSelector);
    const endpoint = parseEndpoint(requireOption('--endpoint', flags.endpoint));
    const timeoutMilliseconds = parseTimeout(flags.timeout) * 1000;

    return reportFailures(stderr, async () => {
      const writer = openSecretWriter(operands.service, flags, context);
      const urlPrefix = flags.page;
      const result = await captureSecret({
        clickSelector,
        openPage: () => context.openDevToolsPage(urlPrefix === undefined ? { endpoint } : { endpoint, urlPrefix }),
        store: writer,
        timeoutMilliseconds,
        valueSelector,
      });
      if (result.failure?.kind === 'ambiguous-page' || result.failure?.kind === 'no-page') {
        throw new UsageError(`${result.failure.reason} Name the page with --page <url-prefix>.`);
      }
      const { value } = result;
      const report = { result, secret: writer.secret };
      if (flags.json) {
        stdout.write(withholdValue(renderCaptureJson(report), value));
      } else if (result.failure === undefined) {
        stdout.write(`${PROGRAM_NAME} capture: ${renderCaptureSuccess(report)}`);
      }
      if (result.failure !== undefined) {
        stderr.write(withholdValue(`${PROGRAM_NAME} capture: ${renderCaptureFailure(report)}\n`, value));
      }

      return selectExitCode(result);
    });
  },
});

// region | Helpers

/** Returns the endpoint when it is an absolute `http` or `https` URL. */
function parseEndpoint(value: string): string {
  const protocol = URL.canParse(value) ? new URL(value).protocol : undefined;
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new UsageError(
      `--endpoint accepts the browser's DevTools URL, such as http://127.0.0.1:9222, not "${value}".`,
    );
  }

  return value;
}

/** Returns the seconds that `--timeout` names, which must be a positive number. */
function parseTimeout(value: string | undefined): number {
  if (value === undefined) return DEFAULT_TIMEOUT_SECONDS;

  const seconds = Number(value);
  if (value.trim() === '' || !Number.isFinite(seconds) || seconds <= 0) {
    throw new UsageError(`--timeout accepts a positive number of seconds, such as 10, not "${value}".`);
  }

  return seconds;
}

/** Returns the value of a required option, refusing an absent or empty one. */
function requireOption(option: string, value: string | undefined): string {
  if (value === undefined || value.trim() === '') throw new UsageError(`${option} is required.`);

  return value;
}

/** Chooses the exit code that the capture's outcome calls for. */
function selectExitCode({ clicked, failure }: CaptureResult): number {
  if (failure === undefined) return EXIT_OK;

  switch (failure.step) {
    case 'open-page':
    case 'probe':
    case 'store':
      return EXIT_BACKEND;
    case 'find-click':
      return clicked || failure.kind === undefined ? EXIT_NO_RESULT : EXIT_BACKEND;
    case 'leave':
    case 'wait-value':
      return EXIT_NO_RESULT;
  }
}

// endregion | Helpers
