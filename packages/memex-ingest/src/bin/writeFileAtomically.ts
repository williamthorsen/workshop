import fs from 'node:fs/promises';

/** Writes text to a file through a sibling temporary file that it renames over it, so a reader never sees half. */
export async function writeFileAtomically(file: string, text: string, pid: number): Promise<void> {
  const temporary = `${file}.${pid}.tmp`;
  await fs.writeFile(temporary, text, 'utf8');
  await fs.rename(temporary, file);
}
