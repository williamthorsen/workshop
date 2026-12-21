import { readFileSync } from 'node:fs';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import type { PromptSource } from '../jobs/build-jobs.ts';
import type { Size } from '../jobs/parse-flag-values.ts';
import { DEFAULT_MODEL_ID } from '../models/models.ts';
import { parseSpec, type RenderSpec } from '../spec/parse-spec.ts';

/** What `generate` was invoked with, after parsing; an absent flag that takes several values is empty. */
export interface GenerateInvocation {
  readonly isDryRun: boolean;
  readonly isJson: boolean;
  readonly modelId: string | undefined;
  readonly outputDir: string | undefined;
  readonly references: readonly string[];
  readonly seeds: readonly number[];
  readonly size: Size | undefined;
  readonly spec: string | undefined;
  readonly styleNames: readonly string[];
  readonly subject: string | undefined;
}

/** What `generate` renders: the flags merged over the spec, if any, and the defaults. */
export interface GenerateOptions {
  readonly isDryRun: boolean;
  readonly isJson: boolean;
  readonly modelId: string;
  readonly outputDir: string | undefined;
  readonly references: readonly string[];
  readonly seeds: readonly number[];
  readonly size: Size | undefined;
  readonly source: PromptSource;
  /** The absolute path of the spec that the run read, or `null`. */
  readonly spec: string | null;
}

/** Merges the invocation over the spec that it names, if any, and the defaults, with the flag winning per field. */
export function resolveGenerateOptions(invocation: GenerateInvocation, runningVersion: string): GenerateOptions {
  const { isDryRun, isJson } = invocation;
  if (invocation.spec === undefined) {
    if (invocation.subject === undefined) {
      throw new UsageError('the subject is required; name what to render, or give --spec');
    }
    return {
      isDryRun,
      isJson,
      modelId: invocation.modelId ?? DEFAULT_MODEL_ID,
      outputDir: invocation.outputDir,
      references: invocation.references,
      seeds: invocation.seeds,
      size: invocation.size,
      source: { kind: 'subject', styleNames: invocation.styleNames, subject: invocation.subject },
      spec: null,
    };
  }

  const spec = readSpec(invocation.spec, runningVersion);
  return {
    isDryRun,
    isJson,
    modelId: invocation.modelId ?? spec.modelId ?? DEFAULT_MODEL_ID,
    outputDir: invocation.outputDir ?? spec.outputDir,
    references: overrideList(invocation.references, spec.references),
    seeds: overrideList(invocation.seeds, spec.seeds),
    size: invocation.size ?? spec.size,
    source: resolveSource(invocation, spec.source),
    spec: invocation.spec,
  };
}

// region | Helpers

/** Returns the spec's list, unless the flag that overrides it was given, whose values then replace it. */
function overrideList<T>(flagValues: readonly T[], specValues: readonly T[] | undefined): readonly T[] {
  return flagValues.length > 0 ? flagValues : (specValues ?? []);
}

/** The npm package whose pinned release `pnpm dlx` runs for a spec written for another version. */
const PACKAGE_NAME = '@williamthorsen/image-tools';

/** Reads and validates the spec at `specPath`, refusing one written for another image-tools release. */
function readSpec(specPath: string, runningVersion: string): RenderSpec {
  let text: string;
  try {
    text = readFileSync(specPath, 'utf8');
  } catch (error) {
    const reason =
      error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : 'unreadable';
    throw new UsageError(`--spec ${specPath}: cannot read the file (${reason})`);
  }
  const parsed = parseSpec(text, specPath);
  if (!parsed.ok)
    throw new UsageError(`the spec is invalid:\n${parsed.problems.map((problem) => `  ${problem}`).join('\n')}`);

  const { imageToolsVersion } = parsed.spec;
  if (imageToolsVersion !== runningVersion) {
    throw new UsageError(
      `${specPath} is written for image-tools ${imageToolsVersion}, not ${runningVersion}; run it with pnpm dlx ${PACKAGE_NAME}@${imageToolsVersion} generate --spec ${specPath}, or change its image_tools_version`,
    );
  }
  return parsed.spec;
}

/** Overrides a spec's prompt source with the subject operand and `--style`, which a literal prompt refuses. */
function resolveSource(invocation: GenerateInvocation, source: PromptSource): PromptSource {
  if (source.kind === 'prompt') {
    if (invocation.subject !== undefined || invocation.styleNames.length > 0) {
      throw new UsageError(
        'the spec gives a literal prompt, which takes neither a subject nor --style; remove them, or give the spec a subject and styles',
      );
    }
    return source;
  }
  return {
    kind: 'subject',
    styleNames: overrideList(invocation.styleNames, source.styleNames),
    subject: invocation.subject ?? source.subject,
  };
}

// endregion | Helpers
