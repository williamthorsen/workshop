import { pointCwdAt } from '@williamthorsen/toolbelt.testing';
import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { makeFixture } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it as baseIt } from 'vitest';

import { BOX_HEAVY_HORIZONTAL, NOTEBOOK } from '../../test-utils/glyphs.ts';
import { routeCli } from '../test-utils/routeCli.ts';

/** A kit whose single check passes. */
const PASSING_KIT = `export default { checklists: [{ name: 'main', checks: [{ name: 'ok', check: () => true }] }] };\n`;

/** A kit whose single error-severity check fails. */
const FAILING_KIT = `export default { checklists: [{ name: 'main', checks: [{ name: 'nope', check: () => false }] }] };\n`;

const it = baseIt.extend(
  'temp',
  { scope: 'file' },
  makeFixture(() =>
    createTempTree(
      { '.readyup/kits/failing.js': FAILING_KIT, '.readyup/kits/passing.js': PASSING_KIT },
      { prefix: 'readyup-partial-results-' },
    ),
  ),
);

describe('partial results when a kit fails after dispatch', () => {
  it.aroundAll(async (runSuite, { temp }) => {
    using _cwd = pointCwdAt(temp.dir, { chdir: true });

    await runSuite();
  });

  describe('JSON mode', () => {
    it('keeps results from the kits on either side of a failed kit', async () => {
      const { exitCode, stdout } = await routeCli(['passing', 'absent', 'failing', '--json']);

      expect(exitCode).toBe(2);
      expect(JSON.parse(stdout)).toMatchObject({
        kits: [
          { name: 'passing', passed: true, counts: { passed: 1, errors: 0 } },
          { name: 'absent', error: { code: 'kit-load', message: expect.any(String) } },
          { name: 'failing', passed: false, counts: { passed: 0, errors: 1 } },
        ],
      });
    });

    it('aggregates top-level counts over only the kits that ran', async () => {
      const { stdout } = await routeCli(['passing', 'absent', '--json']);

      expect(JSON.parse(stdout)).toMatchObject({
        counts: { passed: 1, errors: 0, warnings: 0, recommendations: 0, blocked: 0, optional: 0 },
      });
      expect(JSON.parse(stdout)).not.toHaveProperty('worstSeverity');
    });

    it('reports the run as failed when a kit never ran, even though what ran passed', async () => {
      const { stdout } = await routeCli(['passing', 'absent', '--json']);

      expect(JSON.parse(stdout)).toMatchObject({ passed: false });
    });

    it('emits a report rather than an envelope when the only kit fails', async () => {
      const { exitCode, stdout } = await routeCli(['run', 'absent', '--json']);

      expect(exitCode).toBe(2);
      expect(JSON.parse(stdout)).toMatchObject({
        kits: [{ name: 'absent', error: { code: 'kit-load', message: expect.any(String) } }],
      });
    });

    it('exits 2 rather than 1 when a kit fails alongside failing checks', async () => {
      const { exitCode } = await routeCli(['failing', 'absent', '--json']);

      expect(exitCode).toBe(2);
    });
  });

  describe('human mode', () => {
    it('reports the failure on stderr and continues to the next kit', async () => {
      const { exitCode, stderr, stdout } = await routeCli(['run', 'absent', 'passing']);

      expect(exitCode).toBe(2);
      expect(stderr).toContain('rdy: absent: ');
      expect(stdout).toContain('ok');
    });

    it('heads every requested kit on stdout, including one that never ran', async () => {
      const { stdout } = await routeCli(['passing', 'absent', '--style', 'rich']);

      expect(stdout).toContain(`${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} ${NOTEBOOK} passing`);
      expect(stdout).toContain(`${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} ${NOTEBOOK} absent`);
    });

    it('keeps the failure off stdout, where a failed check would appear', async () => {
      const { stdout } = await routeCli(['passing', 'absent']);

      expect(stdout).not.toContain('rdy: absent: ');
    });

    it('drops the kit label when a lone kit leaves nothing to disambiguate', async () => {
      const { stderr } = await routeCli(['absent']);

      expect(stderr).toMatch(/^rdy: /);
    });
  });
});
