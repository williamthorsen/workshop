export { type IngestConfig, IngestConfigError, readIngestConfig } from './config/readIngestConfig.ts';
export { createFeedSources } from './feed/createFeedSources.ts';
export { FeedError } from './feed/parseFeed.ts';
export { type GmailFetch } from './gmail/createGmailClient.ts';
export { createGmailSource, type GmailSourceOptions } from './gmail/createGmailSource.ts';
export { GmailApiError, type GmailEndpoint } from './gmail/GmailApiError.ts';
export { type LockHolder, StateLockHeldError } from './lock/acquireStateLock.ts';
export type {
  Action,
  Group,
  IngestState,
  Item,
  Judge,
  Source,
  SourceRead,
  SourceState,
  Watermark,
  WatermarkItem,
} from './model/types.ts';
export {
  type IngestEffects,
  type IngestReport,
  runIngest,
  type RunIngestOptions,
  type SourceReport,
} from './run/runIngest.ts';
export { IngestStateError, readIngestState } from './state/readIngestState.ts';
