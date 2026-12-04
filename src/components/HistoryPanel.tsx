import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Archive,
  Check,
  Copy,
  Download,
  Edit3,
  LogIn,
  RotateCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { BitrateOption, ConversionHistoryItem } from '../types';
import { formatBytes, formatDuration, formatRelativeDate } from '../utils/format';
import { TrackThumbnail } from './TrackThumbnail';

interface HistoryPanelProps {
  user: User | null;
  authLoading: boolean;
  historyLoading: boolean;
  items: ConversionHistoryItem[];
  onSignIn: () => void;
  onReconvert: (item: ConversionHistoryItem) => void;
  onDownloadCached: (item: ConversionHistoryItem) => void;
  onRenameItem: (item: ConversionHistoryItem, newTitle: string) => Promise<void>;
  onArchiveItem: (item: ConversionHistoryItem) => Promise<void>;
  onDeleteItem: (item: ConversionHistoryItem) => Promise<void>;
  onCopyUrl: (url: string) => void;
}

type BitrateFilter = 'all' | BitrateOption;

export function HistoryPanel({
  user,
  authLoading,
  historyLoading,
  items,
  onSignIn,
  onReconvert,
  onDownloadCached,
  onRenameItem,
  onArchiveItem,
  onDeleteItem,
  onCopyUrl,
}: HistoryPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [bitrateFilter, setBitrateFilter] = useState<BitrateFilter>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (bitrateFilter !== 'all' && item.bitrate !== bitrateFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.author.toLowerCase().includes(q) ||
        item.videoId.toLowerCase().includes(q)
      );
    });
  }, [items, searchQuery, bitrateFilter]);

  const stats = useMemo(() => {
    const totalExports = items.length;
    const totalDurationSec = items.reduce((acc, item) => acc + (item.durationSeconds || 0), 0);
    const totalBytes = items.reduce((acc, item) => acc + (item.fileSizeBytes || 0), 0);
    const bitrateCounts = new Map<number, number>();
    for (const item of items) {
      bitrateCounts.set(item.bitrate, (bitrateCounts.get(item.bitrate) ?? 0) + 1);
    }
    let topBitrate: number | null = null;
    let maxCount = 0;
    for (const [br, count] of bitrateCounts.entries()) {
      if (count > maxCount) {
        maxCount = count;
        topBitrate = br;
      }
    }
    return { totalExports, totalDurationSec, totalBytes, topBitrate };
  }, [items]);

  const startEditing = (item: ConversionHistoryItem) => {
    if (item.status === 'archived') return;
    setEditingId(item.id);
    setDraftTitle(item.title);
  };

  const commitRename = async (item: ConversionHistoryItem) => {
    const clean = draftTitle.trim();
    if (!clean || clean === item.title) {
      setEditingId(null);
      return;
    }
    await onRenameItem(item, clean);
    setEditingId(null);
  };

  return (
    <section className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-50">
            Account Conversion History
          </h1>
          <p className="text-sm text-slate-400">
            {user
              ? `Synced to ${user.email}. Re-queue any previous YouTube export or rename archived tracks.`
              : 'Showing conversions from this browser session. Sign in with Google to save history permanently across devices.'}
          </p>
        </div>

        {!user && !authLoading && (
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <LogIn className="w-3.5 h-3.5" />
            Sign in with Google
          </button>
        )}
      </div>

      {/* Real Computed Summary Strip (Flat hairline dividers, no card-in-card nesting) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-[#13171D] border border-white/8 rounded-xl divide-y lg:divide-y-0 divide-x divide-white/8">
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Total Exports</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-100">
            {stats.totalExports}
          </p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Audio Encoded</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-100">
            {stats.totalDurationSec > 0 ? formatDuration(stats.totalDurationSec) : '0:00'}
          </p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Total MP3 Volume</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-slate-100">
            {stats.totalBytes > 0 ? formatBytes(stats.totalBytes) : '0 B'}
          </p>
        </div>
        <div className="p-5 space-y-1">
          <p className="text-xs text-slate-400">Top Export Bitrate</p>
          <p className="text-2xl font-mono font-semibold tabular-nums text-amber-400">
            {stats.topBitrate ? `${stats.topBitrate}k` : '—'}
          </p>
        </div>
      </div>

      {/* Search & Bitrate Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by track title or channel..."
            aria-label="Search conversion history"
            className="w-full h-10 pl-10 pr-4 bg-[#13171D] border border-white/10 rounded-lg text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400/70 transition-colors"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#13171D] border border-white/8 rounded-lg self-start sm:self-auto">
          {(['all', 320, 256, 192, 128] as BitrateFilter[]).map((br) => (
            <button
              key={String(br)}
              type="button"
              onClick={() => setBitrateFilter(br)}
              className={`px-3 py-1.5 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                bitrateFilter === br
                  ? 'bg-[#202733] text-amber-300 font-medium'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {br === 'all' ? 'All' : `${br}k`}
            </button>
          ))}
        </div>
      </div>

      {/* History Data Table */}
      {historyLoading ? (
        <div className="bg-[#13171D] border border-white/8 rounded-xl divide-y divide-white/[0.06]">
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="p-4 flex items-center gap-4">
              <div className="w-12 h-9 rounded-md bg-[#1D2430] animate-pulse shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-3.5 w-1/3 rounded bg-[#1D2430] animate-pulse" />
                <div className="h-3 w-1/4 rounded bg-[#181E27] animate-pulse" />
              </div>
              <div className="h-3.5 w-20 rounded bg-[#1D2430] animate-pulse" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-[#13171D] border border-white/8 rounded-xl p-12 text-center space-y-2">
          <p className="text-sm font-medium text-slate-200">
            {items.length === 0 ? 'No conversions recorded yet' : 'No matching history entries'}
          </p>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            {items.length === 0
              ? 'Completed MP3 conversions automatically appear here with bitrate, file size, and quick re-export actions.'
              : 'Try clearing your search query or bitrate filter.'}
          </p>
        </div>
      ) : (
        <div className="bg-[#13171D] border border-white/8 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/8 text-[11px] font-medium text-slate-400">
                  <th className="py-3 px-4">Track</th>
                  <th className="py-3 px-3 whitespace-nowrap">Export Spec</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Duration</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Size</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">Converted</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs">
                {filtered.map((item) => {
                  const isEditing = editingId === item.id;
                  const isArchived = item.status === 'archived';
                  return (
                    <tr key={item.id} className="hover:bg-white/[0.02] transition-colors">
                      {/* Track */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3 min-w-[240px] max-w-[380px]">
                          <TrackThumbnail
                            src={item.thumbnailUrl}
                            alt={item.title}
                            sourceType={item.sourceType}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            {isEditing ? (
                              <div className="flex items-center gap-1.5">
                                <input
                                  type="text"
                                  value={draftTitle}
                                  maxLength={180}
                                  onChange={(e) => setDraftTitle(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') void commitRename(item);
                                    if (e.key === 'Escape') setEditingId(null);
                                  }}
                                  autoFocus
                                  className="w-full px-2 py-1 text-xs bg-[#0B0D10] border border-amber-400/60 rounded text-slate-100 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => void commitRename(item)}
                                  aria-label="Save title"
                                  className="p-1 text-emerald-400 hover:bg-white/5 rounded"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  aria-label="Cancel rename"
                                  className="p-1 text-slate-400 hover:bg-white/5 rounded"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <p className="text-sm font-medium text-slate-100 truncate">
                                {item.title}
                              </p>
                            )}
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                              <span className="truncate max-w-[160px]">{item.author}</span>
                              {item.downloadCount > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">
                                    {item.downloadCount}{' '}
                                    {item.downloadCount === 1 ? 'download' : 'downloads'}
                                  </span>
                                </>
                              )}
                              {isArchived && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-slate-500">Archived</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Export Spec */}
                      <td className="py-3.5 px-3 whitespace-nowrap font-mono tabular-nums text-slate-300">
                        <span>{item.bitrate} kbps</span>
                        <span className="text-slate-600 mx-1.5" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-slate-400">
                          {item.sampleRate === 48000 ? '48 kHz' : '44.1 kHz'}
                        </span>
                        {item.normalize && (
                          <>
                            <span className="text-slate-600 mx-1.5" aria-hidden="true">
                              ·
                            </span>
                            <span className="text-amber-300/80">Norm</span>
                          </>
                        )}
                      </td>

                      {/* Duration */}
                      <td className="py-3.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-400">
                        {formatDuration(item.durationSeconds)}
                      </td>

                      {/* Size */}
                      <td className="py-3.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-300">
                        {formatBytes(item.fileSizeBytes)}
                      </td>

                      {/* Date */}
                      <td className="py-3.5 px-3 text-right whitespace-nowrap font-mono tabular-nums text-slate-400">
                        {formatRelativeDate(item.createdAtMs)}
                      </td>

                      {/* Actions */}
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {item.sessionDownloadUrl ? (
                            <button
                              type="button"
                              onClick={() => onDownloadCached(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-amber-400 text-slate-950 hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              MP3
                            </button>
                          ) : item.sourceType !== 'upload' ? (
                            <button
                              type="button"
                              onClick={() => onReconvert(item)}
                              title="Re-convert this YouTube link"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#1D2430] text-slate-200 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
                            >
                              <RotateCw className="w-3.5 h-3.5" />
                              Re-export
                            </button>
                          ) : null}

                          {item.sourceUrl.startsWith('https://') && (
                            <button
                              type="button"
                              onClick={() => onCopyUrl(item.sourceUrl)}
                              title="Copy YouTube URL"
                              aria-label="Copy YouTube URL"
                              className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                          )}

                          {user && !isArchived && (
                            <>
                              <button
                                type="button"
                                onClick={() => startEditing(item)}
                                title="Rename track"
                                aria-label="Rename track"
                                className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void onArchiveItem(item)}
                                title="Archive record (locks edits)"
                                aria-label="Archive record"
                                className="p-1.5 rounded-md text-slate-400 hover:text-amber-300 hover:bg-white/5 transition-colors"
                              >
                                <Archive className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => void onDeleteItem(item)}
                            title="Delete from history"
                            aria-label="Delete from history"
                            className="p-1.5 rounded-md text-slate-500 hover:text-rose-400 hover:bg-white/5 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
