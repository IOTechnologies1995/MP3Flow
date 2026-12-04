import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BitrateOption,
  ConcurrencyOption,
  QueueItem,
  SampleRateOption,
} from '../types';
import { formatBytes, formatDuration, parseBatchYouTubeUrls } from '../utils/format';
import { TrackThumbnail } from './TrackThumbnail';

interface QueuePanelProps {
  items: QueueItem[];
  paused: boolean;
  maxConcurrency: ConcurrencyOption;
  defaultBitrate: BitrateOption;
  defaultSampleRate: SampleRateOption;
  defaultNormalize: boolean;
  compact?: boolean;
  onTogglePause: () => void;
  onChangeConcurrency: (val: ConcurrencyOption) => void;
  onApplyBitrateToWaiting: (bitrate: BitrateOption) => void;
  onDownloadItem: (item: QueueItem) => void;
  onDownloadAllReady: () => void;
  onRetryItem: (localId: string, mode?: 'youtube' | 'encoder-preview') => void;
  onRemoveItem: (localId: string) => void;
  onClearCompleted: () => void;
  onSelectActiveItem?: (localId: string) => void;
  onEnqueueBatch?: (
    entries: { videoId: string; url: string }[],
    options: { bitrate: BitrateOption; sampleRate: SampleRateOption; normalize: boolean }
  ) => void;
  onViewFullQueue?: () => void;
}

const BITRATES: BitrateOption[] = [128, 192, 256, 320];

export function QueuePanel({
  items,
  paused,
  maxConcurrency,
  defaultBitrate,
  defaultSampleRate,
  defaultNormalize,
  compact = false,
  onTogglePause,
  onChangeConcurrency,
  onApplyBitrateToWaiting,
  onDownloadItem,
  onDownloadAllReady,
  onRetryItem,
  onRemoveItem,
  onClearCompleted,
  onSelectActiveItem,
  onEnqueueBatch,
  onViewFullQueue,
}: QueuePanelProps) {
  const [quickBatchText, setQuickBatchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'completed' | 'failed'>('all');

  const activeCount = items.filter(
    (i) => i.status === 'queued' || i.status === 'fetching' || i.status === 'encoding'
  ).length;
  const waitingCount = items.filter((i) => i.status === 'waiting').length;
  const completedCount = items.filter((i) => i.status === 'completed').length;
  const failedCount = items.filter((i) => i.status === 'failed').length;

  const filteredItems = items.filter((item) => {
    if (statusFilter === 'active') {
      return (
        item.status === 'waiting' ||
        item.status === 'queued' ||
        item.status === 'fetching' ||
        item.status === 'encoding'
      );
    }
    if (statusFilter === 'completed') return item.status === 'completed';
    if (statusFilter === 'failed') return item.status === 'failed';
    return true;
  });

  const displayItems = compact ? filteredItems.slice(0, 8) : filteredItems;
  const parsedQuick = parseBatchYouTubeUrls(quickBatchText);

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onEnqueueBatch || parsedQuick.valid.length === 0) return;
    onEnqueueBatch(parsedQuick.valid, {
      bitrate: defaultBitrate,
      sampleRate: defaultSampleRate,
      normalize: defaultNormalize,
    });
    setQuickBatchText('');
  };

  return (
    <section className="space-y-5">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <h2 className={compact ? 'text-lg font-semibold text-slate-100' : 'text-2xl font-bold tracking-tight text-slate-50'}>
              {compact ? 'Processing Queue' : 'Batch Processing Queue'}
            </h2>
            {compact && onViewFullQueue && items.length > 0 && (
              <button
                type="button"
                onClick={onViewFullQueue}
                className="text-xs font-medium text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap"
              >
                Open full queue
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono tabular-nums">
            <span>{items.length} total</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-300">{activeCount} encoding</span>
            <span aria-hidden="true">·</span>
            <span>{waitingCount} waiting</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-400">{completedCount} ready</span>
            {failedCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-rose-400">{failedCount} failed</span>
              </>
            )}
          </div>
        </div>

        {/* Batch Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePause}
            className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              paused
                ? 'bg-amber-400 text-slate-950 border-amber-400 hover:bg-amber-300 font-semibold'
                : 'bg-[#151A22] text-slate-200 border-white/10 hover:border-white/20'
            }`}
          >
            {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            {paused ? 'Resume Queue' : 'Pause Queue'}
          </button>

          {completedCount > 0 && (
            <button
              type="button"
              onClick={onDownloadAllReady}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#151A22] text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500/10 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download Ready ({completedCount})
            </button>
          )}

          {(completedCount > 0 || failedCount > 0) && (
            <button
              type="button"
              onClick={onClearCompleted}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#151A22] text-slate-400 border border-white/10 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Finished
            </button>
          )}
        </div>
      </div>

      {/* Full-View Batch Controls & Quick Enqueue */}
      {!compact && onEnqueueBatch && (
        <div className="bg-[#13171D] border border-white/8 rounded-xl p-6 space-y-5">
          <form onSubmit={handleQuickAdd} className="space-y-3">
            <label htmlFor="queue-batch-input" className="block text-xs font-medium text-slate-300">
              Quick Batch Enqueue (one YouTube URL per line)
            </label>
            <div className="flex flex-col md:flex-row gap-3">
              <textarea
                id="queue-batch-input"
                rows={2}
                value={quickBatchText}
                onChange={(e) => setQuickBatchText(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=...&#10;https://youtu.be/..."
                className="flex-1 px-3.5 py-2.5 bg-[#0B0D10] border border-white/10 rounded-lg text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400/70 resize-y"
              />
              <button
                type="submit"
                disabled={parsedQuick.valid.length === 0}
                className="self-start md:self-stretch px-5 py-2.5 inline-flex items-center justify-center gap-2 rounded-lg text-xs font-semibold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Queue {parsedQuick.valid.length > 0 ? `${parsedQuick.valid.length} URLs` : 'URLs'}
              </button>
            </div>
          </form>

          <div className="pt-4 border-t border-white/8 flex flex-wrap items-center justify-between gap-4">
            {/* Status filter */}
            <div className="flex items-center gap-1 p-1 bg-[#0B0D10] border border-white/8 rounded-lg">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'In Progress' },
                  { id: 'completed', label: 'Ready' },
                  { id: 'failed', label: 'Failed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    statusFilter === tab.id
                      ? 'bg-[#202733] text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Concurrency & Waiting Bitrate Override */}
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-400 whitespace-nowrap">Parallel workers</span>
                <div className="inline-flex p-0.5 bg-[#0B0D10] border border-white/8 rounded-md">
                  {([1, 2, 3] as ConcurrencyOption[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => onChangeConcurrency(c)}
                      className={`px-2.5 py-1 font-mono tabular-nums rounded text-xs transition-colors ${
                        maxConcurrency === c
                          ? 'bg-[#202733] text-amber-300 font-medium'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              {waitingCount > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-slate-400 whitespace-nowrap">Set waiting bitrate</span>
                  <div className="inline-flex p-0.5 bg-[#0B0D10] border border-white/8 rounded-md">
                    {BITRATES.map((br) => (
                      <button
                        key={br}
                        type="button"
                        onClick={() => onApplyBitrateToWaiting(br)}
                        className="px-2 py-1 font-mono tabular-nums text-xs text-slate-400 hover:text-amber-300 rounded transition-colors"
                      >
                        {br}k
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Queue Data Table */}
      {displayItems.length === 0 ? (
        <div className="bg-[#13171D] border border-white/8 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">
            {items.length === 0 ? 'Your conversion queue is empty' : 'No jobs match this filter'}
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {items.length === 0
              ? 'Paste one or more YouTube links or drop local media files above to start high-bitrate MP3 batch processing.'
              : 'Switch the status filter to inspect other queued or finished exports.'}
          </p>
        </div>
      ) : (
        <div className="bg-[#13171D] border border-white/8 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400">
                  <th className="py-3 px-4">Track</th>
                  <th className="py-3 px-3 whitespace-nowrap">Quality</th>
                  <th className="py-3 px-3 min-w-[200px]">Progress</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Size</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs">
                {displayItems.map((item) => (
                  <tr
                    key={item.localId}
                    onClick={() => onSelectActiveItem?.(item.localId)}
                    className="hover:bg-white/[0.02] transition-colors cursor-pointer"
                  >
                    {/* Track */}
                    <td className="py-3.5 px-4">
                      <div className="flex items-center gap-3 min-w-[220px] max-w-[340px]">
                        <TrackThumbnail
                          src={item.thumbnailUrl}
                          alt={item.title}
                          sourceType={item.sourceType}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-slate-100 truncate">
                            {item.title}
                          </p>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                            <span className="truncate max-w-[160px]">{item.author}</span>
                            {item.durationSeconds > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {formatDuration(item.durationSeconds)}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Quality */}
                    <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums text-slate-300">
                      <span>{item.bitrate} kbps</span>
                      <span className="text-slate-600 mx-1.5" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-400">
                        {item.sampleRate === 48000 ? '48k' : '44.1k'}
                      </span>
                    </td>

                    {/* Status + Progress Bar */}
                    <td className="py-3.5 px-3">
                      <div className="space-y-1.5 max-w-[240px]">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 truncate">
                            {item.status === 'completed' && (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                <span className="text-emerald-400 font-medium">Completed</span>
                              </>
                            )}
                            {(item.status === 'fetching' ||
                              item.status === 'encoding' ||
                              item.status === 'queued') && (
                              <>
                                <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0" />
                                <span className="text-amber-300 truncate">{item.stage}</span>
                              </>
                            )}
                            {item.status === 'waiting' && (
                              <>
                                <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <span className="text-slate-400">Waiting in queue</span>
                              </>
                            )}
                            {item.status === 'failed' && (
                              <>
                                <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                <span className="text-rose-400 truncate">Failed</span>
                              </>
                            )}
                          </span>
                          <span className="font-mono tabular-nums text-slate-400 shrink-0">
                            {item.progress}%
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-[#0B0D10] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-200 ${
                              item.status === 'completed'
                                ? 'bg-emerald-500'
                                : item.status === 'failed'
                                  ? 'bg-rose-500'
                                  : item.status === 'waiting'
                                    ? 'bg-slate-600'
                                    : 'bg-amber-400'
                            }`}
                            style={{ width: `${Math.max(item.status === 'waiting' ? 0 : 4, item.progress)}%` }}
                          />
                        </div>
                      </div>
                    </td>

                    {/* Size */}
                    <td className="py-3.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-300">
                      {formatBytes(item.fileSizeBytes)}
                    </td>

                    {/* Actions */}
                    <td
                      className="py-3.5 px-4 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center gap-1.5">
                        {item.status === 'completed' && item.downloadUrl && (
                          <button
                            type="button"
                            onClick={() => onDownloadItem(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            MP3
                          </button>
                        )}

                        {item.status === 'failed' && item.errorCode === 'YOUTUBE_BOT_CHECK' && (
                          <button
                            type="button"
                            onClick={() => onRetryItem(item.localId, 'encoder-preview')}
                            title="Run LAME MP3 encoder preview test"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-amber-400/15 text-amber-300 hover:bg-amber-400/25 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            Encoder Test
                          </button>
                        )}

                        {item.status === 'failed' && (
                          <button
                            type="button"
                            onClick={() => onRetryItem(item.localId, 'youtube')}
                            title="Retry conversion"
                            aria-label="Retry conversion"
                            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.localId)}
                          title={
                            item.status === 'encoding' || item.status === 'fetching'
                              ? 'Cancel conversion'
                              : 'Remove from queue'
                          }
                          aria-label="Remove item"
                          className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-white/5 transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
