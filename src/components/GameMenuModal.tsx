import React from 'react';
import {
  Crown,
  Home,
  Save,
  SlidersHorizontal,
  Swords,
  Wrench,
  X,
} from 'lucide-react';

interface GameMenuModalProps {
  open: boolean;
  isAdmin: boolean;
  mode: 'play' | 'editor';
  isRaiding: boolean;
  savingEstate: boolean;
  allianceLabel: string;
  onClose: () => void;
  onOpenIdentityModal: () => void;
  onOpenSettings: () => void;
  onToggleEditor: () => void;
  onSaveEstateNow: () => void;
  onExitToTitle: () => void;
}

export const GameMenuModal: React.FC<GameMenuModalProps> = ({
  open,
  isAdmin,
  mode,
  isRaiding,
  savingEstate,
  allianceLabel,
  onClose,
  onOpenIdentityModal,
  onOpenSettings,
  onToggleEditor,
  onSaveEstateNow,
  onExitToTitle,
}) => {
  if (!open) return null;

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
      <div className="w-full max-w-sm bg-[#24201B] border border-[#C89B3C]/40 rounded-xl shadow-[0_20px_48px_rgba(0,0,0,0.8)] text-[#F2E9D8] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#DAC8A8]/15 bg-[#1D1915]">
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
        <div className="p-4 space-y-2.5">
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
            disabled={isRaiding || savingEstate}
            onClick={onSaveEstateNow}
            title={
              isRaiding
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
              {isRaiding ? 'ლაშქრობისას დაცულია' : 'ლოკალური + ღრუბელი'}
            </span>
          </button>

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
