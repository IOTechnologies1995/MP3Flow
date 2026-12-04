import type { User } from 'firebase/auth';
import {
  AudioLines,
  Clock,
  ListMusic,
  LogIn,
  LogOut,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  BitrateOption,
  ConcurrencyOption,
  SampleRateOption,
  UserPreferences,
  WorkspaceView,
} from '../types';

interface SidebarProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  queueCount: number;
  activeCount: number;
  historyCount: number;
  preferences: UserPreferences;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const BITRATES: BitrateOption[] = [128, 192, 256, 320];
const SAMPLE_RATES: SampleRateOption[] = [44100, 48000];
const CONCURRENCIES: ConcurrencyOption[] = [1, 2, 3];

export function Sidebar({
  activeView,
  onSelectView,
  queueCount,
  activeCount,
  historyCount,
  preferences,
  onUpdatePreferences,
  user,
  authLoading,
  onSignIn,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: {
    id: WorkspaceView;
    label: string;
    icon: typeof AudioLines;
    count?: number;
    subCount?: string;
  }[] = [
    { id: 'converter', label: 'Converter', icon: AudioLines },
    {
      id: 'queue',
      label: 'Batch Queue',
      icon: ListMusic,
      count: queueCount,
      subCount: activeCount > 0 ? `${activeCount} active` : undefined,
    },
    { id: 'history', label: 'History', icon: Clock, count: historyCount },
  ];

  const handleNav = (view: WorkspaceView) => {
    onSelectView(view);
    onCloseMobile();
  };

  const content = (
    <div className="flex flex-col h-full bg-[#101318] border-r border-white/8 select-none">
      {/* Brand Header */}
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/8">
        <button
          type="button"
          onClick={() => handleNav('converter')}
          className="text-lg font-bold tracking-tight text-slate-100 hover:text-amber-300 transition-colors whitespace-nowrap shrink-0"
        >
          MP3Flow
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation"
          className="lg:hidden p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary Workspace Navigation */}
      <nav className="p-3 space-y-1" aria-label="Workspace navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#1A2029] text-slate-50'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.03]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <Icon
                  className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber-400' : 'text-slate-500'}`}
                />
                <span>{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span className="font-mono text-xs tabular-nums text-slate-400">
                  {item.subCount ? item.subCount : item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Divider */}
      <div className="mx-4 my-2 border-t border-white/8" />

      {/* Default Export Preferences */}
      <div className="px-4 py-3 space-y-4 flex-1 overflow-y-auto">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
          <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500" />
          <span>Default Export Settings</span>
        </div>

        {/* Default Bitrate */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Bitrate</span>
            <span className="font-mono tabular-nums text-amber-400">
              {preferences.defaultBitrate} kbps
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1 p-1 bg-[#0B0D10] rounded-lg border border-white/8">
            {BITRATES.map((br) => (
              <button
                key={br}
                type="button"
                onClick={() => onUpdatePreferences({ defaultBitrate: br })}
                className={`py-1.5 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                  preferences.defaultBitrate === br
                    ? 'bg-[#1D2430] text-amber-300 font-medium'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {br}
              </button>
            ))}
          </div>
        </div>

        {/* Sample Rate */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Sample Rate</span>
            <span className="font-mono tabular-nums text-slate-300">
              {preferences.defaultSampleRate === 48000 ? '48 kHz' : '44.1 kHz'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0D10] rounded-lg border border-white/8">
            {SAMPLE_RATES.map((sr) => (
              <button
                key={sr}
                type="button"
                onClick={() => onUpdatePreferences({ defaultSampleRate: sr })}
                className={`py-1.5 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                  preferences.defaultSampleRate === sr
                    ? 'bg-[#1D2430] text-slate-100 font-medium'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {sr === 48000 ? '48.0 kHz' : '44.1 kHz'}
              </button>
            ))}
          </div>
        </div>

        {/* Parallel Batch Jobs */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-400">Batch Parallelism</span>
            <span className="font-mono tabular-nums text-slate-300">
              {preferences.maxConcurrency} {preferences.maxConcurrency === 1 ? 'job' : 'jobs'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B0D10] rounded-lg border border-white/8">
            {CONCURRENCIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => onUpdatePreferences({ maxConcurrency: c })}
                className={`py-1.5 text-xs font-mono tabular-nums rounded-md transition-colors whitespace-nowrap ${
                  preferences.maxConcurrency === c
                    ? 'bg-[#1D2430] text-slate-100 font-medium'
                    : 'text-slate-500 hover:text-slate-300'
                }`}
              >
                {c}x
              </button>
            ))}
          </div>
        </div>

        {/* Loudness Normalize Toggle */}
        <div className="flex items-center justify-between pt-1">
          <div>
            <p className="text-xs font-medium text-slate-300">Loudness Normalize</p>
            <p className="text-[11px] text-slate-500">EBU R128 (-14 LUFS)</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.normalizeAudio}
            aria-label="Toggle EBU R128 loudness normalization"
            onClick={() => onUpdatePreferences({ normalizeAudio: !preferences.normalizeAudio })}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 ${
              preferences.normalizeAudio ? 'bg-amber-500' : 'bg-[#232A35]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-slate-950 transition-transform ${
                preferences.normalizeAudio ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Account Footer Block */}
      <div className="p-4 border-t border-white/8">
        {authLoading ? (
          <div className="h-10 rounded-lg bg-[#161B22] animate-pulse" />
        ) : user ? (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-200 truncate">
                {user.displayName || 'MP3Flow Member'}
              </p>
              <p className="text-[11px] text-slate-500 truncate">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5 transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-xs text-slate-400 leading-snug">
              Sign in to sync your export history and default bitrate settings.
            </p>
            <button
              type="button"
              onClick={onSignIn}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-[#1A2029] text-slate-100 border border-white/10 hover:border-amber-500/40 hover:text-amber-300 transition-colors whitespace-nowrap"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in with Google
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0">{content}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] h-full">{content}</aside>
        </div>
      )}
    </>
  );
}
