import React, { useState } from 'react';
import {
  Cloud,
  Globe,
  HardDrive,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import type { VaultBackupEntry } from '../firebase/estateBackupVault.ts';

interface EstateRecoveryModalProps {
  open: boolean;
  sectorName: string;
  reasonMessage: string;
  backups: VaultBackupEntry[];
  loadingBackups: boolean;
  restoringBackup: boolean;
  onRetryCloud: () => void;
  onRestoreBackup: (entry: VaultBackupEntry) => void;
  onGoToGlobalMap: () => void;
  onConfirmFreshStart: () => void;
}

function formatBackupTime(ts: number): string {
  if (!ts || !Number.isFinite(ts)) return 'უცნობი დრო';
  try {
    return new Date(ts).toLocaleString('ka-GE', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toLocaleTimeString();
  }
}

function getBackupSourceLabel(entry: VaultBackupEntry, localIdx: number): string {
  if (entry.source === 'cloud_backup') return 'ღრუბლის ბექაფი';
  if (entry.source === 'cloud_primary') return 'ღრუბლის შენახვა';
  if (entry.source === 'local_storage') return 'ბრაუზერის ასლი';
  return `ლოკალური ასლი #${localIdx}`;
}

export const EstateRecoveryModal: React.FC<EstateRecoveryModalProps> = ({
  open,
  sectorName,
  reasonMessage,
  backups,
  loadingBackups,
  restoringBackup,
  onRetryCloud,
  onRestoreBackup,
  onGoToGlobalMap,
  onConfirmFreshStart,
}) => {
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  if (!open) return null;

  let localCounter = 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C0A08]/92 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="estate-recovery-title"
    >
      <div className="w-full max-w-md max-h-[90vh] flex flex-col bg-[#201C17] border border-[#C89B3C]/45 rounded-xl shadow-[0_24px_64px_rgba(0,0,0,0.85)] text-[#F2E9D8] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#DAC8A8]/15 bg-[#181410] shrink-0">
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 text-[#F59E0B] shrink-0 mt-0.5" />
            <div className="min-w-0">
              <h2
                id="estate-recovery-title"
                className="font-display text-base font-bold text-[#FEF3C7] tracking-wide"
              >
                სამფლობელოს აღდგენა შეჩერდა
              </h2>
              <p className="text-xs text-[#B8AA92] mt-1 truncate">
                {sectorName}
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="rounded-lg border border-[#D97706]/40 bg-[#78350F]/25 px-3.5 py-3 text-xs text-[#FDE68A] leading-relaxed">
            <p className="font-semibold text-[#FEF3C7]">
              ცარიელი რუკის ჩართვა დაბლოკილია მონაცემების დასაცავად
            </p>
            <p className="mt-1 text-[#FDE68A]/90">
              {reasonMessage}
            </p>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#DAC8A8]">
              ხელმისაწვდომი სარეზერვო ასლები
            </span>
            <button
              type="button"
              disabled={loadingBackups || restoringBackup}
              onClick={onRetryCloud}
              className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1B1814] hover:bg-[#2E2923] border border-[#C89B3C]/35 text-xs font-semibold text-[#F7E7B8] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#C89B3C] ${loadingBackups ? 'animate-spin' : ''}`}
              />
              <span>ღრუბლიდან ხელახლა ცდა</span>
            </button>
          </div>

          {/* Ranked Backup List */}
          <div className="space-y-2 max-h-60 overflow-y-auto pr-0.5">
            {loadingBackups && backups.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#B8AA92]">
                მიმდინარეობს ღრუბლისა და ლოკალური ასლების შემოწმება...
              </div>
            ) : backups.length === 0 ? (
              <div className="rounded-lg border border-[#DAC8A8]/15 bg-[#161310] p-4 text-center text-xs text-[#B8AA92] leading-relaxed">
                ამ მოწყობილობაზე ან ღრუბელში სარეზერვო ასლი ვერ მოიძებნა. სცადეთ
                „ღრუბლიდან ხელახლა ცდა“ ან შეამოწმეთ სექტორი გლობალურ რუკაზე.
              </div>
            ) : (
              backups.slice(0, 7).map((entry) => {
                const isCloud =
                  entry.source === 'cloud_backup' ||
                  entry.source === 'cloud_primary';
                if (entry.source === 'local_vault') {
                  localCounter += 1;
                }
                const sourceLabel = getBackupSourceLabel(entry, localCounter);
                return (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#DAC8A8]/18 bg-[#181410] px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs font-semibold text-[#F7E7B8]">
                        {isCloud ? (
                          <Cloud className="w-3.5 h-3.5 text-[#7DD3FC] shrink-0" />
                        ) : (
                          <HardDrive className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
                        )}
                        <span className="truncate">{sourceLabel}</span>
                      </div>
                      <div className="text-[11px] text-[#B8AA92] mt-1 truncate font-numeric tabular-nums">
                        {formatBackupTime(entry.savedAtMs)} ·{' '}
                        {entry.metrics.buildingsCount} შენობა ·{' '}
                        {entry.metrics.unitsCount} იუნიტი
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={restoringBackup}
                      onClick={() => onRestoreBackup(entry)}
                      className="min-h-[44px] shrink-0 px-3.5 py-2 rounded-lg bg-[#C89B3C]/22 hover:bg-[#C89B3C]/35 border border-[#C89B3C]/55 text-xs font-semibold text-[#F7E7B8] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>{restoringBackup ? 'აღდგება...' : 'აღდგენა'}</span>
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-[#DAC8A8]/15 bg-[#181410] space-y-2.5 shrink-0">
          <button
            type="button"
            disabled={restoringBackup}
            onClick={onGoToGlobalMap}
            className="w-full min-h-[44px] px-4 py-2 rounded-lg bg-[#1B1814] hover:bg-[#2E2923] border border-[#DAC8A8]/25 text-xs font-semibold text-[#F2E9D8] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Globe className="w-4 h-4 text-[#C89B3C] shrink-0" />
            <span>გლობალურ რუკაზე გადასვლა</span>
          </button>

          {!confirmResetOpen ? (
            <button
              type="button"
              disabled={restoringBackup}
              onClick={() => setConfirmResetOpen(true)}
              className="w-full min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium text-[#B8AA92] hover:text-[#FECACA] hover:bg-[#7F1D1D]/25 transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>ახალი საწყისი მამულის დაწყება</span>
            </button>
          ) : (
            <div className="rounded-lg border border-[#EF4444]/40 bg-[#7F1D1D]/25 p-3 space-y-2">
              <p className="text-[11px] text-[#FECACA] text-center leading-relaxed">
                დარწმუნებული ხართ? ახალი სექტორი დაიწყება ნულიდან და ძველი დაცვა მოიხსნება.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmResetOpen(false)}
                  className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#24201B] hover:bg-[#2E2923] border border-[#DAC8A8]/20 text-xs font-semibold text-[#F2E9D8] cursor-pointer"
                >
                  გაუქმება
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmResetOpen(false);
                    onConfirmFreshStart();
                  }}
                  className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#991B1B] hover:bg-[#B91C1C] border border-[#FCA5A5]/60 text-xs font-semibold text-white cursor-pointer"
                >
                  დაწყება
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
