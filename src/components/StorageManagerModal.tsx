import React, { useEffect, useMemo, useState } from 'react';
import {
  Compass,
  Cpu,
  Download,
  FileCode2,
  Film,
  FolderInput,
  FolderOpen,
  HardDrive,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Monitor,
  Music,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { AudioSettingsContent } from './SoundMixerPanel.tsx';
import { APP_BASE_VERSION } from '../core/buildInfo.ts';
import {
  formatBytesHuman,
  type LocalCacheStats,
} from '../game/assetDownloader.ts';
import {
  detectGpuRendererName,
  getCachedHardwareSettings,
  getDesktopBridge,
  loadHardwareSettings,
  saveHardwareSettings,
} from '../desktop/desktopBridge.ts';
import type {
  DesktopAutoUpdateState,
  DesktopHardwareSettings,
  DesktopRenderQuality,
  DesktopSystemInfo,
  DesktopTargetFps,
} from '../desktop/types.ts';

interface StorageManagerModalProps {
  open: boolean;
  stats: LocalCacheStats | null;
  syncingAssets: boolean;
  initialTab?: ModalTab;
  onClose: () => void;
  onCheckUpdates: () => Promise<void>;
  onRequestPersistentStorage: () => Promise<boolean>;
  onClearStorage: () => Promise<void>;
  onRefreshStats?: () => Promise<void>;
}

export type ModalTab = 'audio' | 'hardware' | 'disk';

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
  initialTab = 'audio',
  onClose,
  onCheckUpdates,
  onRequestPersistentStorage,
  onClearStorage,
  onRefreshStats,
}) => {
  const desktop = getDesktopBridge();
  const isDesktop = Boolean(desktop);

  const [activeTab, setActiveTab] = useState<ModalTab>(initialTab);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busyAction, setBusyAction] = useState<
    'persist' | 'clear' | 'migrate' | 'hw' | null
  >(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [hwSettings, setHwSettings] = useState<DesktopHardwareSettings>(
    getCachedHardwareSettings,
  );
  const [systemInfo, setSystemInfo] = useState<DesktopSystemInfo | null>(null);
  const [requiresRestart, setRequiresRestart] = useState(false);
  const [desktopUpdate, setDesktopUpdate] =
    useState<DesktopAutoUpdateState | null>(null);

  const gpuName = useMemo(() => detectGpuRendererName(), []);

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      setFeedback(null);
      return;
    }
    setActiveTab(initialTab);
    void loadHardwareSettings().then(setHwSettings);
    if (desktop) {
      void desktop.getSystemInfo().then(setSystemInfo).catch(() => {});
      void desktop.getAutoUpdateState().then(setDesktopUpdate).catch(() => {});
      return desktop.onAutoUpdateState(setDesktopUpdate);
    }
    return undefined;
  }, [open, desktop, initialTab]);

  if (!open) return null;

  const desktopDisk = stats?.desktopDisk;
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
          : 'ბრაუზერმა დროებით სტანდარტული რეჟიმი დატოვა (დაინსტალირებულ აპლიკაციაში ავტომატურად ირთვება).',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleChooseDataDir = async () => {
    if (!desktop) return;
    setBusyAction('migrate');
    setFeedback(null);
    try {
      const res = await desktop.chooseDataDir(true);
      if (res.canceled) return;
      if (res.error) {
        setFeedback(`საქაღალდის შეცვლა ვერ მოხერხდა: ${res.error}`);
        return;
      }
      if (onRefreshStats) {
        await onRefreshStats();
      }
      const migratedText =
        (res.migratedFiles ?? 0) > 0
          ? ` გადატანილია ${res.migratedFiles} ფაილი (${formatBytesHuman(res.migratedBytes ?? 0)}).`
          : '';
      setFeedback(`მყარი დისკის საქაღალდე განახლდა: ${res.dataDir}.${migratedText}`);
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenDataDir = async () => {
    if (!desktop) return;
    const res = await desktop.openDataDir();
    if (!res.ok && res.error) {
      setFeedback(`საქაღალდე ვერ გაიხსნა: ${res.error}`);
    }
  };

  const handleConfirmClear = async () => {
    setBusyAction('clear');
    setFeedback(null);
    try {
      await onClearStorage();
      setConfirmClear(false);
      setFeedback(
        isDesktop
          ? 'მყარ დისკზე არსებული ასეტების ქეში გასუფთავდა (სამფლობელოს სეივები უცვლელად შენახულია).'
          : 'ლოკალური OPFS დისკი და ქეში გასუფთავდა. განახლებაზე დაჭერით ფაილები ხელახლა ჩამოიტვირთება.',
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateHardware = async (
    partial: Partial<DesktopHardwareSettings>,
  ) => {
    setBusyAction('hw');
    setFeedback(null);
    try {
      const res = await saveHardwareSettings(partial);
      setHwSettings(res.settings);
      if (res.requiresRestart) {
        setRequiresRestart(true);
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleFullscreen = async () => {
    if (!desktop) return;
    const isFs = await desktop.toggleFullscreen();
    setHwSettings((prev) => ({ ...prev, fullscreen: isFs }));
    setSystemInfo((prev) => (prev ? { ...prev, isFullscreen: isFs } : prev));
  };

  const categoryRows = [
    {
      key: 'image',
      label: 'სპრაიტები და სურათები',
      icon: ImageIcon,
      count: categories?.image.count ?? 0,
      bytes: categories?.image.bytes ?? 0,
    },
    {
      key: 'map',
      label: 'საქართველოს და 10×10 რუკები',
      icon: Compass,
      count: categories?.map?.count ?? 0,
      bytes: categories?.map?.bytes ?? 0,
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
      label: isDesktop ? 'ვიდეო რესურსები' : 'ვიდეო რესურსები (OPFS)',
      icon: Film,
      count: categories?.video.count ?? 0,
      bytes: categories?.video.bytes ?? 0,
    },
    ...(desktopDisk
      ? [
          {
            key: 'saves',
            label: 'სამფლობელოს სეივები (saves/)',
            icon: Save,
            count: desktopDisk.savesCount,
            bytes: desktopDisk.savesBytes,
          },
        ]
      : []),
    {
      key: 'config',
      label: 'კონფიგურაცია',
      icon: FileCode2,
      count: categories?.config.count ?? 0,
      bytes: desktopDisk ? desktopDisk.configBytes : (categories?.config.bytes ?? 0),
    },
  ];

  const fpsOptions: Array<{ value: DesktopTargetFps; label: string }> = [
    { value: 60, label: '60 FPS' },
    { value: 120, label: '120 FPS' },
    { value: 0, label: 'შეუზღუდავი' },
  ];

  const qualityOptions: Array<{ value: DesktopRenderQuality; label: string }> = [
    { value: 'high', label: 'მაღალი' },
    { value: 'balanced', label: 'დაბალანსებული' },
    { value: 'performance', label: 'სწრაფი' },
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
      <div className="w-full max-w-xl max-h-[92dvh] overflow-y-auto bg-[#24201B] border border-[#DAC8A8]/25 rounded-xl shadow-2xl text-[#F2E9D8]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#DAC8A8]/15">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="w-5 h-5 text-[#C89B3C] shrink-0" />
            <div className="min-w-0">
              <h2
                id="storage-manager-title"
                className="font-display text-base sm:text-lg font-bold text-[#F2E9D8] truncate"
              >
                პარამეტრები
              </h2>
              <p className="text-[11px] text-[#B8AA92] truncate">
                ხმა · გრაფიკა და აპარატურა · მეხსიერება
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

        {/* 3-Tab Unified Settings Switcher */}
        <div className="px-5 pt-4">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#1A1714] border border-[#DAC8A8]/15">
            <button
              type="button"
              onClick={() => setActiveTab('audio')}
              className={`min-h-[40px] px-2.5 py-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'audio'
                  ? 'bg-[#2E2923] text-[#F2E9D8] border border-[#C89B3C]/40'
                  : 'text-[#B8AA92] hover:text-[#F2E9D8]'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
              <span>ხმა</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('hardware')}
              className={`min-h-[40px] px-2.5 py-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'hardware'
                  ? 'bg-[#2E2923] text-[#F2E9D8] border border-[#C89B3C]/40'
                  : 'text-[#B8AA92] hover:text-[#F2E9D8]'
              }`}
            >
              <Cpu className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
              <span>გრაფიკა</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('disk')}
              className={`min-h-[40px] px-2.5 py-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'disk'
                  ? 'bg-[#2E2923] text-[#F2E9D8] border border-[#C89B3C]/40'
                  : 'text-[#B8AA92] hover:text-[#F2E9D8]'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
              <span>მეხსიერება</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {activeTab === 'audio' ? (
            <AudioSettingsContent />
          ) : activeTab === 'disk' ? (
            <>
              {/* Desktop Hard-Disk Folder Selection */}
              {isDesktop && desktopDisk && (
                <div className="space-y-2.5 pb-4 border-b border-[#DAC8A8]/15">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    თამაშის საქაღალდე მყარ დისკზე
                  </div>
                  <div
                    className="px-3 py-2.5 rounded-lg bg-[#1A1714] border border-[#DAC8A8]/15 text-xs font-mono text-[#E6DCCB] break-all select-all"
                    title={desktopDisk.dataDir}
                  >
                    {desktopDisk.dataDir}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busyAction !== null || syncingAssets}
                      onClick={() => void handleChooseDataDir()}
                      className="min-h-[42px] py-2 px-3 rounded-lg bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/40 text-[#F2E9D8] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <FolderInput className="w-4 h-4 text-[#C89B3C] shrink-0" />
                      <span>
                        {busyAction === 'migrate'
                          ? 'გადატანა...'
                          : 'საქაღალდის შეცვლა'}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleOpenDataDir()}
                      className="min-h-[42px] py-2 px-3 rounded-lg bg-[#1D1915] hover:bg-[#2E2923] border border-[#DAC8A8]/20 text-[#D6C9B4] hover:text-[#F2E9D8] text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <FolderOpen className="w-4 h-4 text-[#C89B3C] shrink-0" />
                      <span>საქაღალდის გახსნა</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Disk capacity overview */}
              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-3 text-xs">
                  <span className="text-[#D6C9B4] font-medium">
                    თამაშის ფაილები დისკზე
                  </span>
                  <span className="font-numeric text-sm font-semibold text-[#C89B3C]">
                    {formatBytesHuman(
                      desktopDisk
                        ? desktopDisk.totalGameBytes
                        : (stats?.totalBytes ?? 0),
                    )}
                    {' · '}
                    {stats?.cachedFileCount ?? 0} ასეტი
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
                        {isDesktop ? 'დისკი დაკავებულია' : 'დაკავებულია'}:{' '}
                        {formatBytesHuman(usageBytes)} /{' '}
                        {formatBytesHuman(quotaBytes)}
                      </span>
                      <span>
                        თავისუფალია: {formatBytesHuman(availableBytes)}
                      </span>
                    </div>
                  </>
                )}

                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#B8AA92]">
                  <span className="font-numeric">
                    ვერსია: {stats?.version ? `v${stats.version}` : '—'}
                  </span>
                  <span>
                    განახლდა: {formatSyncedTimeKa(stats?.lastSyncedAt ?? null)}
                  </span>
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

                {!isDesktop && !stats?.persistentGranted && (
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
                    <span>
                      {isDesktop
                        ? 'ასეტების გასუფთავება (სეივები შენარჩუნდება)'
                        : 'ლოკალური დისკის გასუფთავება'}
                    </span>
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
                        {busyAction === 'clear'
                          ? 'იშლება...'
                          : 'დადასტურება: წაშლა'}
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
            </>
          ) : (
            <>
              {/* Detected Hardware Overview */}
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#C89B3C] pb-1.5">
                  კომპიუტერის აპარატურა
                </div>
                <div className="divide-y divide-[#DAC8A8]/10 text-xs">
                  <div className="py-2 flex items-center justify-between gap-3">
                    <span className="text-[#B8AA92] shrink-0">ვიდეობარათი (GPU)</span>
                    <span
                      className="text-[#F2E9D8] text-right truncate max-w-[300px]"
                      title={gpuName}
                    >
                      {gpuName}
                    </span>
                  </div>
                  {systemInfo && (
                    <>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <span className="text-[#B8AA92] shrink-0">პროცესორი (CPU)</span>
                        <span className="text-[#F2E9D8] text-right font-numeric truncate max-w-[300px]">
                          {systemInfo.cpuCores} ნაკადი · {systemInfo.cpuModel}
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <span className="text-[#B8AA92] shrink-0">
                          ოპერატიული მეხსიერება
                        </span>
                        <span className="text-[#F2E9D8] font-numeric">
                          {formatBytesHuman(systemInfo.totalMemoryBytes)} (თავისუფალი:{' '}
                          {formatBytesHuman(systemInfo.freeMemoryBytes)})
                        </span>
                      </div>
                      <div className="py-2 flex items-center justify-between gap-3">
                        <span className="text-[#B8AA92] shrink-0">
                          სიმულაციის ძრავა
                        </span>
                        <span className="text-[#C89B3C] font-medium">
                          {systemInfo.simulationWorkerActive
                            ? 'ცალკე CPU ნაკადი (Worker Thread)'
                            : 'ლოკალური სერვერი'}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* FPS Cap Control */}
              <div className="border-t border-[#DAC8A8]/15 pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F2E9D8]">
                    კადრების სიხშირე (FPS ლიმიტი)
                  </span>
                  <span className="text-[11px] text-[#B8AA92]">
                    ძალაში შედის მყისიერად
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {fpsOptions.map((opt) => {
                    const active = hwSettings.targetFps === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={busyAction === 'hw'}
                        onClick={() =>
                          void handleUpdateHardware({ targetFps: opt.value })
                        }
                        className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold font-numeric transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-[#9E2A2B] text-[#F2E9D8] border border-[#C89B3C]/60'
                            : 'bg-[#1D1915] hover:bg-[#2E2923] text-[#D6C9B4] border border-[#DAC8A8]/15'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Render Quality Control */}
              <div className="border-t border-[#DAC8A8]/15 pt-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#F2E9D8]">
                    რენდერის ხარისხი (DPI მასშტაბი)
                  </span>
                  <span className="text-[11px] text-[#B8AA92]">
                    ძალაში შედის მყისიერად
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {qualityOptions.map((opt) => {
                    const active = hwSettings.renderQuality === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={busyAction === 'hw'}
                        onClick={() =>
                          void handleUpdateHardware({ renderQuality: opt.value })
                        }
                        className={`min-h-[42px] px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-[#9E2A2B] text-[#F2E9D8] border border-[#C89B3C]/60'
                            : 'bg-[#1D1915] hover:bg-[#2E2923] text-[#D6C9B4] border border-[#DAC8A8]/15'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Desktop-Only GPU Acceleration & Fullscreen Controls */}
              {isDesktop && desktop && (
                <div className="border-t border-[#DAC8A8]/15 pt-4 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F2E9D8] flex items-center gap-1.5">
                        <Monitor className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
                        <span>GPU აპარატურული აჩქარება</span>
                      </div>
                      <p className="text-[11px] text-[#B8AA92] mt-0.5">
                        იყენებს დისკრეტულ ვიდეობარათს და zero-copy GPU რასტერიზაციას
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction === 'hw'}
                      onClick={() =>
                        void handleUpdateHardware({
                          hardwareAcceleration: !hwSettings.hardwareAcceleration,
                        })
                      }
                      className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        hwSettings.hardwareAcceleration
                          ? 'bg-[#2E2923] border border-[#C89B3C]/60 text-[#C89B3C]'
                          : 'bg-[#1D1915] border border-[#DAC8A8]/20 text-[#B8AA92]'
                      }`}
                    >
                      {hwSettings.hardwareAcceleration ? 'ჩართულია' : 'გამორთულია'}
                    </button>
                  </div>

                  {requiresRestart && (
                    <div className="p-3 rounded-lg bg-[#1D1915] border border-[#C89B3C]/40 flex items-center justify-between gap-3">
                      <span className="text-xs text-[#E6DCCB]">
                        GPU პარამეტრის ასამოქმედებლად საჭიროა აპლიკაციის გადატვირთვა.
                      </span>
                      <button
                        type="button"
                        onClick={() => void desktop.relaunchApp()}
                        className="min-h-[40px] px-3 py-2 rounded-lg bg-[#9E2A2B] hover:bg-[#B43435] text-[#F2E9D8] text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                        <span>გადატვირთვა</span>
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void handleToggleFullscreen()}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-[#2E2923] hover:bg-[#3A342C] border border-[#DAC8A8]/20 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {hwSettings.fullscreen ? (
                      <>
                        <Minimize2 className="w-4 h-4 text-[#C89B3C] shrink-0" />
                        <span>ფანჯრის რეჟიმზე დაბრუნება (F11)</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-4 h-4 text-[#C89B3C] shrink-0" />
                        <span>სრულეკრანიანი რეჟიმი (F11)</span>
                      </>
                    )}
                  </button>

                  {/* Native GitHub Releases Auto-Updater Control */}
                  <div className="border-t border-[#DAC8A8]/15 pt-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#F2E9D8]">
                        დესკტოპის ავტო-განახლება (GitHub)
                      </span>
                      <span className="font-numeric text-[#B8AA92]">
                        v{desktopUpdate?.currentVersion ?? systemInfo?.appVersion ?? APP_BASE_VERSION}
                      </span>
                    </div>

                    {desktopUpdate?.status === 'downloading' ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-[#C89B3C] font-numeric">
                          <span>
                            იტვირთება v{desktopUpdate.latestVersion}...
                          </span>
                          <span>{Math.round(desktopUpdate.downloadPercent)}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-[#1B241E] overflow-hidden">
                          <div
                            className="h-full bg-[#C89B3C] transition-all duration-200"
                            style={{
                              width: `${Math.max(4, Math.min(100, desktopUpdate.downloadPercent))}%`,
                            }}
                          />
                        </div>
                      </div>
                    ) : desktopUpdate?.status === 'downloaded' ? (
                      <button
                        type="button"
                        onClick={() => void desktop.installDownloadedUpdate()}
                        className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-[#9E2A2B] hover:bg-[#B43435] border border-[#C89B3C]/50 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-4 h-4 shrink-0" />
                        <span>
                          განახლება და გადატვირთვა (v{desktopUpdate.latestVersion})
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          desktopUpdate?.status === 'checking' ||
                          desktopUpdate?.status === 'installing'
                        }
                        onClick={() => void desktop.checkDesktopUpdate()}
                        className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/35 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`w-4 h-4 text-[#C89B3C] shrink-0 ${
                            desktopUpdate?.status === 'checking' ? 'animate-spin' : ''
                          }`}
                        />
                        <span>
                          {desktopUpdate?.status === 'checking'
                            ? 'შემოწმება GitHub-ზე...'
                            : desktopUpdate?.status === 'up-to-date'
                              ? 'უახლესი ვერსიაა (ხელახლა შემოწმება)'
                              : 'შეამოწმე აპლიკაციის განახლება'}
                        </span>
                      </button>
                    )}

                    {desktopUpdate?.error && (
                      <p className="text-[11px] text-[#F4B4B4]">
                        {desktopUpdate.error}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
