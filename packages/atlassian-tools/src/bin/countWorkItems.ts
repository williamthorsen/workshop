/**
 * Names a count of work items, in the singular for one.
 *
 * @internal
 */
export function countWorkItems(count: number): string {
  return count === 1 ? '1 work item' : `${count} work items`;
}
