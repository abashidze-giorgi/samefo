import React from 'react';
import { Flag, Map as MapIcon, Menu, Pause, ShieldAlert } from 'lucide-react';
import type { WorldSnapshot } from '../core/types.ts';
import { resolveHierarchyContextForSector } from '../core/map/georgiaHierarchy.ts';

interface TopFloatingHudProps {
  snapshot: WorldSnapshot;
  isRaiding: boolean;
  gameMenuOpen: boolean;
  raidAlert: { sectorId: string; attackerName: string } | null;
  onOpenGlobalMap: () => void;
  onOpenGameMenu: () => void;
  onRetreatHome: () => void;
  onDefendHomeEstate: () => void;
}

export const TopFloatingHud: React.FC<TopFloatingHudProps> = ({
  snapshot,
  isRaiding,
  gameMenuOpen,
  raidAlert,
  onOpenGlobalMap,
  onOpenGameMenu,
  onRetreatHome,
  onDefendHomeEstate,
}) => {
  const ctx = resolveHierarchyContextForSector(snapshot.sectorId);
  const locationLabel = `${ctx.municipality.name} · ${ctx.village.name} #${ctx.slotIndex + 1}`;

  return (
    <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 z-20 flex items-start justify-between gap-2">
      {/* Top-Left: Global Map + Active Raid Actions */}
      <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={onOpenGlobalMap}
          title={`${ctx.region.name} · ${ctx.adminUnit.name} · ${ctx.village.name} (ნაკვეთი #${ctx.slotIndex + 1})`}
          className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#24201B]/92 hover:bg-[#2E2923] border border-[#C89B3C]/45 shadow-lg text-xs font-semibold text-[#E5D3A6] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors max-w-[200px] sm:max-w-[260px]"
        >
          <MapIcon className="w-4 h-4 text-[#C89B3C] shrink-0" />
          <span className="truncate">{locationLabel}</span>
        </button>

        {isRaiding && (
          <button
            type="button"
            onClick={onRetreatHome}
            title="ლაშქრობის დასრულება და შინ დაბრუნება"
            className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#9E2A2B]/95 hover:bg-[#B83234] border border-[#EF4444]/65 shadow-lg text-xs font-bold text-[#FEE2E2] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5 shrink-0" />
            <span>უკან დახევა</span>
          </button>
        )}

        {raidAlert && (
          <button
            type="button"
            onClick={onDefendHomeEstate}
            className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#7F1D1D]/95 hover:bg-[#991B1B] border border-[#EF4444] shadow-lg text-xs font-bold text-[#FEE2E2] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-[#FCA5A5] shrink-0" />
            <span>თავდასხმა! ({raidAlert.attackerName})</span>
          </button>
        )}
      </div>

      {/* Top-Right: Paused Status Indicator (only while paused) + Menu */}
      <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
        {snapshot.paused && (
          <div
            title="სამყარო დაპაუზებულია (P / პ)"
            className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#9E2A2B]/92 border border-[#FCA5A5]/45 shadow-lg text-xs font-semibold text-[#FEE2E2] flex items-center gap-1.5 whitespace-nowrap select-none"
          >
            <Pause className="w-3.5 h-3.5 shrink-0" />
            <span>პაუზა · P</span>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenGameMenu}
          aria-expanded={gameMenuOpen}
          aria-haspopup="dialog"
          title="მენიუ (Esc)"
          className={`min-h-[38px] px-3 py-1.5 rounded-lg border shadow-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
            gameMenuOpen
              ? 'bg-[#2E2923] border-[#C89B3C] text-[#F7E7B8]'
              : 'bg-[#24201B]/92 hover:bg-[#2E2923] border-[#DAC8A8]/30 text-[#F2E9D8]'
          }`}
        >
          <Menu className="w-4 h-4 text-[#C89B3C] shrink-0" />
          <span>მენიუ</span>
        </button>
      </div>
    </div>
  );
};
