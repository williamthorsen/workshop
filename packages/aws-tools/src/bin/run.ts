import { createCli, runCli, UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { applyProvisionSender } from './applyProvisionSender.ts';
import { planProvisionSender, type ProvisionSenderEffects } from './provisionSender.ts';
import {
  renderDryRun,
  type RenderedOutput,
  renderOutcome,
  renderRefusal,
  renderStep,
} from './renderProvisionSender.ts';
import type { ProvisionSenderFlags } from './validateProvisionOptions.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

const PROVISION_SENDER_DESCRIPTION = `Provision the IAM user that sends mail through Amazon SES for one Vercel
project, then name the thor-secret issue command that issues the user's first access key.

In order, it creates the user when it is missing, tagged vercel-project=<project>; tags an existing user that has
no tag; and puts the inline policy ses-send-<local part>, which allows ses:SendEmail on the identity only from the
From address, when it is missing or differs. A user that is already provisioned is left as it is. It refuses a
user whose tag names another project.

It does not read, create, or delete an access key. The command that it names creates the key in a 1Password item
whose settings are the profile, the user, the region, the From address, and the identity when --identity is given;
thor-secret rotate and revoke replace the key later. Requires aws (v2) on PATH, logged in.`;

const PROVISION_SENDER = defineCommand({
  summary: "Provision the IAM user that sends an app's mail through SES",
  description: PROVISION_SENDER_DESCRIPTION,
  examples: [
    {
      command:
        '{invocation} --profile admin --user app-ses-sign-in --from sign-in@example.com --region ca-central-1 ' +
        '--project app --dry-run',
      description: 'Show what provisioning would do',
    },
    {
      command:
        '{invocation} --profile admin --user app-ses-sign-in --from sign-in@example.com --region ca-central-1 ' +
        '--project app',
      description: 'Provision the user and its policy',
    },
  ],
  flags: {
    dryRun: { type: 'boolean', description: 'Read every state and print the steps, but change nothing', short: 'n' },
    from: { type: 'string', description: 'The only From address that the key may send from', valueHint: 'address' },
    identity: {
      type: 'string',
      description: "The SES identity to send through (default: the From address's domain)",
      valueHint: 'domain',
    },
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    profile: { type: 'string', description: 'The AWS CLI profile that manages IAM', valueHint: 'name' },
    project: { type: 'string', description: 'The Vercel project that the user serves', valueHint: 'name' },
    region: { type: 'string', description: 'The region of the SES identity', valueHint: 'region' },
    user: { type: 'string', description: 'The IAM user that sends for the project', valueHint: 'name' },
  },
  run: ({ context, flags, stderr, stdout }) => executeProvisionSender(flags, context, { stderr, stdout }),
});

const SES = defineGroup({
  summary: 'Run Amazon SES chores',
  commands: { 'provision-sender': PROVISION_SENDER },
});

const ROOT = defineGroup({
  summary: 'Run AWS chores.',
  epilog: `Exit codes:
  0    The command succeeded, or help or version was printed
  1    A step failed or a check refused the run
  2    Usage or validation error
  127  aws is not on PATH`,
  commands: { ses: SES },
});

/**
 * Runs the `thor-aws` command line, writing to the given writers and resolving to the exit code rather than
 * exiting, so that the whole surface is exercisable without a process. An empty argv prints the help.
 */
export async function run(args: readonly string[], effects: RunEffects, streams: RunStreams): Promise<number> {
  return runCli(args.length === 0 ? ['--help'] : args, ROOT, {
    name: 'thor-aws',
    context: effects,
    version: () => resolveVersion(effects),
    stdout: streams.stdout,
    stderr: streams.stderr,
  });
}

/** The effects deferred to the entry point, which keeps the runner free of I/O. */
export interface RunEffects extends ProvisionSenderEffects {
  readonly resolveVersion: () => string;
}

/** The writers that receive the command's output. */
export interface RunStreams {
  readonly stderr: Writer;
  readonly stdout: Writer;
}

// region | Helpers

/** Checks a run and runs it, writing each step's line as it completes; a dry run stops after the check. */
function executeProvisionSender(
  flags: ProvisionSenderFlags & { readonly dryRun: boolean; readonly json: boolean },
  effects: RunEffects,
  streams: RunStreams,
): number {
  const plan = planProvisionSender(flags, effects);
  if (plan.kind === 'refused') return writeOutput(renderRefusal(plan), streams);
  if (flags.dryRun) return writeOutput(renderDryRun(plan, flags.json), streams);

  const outcome = applyProvisionSender(plan, (step) => streams.stderr.write(renderStep(step)));
  return writeOutput(renderOutcome(outcome, flags.json), streams);
}

/** Resolves the installed version, reporting a failure as a usage error, which exits 2. */
function resolveVersion(effects: RunEffects): string {
  try {
    return effects.resolveVersion();
  } catch (error) {
    throw new UsageError(describeError(error), { cause: error });
  }
}

/** Writes a rendered output to its streams and returns its exit code. */
function writeOutput(output: RenderedOutput, streams: RunStreams): number {
  if (output.stderr !== '') streams.stderr.write(output.stderr);
  if (output.stdout !== '') streams.stdout.write(output.stdout);
  return output.exitCode;
}

// endregion | Helpers
