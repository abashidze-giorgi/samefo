import React, { useEffect, useRef, useState } from 'react';
import {
  Volume2,
  Volume1,
  VolumeX,
  Trees,
  Swords,
  Hammer,
  SlidersHorizontal,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  AUDIO_CHANNEL_META,
  AUDIO_CHANNEL_ORDER,
  type AudioChannelId,
} from '../audio/audioPathResolver.ts';
import {
  tacticalAudio,
  type AudioMixerSettings,
} from '../audio/tacticalAudio.ts';

function ChannelIcon({
  channel,
  className,
}: {
  channel: AudioChannelId;
  className?: string;
}) {
  switch (channel) {
    case 'ambient':
      return <Trees className={className} />;
    case 'combat':
      return <Swords className={className} />;
    case 'construction':
      return <Hammer className={className} />;
    case 'ui':
      return <SlidersHorizontal className={className} />;
  }
}

export const SoundMixerPanel: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<AudioMixerSettings>(() =>
    tacticalAudio.getSettings(),
  );
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setSettings(tacticalAudio.getSettings());
    return tacticalAudio.subscribe((next) => {
      setSettings(next);
    });
  }, []);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (containerRef.current && target && !containerRef.current.contains(target)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const masterPercent = Math.round(settings.masterVolume * 100);
  const masterSilent = settings.masterMuted || masterPercent === 0;

  const TriggerIcon = masterSilent
    ? VolumeX
    : masterPercent < 50
      ? Volume1
      : Volume2;

  const handleTogglePanel = () => {
    tacticalAudio.unlockFromGesture();
    setOpen((prev) => !prev);
  };

  const handleToggleMaster = () => {
    tacticalAudio.unlockFromGesture();
    if (settings.masterMuted) {
      if (settings.masterVolume <= 0.01) {
        tacticalAudio.setMasterVolume(0.8);
      }
      tacticalAudio.setMasterMuted(false);
      tacticalAudio.playCue('ui_click', { ignoreCooldown: true });
    } else {
      tacticalAudio.setMasterMuted(true);
    }
  };

  const handleMasterSlider = (value: number) => {
    tacticalAudio.unlockFromGesture();
    tacticalAudio.setMasterVolume(value / 100);
  };

  const handleToggleChannel = (channel: AudioChannelId) => {
    tacticalAudio.unlockFromGesture();
    const current = settings.channels[channel];
    const nextEnabled = !current.enabled;
    if (nextEnabled && current.volume <= 0.01) {
      tacticalAudio.setChannelVolume(channel, 0.7);
    }
    tacticalAudio.setChannelEnabled(channel, nextEnabled);
    if (nextEnabled && !settings.masterMuted) {
      tacticalAudio.playCue(AUDIO_CHANNEL_META[channel].previewCue, {
        ignoreCooldown: true,
      });
    }
  };

  const handleChannelSlider = (channel: AudioChannelId, value: number) => {
    tacticalAudio.unlockFromGesture();
    tacticalAudio.setChannelVolume(channel, value / 100);
  };

  const handlePreviewChannel = (channel: AudioChannelId) => {
    tacticalAudio.unlockFromGesture();
    if (settings.masterMuted || !settings.channels[channel].enabled) return;
    tacticalAudio.playCue(AUDIO_CHANNEL_META[channel].previewCue, {
      ignoreCooldown: true,
    });
  };

  const handleReset = () => {
    tacticalAudio.unlockFromGesture();
    tacticalAudio.resetDefaults();
    tacticalAudio.playCue('ui_click', { ignoreCooldown: true });
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleTogglePanel}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="ხმის მართვის პანელი"
        title="ხმის მართვა"
        className={`p-1.5 sm:p-2 rounded transition-colors cursor-pointer flex items-center justify-center ${
          open
            ? 'bg-[#2E2923] text-[#F7E7B8] ring-1 ring-[#C89B3C]/55'
            : masterSilent
              ? 'text-[#E5989B] hover:text-[#F2E9D8] hover:bg-[#2E2923]'
              : 'text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923]'
        }`}
      >
        <TriggerIcon className="w-4 h-4" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="ხმის მართვის პანელი"
          className="absolute right-0 top-[calc(100%+8px)] w-[332px] max-w-[calc(100vw-20px)] bg-[#24201B] border border-[#C89B3C]/45 rounded-lg shadow-[0_18px_42px_rgba(0,0,0,0.72)] text-[#F2E9D8] z-50 overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[#DAC8A8]/15 bg-[#1E1A16]">
            <div className="min-w-0">
              <h3 className="font-display text-sm font-bold tracking-wide text-[#F2E9D8] leading-tight">
                ხმის მართვა
              </h3>
              <p className="text-[11px] text-[#B8AA92] mt-0.5">
                {masterSilent
                  ? 'ყველა ხმა გამორთულია'
                  : `საერთო დონე: ${masterPercent}%`}
              </p>
            </div>
            <button
              type="button"
              onClick={handleReset}
              title="ნაგულისხმევი პარამეტრების აღდგენა"
              className="px-2 py-1 rounded text-[11px] font-medium text-[#D6C7AC] hover:text-[#F7E7B8] hover:bg-[#2E2923] border border-[#DAC8A8]/20 transition-colors cursor-pointer inline-flex items-center gap-1 shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>ნაგულისხმევი</span>
            </button>
          </div>

          <div className="p-3 space-y-2.5 max-h-[72vh] overflow-y-auto">
            {/* Master Volume Row */}
            <div className="bg-[#1B1814] border border-[#C89B3C]/30 rounded-md p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleToggleMaster}
                  aria-pressed={!settings.masterMuted}
                  className="inline-flex items-center gap-2 text-left cursor-pointer group"
                >
                  <span
                    className={`w-6 h-6 rounded flex items-center justify-center border transition-colors ${
                      masterSilent
                        ? 'bg-[#9E2A2B]/25 border-[#9E2A2B]/60 text-[#F4B4B4]'
                        : 'bg-[#C89B3C]/20 border-[#C89B3C]/50 text-[#F7E7B8]'
                    }`}
                  >
                    {masterSilent ? (
                      <VolumeX className="w-3.5 h-3.5" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </span>
                  <span className="text-xs font-semibold text-[#F2E9D8] group-hover:text-[#F7E7B8] transition-colors">
                    საერთო ხმა
                  </span>
                </button>
                <span
                  className={`font-numeric text-xs font-semibold ${
                    masterSilent ? 'text-[#E5989B]' : 'text-[#F7E7B8]'
                  }`}
                >
                  {masterSilent ? 'გამორთ.' : `${masterPercent}%`}
                </span>
              </div>

              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={settings.masterMuted ? 0 : masterPercent}
                onChange={(e) => handleMasterSlider(Number(e.target.value))}
                aria-label="საერთო ხმის დონე"
                className="audio-range w-full block"
              />
            </div>

            {/* Individual Channel Controls */}
            <div className="space-y-2">
              {AUDIO_CHANNEL_ORDER.map((channelId) => {
                const meta = AUDIO_CHANNEL_META[channelId];
                const ch = settings.channels[channelId];
                const pct = Math.round(ch.volume * 100);
                const effectivelyOff = masterSilent || !ch.enabled || pct === 0;

                return (
                  <div
                    key={channelId}
                    className={`rounded-md border px-2.5 py-2 space-y-1.5 transition-colors ${
                      ch.enabled && !masterSilent
                        ? 'bg-[#1D1915] border-[#DAC8A8]/16'
                        : 'bg-[#191613] border-[#DAC8A8]/10 opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleChannel(channelId)}
                        aria-pressed={ch.enabled}
                        title={
                          ch.enabled
                            ? `${meta.labelKa} — გამორთვა`
                            : `${meta.labelKa} — ჩართვა`
                        }
                        className="inline-flex items-center gap-2 min-w-0 cursor-pointer group"
                      >
                        <span
                          className={`w-5 h-5 rounded flex items-center justify-center border shrink-0 transition-colors ${
                            ch.enabled && !masterSilent
                              ? 'bg-[#C89B3C]/18 border-[#C89B3C]/45 text-[#E8C87A]'
                              : 'bg-[#2A2520] border-[#DAC8A8]/20 text-[#8E826E]'
                          }`}
                        >
                          <ChannelIcon channel={channelId} className="w-3 h-3" />
                        </span>
                        <span
                          className={`text-xs font-semibold truncate transition-colors ${
                            ch.enabled && !masterSilent
                              ? 'text-[#F2E9D8] group-hover:text-[#F7E7B8]'
                              : 'text-[#9E917B] line-through decoration-[#9E917B]/60'
                          }`}
                        >
                          {meta.labelKa}
                        </span>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`font-numeric text-[11px] min-w-[44px] text-right ${
                            effectivelyOff ? 'text-[#9E917B]' : 'text-[#DFC996]'
                          }`}
                        >
                          {!ch.enabled ? 'გამორთ.' : `${pct}%`}
                        </span>

                        <button
                          type="button"
                          disabled={effectivelyOff}
                          onClick={() => handlePreviewChannel(channelId)}
                          aria-label={`${meta.labelKa} — ხმის შემოწმება`}
                          title={
                            effectivelyOff
                              ? 'ჩართეთ ხმა მოსასმენად'
                              : `${meta.labelKa} — მოსმენა`
                          }
                          className={`w-6 h-6 rounded flex items-center justify-center border transition-colors ${
                            effectivelyOff
                              ? 'border-[#DAC8A8]/12 text-[#6F6556] cursor-not-allowed'
                              : 'border-[#DAC8A8]/22 text-[#D6C7AC] hover:text-[#1A1612] hover:bg-[#C89B3C] hover:border-[#C89B3C] cursor-pointer'
                          }`}
                        >
                          <Play className="w-3 h-3 fill-current" />
                        </button>
                      </div>
                    </div>

                    <p className="text-[11px] text-[#A89A82] leading-snug">
                      {meta.descriptionKa}
                    </p>

                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      disabled={masterSilent}
                      value={ch.enabled ? pct : 0}
                      onChange={(e) =>
                        handleChannelSlider(channelId, Number(e.target.value))
                      }
                      aria-label={`${meta.labelKa} — ხმის დონე`}
                      className="audio-range w-full block"
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Footer note confirming zero-duplication shared audio architecture */}
          <div className="px-3.5 py-2 border-t border-[#DAC8A8]/12 bg-[#1B1814] text-[11px] text-[#9E917B]">
            ერთიანი ხმოვანი სისტემა ყველა სამთავროსთვის
          </div>
        </div>
      )}
    </div>
  );
};
