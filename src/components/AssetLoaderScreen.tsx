import React from 'react';
import { RefreshCw, AlertTriangle, HardDrive } from 'lucide-react';
import {
  formatBytesHuman,
  type StorageEngineMode,
  type SyncProgress,
  type SyncSource,
} from '../game/assetDownloader.ts';

interface AssetLoaderScreenProps {
  progress: SyncProgress;
  onRetry?: () => void;
  onContinueOffline?: () => void;
}

function sourceLabelKa(source: SyncSource): string {
  if (source === 'cache') return 'ლოკალური დისკი';
  if (source === 'github') return 'GitHub რეზერვი';
  if (source === 'hybrid') return 'სერვერი + GitHub';
  return 'სერვერი';
}

function storageLabelKa(mode: StorageEngineMode): string {
  if (mode === 'desktop-disk') return 'მყარი დისკი';
  return mode === 'opfs+cache' ? 'OPFS დისკი' : 'ლოკალური ქეში';
}

function formatSpeedKa(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  if (bytesPerSec >= 1024 * 1024) {
    return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/წმ`;
  }
  return `${Math.round(bytesPerSec / 1024)} KB/წმ`;
}

function formatEtaKa(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return '';
  if (seconds < 60) return `~${Math.ceil(seconds)} წმ`;
  const mins = Math.floor(seconds / 60);
  const remSec = Math.ceil(seconds % 60);
  return remSec > 0 ? `~${mins} წთ ${remSec} წმ` : `~${mins} წთ`;
}

export const AssetLoaderScreen: React.FC<AssetLoaderScreenProps> = ({
  progress,
  onRetry,
  onContinueOffline,
}) => {
  const isDelta = Boolean(progress.isDeltaUpdate);
  const displayDownloadedBytes = isDelta
    ? (progress.deltaDownloadedBytes ?? 0)
    : progress.downloadedBytes;
  const displayTotalBytes = isDelta
    ? (progress.deltaTotalBytes ?? 0)
    : progress.totalBytes;
  const displayCompletedFiles = isDelta
    ? (progress.deltaCompletedFiles ?? 0)
    : progress.completedFiles;
  const displayTotalFiles = isDelta
    ? (progress.deltaTotalFiles ?? 0)
    : progress.totalFiles;

  const downloadedStr = formatBytesHuman(displayDownloadedBytes);
  const totalStr = formatBytesHuman(displayTotalBytes);
  const clampedPct = Math.max(
    0,
    Math.min(100, Math.round(progress.progressPercent)),
  );
  const speedText = formatSpeedKa(progress.bytesPerSec);
  const etaText = formatEtaKa(progress.etaSeconds);
  const unchangedCount = progress.unchangedFiles ?? progress.resumedFiles ?? 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B241E] text-[#F2E9D8] p-4 sm:p-6 select-none">
      <div
        className="fixed inset-0 pointer-events-none opacity-45"
        style={{
          background:
            'radial-gradient(circle at 50% 30%, #2D3D31 0%, #1B241E 58%, #121713 100%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md bg-[#24201B] border border-[#DAC8A8]/20 rounded-xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-16 h-16 rounded-xl overflow-hidden border border-[#C89B3C]/45 bg-[#1B241E]">
            <img
              src="/pwa-192x192.png"
              alt="ფეოდალები"
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>

          <div className="space-y-1">
            <h2
              className="font-display text-2xl font-bold text-[#F2E9D8]"
              style={{ textWrap: 'balance' }}
            >
              ფეოდალები
            </h2>
            <p className="text-xs text-[#B8AA92]">
              {isDelta
                ? 'მხოლოდ ახალი და განახლებული რესურსების ჩამოტვირთვა'
                : 'ლოკალური დისკის რესურსების სინქრონიზაცია'}
            </p>
          </div>
        </div>

        {progress.hasError ? (
          <div className="space-y-4">
            <div className="p-3.5 rounded-lg bg-[#4A1C24]/70 border border-[#9E2A2B] text-xs text-[#F2E9D8] flex items-start gap-2.5 leading-relaxed">
              {progress.insufficientSpace ? (
                <HardDrive className="w-4 h-4 text-[#C89B3C] shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#C89B3C] shrink-0 mt-0.5" />
              )}
              <div className="space-y-1.5 min-w-0">
                <div className="font-semibold text-[#F2E9D8]">
                  {progress.statusText}
                </div>
                <div className="text-[#E6DAC4]">
                  {progress.errorMessage}
                </div>
                {progress.insufficientSpace &&
                  progress.requiredBytes != null &&
                  progress.availableBytes != null && (
                    <div className="pt-1 font-numeric tabular-nums text-[11px] text-[#C89B3C]">
                      საჭიროა: {formatBytesHuman(progress.requiredBytes)} · თავისუფალია:{' '}
                      {formatBytesHuman(progress.availableBytes)}
                    </div>
                  )}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {onRetry && (
                <button
                  type="button"
                  onClick={onRetry}
                  className="w-full min-h-[48px] py-3 px-4 rounded-lg bg-[#9E2A2B] hover:bg-[#B43435] text-[#F2E9D8] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-4 h-4 shrink-0" />
                  <span>თავიდან ცდა</span>
                </button>
              )}
              {progress.canContinueOffline && onContinueOffline && (
                <button
                  type="button"
                  onClick={onContinueOffline}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-[#2E2923] hover:bg-[#3A342C] text-[#F2E9D8] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  გაგრძელება ძველი დისკის ფაილებით
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-[#F2E9D8] truncate">{progress.statusText}</span>
              <span className="font-numeric tabular-nums text-[#C89B3C] font-semibold shrink-0">
                {clampedPct}%
              </span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-[#151814] border border-[#DAC8A8]/15 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#9E2A2B] to-[#C89B3C] transition-[width] duration-150 ease-out"
                style={{ width: `${clampedPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#B8AA92] font-numeric tabular-nums">
              <span>
                {displayTotalBytes > 0
                  ? `${downloadedStr} / ${totalStr}`
                  : 'მანიფესტის წაკითხვა...'}
              </span>
              <span>
                {displayTotalFiles > 0
                  ? `${displayCompletedFiles} / ${displayTotalFiles} ფაილი`
                  : '—'}
              </span>
            </div>

            {(speedText || etaText || unchangedCount > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#B8AA92] font-numeric tabular-nums">
                <span>
                  {speedText
                    ? `${speedText}${etaText ? ` · დარჩა ${etaText}` : ''}`
                    : unchangedCount > 0
                      ? `უცვლელი გამოტოვებულია: ${unchangedCount} ფაილი`
                      : ''}
                </span>
                <span className="text-[#C89B3C]/90">
                  {storageLabelKa(progress.storageMode)}
                </span>
              </div>
            )}

            <div className="pt-3 border-t border-[#DAC8A8]/12 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] text-[#B8AA92]">
              <span>წყარო: {sourceLabelKa(progress.activeSource)}</span>
              <span aria-hidden="true">·</span>
              <span>{storageLabelKa(progress.storageMode)}</span>
              {isDelta && unchangedCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-numeric tabular-nums">
                    უცვლელი: {unchangedCount}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-numeric tabular-nums">v{progress.version}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
