export type BitrateOption = 128 | 192 | 256 | 320;
export type SampleRateOption = 44100 | 48000;
export type ConcurrencyOption = 1 | 2 | 3;
export type WorkspaceView = 'converter' | 'queue' | 'history';
export type SourceType = 'youtube' | 'upload' | 'encoder-preview';

export type QueueStatus =
  | 'waiting'
  | 'queued'
  | 'fetching'
  | 'encoding'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface InspectedVideo {
  videoId: string;
  canonicalUrl: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  durationSeconds: number;
}

export interface QueueItem {
  localId: string;
  serverJobId?: string;
  historyDocId?: string;
  sourceType: SourceType;
  videoId: string;
  sourceUrl: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  bitrate: BitrateOption;
  sampleRate: SampleRateOption;
  normalize: boolean;
  status: QueueStatus;
  stage: string;
  progress: number;
  durationSeconds: number;
  fileSizeBytes: number;
  downloadFilename?: string;
  downloadUrl?: string | null;
  previewUrl?: string | null;
  error?: string | null;
  errorCode?: string | null;
  file?: File;
  createdAt: number;
  updatedAt: number;
}

export interface UserPreferences {
  defaultBitrate: BitrateOption;
  defaultSampleRate: SampleRateOption;
  normalizeAudio: boolean;
  maxConcurrency: ConcurrencyOption;
}

export interface ConversionHistoryItem {
  id: string;
  userId: string;
  videoId: string;
  sourceUrl: string;
  sourceType: SourceType;
  title: string;
  author: string;
  thumbnailUrl: string;
  bitrate: BitrateOption;
  sampleRate: SampleRateOption;
  normalize: boolean;
  durationSeconds: number;
  fileSizeBytes: number;
  downloadCount: number;
  status: 'completed' | 'archived';
  createdAtMs: number;
  updatedAtMs: number;
  // Ephemeral session download URL if still cached in current session
  sessionDownloadUrl?: string | null;
}

export interface ToastMessage {
  id: string;
  tone: 'info' | 'success' | 'error';
  text: string;
}
