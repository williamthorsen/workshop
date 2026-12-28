import { ulid } from 'ulid';

/** Mints a ULID, by default for the current time. */
export function mintId(at?: Date): string {
  return ulid(at?.getTime());
}
