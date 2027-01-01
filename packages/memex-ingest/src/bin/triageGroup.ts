import { createCli, type Group } from '@williamthorsen/toolbelt.cli/candidate';

import { TRIAGE_QUESTION } from '../triage/createDecisionTriage.ts';
import { EXIT_OK } from './exitCodes.ts';
import type { RunEffects } from './run.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

const TRIAGE_QUESTION_DESCRIPTION = `Print the yes-no question that the triage asks about each group, as the JSON question file that thor-decide
calibrate --question reads: {"type": "yes-no", "instructions": ...}. The question is fixed in code, so a threshold
calibrated with it holds until a release changes it. It does not read a store.`;

const TRIAGE_QUESTION_EPILOG = `Examples:
  memex-ingest triage question > question.json
  thor-decide calibrate --question question.json --examples examples.jsonl`;

/** The `triage` command group, which prints what calibrating the triage needs. */
export const triageGroup: Group<RunEffects> = defineGroup({
  summary: 'Print what calibrating the triage needs',
  commands: {
    question: defineCommand({
      summary: 'Print the triage question as the file that thor-decide calibrate reads',
      description: TRIAGE_QUESTION_DESCRIPTION,
      epilog: TRIAGE_QUESTION_EPILOG,
      run: ({ stdout }) => {
        stdout.write(`${JSON.stringify({ type: 'yes-no', instructions: TRIAGE_QUESTION }, null, 2)}\n`);
        return EXIT_OK;
      },
    }),
  },
});
