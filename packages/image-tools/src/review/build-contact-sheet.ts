import { LITERAL_PROMPT_LABEL } from '../jobs/build-jobs.ts';
import type { ReviewedImage, ReviewedRun } from '../record/parse-run-record.ts';

/**
 * Builds the HTML of a contact sheet of `record`'s images: one section per style, in the order in which the styles
 * first appear, each stating its prompt and showing its images in job order. An image for which `isPresent` returns
 * false is shown as a missing cell. The page links each image by its file name, so it belongs in the run directory.
 */
export function buildContactSheet(record: ReviewedRun, isPresent: (file: string) => boolean): string {
  const missingCount = record.images.filter((image) => !isPresent(image.file)).length;
  const title = record.subject ?? 'Literal prompt';
  const meta = [
    record.modelId,
    formatImageCount(record.images.length) + (missingCount > 0 ? `, ${missingCount} missing` : ''),
    formatCreatedAt(record.createdAt),
    `image-tools ${record.imageToolsVersion}`,
  ];
  const sections = groupByStyle(record.images).map((group, index) => formatSection(group, index, isPresent));

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · thor-image review</title>
<link rel="icon" href="${FAVICON}">
<style>${STYLES}</style>
</head>
<body>
<header>
<p class="product">thor-image</p>
<h1>${escapeHtml(title)}</h1>
<p class="meta">${meta.map((item) => escapeHtml(item)).join(' · ')}</p>
</header>
${record.failure === null ? '' : formatFailure(record.failure)}<main>
${sections.length === 0 ? '<p class="empty">The run rendered no images.</p>\n' : sections.join('')}</main>
</body>
</html>
`;
}

// region | Helpers

/** One style's images, in job order. */
interface StyleGroup {
  readonly images: readonly ReviewedImage[];
  readonly label: string;
}

/** A circle with an exclamation mark, drawn in the current text colour. */
const DANGER_ICON =
  '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 1a7 7 0 1 1 0 14A7 7 0 0 1 8 1Zm0 1.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11ZM7.25 4.5h1.5v4.5h-1.5V4.5Zm0 5.6h1.5v1.5h-1.5v-1.5Z"/></svg>';

/** A two-by-two grid of tiles in the accent colour, standing for a contact sheet. */
const FAVICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><g fill="#0b7a72"><rect x="1" y="1" width="6" height="6" rx="1"/><rect x="9" y="1" width="6" height="6" rx="1"/><rect x="1" y="9" width="6" height="6" rx="1"/><rect x="9" y="9" width="6" height="6" rx="1"/></g></svg>',
)}`;

/** The page's styles: neutral surfaces, muted state hues, and one accent for the product's name. */
const STYLES = `
:root {
  color-scheme: light dark;
  --bg: #f6f7f8;
  --surface: #ffffff;
  --border: #d0d5dc;
  --text: #1c2027;
  --text-secondary: #545d69;
  --accent: #0b7a72;
  --focus: #0b7a72;
  --warning-bg: #fdf6e3;
  --warning-border: #a86f12;
  --warning-text: #6e4706;
  --danger-bg: #fcefee;
  --danger-border: #b3312c;
  --danger-text: #8f1f1b;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #15171b;
    --surface: #1e2127;
    --border: #3a404a;
    --text: #e7e9ec;
    --text-secondary: #a7aeb8;
    --accent: #3cc9bb;
    --focus: #3cc9bb;
    --warning-bg: #2a2416;
    --warning-border: #c8952e;
    --warning-text: #f1c56e;
    --danger-bg: #2c1b1b;
    --danger-border: #d0605a;
    --danger-text: #f4aaa6;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 24px 32px 48px;
  background: var(--bg);
  color: var(--text);
  font: 15px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif;
}
header { margin-bottom: 24px; }
.product { margin: 0; color: var(--accent); font-weight: 700; font-size: 14px; }
h1 { margin: 4px 0; font-size: 26px; line-height: 1.25; }
.meta { margin: 0; color: var(--text-secondary); font-size: 14px; }
.alert {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin-bottom: 24px;
  padding: 12px 16px;
  border: 1px solid var(--danger-border);
  border-radius: 6px;
  background: var(--danger-bg);
  color: var(--danger-text);
}
.alert p { margin: 0; }
.alert .detail { font-size: 14px; overflow-wrap: anywhere; }
.alert svg { flex: none; margin-top: 3px; }
section { margin-top: 40px; }
section:first-child { margin-top: 0; }
h2 { margin: 0; font-size: 20px; line-height: 1.3; }
.prompt { margin: 4px 0 16px; max-width: 80ch; color: var(--text-secondary); font-size: 14px; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 16px; }
figure { margin: 0; }
figure a {
  display: block;
  border: 1px solid var(--border);
  border-radius: 6px;
  overflow: hidden;
  background: var(--surface);
  cursor: pointer;
}
figure a:hover { border-color: var(--accent); }
figure a:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
figure img { display: block; width: 100%; height: auto; }
figcaption { margin-top: 6px; color: var(--text-secondary); font-size: 13px; }
.missing-cell {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  aspect-ratio: 1 / 1;
  padding: 12px;
  border: 1px solid var(--warning-border);
  border-radius: 6px;
  background: var(--warning-bg);
  color: var(--warning-text);
  font-size: 14px;
  font-weight: 600;
}
.missing-cell svg { flex: none; margin-top: 2px; }
.empty { margin: 0; color: var(--text-secondary); }
@media (max-width: 480px) {
  body { padding: 16px 16px 32px; }
}
`;

/** A triangle with an exclamation mark, drawn in the current text colour. */
const WARNING_ICON =
  '<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path fill="currentColor" d="M8 1.5 15.2 14H.8L8 1.5Zm0 3.2L3.4 12.6h9.2L8 4.7Zm-.75 2.3h1.5v3h-1.5V7Zm0 3.8h1.5v1.4h-1.5v-1.4Z"/></svg>';

/** Escapes `text` for use in HTML text and in a double- or single-quoted attribute. */
function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** States an ISO 8601 time in UTC to the minute, or returns it unchanged when it does not parse. */
function formatCreatedAt(createdAt: string): string {
  const time = new Date(createdAt);
  if (Number.isNaN(time.getTime())) return createdAt;
  return `${time.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/** Formats the alert of a failed run, naming the job at which it stopped, with the record's message as detail. */
function formatFailure(failure: NonNullable<ReviewedRun['failure']>): string {
  const label = failure.style ?? LITERAL_PROMPT_LABEL;
  return `<div class="alert" role="alert">${DANGER_ICON}<div>
<p><strong>The run stopped at ${escapeHtml(label)}, seed ${failure.seed}.</strong></p>
<p class="detail">${escapeHtml(failure.message)}</p>
</div></div>
`;
}

/** Formats one image as a linked thumbnail, or as a missing cell when its file is absent. */
function formatFigure(image: ReviewedImage, label: string, isPresent: (file: string) => boolean): string {
  const caption = escapeHtml(`${label}, seed ${image.seed}`);
  if (!isPresent(image.file)) {
    return `<figure class="missing"><div class="missing-cell">${WARNING_ICON}<span>File missing</span></div><figcaption>${caption}</figcaption></figure>\n`;
  }
  const href = escapeHtml(encodeURIComponent(image.file));
  return `<figure><a href="${href}"><img src="${href}" alt="${caption}" loading="lazy"></a><figcaption>${caption}</figcaption></figure>\n`;
}

/** Counts images in words, such as `1 image` or `4 images`. */
function formatImageCount(count: number): string {
  return `${count} ${count === 1 ? 'image' : 'images'}`;
}

/** Formats one style's section: its heading, its prompt, and its images. */
function formatSection(group: StyleGroup, index: number, isPresent: (file: string) => boolean): string {
  const id = `style-${index}`;
  const prompt = group.images[0]?.prompt ?? '';
  return `<section aria-labelledby="${id}">
<h2 id="${id}">${escapeHtml(group.label)}</h2>
<p class="prompt">${escapeHtml(prompt)}</p>
<div class="grid">
${group.images.map((image) => formatFigure(image, group.label, isPresent)).join('')}</div>
</section>
`;
}

/** Groups images by style, in the order in which each style first appears, keeping job order within a style. */
function groupByStyle(images: readonly ReviewedImage[]): StyleGroup[] {
  const groups = new Map<string, ReviewedImage[]>();
  for (const image of images) {
    const label = image.style ?? LITERAL_PROMPT_LABEL;
    const group = groups.get(label);
    if (group === undefined) groups.set(label, [image]);
    else group.push(image);
  }
  return [...groups].map(([label, grouped]) => ({ images: grouped, label }));
}

// endregion | Helpers
