/** Counts images in words: `1 image`, `2 images`. */
export function formatImageCount(count: number): string {
  return `${count} ${count === 1 ? 'image' : 'images'}`;
}
