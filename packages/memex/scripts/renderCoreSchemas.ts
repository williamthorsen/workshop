import path from 'node:path';

import { findPackageRoot } from '@williamthorsen/toolbelt.packaging';
import { format, resolveConfig } from 'prettier';

import { readSchemaFiles } from './readSchemaFiles.ts';

/** The path, relative to the package root, of the module that this renderer produces. */
export const GENERATED_SCHEMAS_PATH = 'src/generated/core-schemas.ts';

const HEADER = `// Generated from schemas/v1 by \`pnpm run generate:types\`. Do not edit; edit the schemas and regenerate.
`;

/**
 * Renders a module that exports the shipped schemas as object literals, keyed by name, so that a bundler inlines them,
 * formatted as the repository's Prettier config formats the committed file.
 */
export async function renderCoreSchemas(): Promise<string> {
  const schemas = Object.fromEntries(readSchemaFiles());
  const source = `${HEADER}\n/** The shipped version-1 schemas, keyed by name. */\nexport const CORE_SCHEMAS = ${JSON.stringify(schemas)};\n`;
  const filePath = path.join(findPackageRoot(import.meta.url), GENERATED_SCHEMAS_PATH);
  const options = await resolveConfig(filePath, { editorconfig: true });
  return format(source, { ...options, filepath: filePath });
}
