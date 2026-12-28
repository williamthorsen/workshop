// Writes the core record types that `renderCoreRecordTypes` renders from the shipped schemas.
import { writeFileSync } from 'node:fs';
import path from 'node:path';

import { GENERATED_TYPES_PATH, renderCoreRecordTypes } from './renderCoreRecordTypes.ts';

const packageRoot = path.join(import.meta.dirname, '..');
writeFileSync(path.join(packageRoot, GENERATED_TYPES_PATH), await renderCoreRecordTypes());
