// Writes the modules that `renderCoreSchemas` and `renderCoreRecordTypes` render from the shipped schemas.
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { GENERATED_TYPES_PATH, renderCoreRecordTypes } from './renderCoreRecordTypes.ts';
import { GENERATED_SCHEMAS_PATH, renderCoreSchemas } from './renderCoreSchemas.ts';

const packageRoot = path.join(import.meta.dirname, '..');
writeFileSync(path.join(packageRoot, GENERATED_SCHEMAS_PATH), await renderCoreSchemas());
writeFileSync(path.join(packageRoot, GENERATED_TYPES_PATH), await renderCoreRecordTypes());
