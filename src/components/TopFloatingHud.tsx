import React, { useState } from 'react';
import { ChevronDown, Flag, Home, Map as MapIcon, Menu, Pause, ShieldAlert, Swords } from 'lucide-react';
import type { ExpeditionRecord, WorldSnapshot } from '../core/types.ts';
import { resolveHierarchyContextForSector } from '../core/map/georgiaHierarchy.ts';

interface TopFloatingHudProps {
  snapshot: WorldSnapshot;
  isRaiding: boolean;
  gameMenuOpen: boolean;
  raidAlert: { sectorId: string; attackerName: string } | null;
  activeExpeditions?: ExpeditionRecord[];
  onOpenGlobalMap: () => void;
  onOpenGameMenu: () => void;
  onRetreatHome: () => void;
  onSwitchToHome?: () => void;
  onSelectExpedition?: (exp: ExpeditionRecord) => void;
  onRetreatExpedition?: (expeditionId: string) => void;
  onDefendHomeEstate: () => void;
}

export const TopFloatingHud: React.FC<TopFloatingHudProps> = ({
  snapshot,
  isRaiding,
  gameMenuOpen,
  raidAlert,
  activeExpeditions = [],
  onOpenGlobalMap,
  onOpenGameMenu,
  onRetreatHome,
  onSwitchToHome,
  onSelectExpedition,
  onRetreatExpedition,
  onDefendHomeEstate,
}) => {
  const [armyMenuOpen, setArmyMenuOpen] = useState(false);
  const ctx = resolveHierarchyContextForSector(snapshot.sectorId);
  const locationLabel = `${ctx.municipality.name} · ${ctx.village.name} #${ctx.slotIndex + 1}`;
  const currentSectorExpedition = activeExpeditions.find(
    (e) => e.targetSectorId === snapshot.sectorId,
  );

  return (
    <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 z-20 flex items-start justify-between gap-2">
      {/* Top-Left: Global Map + Active Expedition Controls */}
      <div className="pointer-events-auto relative flex flex-wrap items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={onOpenGlobalMap}
          title={`${ctx.region.name} · ${ctx.adminUnit.name} · ${ctx.village.name} (ნაკვეთი #${ctx.slotIndex + 1})`}
          className="min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded bg-[#24201B]/92 hover:bg-[#2E2923] border border-[#C89B3C]/45 shadow-lg text-xs font-semibold text-[#E5D3A6] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors max-w-[200px] sm:max-w-[260px]"
        >
          <MapIcon className="w-4 h-4 text-[#C89B3C] shrink-0" />
          <span className="truncate">{locationLabel}</span>
        </button>

        {isRaiding && onSwitchToHome && (
          <button
            type="button"
            onClick={onSwitchToHome}
            title="საკუთარ ბაზაზე გადასვლა (ლაშქარი ადგილზე დარჩება)"
            className="min-h-[40px] px-2.5 py-1.5 rounded bg-[#24201B]/95 hover:bg-[#322C24] border border-[#C89B3C]/65 shadow-lg text-xs font-semibold text-[#F7E7B8] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Home className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
            <span>ჩემი ბაზა</span>
          </button>
        )}

        {isRaiding && (
          <button
            type="button"
            onClick={() => {
              if (currentSectorExpedition && onRetreatExpedition) {
                onRetreatExpedition(currentSectorExpedition.id);
              } else {
                onRetreatHome();
              }
            }}
            title="ამ სექტორის ლაშქრის გაწვევა და რესურსების ბაზაზე დაბრუნება"
            className="min-h-[40px] px-2.5 py-1.5 rounded bg-[#9E2A2B]/95 hover:bg-[#B83234] border border-[#EF4444]/65 shadow-lg text-xs font-bold text-[#FEE2E2] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5 shrink-0" />
            <span>ლაშქრის გაწვევა</span>
          </button>
        )}

        {activeExpeditions.length > 0 && (
          <div className="relative">
            <button
              type="button"
              onClick={() => setArmyMenuOpen((prev) => !prev)}
              aria-expanded={armyMenuOpen}
              className="min-h-[40px] px-2.5 py-1.5 rounded bg-[#24201B]/95 hover:bg-[#302A23] border border-[#DAC8A8]/35 shadow-lg text-xs font-semibold text-[#F2E9D8] flex items-center gap-1.5 whitespace-nowrap cursor-pointer font-numeric tabular-nums"
            >
              <Swords className="w-3.5 h-3.5 text-[#EAB308] shrink-0" />
              <span>ლაშქრები ({activeExpeditions.length})</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#B8AA92] shrink-0" />
            </button>

            {armyMenuOpen && (
              <div className="absolute left-0 top-[calc(100%+6px)] w-[min(92vw,340px)] rounded bg-[#1E1A15]/98 border border-[#C89B3C]/55 shadow-2xl p-2 space-y-1.5 z-30">
                <div className="flex items-center justify-between px-1 pb-1 border-b border-[#DAC8A8]/15 text-[11px] font-semibold text-[#C8B99F]">
                  <span>აქტიური ლაშქრები</span>
                  {isRaiding && onSwitchToHome && (
                    <button
                      type="button"
                      onClick={() => {
                        setArmyMenuOpen(false);
                        onSwitchToHome();
                      }}
                      className="text-[#F5D36C] hover:underline cursor-pointer"
                    >
                      ბაზაზე გადასვლა
                    </button>
                  )}
                </div>
                <div className="max-h-[260px] overflow-y-auto space-y-1.5">
                  {activeExpeditions.map((exp) => {
                    const isHere = exp.targetSectorId === snapshot.sectorId;
                    const supplyParts: string[] = [];
                    if (exp.supplies.food > 0) supplyParts.push(`საჭ. ${exp.supplies.food}`);
                    if (exp.supplies.gold > 0) supplyParts.push(`ოქრ. ${exp.supplies.gold}`);
                    if (exp.supplies.coal > 0) supplyParts.push(`ნახ. ${exp.supplies.coal}`);

                    return (
                      <div
                        key={exp.id}
                        className={`p-2 rounded border text-xs ${
                          isHere
                            ? 'bg-[#2C241B] border-[#C89B3C]/70'
                            : 'bg-[#171410] border-[#DAC8A8]/15'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[#F7E7B8] truncate">
                            {exp.targetSectorName}
                          </span>
                          <span className="font-numeric tabular-nums text-[11px] font-semibold text-[#E5D3A6] shrink-0">
                            {exp.unitCount} იუნიტი
                          </span>
                        </div>
                        <div className="text-[11px] text-[#A89A84] truncate mt-0.5 font-numeric tabular-nums">
                          {exp.targetOwnerName || 'თავისუფალი სექტორი'}
                          {supplyParts.length > 0 ? ` · ${supplyParts.join(' · ')}` : ''}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5">
                          {onSelectExpedition && !isHere && (
                            <button
                              type="button"
                              onClick={() => {
                                setArmyMenuOpen(false);
                                onSelectExpedition(exp);
                              }}
                              className="flex-1 min-h-[34px] px-2 py-1 rounded bg-[#2E2923] hover:bg-[#3B342C] border border-[#C89B3C]/45 text-[#F7E7B8] font-semibold cursor-pointer"
                            >
                              გადასვლა
                            </button>
                          )}
                          {onRetreatExpedition && (
                            <button
                              type="button"
                              onClick={() => {
                                setArmyMenuOpen(false);
                                onRetreatExpedition(exp.id);
                              }}
                              className="flex-1 min-h-[34px] px-2 py-1 rounded bg-[#5C1A1B] hover:bg-[#7A2324] border border-[#EF4444]/60 text-[#FEE2E2] font-semibold cursor-pointer"
                            >
                              გაწვევა
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {raidAlert && (
          <button
            type="button"
            onClick={onDefendHomeEstate}
            className="min-h-[40px] px-2.5 py-1.5 rounded bg-[#7F1D1D]/95 hover:bg-[#991B1B] border border-[#EF4444] shadow-lg text-xs font-bold text-[#FEE2E2] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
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
            className="min-h-[40px] px-2.5 py-1.5 rounded bg-[#9E2A2B]/92 border border-[#FCA5A5]/45 shadow-lg text-xs font-semibold text-[#FEE2E2] flex items-center gap-1.5 whitespace-nowrap select-none"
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
          className={`min-h-[40px] px-3 py-1.5 rounded border shadow-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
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
