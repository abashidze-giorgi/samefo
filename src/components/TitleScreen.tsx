import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Shield,
  LogIn,
  LogOut,
  Wrench,
  Swords,
  RefreshCw,
  Download,
  HardDrive,
  Monitor,
  CheckCircle2,
  ExternalLink,
  X,
} from 'lucide-react';
import { GameParameters } from '../core/types.ts';
import { APP_BUILD_ID } from '../core/buildInfo.ts';
import {
  formatBytesHuman,
  toGitHubRawAssetUrl,
  type LocalCacheStats,
} from '../game/assetDownloader.ts';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { isDesktopApp } from '../desktop/desktopBridge.ts';
import {
  fetchLatestDesktopRelease,
  GITHUB_RELEASES_PAGE_URL,
  triggerDirectExeDownload,
  type DesktopReleaseInfo,
} from '../desktop/releaseInfo.ts';

interface TitleScreenProps {
  user: User | null;
  authLoading: boolean;
  isAdmin: boolean;
  onlineCount: number;
  parameters: GameParameters;
  authError: string | null;
  cacheStats: LocalCacheStats | null;
  syncingAssets: boolean;
  onCheckAssetUpdates: () => Promise<void>;
  onOpenStorageManager: () => void;
  onGoogleSignIn: () => Promise<void>;
  desktopBrowserAuthPending?: boolean;
  onReopenBrowserAuth?: () => Promise<void>;
  onCancelBrowserAuth?: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onEnterGame: () => void;
  onEnterEditor: () => void;
}

const HERO_IMAGE_PATH = toGitHubRawAssetUrl(
  '/src/assets/images/feodalebi_title_fortress_1796493755787.jpg',
);

export const TitleScreen: React.FC<TitleScreenProps> = ({
  user,
  authLoading,
  isAdmin,
  onlineCount,
  parameters,
  authError,
  cacheStats,
  syncingAssets,
  onCheckAssetUpdates,
  onOpenStorageManager,
  onGoogleSignIn,
  desktopBrowserAuthPending = false,
  onReopenBrowserAuth,
  onCancelBrowserAuth,
  onSignOut,
  onEnterGame,
  onEnterEditor,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const { isInstallable, isStandalone, isWindows, install } = usePWAInstall();
  const [winRelease, setWinRelease] = useState<DesktopReleaseInfo | null>(null);
  const [exeStarted, setExeStarted] = useState(false);

  const showWindowsDesktopDownload = isWindows && !isDesktopApp();

  useEffect(() => {
    if (!showWindowsDesktopDownload) return;
    let active = true;
    void fetchLatestDesktopRelease().then((info) => {
      if (active) setWinRelease(info);
    });
    return () => {
      active = false;
    };
  }, [showWindowsDesktopDownload]);

  const handleWindowsExeDownload = () => {
    if (winRelease?.windowsInstallerUrl) {
      const ok = triggerDirectExeDownload(
        winRelease.windowsInstallerUrl,
        winRelease.windowsInstallerName,
      );
      if (ok) setExeStarted(true);
    }
  };

  const cachedSizeLabel = cacheStats
    ? formatBytesHuman(cacheStats.totalBytes)
    : null;

  return (
    <div className="relative min-h-dvh w-full bg-[#1B241E] text-[#F2E9D8] flex items-start lg:items-center justify-center overflow-x-hidden overflow-y-auto">
      {/* Background medieval Georgian fortress artwork with resilient fallback */}
      {!imgFailed ? (
        <img
          src={HERO_IMAGE_PATH}
          alt="შუასაუკუნეების ქართული ციხესიმაგრე კავკასიონის ფონზე"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="fixed inset-0 w-full h-full object-cover object-center opacity-55 pointer-events-none"
        />
      ) : (
        <div
          className="fixed inset-0 pointer-events-none"
          style={{
            background:
              'radial-gradient(circle at 60% 35%, #374A38 0%, #1B241E 55%, #121713 100%)',
          }}
        />
      )}

      {/* Measured contrast scrim for WCAG AA legibility */}
      <div className="fixed inset-0 bg-gradient-to-r from-[#14120F]/95 via-[#181612]/80 to-[#14120F]/55 pointer-events-none" />

      <div className="relative z-10 max-w-5xl w-full mx-auto px-4 sm:px-8 py-6 sm:py-10 grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-10 items-center">
        {/* Left: Editorial Georgian identity & core rules summary */}
        <div className="lg:col-span-7 space-y-3 sm:space-y-5">
          <div className="text-[11px] sm:text-xs tracking-wide text-[#C89B3C] font-semibold">
            შუასაუკუნეების საქართველო · რეალურ დროში მულტიფლეიერი · 2.5D
          </div>

          <h1
            className="font-display text-3xl sm:text-5xl lg:text-6xl font-bold text-[#F2E9D8] leading-tight"
            style={{ textWrap: 'balance' }}
          >
            {parameters.general.gameTitle}
          </h1>

          <p className="text-sm sm:text-base text-[#D6C9B4] max-w-xl leading-relaxed">
            დაიწყე {parameters.general.startingWorkersCount} გლეხით, 0 შენობით,
            მცირე ხითა და საჭმლით. ააშენე დარბაზი, გახსენი ფერმა, მაღარო
            და სამჭედლო, შეკრიბე ლაშქარი და იბრძოლე საერთო ფეოდალურ სამყაროში.
          </p>

          <div className="pt-2 border-t border-[#DAC8A8]/15 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[#B8AA92]">
            <span>6 რესურსი: საჭმელი · ხე · ქვა · რკინა · ოქრო · ნახშირი</span>
            <span className="font-numeric text-[#C89B3C]">
              ონლაინ ფეოდალები: {onlineCount}
            </span>
          </div>

          {/* Local disk storage status & Storage Manager trigger */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[#B8AA92]">
            {cacheStats?.version ? (
              <span className="font-numeric">
                {cacheStats.desktopDiskActive
                  ? 'მყარი დისკი'
                  : cacheStats.opfsActive
                    ? 'OPFS დისკი'
                    : 'ლოკალური დისკი'}
                : {cacheStats.cachedFileCount} ფაილი ({cachedSizeLabel}) · v
                {cacheStats.version}
              </span>
            ) : (
              <span>
                {isDesktopApp() ? 'მყარი დისკი მზადდება' : 'ლოკალური დისკი მზადდება'}
              </span>
            )}
            <span className="font-numeric text-[#8D806C]">
              ბილდი: {APP_BUILD_ID}
            </span>
            <button
              type="button"
              onClick={onOpenStorageManager}
              className="inline-flex items-center gap-1.5 text-[#D6C9B4] hover:text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <HardDrive className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
              <span>დისკის მართვა</span>
            </button>
            <button
              type="button"
              disabled={syncingAssets}
              onClick={() => void onCheckAssetUpdates()}
              className="inline-flex items-center gap-1.5 text-[#C89B3C] hover:text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${syncingAssets ? 'animate-spin' : ''}`}
              />
              <span>
                {syncingAssets ? 'შემოწმება...' : 'განახლება'}
              </span>
            </button>
          </div>
        </div>

        {/* Right: Single-elevation auth & launch panel */}
        <div className="lg:col-span-5 bg-[#24201B]/95 border border-[#DAC8A8]/20 rounded-lg p-5 sm:p-7 space-y-4 sm:space-y-5">
          <div className="space-y-1">
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#F2E9D8]">
              {user ? 'სამფლობელოში შესვლა' : 'ავტორიზაცია'}
            </h2>
            <p className="text-xs sm:text-sm text-[#B8AA92]">
              {user
                ? `შესული ხარ როგორც ${user.displayName || user.email}`
                : 'შედი Google ანგარიშით საერთო მულტიფლეიერ სამყაროში სათამაშოდ.'}
            </p>
          </div>

          {authError && (
            <div className="p-3 rounded bg-[#4A1C24]/70 border border-[#9E2A2B] text-xs text-[#F2E9D8]">
              {authError}
            </div>
          )}

          {authLoading ? (
            <div className="py-5 text-sm text-[#B8AA92]">
              ავტორიზაციის შემოწმება...
            </div>
          ) : !user && desktopBrowserAuthPending ? (
            <div className="space-y-3">
              <div className="p-3.5 rounded bg-[#1D1A16] border border-[#C89B3C]/35 space-y-1">
                <div className="text-xs font-semibold text-[#C89B3C]">
                  ბრაუზერში Google ავტორიზაცია მიმდინარეობს...
                </div>
                <p className="text-xs text-[#B8AA92] leading-relaxed">
                  დაასრულეთ შესვლა გახსნილ ბრაუზერში და ავტომატურად დაბრუნდებით
                  აპლიკაციაში.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void onReopenBrowserAuth?.()}
                  className="min-h-[42px] py-2 px-3 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/45 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
                  <span>თავიდან გახსნა</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onCancelBrowserAuth?.()}
                  className="min-h-[42px] py-2 px-3 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#DAC8A8]/15 text-[#B8AA92] hover:text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5 shrink-0" />
                  <span>გაუქმება</span>
                </button>
              </div>
            </div>
          ) : !user ? (
            <button
              type="button"
              onClick={() => void onGoogleSignIn()}
              className="w-full min-h-[46px] py-3 px-5 rounded bg-[#9E2A2B] hover:bg-[#B43435] text-[#F2E9D8] font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4 shrink-0" />
              <span>Google ანგარიშით შესვლა</span>
            </button>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between py-2 px-3 rounded bg-[#1D1A16] border border-[#DAC8A8]/12 text-xs">
                <div className="truncate pr-3">
                  <div className="font-semibold text-[#F2E9D8] truncate">
                    {user.displayName || 'ფეოდალი'}
                  </div>
                  <div className="text-[#B8AA92] truncate">{user.email}</div>
                </div>
                <div className="flex items-center gap-1.5 text-[#C89B3C] whitespace-nowrap shrink-0">
                  <Shield className="w-3.5 h-3.5" />
                  <span>{isAdmin ? 'ადმინი' : 'მოთამაშე'}</span>
                </div>
              </div>

              <button
                type="button"
                onClick={onEnterGame}
                className="w-full min-h-[46px] py-3 px-5 rounded bg-[#9E2A2B] hover:bg-[#B43435] text-[#F2E9D8] font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Swords className="w-4 h-4 shrink-0" />
                <span>სამყაროში შესვლა</span>
              </button>

              {isAdmin && (
                <button
                  type="button"
                  onClick={onEnterEditor}
                  className="w-full min-h-[44px] py-2.5 px-5 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/45 text-[#F2E9D8] font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Wrench className="w-4 h-4 text-[#C89B3C] shrink-0" />
                  <span>ადმინ-რედაქტორი (რუკა და პარამეტრები)</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full min-h-[42px] py-2 px-4 rounded text-xs text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>გასვლა</span>
              </button>
            </div>
          )}

          {showWindowsDesktopDownload ? (
            <div className="pt-3 border-t border-[#DAC8A8]/15 space-y-2">
              {winRelease?.available && winRelease.windowsInstallerUrl ? (
                <button
                  type="button"
                  onClick={handleWindowsExeDownload}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/45 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Monitor className="w-4 h-4 text-[#C89B3C] shrink-0" />
                  <span>
                    {isStandalone
                      ? 'გადადი სრულ Windows აპზე (.exe)'
                      : 'ჩამოტვირთე Windows (.exe)'}
                  </span>
                </button>
              ) : (
                <a
                  href={winRelease?.releasesPageUrl || GITHUB_RELEASES_PAGE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] py-2.5 px-4 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/40 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Monitor className="w-4 h-4 text-[#C89B3C] shrink-0" />
                  <span>Windows დესკტოპ ვერსია (GitHub)</span>
                </a>
              )}
              {exeStarted ? (
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#C89B3C]">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>გახსენით ჩამოტვირთული .exe — ავტომატურად დაყენდება</span>
                </div>
              ) : winRelease?.version ? (
                <div className="text-[11px] text-[#B8AA92] text-center font-numeric">
                  v{winRelease.version}
                  {winRelease.windowsInstallerSize
                    ? ` · ${formatBytesHuman(winRelease.windowsInstallerSize)}`
                    : ''}
                  {' · მყარი დისკი და ავტო-განახლება'}
                </div>
              ) : null}
            </div>
          ) : (
            !isDesktopApp() &&
            !isStandalone &&
            isInstallable && (
              <div className="pt-3 border-t border-[#DAC8A8]/15">
                <button
                  type="button"
                  onClick={() => void install()}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/40 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Download className="w-4 h-4 text-[#C89B3C] shrink-0" />
                  <span>აპლიკაციის დაინსტალება</span>
                </button>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
