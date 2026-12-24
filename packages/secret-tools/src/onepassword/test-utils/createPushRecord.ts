import { fingerprintValue, formatPushRecord } from '../secretConsumers.ts';

/** Builds the record of a push of `value`, which makes a consumer current while its field holds that value. */
export function createPushRecord(value: string, at: Date = new Date('2026-12-01T00:00:00Z')): string {
  return formatPushRecord({ at, fingerprint: fingerprintValue(value) });
}
