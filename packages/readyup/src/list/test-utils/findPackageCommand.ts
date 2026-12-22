import { BOX_HEAVY_HORIZONTAL } from '../../test-utils/glyphs.ts';

/**
 * Returns the line beneath a package's heading in a rendered listing, which is the line that contains its command.
 *
 * Reading that line positionally is the assertion: A command fused into the heading would still satisfy a
 * `toContain` over the whole output. The heading rule anchors the search, since an unconfigured package's
 * heading has a trailing detail and a kit line could otherwise contain the same text.
 */
export function findPackageCommand(output: string, label: string): string | undefined {
  const lines = output.split('\n');
  const headingIndex = lines.findIndex(
    (line) => line.startsWith(`${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} `) && line.includes(` ${label}`),
  );
  return headingIndex === -1 ? undefined : lines[headingIndex + 1];
}
