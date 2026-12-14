import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Cloud,
  Crown,
  HardDrive,
  History,
  Home,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Swords,
  Wrench,
  X,
} from 'lucide-react';
import type { VaultBackupEntry } from '../firebase/estateBackupVault.ts';

interface GameMenuModalProps {
  open: boolean;
  isAdmin: boolean;
  mode: 'play' | 'editor';
  isRaiding: boolean;
  savingEstate: boolean;
  overwriteProtectionActive?: boolean;
  backups?: VaultBackupEntry[];
  loadingBackups?: boolean;
  restoringBackup?: boolean;
  allianceLabel: string;
  onClose: () => void;
  onOpenIdentityModal: () => void;
  onOpenSettings: () => void;
  onToggleEditor: () => void;
  onSaveEstateNow: () => void;
  onRefreshBackups?: () => void;
  onRestoreBackup?: (entry: VaultBackupEntry) => void;
  onExitToTitle: () => void;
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
  return `ლოკალური #${localIdx}`;
}

export const GameMenuModal: React.FC<GameMenuModalProps> = ({
  open,
  isAdmin,
  mode,
  isRaiding,
  savingEstate,
  overwriteProtectionActive = false,
  backups = [],
  loadingBackups = false,
  restoringBackup = false,
  allianceLabel,
  onClose,
  onOpenIdentityModal,
  onOpenSettings,
  onToggleEditor,
  onSaveEstateNow,
  onRefreshBackups,
  onRestoreBackup,
  onExitToTitle,
}) => {
  const [backupsOpen, setBackupsOpen] = useState(false);

  if (!open) return null;

  const showBackupsList = backupsOpen || overwriteProtectionActive;
  let localCounter = 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="game-menu-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm max-h-[90vh] flex flex-col bg-[#24201B] border border-[#C89B3C]/40 rounded-xl shadow-[0_20px_48px_rgba(0,0,0,0.8)] text-[#F2E9D8] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#DAC8A8]/15 bg-[#1D1915] shrink-0">
          <div className="min-w-0">
            <h2
              id="game-menu-title"
              className="font-display text-base font-bold tracking-wide text-[#F2E9D8]"
            >
              მენიუ
            </h2>
            <p className="text-[11px] text-[#B8AA92]">
              Esc — გახსნა / დახურვა
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="მენიუს დახურვა"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Actions */}
        <div className="p-4 space-y-2.5 overflow-y-auto">
          {overwriteProtectionActive && (
            <div className="rounded-lg border border-[#D97706]/60 bg-[#78350F]/35 px-3 py-2.5 text-xs text-[#FDE68A] flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-[#FBBF24] shrink-0 mt-0.5" />
              <div className="min-w-0 leading-relaxed">
                <p className="font-semibold text-[#FEF3C7]">
                  ცარიელი გადაწერა დაბლოკილია
                </p>
                <p className="text-[11px] text-[#FDE68A]/90 mt-0.5">
                  სამფლობელოს ძველი შენობები დაცულია. აღადგინეთ ქვემოთ არსებული სარეზერვო ასლიდან.
                </p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onOpenIdentityModal}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-[#1B1814] hover:bg-[#2E2923] border border-[#C89B3C]/35 text-sm font-semibold text-[#F7E7B8] flex items-center justify-between gap-3 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-2.5 shrink-0">
              <Crown className="w-4 h-4 text-[#C89B3C] shrink-0" />
              <span>ალიანსი და სამეფო</span>
            </span>
            <span className="text-[11px] font-normal text-[#B8AA92] truncate">
              {allianceLabel}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-[#1B1814] hover:bg-[#2E2923] border border-[#DAC8A8]/22 text-sm font-semibold text-[#F2E9D8] flex items-center justify-between gap-3 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-2.5">
              <SlidersHorizontal className="w-4 h-4 text-[#C89B3C] shrink-0" />
              <span>პარამეტრები</span>
            </span>
            <span className="text-[11px] font-normal text-[#B8AA92]">
              ხმა · გრაფიკა · მეხსიერება
            </span>
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={onToggleEditor}
              className={`w-full min-h-[46px] px-4 py-2.5 rounded-lg border text-sm font-semibold flex items-center justify-between gap-3 transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'editor'
                  ? 'bg-[#C89B3C]/18 hover:bg-[#C89B3C]/28 border-[#C89B3C]/65 text-[#F7E7B8]'
                  : 'bg-[#1B1814] hover:bg-[#2E2923] border-[#DAC8A8]/22 text-[#F2E9D8]'
              }`}
            >
              <span className="flex items-center gap-2.5">
                {mode === 'editor' ? (
                  <Swords className="w-4 h-4 text-[#C89B3C] shrink-0" />
                ) : (
                  <Wrench className="w-4 h-4 text-[#C89B3C] shrink-0" />
                )}
                <span>
                  {mode === 'editor' ? 'თამაშში დაბრუნება' : 'რედაქტორი'}
                </span>
              </span>
              <span className="text-[11px] font-normal text-[#B8AA92]">
                {mode === 'editor' ? 'აქტიურია' : 'რუკა და ბალანსი'}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled={isRaiding || savingEstate || overwriteProtectionActive}
            onClick={onSaveEstateNow}
            title={
              overwriteProtectionActive
                ? 'ცარიელი მდგომარეობის შენახვა დაბლოკილია — ჯერ აღადგინეთ სარეზერვო ასლი'
                : isRaiding
                  ? 'ლაშქრობის დროს საკუთარი მამულის შენახვა გამორთულია'
                  : 'სამფლობელოს შენახვა (ბრაუზერი + ღრუბელი)'
            }
            className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-[#1B1814] hover:bg-[#2E2923] border border-[#DAC8A8]/22 text-sm font-semibold text-[#F2E9D8] flex items-center justify-between gap-3 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <span className="flex items-center gap-2.5">
              <Save className="w-4 h-4 text-[#C89B3C] shrink-0" />
              <span>{savingEstate ? 'ინახება...' : 'შენახვა'}</span>
            </span>
            <span className="text-[11px] font-normal text-[#B8AA92]">
              {overwriteProtectionActive
                ? 'დაბლოკილია'
                : isRaiding
                  ? 'ლაშქრობისას დაცულია'
                  : 'ლოკალური + ღრუბელი'}
            </span>
          </button>

          {/* Backups (5 IndexedDB rolling slots + Firestore cloud backup) */}
          <div className="rounded-lg border border-[#DAC8A8]/20 bg-[#1B1814] overflow-hidden">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  const next = !backupsOpen;
                  setBackupsOpen(next);
                  if (next && onRefreshBackups) onRefreshBackups();
                }}
                className="flex-1 min-h-[44px] px-4 py-2 text-sm font-semibold text-[#F2E9D8] hover:bg-[#2E2923] flex items-center justify-between gap-2 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <History className="w-4 h-4 text-[#C89B3C] shrink-0" />
                  <span>სარეზერვო ასლები</span>
                </span>
                <span className="flex items-center gap-1.5 text-[11px] font-normal text-[#B8AA92]">
                  <span>{backups.length > 0 ? `${backups.length} ასლი` : 'არქივი'}</span>
                  {showBackupsList ? (
                    <ChevronUp className="w-4 h-4 text-[#C89B3C]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#B8AA92]" />
                  )}
                </span>
              </button>
              {showBackupsList && onRefreshBackups && (
                <button
                  type="button"
                  disabled={loadingBackups}
                  onClick={onRefreshBackups}
                  title="ასლების განახლება"
                  className="min-w-[38px] min-h-[44px] flex items-center justify-center border-l border-[#DAC8A8]/12 text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${loadingBackups ? 'animate-spin' : ''}`}
                  />
                </button>
              )}
            </div>

            {showBackupsList && (
              <div className="border-t border-[#DAC8A8]/12 p-2.5 space-y-1.5 bg-[#161310] max-h-52 overflow-y-auto">
                {loadingBackups && backups.length === 0 ? (
                  <p className="text-[11px] text-[#B8AA92] text-center py-2">
                    იტვირთება სარეზერვო ასლები...
                  </p>
                ) : backups.length === 0 ? (
                  <p className="text-[11px] text-[#B8AA92] text-center py-2">
                    სარეზერვო ასლები ჯერ არ არის შენახული.
                  </p>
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
                        className="flex items-center justify-between gap-2 rounded-md border border-[#DAC8A8]/14 bg-[#201C17] px-2.5 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#F7E7B8]">
                            {isCloud ? (
                              <Cloud className="w-3.5 h-3.5 text-[#7DD3FC] shrink-0" />
                            ) : (
                              <HardDrive className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
                            )}
                            <span className="truncate">{sourceLabel}</span>
                          </div>
                          <div className="text-[10px] text-[#B8AA92] mt-0.5 truncate">
                            {formatBackupTime(entry.savedAtMs)} ·{' '}
                            {entry.metrics.buildingsCount} შენობა ·{' '}
                            {entry.metrics.unitsCount} იუნიტი
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isRaiding || restoringBackup || !onRestoreBackup}
                          onClick={() => onRestoreBackup?.(entry)}
                          className="shrink-0 px-2.5 py-1.5 rounded bg-[#C89B3C]/20 hover:bg-[#C89B3C]/35 border border-[#C89B3C]/50 text-[11px] font-semibold text-[#F7E7B8] flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>აღდგენა</span>
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>

          <div className="pt-1.5 border-t border-[#DAC8A8]/12">
            <button
              type="button"
              onClick={onExitToTitle}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-lg bg-[#7F1D1D]/75 hover:bg-[#9E2A2B] border border-[#EF4444]/40 text-sm font-semibold text-[#FEE2E2] flex items-center justify-between gap-3 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2.5">
                <Home className="w-4 h-4 text-[#FCA5A5] shrink-0" />
                <span>გასვლა</span>
              </span>
              <span className="text-[11px] font-normal text-[#FECACA]/85">
                მთავარ ეკრანზე
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
