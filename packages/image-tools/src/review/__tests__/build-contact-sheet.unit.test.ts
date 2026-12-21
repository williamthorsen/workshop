import { describe, expect, it } from 'vitest';

import { buildImageFixture, buildRecordFixture } from '../../test-utils/build-record-fixture.ts';
import { buildContactSheet } from '../build-contact-sheet.ts';

describe(buildContactSheet, () => {
  it('shows one section per style, in first-appearance order, with each image labelled by style and seed', () => {
    const html = buildContactSheet(buildRecordFixture(), isAlwaysPresent);

    expect(extractHeadings(html)).toStrictEqual(['oil', 'engraving']);
    expect(extractCaptions(html)).toStrictEqual([
      'oil, seed 1',
      'oil, seed 2',
      'engraving, seed 1',
      'engraving, seed 2',
    ]);
    expect(html).toContain('<a href="oil-1.png"><img src="oil-1.png" alt="oil, seed 1" loading="lazy"></a>');
  });

  it("states each style's prompt once, under its heading", () => {
    const html = buildContactSheet(buildRecordFixture(), isAlwaysPresent);

    expect(html.match(/<p class="prompt">a fox in the snow, oil<\/p>/g)).toHaveLength(1);
    expect(html).toMatch(/<h2 id="style-1">engraving<\/h2>\n<p class="prompt">a fox in the snow, engraving<\/p>/);
  });

  it('states the subject, the model, the count, the time in UTC, and the version in the header', () => {
    const html = buildContactSheet(buildRecordFixture(), isAlwaysPresent);

    expect(html).toContain('<h1>a fox in the snow</h1>');
    expect(html).toContain('<link rel="icon" href="data:image/svg+xml,');
    expect(html).toContain('<p class="meta">z-image-turbo · 4 images · 2026-11-24 12:34 UTC · image-tools 9.9.9</p>');
  });

  it('labels a literal-prompt run and its images "prompt"', () => {
    const record = buildRecordFixture({ images: [buildImageFixture(null, 7)], subject: null });

    const html = buildContactSheet(record, isAlwaysPresent);

    expect(html).toContain('<h1>Literal prompt</h1>');
    expect(extractHeadings(html)).toStrictEqual(['prompt']);
    expect(extractCaptions(html)).toStrictEqual(['prompt, seed 7']);
    expect(html).toContain('1 image ·');
  });

  it('shows a missing file as a labelled cell without a link, and counts it in the header', () => {
    const html = buildContactSheet(buildRecordFixture(), (file) => file !== 'oil-2.png');

    expect(html).toContain('<figure class="missing"><div class="missing-cell"><svg');
    expect(html).toMatch(/<span>File missing<\/span><\/div><figcaption>oil, seed 2<\/figcaption><\/figure>/);
    expect(html).not.toContain('href="oil-2.png"');
    expect(html).toContain('4 images, 1 missing');
  });

  it('states where a failed run stopped, with its message as detail', () => {
    const record = buildRecordFixture({
      failure: { message: 'Metal ran out of memory', seed: 2, style: 'engraving' },
      images: [buildImageFixture('oil', 1), buildImageFixture('oil', 2), buildImageFixture('engraving', 1)],
    });

    const html = buildContactSheet(record, isAlwaysPresent);

    expect(html).toContain('<p><strong>The run stopped at engraving, seed 2.</strong></p>');
    expect(html).toContain('<p class="detail">Metal ran out of memory</p>');
    expect(html).toContain('role="alert"');
  });

  it('names a failed literal prompt "prompt" and shows the empty state when no images were rendered', () => {
    const record = buildRecordFixture({ failure: { message: 'boom', seed: 1, style: null }, images: [] });

    const html = buildContactSheet(record, isAlwaysPresent);

    expect(html).toContain('The run stopped at prompt, seed 1.');
    expect(html).toContain('<p class="empty">The run rendered no images.</p>');
    expect(extractHeadings(html)).toStrictEqual([]);
  });

  it('escapes markup in the subject, the prompts, and the message, and encodes file names in links', () => {
    const record = buildRecordFixture({
      failure: { message: '<b>boom</b>', seed: 1, style: 'oil' },
      images: [{ ...buildImageFixture('oil', 1), file: 'a "b" & c.png', prompt: '<script>alert(1)</script>' }],
      subject: 'fish & <chips>',
    });

    const html = buildContactSheet(record, isAlwaysPresent);

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>boom</b>');
    expect(html).toContain('<h1>fish &amp; &lt;chips&gt;</h1>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('href="a%20%22b%22%20%26%20c.png"');
  });

  it('leaves a creation time that does not parse as written', () => {
    const html = buildContactSheet(buildRecordFixture({ createdAt: 'yesterday' }), isAlwaysPresent);

    expect(html).toContain('· yesterday ·');
  });
});

// region | Helpers

/** Returns the text of each image caption, in page order. */
function extractCaptions(html: string): string[] {
  return html
    .matchAll(/<figcaption>(.*?)<\/figcaption>/g)
    .map((match) => match[1] ?? '')
    .toArray();
}

/** Returns the text of each section heading, in page order. */
function extractHeadings(html: string): string[] {
  return html
    .matchAll(/<h2 id="style-\d+">(.*?)<\/h2>/g)
    .map((match) => match[1] ?? '')
    .toArray();
}

/** Reports every file as present. */
function isAlwaysPresent(): boolean {
  return true;
}

// endregion | Helpers
