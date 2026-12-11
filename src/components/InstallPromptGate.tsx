import React, { useEffect, useState } from 'react';
import {
  Download,
  Share,
  PlusSquare,
  ShieldCheck,
  CheckCircle2,
  MoreVertical,
  Monitor,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { isDesktopApp } from '../desktop/desktopBridge.ts';
import {
  fetchLatestDesktopRelease,
  GITHUB_RELEASES_PAGE_URL,
  triggerDirectExeDownload,
  type DesktopReleaseInfo,
} from '../desktop/releaseInfo.ts';
import { formatBytesHuman } from '../game/assetDownloader.ts';

interface InstallPromptGateProps {
  isAdmin: boolean;
  userEmail: string | null;
  onAdminGoogleSignIn: () => Promise<void>;
  children: React.ReactNode;
}

export const InstallPromptGate: React.FC<InstallPromptGateProps> = ({
  isAdmin,
  userEmail,
  onAdminGoogleSignIn,
  children,
}) => {
  const {
    isInstallable,
    isStandalone,
    justInstalled,
    isIOS,
    isWindows,
    isDevOrPreview,
    install,
  } = usePWAInstall();

  const [showManualSteps, setShowManualSteps] = useState(false);
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminDeniedNote, setAdminDeniedNote] = useState<string | null>(null);

  const [releaseInfo, setReleaseInfo] = useState<DesktopReleaseInfo | null>(null);
  const [releaseLoading, setReleaseLoading] = useState(false);
  const [exeDownloadStarted, setExeDownloadStarted] = useState(false);

  const shouldShowGate =
    !isDesktopApp() && !isStandalone && !isDevOrPreview && !isAdmin;

  useEffect(() => {
    if (!shouldShowGate || !isWindows) return;
    let active = true;
    setReleaseLoading(true);
    void fetchLatestDesktopRelease()
      .then((info) => {
        if (active) setReleaseInfo(info);
      })
      .finally(() => {
        if (active) setReleaseLoading(false);
      });
    return () => {
      active = false;
    };
  }, [shouldShowGate, isWindows]);

  // Allow entry when running as Electron Desktop app, installed PWA, dev/preview host, or authenticated Admin
  if (!shouldShowGate) {
    return <>{children}</>;
  }

  const handleInstallClick = async () => {
    const outcome = await install();
    if (outcome === 'unavailable') {
      setShowManualSteps(true);
    }
  };

  const handleWindowsExeDownload = () => {
    const url = releaseInfo?.windowsInstallerUrl;
    if (!url) return;
    const triggered = triggerDirectExeDownload(
      url,
      releaseInfo?.windowsInstallerName,
    );
    if (triggered) {
      setExeDownloadStarted(true);
    }
  };

  const handleRefreshRelease = async () => {
    setReleaseLoading(true);
    try {
      const info = await fetchLatestDesktopRelease(true);
      setReleaseInfo(info);
    } finally {
      setReleaseLoading(false);
    }
  };

  const handleAdminSignIn = async () => {
    setAdminBusy(true);
    setAdminDeniedNote(null);
    try {
      await onAdminGoogleSignIn();
    } catch {
      setAdminDeniedNote('ავტორიზაცია ვერ დასრულდა. სცადეთ თავიდან.');
    } finally {
      setAdminBusy(false);
    }
  };

  const releaseSizeLabel =
    releaseInfo?.windowsInstallerSize && releaseInfo.windowsInstallerSize > 0
      ? formatBytesHuman(releaseInfo.windowsInstallerSize)
      : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B241E] text-[#F2E9D8] p-4 sm:p-6 overflow-y-auto">
      <div
        className="fixed inset-0 pointer-events-none opacity-40"
        style={{
          background:
            'radial-gradient(circle at 50% 25%, #2D3D31 0%, #1B241E 55%, #121713 100%)',
        }}
      />

      <div className="relative z-10 w-full max-w-md bg-[#24201B] border border-[#DAC8A8]/20 rounded-xl p-6 sm:p-8 shadow-2xl space-y-6 my-auto">
        <div className="flex flex-col items-center text-center space-y-4">
          <div className="w-20 h-20 rounded-2xl overflow-hidden border border-[#C89B3C]/50 shadow-lg bg-[#1B241E] shrink-0">
            <img
              src="/pwa-192x192.png"
              alt="ფეოდალები — აპლიკაციის სიმბოლო"
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>

          <div className="space-y-2">
            <h1
              className="font-display text-2xl sm:text-3xl font-bold text-[#F2E9D8]"
              style={{ textWrap: 'balance' }}
            >
              ფეოდალები
            </h1>
            <p className="text-sm text-[#D6C9B4] leading-relaxed">
              {isWindows
                ? 'ჩამოტვირთეთ Windows-ის სრულფასოვანი დესკტოპ აპლიკაცია — მყარი დისკის შენახვით, GPU აჩქარებით და ავტომატური განახლებით.'
                : 'თამაშის გასაშვებად და სპრაიტების, აუდიოსა და კონფიგურაციების მოწყობილობაზე შესანახად დააინსტალირეთ აპლიკაცია.'}
            </p>
          </div>
        </div>

        <div className="h-px bg-[#DAC8A8]/15" />

        {justInstalled ? (
          <div className="space-y-3 text-center">
            <div className="flex items-center justify-center gap-2 text-[#C89B3C] font-semibold text-sm">
              <CheckCircle2 className="w-5 h-5 shrink-0" />
              <span>აპლიკაცია დაინსტალირდა</span>
            </div>
            <p className="text-xs text-[#D6C9B4] leading-relaxed">
              დახურეთ ეს ბრაუზერის ფანჯარა და გახსენით „ფეოდალები“ პირდაპირ
              მოწყობილობის მთავარი ეკრანიდან.
            </p>
          </div>
        ) : isWindows ? (
          <div className="space-y-4">
            {exeDownloadStarted ? (
              <div className="space-y-3.5">
                <div className="flex items-center justify-center gap-2 text-[#C89B3C] font-semibold text-sm">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>ჩამოტვირთვა დაწყებულია</span>
                </div>
                <ol className="space-y-2 text-xs text-[#D6C9B4] leading-relaxed">
                  <li>
                    <strong className="text-[#F2E9D8]">1.</strong> გახსენით
                    ჩამოტვირთული ფაილი{' '}
                    <span className="font-numeric text-[#F2E9D8]">
                      {releaseInfo?.windowsInstallerName ?? 'Feodalebi-Setup.exe'}
                    </span>{' '}
                    ბრაუზერის ჩამოტვირთვებიდან.
                  </li>
                  <li>
                    <strong className="text-[#F2E9D8]">2.</strong> ინსტალერი
                    წამებში დააყენებს და ავტომატურად გახსნის თამაშს. შემდეგი
                    განახლებები აპის შიგნით ავტომატურად ჩამოიტვირთება.
                  </li>
                </ol>
                <button
                  type="button"
                  onClick={handleWindowsExeDownload}
                  className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/40 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-4 h-4 text-[#C89B3C] shrink-0" />
                  <span>ხელახლა ჩამოტვირთვა</span>
                </button>
              </div>
            ) : releaseInfo?.available && releaseInfo.windowsInstallerUrl ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={handleWindowsExeDownload}
                  className="w-full min-h-[48px] py-3 px-5 rounded-lg bg-[#9E2A2B] hover:bg-[#B43435] active:scale-[0.98] text-[#F2E9D8] font-semibold text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer whitespace-nowrap"
                >
                  <Monitor className="w-4 h-4 shrink-0" />
                  <span>ჩამოტვირთე Windows (.exe)</span>
                </button>

                <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-[#B8AA92] font-numeric">
                  <span>Windows 10/11 64-bit</span>
                  {releaseInfo.version && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>v{releaseInfo.version}</span>
                    </>
                  )}
                  {releaseSizeLabel && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{releaseSizeLabel}</span>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <a
                  href={releaseInfo?.releasesPageUrl || GITHUB_RELEASES_PAGE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[48px] py-3 px-5 rounded-lg bg-[#9E2A2B] hover:bg-[#B43435] text-[#F2E9D8] font-semibold text-sm flex items-center justify-center gap-2.5 transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>
                    {releaseLoading
                      ? 'უახლესი ვერსიის შემოწმება...'
                      : 'გახსენი GitHub Releases (.exe)'}
                  </span>
                </a>

                <div className="text-xs text-[#B8AA92] text-center leading-relaxed">
                  {releaseLoading
                    ? 'ვამოწმებთ GitHub-ზე ატვირთულ Windows ინსტალერს...'
                    : 'პირველი Windows .exe რელიზი ჯერ არ არის გამოქვეყნებული GitHub Releases-ზე.'}
                </div>

                <div className="flex items-center justify-center gap-4 pt-1">
                  <button
                    type="button"
                    disabled={releaseLoading}
                    onClick={() => void handleRefreshRelease()}
                    className="inline-flex items-center gap-1.5 text-xs text-[#C89B3C] hover:text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 shrink-0 ${releaseLoading ? 'animate-spin' : ''}`}
                    />
                    <span>ხელახლა შემოწმება</span>
                  </button>
                  {isInstallable && (
                    <button
                      type="button"
                      onClick={() => void handleInstallClick()}
                      className="inline-flex items-center gap-1.5 text-xs text-[#D6C9B4] hover:text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>დროებითი ბრაუზერის აპი</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : isIOS ? (
          <div className="space-y-3 text-sm text-[#D6C9B4]">
            <p className="font-semibold text-[#F2E9D8]">
              ინსტალაცია iPhone / iPad-ზე (Safari)
            </p>
            <ol className="space-y-2.5 text-xs sm:text-sm leading-relaxed">
              <li className="flex items-start gap-2.5">
                <Share className="w-4 h-4 text-[#C89B3C] shrink-0 mt-0.5" />
                <span>
                  Safari-ს ქვედა პანელზე დააჭირეთ{' '}
                  <strong className="text-[#F2E9D8]">Share (გაზიარება)</strong>{' '}
                  ღილაკს.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <PlusSquare className="w-4 h-4 text-[#C89B3C] shrink-0 mt-0.5" />
                <span>
                  ჩამოიწიეთ ქვემოთ და აირჩიეთ{' '}
                  <strong className="text-[#F2E9D8]">
                    Add to Home Screen (მთავარ ეკრანზე დამატება)
                  </strong>
                  .
                </span>
              </li>
            </ol>
            <p className="text-xs text-[#B8AA92] pt-1">
              დამატების შემდეგ გახსენით თამაში მთავარი ეკრანის აიქონიდან.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="w-full min-h-[48px] py-3 px-5 rounded-lg bg-[#9E2A2B] hover:bg-[#B43435] active:scale-[0.98] text-[#F2E9D8] font-semibold text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>აპლიკაციის დაინსტალება</span>
            </button>

            <div className="text-xs text-[#B8AA92] text-center">
              {isInstallable
                ? 'სისტემური ინსტალაციის ფანჯარა მზადაა'
                : 'Android · Chrome · Edge · Desktop მხარდაჭერა'}
            </div>

            {showManualSteps && (
              <div className="pt-3 border-t border-[#DAC8A8]/12 space-y-2 text-xs text-[#D6C9B4] leading-relaxed">
                <div className="flex items-start gap-2">
                  <MoreVertical className="w-4 h-4 text-[#C89B3C] shrink-0 mt-0.5" />
                  <span>
                    თუ სისტემური ფანჯარა ავტომატურად არ გაიხსნა, გახსენით
                    ბრაუზერის ზედა მენიუ (სამი წერტილი) და აირჩიეთ{' '}
                    <strong className="text-[#F2E9D8]">
                      „აპლიკაციის დაინსტალება“
                    </strong>{' '}
                    ან{' '}
                    <strong className="text-[#F2E9D8]">
                      „მთავარ ეკრანზე დამატება“
                    </strong>
                    .
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        <div className="pt-4 border-t border-[#DAC8A8]/15 space-y-2.5">
          {userEmail && !isAdmin && (
            <p className="text-xs text-[#F4B4B4] text-center leading-relaxed">
              ანგარიში ({userEmail}) არ არის ადმინისტრატორი — სათამაშოდ
              დააინსტალირეთ აპლიკაცია.
            </p>
          )}
          {adminDeniedNote && (
            <p className="text-xs text-[#F4B4B4] text-center">
              {adminDeniedNote}
            </p>
          )}
          <button
            type="button"
            disabled={adminBusy}
            onClick={() => void handleAdminSignIn()}
            className="w-full min-h-[44px] py-2 px-4 rounded-lg text-xs text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <ShieldCheck className="w-4 h-4 text-[#C89B3C] shrink-0" />
            <span>
              {adminBusy
                ? 'ადმინის შემოწმება...'
                : 'ადმინისტრატორის შესვლა (ბრაუზერით)'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
