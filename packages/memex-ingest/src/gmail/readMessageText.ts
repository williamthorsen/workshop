import EmailReplyParser from 'email-reply-parser';
import { convert, type HtmlToTextOptions } from 'html-to-text';
import PostalMime, { type Address } from 'postal-mime';

/** The sender and the text of a message, as an item records them. */
export interface MessageText {
  /** The `From` header as `Name <address>`, the address alone, or an empty string when the message lacks one. */
  readonly from: string;
  readonly text: string;
}

/**
 * Parses an RFC 822 message and returns its sender and its text: the plain text, or the HTML converted to text when
 * the message has no plain text, without quoted history or a signature, followed by a line that names the message's
 * attachments without their content. An inline part that the HTML references, such as a logo, is not an attachment.
 */
export async function readMessageText(raw: Uint8Array): Promise<MessageText> {
  const email = await PostalMime.parse(raw);
  const body = email.text ?? (email.html === undefined ? '' : convert(email.html, HTML_OPTIONS));
  const visible = new EmailReplyParser().parseReply(body).trim();
  const names = email.attachments
    .filter((attachment) => attachment.related !== true)
    .map((attachment) => attachment.filename ?? attachment.mimeType);
  const attachments = names.length === 0 ? '' : `Attachments: ${names.join(', ')}`;
  return { from: formatAddress(email.from), text: [visible, attachments].filter(Boolean).join('\n\n') };
}

// region | Helpers

const HTML_OPTIONS: HtmlToTextOptions = { wordwrap: false, selectors: [{ selector: 'img', format: 'skip' }] };

/** Formats a sender as `Name <address>`, or the address alone when it has no name. */
function formatAddress(address: Address | undefined): string {
  if (address?.address === undefined) return '';
  return address.name === '' ? address.address : `${address.name} <${address.address}>`;
}

// endregion | Helpers
