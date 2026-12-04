import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ClipboardPaste,
  Download,
  FileAudio,
  Loader2,
  Plus,
  RotateCcw,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BitrateOption,
  InspectedVideo,
  QueueItem,
  SampleRateOption,
} from '../types';
import {
  estimateMp3Bytes,
  extractVideoIdClient,
  formatBytes,
  formatDuration,
  parseBatchYouTubeUrls,
} from '../utils/format';
import { TrackThumbnail } from './TrackThumbnail';

type IntakeMode = 'single' | 'batch' | 'upload';

interface ConverterDeckProps {
  bitrate: BitrateOption;
  sampleRate: SampleRateOption;
  normalize: boolean;
  onChangeBitrate: (bitrate: BitrateOption) => void;
  onChangeSampleRate: (rate: SampleRateOption) => void;
  onToggleNormalize: () => void;
  onEnqueueSingle: (
    url: string,
    inspected: InspectedVideo | null,
    options: { bitrate: BitrateOption; sampleRate: SampleRateOption; normalize: boolean }
  ) => void;
  onEnqueueBatch: (
    entries: { videoId: string; url: string }[],
    options: { bitrate: BitrateOption; sampleRate: SampleRateOption; normalize: boolean }
  ) => void;
  onEnqueueUpload: (
    files: File[],
    options: { bitrate: BitrateOption; sampleRate: SampleRateOption; normalize: boolean }
  ) => void;
  activeJob: QueueItem | null;
  onDownloadItem: (item: QueueItem) => void;
  onRetryItem: (localId: string, mode?: 'youtube' | 'encoder-preview') => void;
  onCancelItem: (localId: string) => void;
}

const BITRATE_SPECS: { value: BitrateOption; label: string; desc: string }[] = [
  { value: 128, label: '128 kbps', desc: 'Compact voice & podcasts' },
  { value: 192, label: '192 kbps', desc: 'Balanced streaming audio' },
  { value: 256, label: '256 kbps', desc: 'High-clarity studio mix' },
  { value: 320, label: '320 kbps', desc: 'Maximum MP3 mastering' },
];

export function ConverterDeck({
  bitrate,
  sampleRate,
  normalize,
  onChangeBitrate,
  onChangeSampleRate,
  onToggleNormalize,
  onEnqueueSingle,
  onEnqueueBatch,
  onEnqueueUpload,
  activeJob,
  onDownloadItem,
  onRetryItem,
  onCancelItem,
}: ConverterDeckProps) {
  const [mode, setMode] = useState<IntakeMode>('single');
  const [singleUrl, setSingleUrl] = useState('');
  const [batchText, setBatchText] = useState('');
  const [inspected, setInspected] = useState<InspectedVideo | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const detectedVideoId = extractVideoIdClient(singleUrl);

  // Live metadata lookup whenever a valid YouTube URL is entered
  useEffect(() => {
    if (!detectedVideoId) {
      setInspected(null);
      setInspectError(null);
      setInspecting(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setInspecting(true);
      setInspectError(null);
      try {
        const res = await fetch(
          `/api/inspect?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${detectedVideoId}`)}`,
          { signal: controller.signal }
        );
        const data = (await res.json()) as InspectedVideo & { error?: string };
        if (!res.ok) {
          setInspected(null);
          setInspectError(data.error || 'Could not inspect this YouTube video.');
        } else {
          setInspected(data);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setInspectError('Unable to reach video metadata service.');
        }
      } finally {
        setInspecting(false);
      }
    }, 320);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [detectedVideoId]);

  const parsedBatch = parseBatchYouTubeUrls(batchText);

  const handleSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!detectedVideoId) {
      setInspectError('Enter a valid YouTube link (youtube.com/watch?v=... or youtu.be/...).');
      return;
    }
    onEnqueueSingle(`https://www.youtube.com/watch?v=${detectedVideoId}`, inspected, {
      bitrate,
      sampleRate,
      normalize,
    });
    setSingleUrl('');
    setInspected(null);
    setInspectError(null);
  };

  const handleBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedBatch.valid.length === 0) return;
    onEnqueueBatch(parsedBatch.valid, { bitrate, sampleRate, normalize });
    setBatchText('');
  };

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      if (mode === 'single') {
        setSingleUrl(text.trim());
      } else if (mode === 'batch') {
        setBatchText((prev) => (prev.trim() ? `${prev.trim()}\n${text.trim()}` : text.trim()));
      }
    } catch {
      // Clipboard API requires user gesture/permission in some frames
    }
  };

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).slice(0, 10);
    onEnqueueUpload(files, { bitrate, sampleRate, normalize });
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const activeSpec = BITRATE_SPECS.find((b) => b.value === bitrate) ?? BITRATE_SPECS[3];
  const estimatedSize = inspected?.durationSeconds
    ? estimateMp3Bytes(inspected.durationSeconds, bitrate)
    : 0;

  return (
    <section className="space-y-8">
      {/* Studio Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
            Convert YouTube Audio to MP3
          </h1>
          <p className="text-sm text-slate-400 max-w-2xl">
            Paste a single link or queue a full batch for high-bitrate LAME MP3 encoding with live
            progress tracking and embedded ID3 metadata.
          </p>
        </div>

        {/* Mode Switcher */}
        <div
          className="inline-flex items-center p-1 bg-[#13171D] border border-white/8 rounded-lg self-start sm:self-auto"
          role="tablist"
          aria-label="Input mode"
        >
          {(
            [
              { id: 'single', label: 'Single URL' },
              { id: 'batch', label: 'Batch URLs' },
              { id: 'upload', label: 'Local Media' },
            ] as { id: IntakeMode; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mode === tab.id}
              onClick={() => setMode(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === tab.id
                  ? 'bg-[#202733] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Converter Console Surface (Single-elevation) */}
      <div className="bg-[#13171D] border border-white/8 rounded-xl p-6 sm:p-8 space-y-6">
        {/* Intake Area */}
        {mode === 'single' && (
          <form onSubmit={handleSingleSubmit} className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <input
                  type="url"
                  value={singleUrl}
                  onChange={(e) => setSingleUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... or youtu.be/..."
                  aria-label="YouTube video URL"
                  className="w-full h-12 pl-4 pr-20 bg-[#0B0D10] border border-white/10 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400/70 transition-colors"
                />
                <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                  {singleUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setSingleUrl('');
                        setInspected(null);
                        setInspectError(null);
                      }}
                      aria-label="Clear URL"
                      className="p-1.5 rounded text-slate-500 hover:text-slate-200 transition-colors"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handlePasteFromClipboard}
                    title="Paste from clipboard"
                    aria-label="Paste URL from clipboard"
                    className="p-1.5 rounded text-slate-400 hover:text-amber-300 transition-colors"
                  >
                    <ClipboardPaste className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={!detectedVideoId}
                className="h-12 px-6 inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                <span>Convert to MP3</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {/* Live Inspection Preview Strip */}
            {inspecting && (
              <div className="flex items-center gap-3 pt-2 text-xs text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-amber-400 shrink-0" />
                <span>Fetching YouTube track details...</span>
              </div>
            )}

            {inspectError && (
              <div className="flex items-center gap-2 pt-1 text-xs text-rose-400">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{inspectError}</span>
              </div>
            )}

            {inspected && !inspecting && (
              <div className="flex items-center gap-4 pt-3 border-t border-white/8">
                <TrackThumbnail
                  src={inspected.thumbnailUrl}
                  alt={inspected.title}
                  sourceType="youtube"
                  size="md"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-sm font-medium text-slate-100 truncate">{inspected.title}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="truncate max-w-[200px]">{inspected.author}</span>
                    {inspected.durationSeconds > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          {formatDuration(inspected.durationSeconds)}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-amber-300">{bitrate} kbps MP3</span>
                    {estimatedSize > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          ~{formatBytes(estimatedSize)}
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
          </form>
        )}

        {mode === 'batch' && (
          <form onSubmit={handleBatchSubmit} className="space-y-4">
            <div className="relative">
              <textarea
                rows={4}
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                placeholder={
                  'Paste multiple YouTube URLs (one per line):\nhttps://www.youtube.com/watch?v=jNQXAC9IVRw\nhttps://youtu.be/aqz-KE-bpKQ'
                }
                aria-label="Batch YouTube URLs"
                className="w-full p-4 bg-[#0B0D10] border border-white/10 rounded-lg text-sm font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400/70 transition-colors resize-y"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 text-xs text-slate-400">
                <span className="font-mono tabular-nums text-slate-200">
                  {parsedBatch.valid.length} valid{' '}
                  {parsedBatch.valid.length === 1 ? 'link' : 'links'} detected
                </span>
                {parsedBatch.invalidCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-rose-400 font-mono tabular-nums">
                      {parsedBatch.invalidCount} skipped
                    </span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handlePasteFromClipboard}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-slate-100 bg-[#1A2029] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  Paste list
                </button>
                <button
                  type="submit"
                  disabled={parsedBatch.valid.length === 0}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Add {parsedBatch.valid.length > 0 ? parsedBatch.valid.length : ''} to Queue
                </button>
              </div>
            </div>
          </form>
        )}

        {mode === 'upload' && (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleFilesSelected(e.dataTransfer.files);
            }}
            className={`border border-dashed rounded-xl p-8 text-center transition-colors ${
              dragActive
                ? 'border-amber-400 bg-amber-500/5'
                : 'border-white/15 bg-[#0B0D10] hover:border-white/25'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="audio/*,video/*,.mp4,.webm,.wav,.m4a,.flac,.ogg,.mp3,.mov"
              onChange={(e) => handleFilesSelected(e.target.files)}
              className="hidden"
            />
            <div className="flex flex-col items-center gap-3">
              <FileAudio className="w-7 h-7 text-amber-400" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-slate-100">
                  Drop local audio or video files to transcode into MP3
                </p>
                <p className="text-xs text-slate-400">
                  Supports MP4, WEBM, WAV, M4A, FLAC, OGG, and MOV up to 60 MB per file
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-2 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                Choose files
              </button>
            </div>
          </div>
        )}

        {/* Audio Quality & Bitrate Controls Strip */}
        <div className="pt-6 border-t border-white/8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-end">
          {/* Bitrate Selector */}
          <div className="lg:col-span-7 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-300">Export Bitrate</span>
              <span className="text-slate-400">{activeSpec.desc}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 bg-[#0B0D10] border border-white/8 rounded-lg">
              {BITRATE_SPECS.map((spec) => {
                const selected = bitrate === spec.value;
                return (
                  <button
                    key={spec.value}
                    type="button"
                    onClick={() => onChangeBitrate(spec.value)}
                    className={`py-2 px-3 rounded-md text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-amber-400/15 text-amber-300 font-semibold border border-amber-400/35'
                        : 'text-slate-400 hover:text-slate-200 border border-transparent'
                    }`}
                  >
                    {spec.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sample Rate */}
          <div className="lg:col-span-3 space-y-2">
            <span className="block text-xs font-medium text-slate-300">Sample Rate</span>
            <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0D10] border border-white/8 rounded-lg">
              {([44100, 48000] as SampleRateOption[]).map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => onChangeSampleRate(rate)}
                  className={`py-2 px-2 rounded-md text-xs font-mono tabular-nums transition-colors whitespace-nowrap ${
                    sampleRate === rate
                      ? 'bg-[#202733] text-slate-100 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {rate === 48000 ? '48 kHz' : '44.1 kHz'}
                </button>
              ))}
            </div>
          </div>

          {/* Normalize Audio */}
          <div className="lg:col-span-2 flex lg:flex-col items-center lg:items-start justify-between gap-2 pb-1">
            <span className="text-xs font-medium text-slate-300">Loudness</span>
            <button
              type="button"
              onClick={onToggleNormalize}
              className={`h-9 px-3 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                normalize
                  ? 'bg-amber-400/15 text-amber-300 border-amber-400/35'
                  : 'bg-[#0B0D10] text-slate-400 border-white/10 hover:text-slate-200'
              }`}
            >
              {normalize ? 'Normalized' : 'Original'}
            </button>
          </div>
        </div>
      </div>

      {/* Active Conversion Progress Monitor */}
      {activeJob && (
        <div className="bg-[#13171D] border border-white/8 rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <TrackThumbnail
                src={activeJob.thumbnailUrl}
                alt={activeJob.title}
                sourceType={activeJob.sourceType}
                size="lg"
              />
              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center gap-2 text-xs">
                  {activeJob.status === 'completed' && (
                    <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Ready to download
                    </span>
                  )}
                  {(activeJob.status === 'fetching' ||
                    activeJob.status === 'encoding' ||
                    activeJob.status === 'queued') && (
                    <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {activeJob.stage}
                    </span>
                  )}
                  {activeJob.status === 'failed' && (
                    <span className="inline-flex items-center gap-1.5 text-rose-400 font-medium">
                      <AlertCircle className="w-3.5 h-3.5" />
                      Extraction blocked
                    </span>
                  )}
                  {activeJob.sourceType === 'encoder-preview' && (
                    <>
                      <span className="text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-400">LAME encoder preview track</span>
                    </>
                  )}
                </div>

                <h2 className="text-base font-semibold text-slate-100 truncate">
                  {activeJob.title}
                </h2>

                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                  <span className="truncate max-w-[200px]">{activeJob.author}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-slate-300">
                    {activeJob.bitrate} kbps
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {activeJob.sampleRate === 48000 ? '48 kHz' : '44.1 kHz'}
                  </span>
                  {activeJob.durationSeconds > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatDuration(activeJob.durationSeconds)}
                      </span>
                    </>
                  )}
                  {activeJob.fileSizeBytes > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-slate-300">
                        {formatBytes(activeJob.fileSizeBytes)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Primary Action for Active Job */}
            <div className="flex items-center gap-2 shrink-0">
              {activeJob.status === 'completed' && activeJob.downloadUrl && (
                <button
                  type="button"
                  onClick={() => onDownloadItem(activeJob)}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-4 h-4" />
                  Download MP3
                </button>
              )}

              {(activeJob.status === 'fetching' ||
                activeJob.status === 'encoding' ||
                activeJob.status === 'queued') && (
                <button
                  type="button"
                  onClick={() => onCancelItem(activeJob.localId)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg text-slate-300 bg-[#1B222C] border border-white/10 hover:text-rose-300 hover:border-rose-500/30 transition-colors whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
              )}

              {activeJob.status === 'failed' && (
                <button
                  type="button"
                  onClick={() => onRetryItem(activeJob.localId, 'youtube')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg text-slate-200 bg-[#1B222C] border border-white/10 hover:border-white/25 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry
                </button>
              )}
            </div>
          </div>

          {/* Precision Conversion Progress Bar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">{activeJob.stage}</span>
              <span className="font-mono tabular-nums font-medium text-slate-200">
                {activeJob.progress}%
              </span>
            </div>
            <div
              className="h-2 w-full bg-[#0B0D10] rounded-full overflow-hidden border border-white/8"
              role="progressbar"
              aria-valuenow={activeJob.progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Conversion progress"
            >
              <div
                className={`h-full transition-all duration-300 ease-out rounded-full ${
                  activeJob.status === 'failed'
                    ? 'bg-rose-500'
                    : activeJob.status === 'completed'
                      ? 'bg-emerald-500'
                      : 'bg-amber-400'
                }`}
                style={{ width: `${Math.max(2, activeJob.progress)}%` }}
              />
            </div>
          </div>

          {/* Real Audio Preview Player when Completed */}
          {activeJob.status === 'completed' && activeJob.previewUrl && (
            <div className="pt-2 border-t border-white/8 flex flex-col sm:flex-row sm:items-center gap-3">
              <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
                Audio preview
              </span>
              <audio
                controls
                preload="metadata"
                src={activeJob.previewUrl}
                className="w-full h-9 accent-amber-400"
              />
            </div>
          )}

          {/* Transparent Error Explanation + Explicit Encoder Preview / Local Upload Option */}
          {activeJob.status === 'failed' && activeJob.error && (
            <div className="pt-4 border-t border-white/8 space-y-3">
              <p className="text-xs text-rose-300/90 leading-relaxed">{activeJob.error}</p>
              {activeJob.errorCode === 'YOUTUBE_BOT_CHECK' && (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onRetryItem(activeJob.localId, 'encoder-preview')}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Wand2 className="w-3.5 h-3.5" />
                    Run LAME MP3 Encoder Preview ({activeJob.bitrate} kbps)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('upload')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg text-slate-300 bg-[#1A2029] border border-white/10 hover:text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Convert Local Media File
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
