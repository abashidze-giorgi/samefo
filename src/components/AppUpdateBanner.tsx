import React, { useEffect, useState } from 'react';
import { RefreshCw, Sparkles, X } from 'lucide-react';
import {
  applyAppUpdate,
  dismissAppUpdateBanner,
  getAppUpdateState,
  subscribeAppUpdate,
  type AppUpdateState,
} from '../game/appUpdater.ts';

export const AppUpdateBanner: React.FC = () => {
  const [updateState, setUpdateState] = useState<AppUpdateState>(() =>
    getAppUpdateState(),
  );

  useEffect(() => {
    return subscribeAppUpdate(setUpdateState);
  }, []);

  if (!updateState.updateAvailable || updateState.dismissed) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[70] max-w-sm rounded-lg bg-[#24201B]/95 border border-[#C89B3C]/65 px-4 py-3 text-[#F2E9D8] shadow-2xl backdrop-blur-sm flex items-center gap-3"
    >
      <Sparkles className="w-4 h-4 text-[#C89B3C] shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-xs font-semibold text-[#F2E9D8]">
          ხელმისაწვდომია ახალი ვერსია
        </div>
        <div className="text-[11px] text-[#B8AA92] font-numeric truncate">
          {updateState.remoteBuildId
            ? `ვერსია ${updateState.remoteBuildId}`
            : 'სერვერზე აიტვირთა განახლებული ბილდი'}
        </div>
      </div>
      <button
        type="button"
        disabled={updateState.isUpdating}
        onClick={() => void applyAppUpdate()}
        className="inline-flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold bg-[#9E2A2B] hover:bg-[#B43435] border border-[#C89B3C]/50 text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60 shrink-0"
      >
        <RefreshCw
          className={`w-3.5 h-3.5 shrink-0 ${updateState.isUpdating ? 'animate-spin' : ''}`}
        />
        <span>{updateState.isUpdating ? 'განახლება...' : 'განახლება'}</span>
      </button>
      <button
        type="button"
        onClick={dismissAppUpdateBanner}
        aria-label="განახლების შეტყობინების დახურვა"
        className="p-1 rounded text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#3A342C]/60 transition-colors cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
