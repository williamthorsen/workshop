import { describe, expect, it } from 'vitest';

import { TRIAGE_QUESTION } from '../../triage/createDecisionTriage.ts';
import { createRunEffects } from '../test-utils/createRunEffects.ts';
import { runWithBuffers } from '../test-utils/runWithBuffers.ts';

describe('memex-ingest triage question', () => {
  it('prints the triage question as the yes-no question file that thor-decide calibrate reads', async () => {
    const result = await runWithBuffers(['triage', 'question'], createRunEffects('/nowhere'));

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toStrictEqual({ type: 'yes-no', instructions: TRIAGE_QUESTION });
  });
});
