import { describe, expect, it } from 'vitest';

import { readMessageText } from '../readMessageText.ts';

describe(readMessageText, () => {
  it('returns the reply without the quoted history or the signature, and the sender with its name', async () => {
    const raw = buildMessage({
      from: 'Ann Lee <ann@example.com>',
      body: [
        'Thursday works for me.',
        '',
        '-- ',
        'Ann Lee',
        'Example Ltd',
        '',
        'On Tue, 1 Dec 2026 at 09:00, Bo <bo@example.com> wrote:',
        '> Can we meet on Thursday?',
        '> Bo',
      ].join('\r\n'),
    });

    await expect(readMessageText(raw)).resolves.toStrictEqual({
      from: 'Ann Lee <ann@example.com>',
      text: 'Thursday works for me.',
    });
  });

  it('converts a message that has only HTML to text, without images', async () => {
    const raw = buildMessage({
      contentType: 'text/html; charset=utf-8',
      body: '<p>Your order <b>#42</b> has shipped.</p><img src="https://example.com/pixel.gif" alt="pixel">',
    });

    expect((await readMessageText(raw)).text).toBe('Your order #42 has shipped.');
  });

  it('decodes a body in a charset other than UTF-8', async () => {
    const raw = buildMessage({
      contentType: 'text/plain; charset=iso-8859-1',
      headers: ['Content-Transfer-Encoding: quoted-printable'],
      body: 'Caf=E9 at noon.',
    });

    expect((await readMessageText(raw)).text).toBe('Café at noon.');
  });

  it('names the attachments after the text, without their content', async () => {
    const raw = buildMultipart([
      ['text/plain; charset=utf-8', 'The invoice is attached.', ''],
      ['application/pdf; name="invoice.pdf"', 'SECRET-PDF-BYTES', 'attachment; filename="invoice.pdf"'],
      ['image/png', 'SECRET-PNG-BYTES', 'attachment'],
    ]);

    const { text } = await readMessageText(raw);

    expect(text).toBe('The invoice is attached.\n\nAttachments: invoice.pdf, image/png');
    expect(text).not.toContain('SECRET');
  });

  it('does not name an inline image that the HTML references as an attachment', async () => {
    const related = [
      '--r1',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>See the report.</p><img src="cid:logo">',
      '--r1',
      'Content-Type: image/png; name="image001.png"',
      'Content-ID: <logo>',
      'Content-Disposition: inline; filename="image001.png"',
      '',
      'PNG',
      '--r1--',
    ].join('\r\n');
    const raw = buildMultipart([
      ['multipart/related; boundary="r1"', related, ''],
      ['application/pdf', 'PDF', 'attachment; filename="report.pdf"'],
    ]);

    await expect(readMessageText(raw)).resolves.toMatchObject({ text: 'See the report.\n\nAttachments: report.pdf' });
  });

  it('returns only the attachment line for a message without text, and an address alone as the sender', async () => {
    const raw = buildMultipart([['application/pdf', 'BYTES', 'attachment; filename="scan.pdf"']], 'scan@example.com');

    await expect(readMessageText(raw)).resolves.toStrictEqual({
      from: 'scan@example.com',
      text: 'Attachments: scan.pdf',
    });
  });
});

// region | Helpers

/** Encodes a single-part message with the given sender, content type, extra headers, and body. */
function buildMessage({
  from = 'bo@example.com',
  contentType = 'text/plain; charset=utf-8',
  headers = [],
  body,
}: {
  from?: string;
  contentType?: string;
  headers?: string[];
  body: string;
}): Uint8Array {
  const lines = [`From: ${from}`, 'Subject: Test', 'MIME-Version: 1.0', `Content-Type: ${contentType}`, ...headers];
  return Buffer.from([...lines, '', body].join('\r\n'), 'utf8');
}

/** Encodes a multipart/mixed message whose parts are given as content type, body, and content disposition. */
function buildMultipart(parts: [string, string, string][], from = 'bo@example.com'): Uint8Array {
  const sections = parts.map(([type, body, disposition]) =>
    [`Content-Type: ${type}`, ...(disposition === '' ? [] : [`Content-Disposition: ${disposition}`]), '', body].join(
      '\r\n',
    ),
  );
  const body = sections.map((section) => `--b1\r\n${section}`).join('\r\n');
  return buildMessage({ from, contentType: 'multipart/mixed; boundary="b1"', body: `${body}\r\n--b1--` });
}

// endregion | Helpers
