import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Ytdl, Client, chooseFormat, Quality } from '@distube/ytdl-core';
import { Innertube, ClientType } from 'youtubei.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.MP3FLOW_DESKTOP === '1' ? 0 : 3000;
const JOBS_DIR = path.resolve(os.tmpdir(), 'mp3flow-jobs');
fs.mkdirSync(JOBS_DIR, { recursive: true });

const ALLOWED_BITRATES = new Set([128, 192, 256, 320]);
const ALLOWED_SAMPLE_RATES = new Set([44100, 48000]);
const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
]);
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024; // 60 MB
const JOB_TTL_MS = 30 * 60 * 1000; // 30 minutes

type JobStatus = 'queued' | 'fetching' | 'encoding' | 'completed' | 'failed' | 'cancelled';

interface VideoMetadata {
  videoId: string;
  canonicalUrl: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  durationSeconds: number;
}

interface ConversionJob {
  id: string;
  sourceType: 'youtube' | 'upload' | 'encoder-preview';
  videoId: string;
  sourceUrl: string;
  title: string;
  author: string;
  thumbnailUrl: string;
  bitrate: number;
  sampleRate: number;
  normalize: boolean;
  status: JobStatus;
  stage: string;
  progress: number;
  durationSeconds: number;
  fileSizeBytes: number;
  outputFilename: string;
  downloadFilename: string;
  error?: string;
  errorCode?: string;
  createdAt: number;
  updatedAt: number;
  process?: ChildProcess;
}

const jobs = new Map<string, ConversionJob>();
const jobEvents = new EventEmitter();
jobEvents.setMaxListeners(100);

function sanitizeText(input: string, maxLen = 140): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function sanitizeDownloadFilename(title: string, bitrate: number): string {
  const cleaned = sanitizeText(title, 96)
    .replace(/[^a-zA-Z0-9 _\-().]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const base = cleaned || 'mp3flow-audio';
  return `${base} (${bitrate}kbps).mp3`;
}

function resolveConfinedPath(filename: string): string {
  const safeName = path.basename(filename);
  const resolved = path.resolve(JOBS_DIR, safeName);
  if (!resolved.startsWith(JOBS_DIR + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolved;
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 512) return null;

  if (VIDEO_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) {
    return null;
  }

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

  if (candidate && VIDEO_ID_REGEX.test(candidate)) {
    return candidate;
  }
  return null;
}

function createYtdlClient(): Ytdl {
  const ytdl = new Ytdl({
    clients: [Client.VisionOS, Client.Tv, Client.Mweb, Client.WebEmbedded],
  });
  const cookieHeader = process.env.YOUTUBE_COOKIES?.trim();
  if (cookieHeader) {
    ytdl.setCookie(cookieHeader);
  }
  return ytdl;
}

async function fetchYouTubeMetadata(videoId: string): Promise<VideoMetadata> {
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;

  let title = `YouTube Video (${videoId})`;
  let author = 'YouTube Creator';
  let thumbnailUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  let durationSeconds = 0;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(oembedUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as {
        title?: string;
        author_name?: string;
        thumbnail_url?: string;
      };
      if (data.title) title = sanitizeText(data.title, 180);
      if (data.author_name) author = sanitizeText(data.author_name, 100);
      if (
        typeof data.thumbnail_url === 'string' &&
        data.thumbnail_url.startsWith('https://i.ytimg.com/')
      ) {
        thumbnailUrl = data.thumbnail_url;
      }
    } else if (res.status === 404 || res.status === 400) {
      throw new Error('YouTube video not found or unavailable');
    }
  } finally {
    clearTimeout(timeout);
  }

  // Opportunistically enrich duration via ytdl-core if reachable quickly
  try {
    const ytdl = createYtdlClient();
    const infoPromise = ytdl.getInfo(canonicalUrl);
    const timeoutPromise = new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500));
    const info = await Promise.race([infoPromise, timeoutPromise]);
    if (info?.videoDetails) {
      const len = Number(info.videoDetails.lengthSeconds);
      if (Number.isFinite(len) && len > 0) {
        durationSeconds = Math.round(len);
      }
      if (info.videoDetails.title) {
        title = sanitizeText(info.videoDetails.title, 180);
      }
      if (info.videoDetails.author?.name) {
        author = sanitizeText(info.videoDetails.author.name, 100);
      }
    }
  } catch {
    // oEmbed metadata is sufficient when direct player scraping is rate-limited
  }

  return {
    videoId,
    canonicalUrl,
    title,
    author,
    thumbnailUrl,
    durationSeconds,
  };
}

function serializeJob(job: ConversionJob) {
  return {
    id: job.id,
    sourceType: job.sourceType,
    videoId: job.videoId,
    sourceUrl: job.sourceUrl,
    title: job.title,
    author: job.author,
    thumbnailUrl: job.thumbnailUrl,
    bitrate: job.bitrate,
    sampleRate: job.sampleRate,
    normalize: job.normalize,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    durationSeconds: job.durationSeconds,
    fileSizeBytes: job.fileSizeBytes,
    downloadFilename: job.downloadFilename,
    downloadUrl: job.status === 'completed' ? `/api/jobs/${job.id}/download` : null,
    previewUrl: job.status === 'completed' ? `/api/jobs/${job.id}/preview` : null,
    error: job.error ?? null,
    errorCode: job.errorCode ?? null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

function emitJobUpdate(job: ConversionJob) {
  job.updatedAt = Date.now();
  jobEvents.emit(job.id, serializeJob(job));
}

function isJobCancelled(job: ConversionJob): boolean {
  return job.status === 'cancelled';
}

async function probeMediaDuration(filePath: string): Promise<number> {
  return new Promise((resolve) => {
    const proc = spawn(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { shell: false }
    );
    let out = '';
    proc.stdout.on('data', (chunk: Buffer) => {
      out += chunk.toString('utf8');
    });
    proc.on('error', () => resolve(0));
    proc.on('close', () => {
      const parsed = Number.parseFloat(out.trim());
      resolve(Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0);
    });
  });
}

function buildFfmpegArgs(
  inputArgs: string[],
  job: ConversionJob,
  outputPath: string
): string[] {
  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error', ...inputArgs, '-vn'];

  if (job.normalize) {
    args.push('-af', 'loudnorm=I=-14:TP=-1.5:LRA=11');
  }

  args.push(
    '-c:a',
    'libmp3lame',
    '-b:a',
    `${job.bitrate}k`,
    '-ar',
    String(job.sampleRate),
    '-ac',
    '2',
    '-id3v2_version',
    '3',
    '-metadata',
    `title=${sanitizeText(job.title, 120)}`,
    '-metadata',
    `artist=${sanitizeText(job.author, 80)}`,
    '-metadata',
    'comment=Encoded with MP3Flow',
    '-progress',
    'pipe:1',
    '-nostats',
    outputPath
  );
  return args;
}

function runFfmpegEncoding(
  job: ConversionJob,
  inputArgs: string[],
  outputPath: string,
  expectedDurationSec: number,
  inputStream?: Readable
): Promise<void> {
  return new Promise((resolve, reject) => {
    const args = buildFfmpegArgs(inputArgs, job, outputPath);
    const ffmpeg = spawn(process.env.MP3FLOW_FFMPEG || 'ffmpeg', args, { shell: false, windowsHide: true });
    job.process = ffmpeg;

    let stderrBuf = '';
    let stdoutBuf = '';
    let lastProgress = job.progress;
    let lastReportedSec = 0;

    if (inputStream) {
      inputStream.on('error', (err) => {
        try {
          ffmpeg.kill('SIGTERM');
        } catch {
          // ignore
        }
        reject(err);
      });
      inputStream.pipe(ffmpeg.stdin);
      ffmpeg.stdin.on('error', () => {
        // ffmpeg may close stdin early on cancel/finish
      });
    }

    ffmpeg.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() ?? '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('out_time_us=')) {
          const us = Number.parseInt(trimmed.slice('out_time_us='.length), 10);
          if (Number.isFinite(us) && us > 0) {
            const sec = us / 1_000_000;
            lastReportedSec = sec;
            if (expectedDurationSec > 0) {
              const pct = Math.min(97, Math.max(18, Math.round(18 + (sec / expectedDurationSec) * 79)));
              if (pct > lastProgress) {
                lastProgress = pct;
                job.progress = pct;
                job.stage = `Encoding LAME MP3 (${job.bitrate} kbps)`;
                emitJobUpdate(job);
              }
            } else {
              const pct = Math.min(94, Math.max(22, Math.round(22 + Math.min(72, sec * 1.4))));
              if (pct > lastProgress) {
                lastProgress = pct;
                job.progress = pct;
                job.stage = `Encoding LAME MP3 (${job.bitrate} kbps)`;
                emitJobUpdate(job);
              }
            }
          }
        } else if (trimmed === 'progress=end') {
          job.progress = 98;
          job.stage = 'Writing ID3v2 tags';
          emitJobUpdate(job);
        }
      }
    });

    ffmpeg.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf8').slice(0, 500);
    });

    ffmpeg.on('error', (err) => {
      job.process = undefined;
      reject(err);
    });

    ffmpeg.on('close', (code) => {
      job.process = undefined;
      if (job.status === 'cancelled') {
        reject(new Error('Conversion cancelled'));
        return;
      }
      if (code !== 0) {
        reject(new Error(stderrBuf.trim() || `FFmpeg exited with status ${code}`));
        return;
      }
      if (job.durationSeconds <= 0 && lastReportedSec > 0) {
        job.durationSeconds = Math.round(lastReportedSec);
      }
      resolve();
    });
  });
}

async function resolveYouTubeAudioStream(videoId: string): Promise<{
  stream: Readable;
  durationSeconds: number;
}> {
  const canonicalUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const errors: string[] = [];

  // Attempt 1: @distube/ytdl-core v5
  try {
    const ytdl = createYtdlClient();
    const info = await ytdl.getInfo(canonicalUrl);
    const audioFormat = chooseFormat(info.formats, {
      quality: Quality.HighestAudio,
      filter: (format) => Boolean(format.hasAudio),
    });
    if (audioFormat) {
      const duration = Number(info.videoDetails?.lengthSeconds) || 0;
      const stream = (await ytdl.download(info, { format: audioFormat })) as unknown as Readable;
      return { stream, durationSeconds: Math.round(duration) };
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  }

  // Attempt 2: youtubei.js InnerTube clients
  const ytClients = [ClientType.ANDROID, ClientType.IOS, ClientType.TV];
  for (const clientType of ytClients) {
    try {
      const yt = await Innertube.create({
        client_type: clientType,
        retrieve_player: false,
        cookie: process.env.YOUTUBE_COOKIES?.trim() || undefined,
      });
      const info = await yt.getBasicInfo(videoId);
      const duration = Number(info.basic_info?.duration) || 0;
      const webStream = await info.download({
        type: 'audio',
        quality: 'best',
      });
      const nodeStream = Readable.fromWeb(webStream as unknown as import('node:stream/web').ReadableStream);
      return { stream: nodeStream, durationSeconds: Math.round(duration) };
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  const combined = errors.join(' | ');
  if (/bot|sign in|login_required|403|429|player/i.test(combined)) {
    const botErr = new Error(
      'YouTube blocked unauthenticated audio streaming from this cloud server IP. Configure YOUTUBE_COOKIES in environment secrets for live YouTube extraction, or use Local Media Upload / Encoder Preview to test high-bitrate LAME MP3 conversion.'
    ) as Error & { code?: string };
    botErr.code = 'YOUTUBE_BOT_CHECK';
    throw botErr;
  }

  throw new Error(errors[0] || 'Unable to extract audio stream from YouTube');
}

async function processYouTubeJob(job: ConversionJob) {
  const outputPath = resolveConfinedPath(job.outputFilename);
  try {
    job.status = 'fetching';
    job.stage = 'Inspecting YouTube metadata';
    job.progress = 6;
    emitJobUpdate(job);

    const meta = await fetchYouTubeMetadata(job.videoId);
    job.title = meta.title;
    job.author = meta.author;
    job.thumbnailUrl = meta.thumbnailUrl;
    if (meta.durationSeconds > 0) {
      job.durationSeconds = meta.durationSeconds;
    }
    job.downloadFilename = sanitizeDownloadFilename(job.title, job.bitrate);

    if (isJobCancelled(job)) return;

    if (job.sourceType === 'encoder-preview') {
      job.status = 'encoding';
      job.stage = `Encoding LAME MP3 encoder test (${job.bitrate} kbps)`;
      job.progress = 18;
      emitJobUpdate(job);

      const previewDuration = 12;
      job.durationSeconds = previewDuration;
      // Generates a clean multi-harmonic studio mastering reference tone through real libmp3lame
      const filterExpr =
        `aevalsrc=0.22*sin(2*PI*220*t)+0.16*sin(2*PI*277.18*t)+0.14*sin(2*PI*329.63*t)+0.09*sin(2*PI*440*t)*exp(-0.08*t):s=${job.sampleRate}:d=${previewDuration}`;

      await runFfmpegEncoding(job, ['-f', 'lavfi', '-i', filterExpr], outputPath, previewDuration);
    } else {
      job.stage = 'Connecting to YouTube audio stream';
      job.progress = 14;
      emitJobUpdate(job);

      const { stream, durationSeconds } = await resolveYouTubeAudioStream(job.videoId);
      if (durationSeconds > 0) {
        job.durationSeconds = durationSeconds;
      }

      if (isJobCancelled(job)) {
        stream.destroy();
        return;
      }

      job.status = 'encoding';
      job.stage = `Encoding LAME MP3 (${job.bitrate} kbps)`;
      job.progress = 20;
      emitJobUpdate(job);

      await runFfmpegEncoding(job, ['-i', 'pipe:0'], outputPath, job.durationSeconds, stream);
    }

    const stat = fs.statSync(outputPath);
    if (job.durationSeconds <= 0) {
      job.durationSeconds = await probeMediaDuration(outputPath);
    }
    job.fileSizeBytes = stat.size;
    job.progress = 100;
    job.status = 'completed';
    job.stage = 'Ready for download';
    emitJobUpdate(job);
  } catch (err) {
    try {
      if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    } catch {
      // ignore cleanup errors
    }
    if (job.status !== 'cancelled') {
      const errorObj = err as Error & { code?: string };
      job.status = 'failed';
      job.stage = 'Conversion failed';
      job.error = errorObj.message || 'Conversion failed';
      job.errorCode = errorObj.code;
      emitJobUpdate(job);
    }
  }
}

async function processUploadJob(job: ConversionJob, inputPath: string) {
  const outputPath = resolveConfinedPath(job.outputFilename);
  try {
    job.status = 'fetching';
    job.stage = 'Analyzing uploaded audio stream';
    job.progress = 12;
    emitJobUpdate(job);

    const probedDur = await probeMediaDuration(inputPath);
    if (probedDur > 0) {
      job.durationSeconds = probedDur;
    }

    job.status = 'encoding';
    job.stage = `Encoding LAME MP3 (${job.bitrate} kbps)`;
    job.progress = 20;
    emitJobUpdate(job);

    await runFfmpegEncoding(job, ['-i', inputPath], outputPath, job.durationSeconds);

    const stat = fs.statSync(outputPath);
    if (job.durationSeconds <= 0) {
      job.durationSeconds = await probeMediaDuration(outputPath);
    }
    job.fileSizeBytes = stat.size;
    job.progress = 100;
    job.status = 'completed';
    job.stage = 'Ready for download';
    emitJobUpdate(job);
  } catch (err) {
    try {
      if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
    } catch {
      // ignore
    }
    if (job.status !== 'cancelled') {
      job.status = 'failed';
      job.stage = 'Conversion failed';
      job.error = err instanceof Error ? err.message : 'Unable to encode uploaded file';
      emitJobUpdate(job);
    }
  } finally {
    try {
      if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
    } catch {
      // ignore
    }
  }
}

// Periodic cleanup for expired temp MP3 files
setInterval(() => {
  const now = Date.now();
  for (const [id, job] of jobs.entries()) {
    if (now - job.updatedAt > JOB_TTL_MS && job.status !== 'encoding' && job.status !== 'fetching') {
      try {
        const p = resolveConfinedPath(job.outputFilename);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      } catch {
        // ignore
      }
      jobs.delete(id);
    }
  }
}, 5 * 60 * 1000).unref();

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.MP3FLOW_DESKTOP === '1') {
    app.use((req, res, next) => {
      const host = req.headers.host || '';
      const origin = req.headers.origin;
      if (!/^127\.0\.0\.1:\d+$/.test(host) || (origin && origin !== `http://${host}`) || req.headers['sec-fetch-site'] === 'cross-site') { res.sendStatus(403); return; }
      next();
    });
  }
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasYouTubeCookies: Boolean(process.env.YOUTUBE_COOKIES?.trim()),
    });
  });

  app.get('/api/inspect', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const videoId = extractYouTubeVideoId(rawUrl);
    if (!videoId) {
      res.status(400).json({ error: 'Please enter a valid YouTube video URL.' });
      return;
    }

    try {
      const metadata = await fetchYouTubeMetadata(videoId);
      res.json(metadata);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Could not fetch video information.',
      });
    }
  });

  app.post('/api/convert', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const rawUrl = typeof body.url === 'string' ? body.url : '';
    const videoId = extractYouTubeVideoId(rawUrl);
    if (!videoId) {
      res.status(400).json({ error: 'Please provide a valid YouTube video URL.' });
      return;
    }

    const bitrate = Number(body.bitrate ?? 320);
    if (!ALLOWED_BITRATES.has(bitrate)) {
      res.status(400).json({ error: 'Bitrate must be 128, 192, 256, or 320 kbps.' });
      return;
    }

    const sampleRate = Number(body.sampleRate ?? 44100);
    if (!ALLOWED_SAMPLE_RATES.has(sampleRate)) {
      res.status(400).json({ error: 'Sample rate must be 44100 or 48000 Hz.' });
      return;
    }

    const normalize = Boolean(body.normalize);
    const mode = body.mode === 'encoder-preview' ? 'encoder-preview' : 'youtube';

    const jobId = crypto.randomUUID();
    const initialTitle =
      typeof body.title === 'string' && body.title.trim()
        ? sanitizeText(body.title, 180)
        : `YouTube Video (${videoId})`;
    const initialAuthor =
      typeof body.author === 'string' && body.author.trim()
        ? sanitizeText(body.author, 100)
        : 'YouTube';

    const job: ConversionJob = {
      id: jobId,
      sourceType: mode,
      videoId,
      sourceUrl: `https://www.youtube.com/watch?v=${videoId}`,
      title: initialTitle,
      author: initialAuthor,
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      bitrate,
      sampleRate,
      normalize,
      status: 'queued',
      stage: 'Queued for processing',
      progress: 2,
      durationSeconds: Number(body.durationSeconds) > 0 ? Math.round(Number(body.durationSeconds)) : 0,
      fileSizeBytes: 0,
      outputFilename: `${jobId}.mp3`,
      downloadFilename: sanitizeDownloadFilename(initialTitle, bitrate),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    jobs.set(jobId, job);
    void processYouTubeJob(job);

    res.status(202).json(serializeJob(job));
  });

  app.post('/api/convert-upload', (req: Request, res: Response) => {
    const bitrate = Number(req.header('x-bitrate') ?? 320);
    if (!ALLOWED_BITRATES.has(bitrate)) {
      res.status(400).json({ error: 'Bitrate must be 128, 192, 256, or 320 kbps.' });
      return;
    }

    const sampleRate = Number(req.header('x-sample-rate') ?? 44100);
    if (!ALLOWED_SAMPLE_RATES.has(sampleRate)) {
      res.status(400).json({ error: 'Sample rate must be 44100 or 48000 Hz.' });
      return;
    }

    const normalize = req.header('x-normalize') === 'true';
    const rawName = decodeURIComponent(req.header('x-file-name') ?? 'local-audio');
    const cleanTitle = sanitizeText(rawName.replace(/\.[^.]+$/, ''), 140) || 'Local Audio Track';

    const jobId = crypto.randomUUID();
    const inputPath = resolveConfinedPath(`${jobId}.upload.tmp`);
    const writeStream = fs.createWriteStream(inputPath);

    let received = 0;
    let aborted = false;

    req.on('data', (chunk: Buffer) => {
      received += chunk.length;
      if (received > MAX_UPLOAD_BYTES) {
        aborted = true;
        writeStream.destroy();
        try {
          if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
        } catch {
          // ignore
        }
        if (!res.headersSent) {
          res.status(413).json({ error: 'File exceeds 60 MB upload limit.' });
        }
        req.destroy();
      }
    });

    req.pipe(writeStream);

    writeStream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).json({ error: 'Failed to receive uploaded media file.' });
      }
    });

    writeStream.on('finish', () => {
      if (aborted) return;
      if (received === 0) {
        try {
          if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
        } catch {
          // ignore
        }
        res.status(400).json({ error: 'Uploaded file is empty.' });
        return;
      }

      const job: ConversionJob = {
        id: jobId,
        sourceType: 'upload',
        videoId: `local-${jobId.slice(0, 8)}`,
        sourceUrl: `local://${sanitizeText(rawName, 120)}`,
        title: cleanTitle,
        author: 'Local File',
        thumbnailUrl: '',
        bitrate,
        sampleRate,
        normalize,
        status: 'queued',
        stage: 'File uploaded — queued for encoding',
        progress: 6,
        durationSeconds: 0,
        fileSizeBytes: 0,
        outputFilename: `${jobId}.mp3`,
        downloadFilename: sanitizeDownloadFilename(cleanTitle, bitrate),
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      jobs.set(jobId, job);
      void processUploadJob(job, inputPath);
      res.status(202).json(serializeJob(job));
    });
  });

  app.get('/api/jobs/:jobId', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId ?? '');
    if (!UUID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Conversion job not found or expired.' });
      return;
    }
    res.json(serializeJob(job));
  });

  app.get('/api/jobs/:jobId/events', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId ?? '');
    if (!UUID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job) {
      res.status(404).json({ error: 'Conversion job not found.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (payload: ReturnType<typeof serializeJob>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
      if (
        payload.status === 'completed' ||
        payload.status === 'failed' ||
        payload.status === 'cancelled'
      ) {
        cleanup();
        res.end();
      }
    };

    const onUpdate = (payload: ReturnType<typeof serializeJob>) => send(payload);
    const keepalive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 15000);

    const cleanup = () => {
      clearInterval(keepalive);
      jobEvents.off(jobId, onUpdate);
    };

    jobEvents.on(jobId, onUpdate);
    req.on('close', cleanup);

    send(serializeJob(job));
  });

  app.get('/api/jobs/:jobId/download', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId ?? '');
    if (!UUID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job || job.status !== 'completed') {
      res.status(404).json({ error: 'Converted MP3 file is not ready or has expired.' });
      return;
    }

    const filePath = resolveConfinedPath(job.outputFilename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Encoded file is no longer on disk.' });
      return;
    }

    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Disposition', `attachment; filename="${job.downloadFilename}"`);
    res.sendFile(filePath);
  });

  app.get('/api/jobs/:jobId/preview', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId ?? '');
    if (!UUID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job || job.status !== 'completed') {
      res.status(404).json({ error: 'Audio preview unavailable.' });
      return;
    }

    const filePath = resolveConfinedPath(job.outputFilename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Encoded file not found.' });
      return;
    }

    res.setHeader('Content-Type', 'audio/mpeg');
    res.sendFile(filePath);
  });

  app.delete('/api/jobs/:jobId', (req: Request, res: Response) => {
    const jobId = String(req.params.jobId ?? '');
    if (!UUID_REGEX.test(jobId)) {
      res.status(400).json({ error: 'Invalid job ID.' });
      return;
    }
    const job = jobs.get(jobId);
    if (!job) {
      res.status(204).end();
      return;
    }

    job.status = 'cancelled';
    job.stage = 'Cancelled';
    if (job.process) {
      try {
        job.process.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    emitJobUpdate(job);

    try {
      const filePath = resolveConfinedPath(job.outputFilename);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    jobs.delete(jobId);
    res.status(204).end();
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = process.env.MP3FLOW_DIST || path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const listener = app.listen(PORT, process.env.MP3FLOW_DESKTOP === '1' ? '127.0.0.1' : '0.0.0.0', () => {
    const address = listener.address();
    if (address && typeof address !== 'string') console.log(`MP3FLOW_READY:${address.port}`);
  });
}

void startServer();
