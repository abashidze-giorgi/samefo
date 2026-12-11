import React, { useEffect, useState } from 'react';
import { Download, RefreshCw, RotateCcw, Sparkles, X } from 'lucide-react';
import {
  applyAppUpdate,
  dismissAppUpdateBanner,
  getAppUpdateState,
  subscribeAppUpdate,
  type AppUpdateState,
} from '../game/appUpdater.ts';
import { getDesktopBridge } from '../desktop/desktopBridge.ts';
import type { DesktopAutoUpdateState } from '../desktop/types.ts';
import { formatBytesHuman } from '../game/assetDownloader.ts';

export const AppUpdateBanner: React.FC = () => {
  const desktop = getDesktopBridge();

  const [updateState, setUpdateState] = useState<AppUpdateState>(() =>
    getAppUpdateState(),
  );
  const [desktopUpdate, setDesktopUpdate] =
    useState<DesktopAutoUpdateState | null>(null);
  const [desktopDismissed, setDesktopDismissed] = useState(false);

  useEffect(() => {
    if (desktop) {
      let active = true;
      void desktop
        .getAutoUpdateState()
        .then((s) => {
          if (active) setDesktopUpdate(s);
        })
        .catch(() => {});
      const unsubscribe = desktop.onAutoUpdateState((next) => {
        setDesktopUpdate(next);
        if (next.status === 'downloaded' || next.status === 'downloading') {
          setDesktopDismissed(false);
        }
      });
      return () => {
        active = false;
        unsubscribe();
      };
    }

    return subscribeAppUpdate(setUpdateState);
  }, [desktop]);

  // Electron Desktop Native Auto-Update Banner
  if (desktop) {
    if (
      !desktopUpdate ||
      desktopDismissed ||
      (desktopUpdate.status !== 'downloading' &&
        desktopUpdate.status !== 'downloaded' &&
        desktopUpdate.status !== 'installing')
    ) {
      return null;
    }

    const isDownloading = desktopUpdate.status === 'downloading';
    const isInstalling = desktopUpdate.status === 'installing';
    const pct = Math.max(0, Math.min(100, Math.round(desktopUpdate.downloadPercent)));

    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[70] w-80 sm:w-96 max-w-[calc(100vw-2rem)] rounded-lg bg-[#24201B]/95 border border-[#C89B3C]/65 px-4 py-3 text-[#F2E9D8] shadow-2xl backdrop-blur-sm space-y-2.5"
      >
        <div className="flex items-start gap-3">
          {isDownloading ? (
            <Download className="w-4 h-4 text-[#C89B3C] shrink-0 mt-0.5" />
          ) : (
            <RotateCcw className="w-4 h-4 text-[#C89B3C] shrink-0 mt-0.5" />
          )}

          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-xs font-semibold text-[#F2E9D8]">
              {isDownloading
                ? `ახალი ვერსია იტვირთება${desktopUpdate.latestVersion ? ` (v${desktopUpdate.latestVersion})` : ''}`
                : isInstalling
                  ? 'მიმდინარეობს განახლება...'
                  : `განახლება მზადაა${desktopUpdate.latestVersion ? ` (v${desktopUpdate.latestVersion})` : ''}`}
            </div>
            <div className="text-[11px] text-[#B8AA92] font-numeric">
              {isDownloading ? (
                <>
                  <span>{pct}%</span>
                  {desktopUpdate.totalBytes > 0 && (
                    <>
                      <span> · </span>
                      <span>
                        {formatBytesHuman(desktopUpdate.downloadedBytes)} /{' '}
                        {formatBytesHuman(desktopUpdate.totalBytes)}
                      </span>
                    </>
                  )}
                </>
              ) : isInstalling ? (
                'ინსტალერი გაეშვა — აპლიკაცია ავტომატურად განახლდება'
              ) : (
                'დააჭირეთ განახლებას — აპი განახლდება და თავად გაიხსნება'
              )}
            </div>
          </div>

          {!isInstalling && (
            <button
              type="button"
              onClick={() => setDesktopDismissed(true)}
              aria-label="განახლების შეტყობინების დახურვა"
              className="p-1 rounded text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#3A342C]/60 transition-colors cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {isDownloading && (
          <div className="h-1.5 w-full rounded-full bg-[#1B241E] overflow-hidden">
            <div
              className="h-full bg-[#C89B3C] transition-all duration-200"
              style={{ width: `${Math.max(4, pct)}%` }}
            />
          </div>
        )}

        {desktopUpdate.status === 'downloaded' && (
          <button
            type="button"
            onClick={() => void desktop.installDownloadedUpdate()}
            className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold bg-[#9E2A2B] hover:bg-[#B43435] border border-[#C89B3C]/50 text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className="w-3.5 h-3.5 shrink-0" />
            <span>განახლება და გადატვირთვა</span>
          </button>
        )}
      </div>
    );
  }

  // Browser / PWA Update Banner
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
