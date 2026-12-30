/** An OAuth client file that is not the JSON that Google Cloud console downloads for a desktop client. */
export class ClientFileError extends Error {
  override readonly name = 'ClientFileError';
}
