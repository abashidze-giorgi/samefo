import React, { useEffect, useState } from 'react';
import {
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
  Image as ImageIcon,
  Music,
  Film,
  FileCode2,
} from 'lucide-react';
import {
  formatBytesHuman,
  type LocalCacheStats,
} from '../game/assetDownloader.ts';

interface StorageManagerModalProps {
  open: boolean;
  stats: LocalCacheStats | null;
  syncingAssets: boolean;
  onClose: () => void;
  onCheckUpdates: () => Promise<void>;
  onRequestPersistentStorage: () => Promise<boolean>;
  onClearStorage: () => Promise<void>;
}

function formatSyncedTimeKa(timestamp: number | null): string {
  if (!timestamp) return 'ჯერ არ სინქრონიზებულა';
  try {
    return new Date(timestamp).toLocaleString('ka-GE', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return new Date(timestamp).toLocaleTimeString();
  }
}

export const StorageManagerModal: React.FC<StorageManagerModalProps> = ({
  open,
  stats,
  syncingAssets,
  onClose,
  onCheckUpdates,
  onRequestPersistentStorage,
  onClearStorage,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const [busyAction, setBusyAction] = useState<'persist' | 'clear' | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      setFeedback(null);
    }
  }, [open]);

  if (!open) return null;

  const quota = stats?.quota;
  const usageBytes = quota?.usageBytes ?? 0;
  const quotaBytes = quota?.quotaBytes ?? 0;
  const availableBytes = quota?.availableBytes ?? 0;
  const usagePct =
    quotaBytes > 0
      ? Math.max(0.5, Math.min(100, (usageBytes / quotaBytes) * 100))
      : 0;

  const categories = stats?.categories;

  const handleRequestPersist = async () => {
    setBusyAction('persist');
    setFeedback(null);
    try {
      const granted = await onRequestPersistentStorage();
      setFeedback(
        granted
          ? 'მუდმივი შენახვის დაცვა ჩართულია — სისტემა აღარ წაშლის თამაშის ფაილებს.'
          : 'ბრაუზერმა დროებით სტანდარტული რეჟიმი დატოვა (დაინსტალირებულ PWA-ში ავტომატურად ირთვება).',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmClear = async () => {
    setBusyAction('clear');
    setFeedback(null);
    try {
      await onClearStorage();
      setConfirmClear(false);
      setFeedback(
        'ლოკალური OPFS დისკი და ქეში გასუფთავდა. განახლებაზე დაჭერით ფაილები ხელახლა ჩამოიტვირთება.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const categoryRows = [
    {
      key: 'image',
      label: 'სპრაიტები და რუკები',
      icon: ImageIcon,
      count: categories?.image.count ?? 0,
      bytes: categories?.image.bytes ?? 0,
    },
    {
      key: 'audio',
      label: 'აუდიო და მუსიკა',
      icon: Music,
      count: categories?.audio.count ?? 0,
      bytes: categories?.audio.bytes ?? 0,
    },
    {
      key: 'video',
      label: 'ვიდეო რესურსები (OPFS)',
      icon: Film,
      count: categories?.video.count ?? 0,
      bytes: categories?.video.bytes ?? 0,
    },
    {
      key: 'config',
      label: 'კონფიგურაცია',
      icon: FileCode2,
      count: categories?.config.count ?? 0,
      bytes: categories?.config.bytes ?? 0,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="storage-manager-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-[#24201B] border border-[#DAC8A8]/25 rounded-xl shadow-2xl text-[#F2E9D8]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#DAC8A8]/15">
          <div className="flex items-center gap-2.5 min-w-0">
            <HardDrive className="w-5 h-5 text-[#C89B3C] shrink-0" />
            <div className="min-w-0">
              <h2
                id="storage-manager-title"
                className="font-display text-base sm:text-lg font-bold text-[#F2E9D8] truncate"
              >
                ლოკალური დისკის საცავი
              </h2>
              <p className="text-[11px] text-[#B8AA92] truncate">
                {stats?.opfsActive
                  ? 'OPFS ფაილური დისკი + Cache Storage'
                  : 'Cache Storage + IndexedDB'}
                {' · '}
                {stats?.persistentGranted
                  ? 'მუდმივი დაცვა: ჩართულია'
                  : 'მუდმივი დაცვა: სტანდარტული'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="დახურვა"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-lg text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Disk quota overview */}
          <div className="space-y-2.5">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="text-[#D6C9B4] font-medium">
                თამაშის ფაილები დისკზე
              </span>
              <span className="font-numeric text-sm font-semibold text-[#C89B3C]">
                {formatBytesHuman(stats?.totalBytes ?? 0)}
                {' · '}
                {stats?.cachedFileCount ?? 0} ფაილი
              </span>
            </div>

            {quotaBytes > 0 && (
              <>
                <div className="w-full h-2.5 rounded-full bg-[#151814] border border-[#DAC8A8]/15 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#9E2A2B] to-[#C89B3C] transition-[width] duration-200"
                    style={{ width: `${usagePct}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#B8AA92] font-numeric">
                  <span>
                    დაკავებულია: {formatBytesHuman(usageBytes)} /{' '}
                    {formatBytesHuman(quotaBytes)}
                  </span>
                  <span>თავისუფალია: {formatBytesHuman(availableBytes)}</span>
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#B8AA92]">
              <span className="font-numeric">
                ვერსია: {stats?.version ? `v${stats.version}` : '—'}
              </span>
              <span>განახლდა: {formatSyncedTimeKa(stats?.lastSyncedAt ?? null)}</span>
            </div>
          </div>

          {/* Category breakdown */}
          <div className="border-t border-[#DAC8A8]/15 pt-4 space-y-1">
            <div className="text-xs font-semibold text-[#C89B3C] pb-1.5">
              კატეგორიების განაწილება დისკზე
            </div>
            <div className="divide-y divide-[#DAC8A8]/10">
              {categoryRows.map((row) => {
                const Icon = row.icon;
                return (
                  <div
                    key={row.key}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-2 text-[#D6C9B4] min-w-0">
                      <Icon className="w-3.5 h-3.5 text-[#B8AA92] shrink-0" />
                      <span className="truncate">{row.label}</span>
                    </div>
                    <div className="font-numeric text-[#F2E9D8] whitespace-nowrap shrink-0">
                      <span>{row.count} ფაილი</span>
                      <span className="text-[#8E8270] mx-1.5">·</span>
                      <span className="text-[#C89B3C]">
                        {formatBytesHuman(row.bytes)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {feedback && (
            <div className="p-3 rounded-lg bg-[#1D1915] border border-[#C89B3C]/35 text-xs text-[#F2E9D8] leading-relaxed">
              {feedback}
            </div>
          )}

          {/* Action buttons */}
          <div className="border-t border-[#DAC8A8]/15 pt-4 space-y-2.5">
            <button
              type="button"
              disabled={syncingAssets || busyAction !== null}
              onClick={() => {
                onClose();
                void onCheckUpdates();
              }}
              className="w-full min-h-[46px] py-2.5 px-4 rounded-lg bg-[#9E2A2B] hover:bg-[#B43435] text-[#F2E9D8] font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 shrink-0 ${syncingAssets ? 'animate-spin' : ''}`}
              />
              <span>
                {syncingAssets
                  ? 'სინქრონიზაცია მიმდინარეობს...'
                  : 'განახლების შემოწმება და სინქრონიზაცია'}
              </span>
            </button>

            {!stats?.persistentGranted && (
              <button
                type="button"
                disabled={busyAction !== null || syncingAssets}
                onClick={() => void handleRequestPersist()}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/40 text-[#F2E9D8] font-medium text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4 text-[#C89B3C] shrink-0" />
                <span>
                  {busyAction === 'persist'
                    ? 'მოთხოვნა იგზავნება...'
                    : 'მუდმივი დისკის დაცვის ჩართვა'}
                </span>
              </button>
            )}

            {!confirmClear ? (
              <button
                type="button"
                disabled={
                  busyAction !== null ||
                  syncingAssets ||
                  (stats?.cachedFileCount ?? 0) === 0
                }
                onClick={() => setConfirmClear(true)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-[#1D1915] hover:bg-[#2E2923] border border-[#DAC8A8]/18 text-[#B8AA92] hover:text-[#F2E9D8] text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-40"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>ლოკალური დისკის გასუფთავება</span>
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleConfirmClear()}
                  className="min-h-[44px] py-2.5 px-3 rounded-lg bg-[#7F1D1D] hover:bg-[#991B1B] border border-[#EF4444]/60 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {busyAction === 'clear' ? 'იშლება...' : 'დადასტურება: წაშლა'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[44px] py-2.5 px-3 rounded-lg bg-[#2E2923] hover:bg-[#3A342C] text-[#F2E9D8] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
                >
                  გაუქმება
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
