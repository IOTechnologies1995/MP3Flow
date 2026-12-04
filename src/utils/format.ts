import type { BitrateOption } from '../types';

const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export function extractVideoIdClient(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return null;
  if (VIDEO_ID_REGEX.test(trimmed)) return trimmed;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) return null;

  let candidate: string | null = null;
  if (host === 'youtu.be') {
    candidate = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (parsed.pathname === '/watch') {
    candidate = parsed.searchParams.get('v');
  } else if (
    parsed.pathname.startsWith('/shorts/') ||
    parsed.pathname.startsWith('/embed/') ||
    parsed.pathname.startsWith('/live/')
  ) {
    candidate = parsed.pathname.split('/').filter(Boolean)[1] ?? null;
  }

  return candidate && VIDEO_ID_REGEX.test(candidate) ? candidate : null;
}

export function parseBatchYouTubeUrls(rawText: string): {
  valid: { videoId: string; url: string }[];
  invalidCount: number;
} {
  const lines = rawText
    .split(/[\n,]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const valid: { videoId: string; url: string }[] = [];
  let invalidCount = 0;

  for (const line of lines) {
    const id = extractVideoIdClient(line);
    if (!id) {
      invalidCount += 1;
      continue;
    }
    if (!seen.has(id)) {
      seen.add(id);
      valid.push({
        videoId: id,
        url: `https://www.youtube.com/watch?v=${id}`,
      });
    }
  }

  return { valid, invalidCount };
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const total = Math.round(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function estimateMp3Bytes(durationSeconds: number, bitrate: BitrateOption): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) return 0;
  return Math.round((durationSeconds * bitrate * 1000) / 8);
}

export function formatRelativeDate(timestampMs: number): string {
  if (!timestampMs) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 7) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(timestampMs));
}

export function sanitizeField(value: string, maxLen: number, fallback: string): string {
  const cleaned = value
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : fallback;
}
