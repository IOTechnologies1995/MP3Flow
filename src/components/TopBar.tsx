import type { User } from 'firebase/auth';
import { LogIn, LogOut, Menu } from 'lucide-react';
import type { WorkspaceView } from '../types';

interface TopBarProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenMobileNav: () => void;
}

const VIEW_TITLES: Record<WorkspaceView, string> = {
  converter: 'Converter',
  queue: 'Batch Queue',
  history: 'History',
};

export function TopBar({
  activeView,
  onSelectView,
  user,
  authLoading,
  onSignIn,
  onSignOut,
  onOpenMobileNav,
}: TopBarProps) {
  return (
    <header className="h-16 px-4 sm:px-8 border-b border-white/8 bg-[#0B0D10]/95 backdrop-blur-sm sticky top-0 z-30 flex items-center justify-between gap-8">
      {/* Zone 1: Single-line workspace breadcrumb / brand */}
      <div className="flex items-center gap-3 min-w-0 shrink-0">
        <button
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open menu"
          className="lg:hidden p-2 -ml-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/5"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="flex items-center gap-2 text-sm whitespace-nowrap shrink-0">
          <span className="font-semibold text-slate-100 lg:text-slate-400 lg:font-medium">
            MP3Flow
          </span>
          <span className="text-slate-600" aria-hidden="true">
            /
          </span>
          <span className="font-medium text-slate-100">{VIEW_TITLES[activeView]}</span>
        </div>
      </div>

      {/* Zone 2: Clean single-line text nav links */}
      <nav
        className="hidden md:flex items-center gap-7 text-sm font-medium"
        aria-label="Primary sections"
      >
        {(['converter', 'queue', 'history'] as WorkspaceView[]).map((view) => {
          const active = activeView === view;
          return (
            <button
              key={view}
              type="button"
              onClick={() => onSelectView(view)}
              className={`py-5 -my-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'border-amber-400 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              {VIEW_TITLES[view]}
            </button>
          );
        })}
      </nav>

      {/* Zone 3: 1 primary action */}
      <div className="flex items-center shrink-0">
        {authLoading ? (
          <div className="w-28 h-9 rounded-lg bg-[#161B22] animate-pulse" />
        ) : user ? (
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#151A22] border border-white/10 rounded-lg hover:border-white/20 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <span className="max-w-[140px] truncate">{user.displayName || user.email}</span>
            <LogOut className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 transition-colors whitespace-nowrap shrink-0"
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" />
            Sign in
          </button>
        )}
      </div>
    </header>
  );
}
