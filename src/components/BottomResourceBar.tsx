import React from 'react';
import { AlertTriangle, Users } from 'lucide-react';
import type { GameParameters, PlayerState, WorldSnapshot } from '../core/types.ts';
import { RESOURCE_IDS } from '../core/types.ts';
import {
  getEffectivePopulationCap,
  getUsedPopulationCount,
} from '../core/actions/limits.action.ts';

interface BottomResourceBarProps {
  snapshot: WorldSnapshot;
  currentPlayer: PlayerState | undefined;
}

export const BottomResourceBar: React.FC<BottomResourceBarProps> = ({
  snapshot,
  currentPlayer,
}) => {
  const params: GameParameters = snapshot.parameters;
  const resources = currentPlayer?.resources;
  const upkeep = currentPlayer?.upkeepPerSec;
  const isStarving = Boolean(currentPlayer?.isStarving);
  const isBankrupt = Boolean(currentPlayer?.isBankrupt);
  const onlinePlayers = Object.values(snapshot.players).filter((p) => p.connected);

  const ownedEntities = Object.values(snapshot.entities).filter(
    (e) => e.ownerUid === currentPlayer?.uid,
  );
  const myBuildingsCount = ownedEntities.filter(
    (e) => e.entityType === 'building',
  ).length;
  const myPopUsed = currentPlayer
    ? getUsedPopulationCount(currentPlayer.uid, snapshot.entities)
    : 0;
  const myPopCap = currentPlayer
    ? getEffectivePopulationCap(currentPlayer.uid, snapshot.entities, params)
    : params.general.basePopulationCap;

  return (
    <footer
      aria-label="რესურსების პანელი"
      className="w-full bg-[#24201B] border-t border-[#DAC8A8]/20 px-3 sm:px-5 py-1.5 flex items-center justify-between gap-4 shrink-0 z-30 overflow-x-auto"
    >
      {/* Resources across the strip + continuous army upkeep */}
      <div className="flex items-center gap-3.5 sm:gap-5 shrink-0">
        {RESOURCE_IDS.map((resId) => {
          const rParam = params.resources[resId];
          const val = Math.floor(resources?.[resId] ?? 0);
          const drain =
            resId === 'food'
              ? upkeep?.food ?? 0
              : resId === 'gold'
                ? upkeep?.gold ?? 0
                : 0;
          const isCrisis =
            (resId === 'food' && isStarving) || (resId === 'gold' && isBankrupt);
          return (
            <div
              key={resId}
              className="flex items-center gap-1.5 whitespace-nowrap shrink-0 text-xs"
              title={
                drain > 0
                  ? `${rParam.name} · არმიის შენახვა: -${drain.toFixed(1)}/წმ`
                  : rParam.name
              }
            >
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: rParam.color }}
              />
              <span className="text-[#B8AA92]">{rParam.name}</span>
              <span
                className={`font-numeric tabular-nums font-semibold ${
                  isCrisis ? 'text-[#F87171]' : 'text-[#F2E9D8]'
                }`}
              >
                {val}
              </span>
              {drain > 0 && (
                <span className="font-numeric tabular-nums text-[10px] text-[#FCA5A5]">
                  -{drain.toFixed(1)}/წმ
                </span>
              )}
            </div>
          );
        })}

        {isStarving && (
          <span
            className="flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#7F1D1D] border border-[#F87171] text-[11px] font-bold text-[#FEE2E2] whitespace-nowrap"
            title="საჭმელი ამოიწურა — არმია კარგავს სიცოცხლეს (-5 HP/წმ)"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-[#FCA5A5] shrink-0" />
            <span>შიმშილი (-{params.modifiers.starvationHpLossPerSec ?? 5} HP/წმ)</span>
          </span>
        )}
        {isBankrupt && (
          <span
            className="flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#78350F] border border-[#FBBF24] text-[11px] font-bold text-[#FEF3C7] whitespace-nowrap"
            title="ოქრო ამოიწურა — არმიის შეტევა განახევრებულია (-50%)"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-[#FCD34D] shrink-0" />
            <span>გაკოტრება (-50% შეტევა)</span>
          </span>
        )}
      </div>

      {/* Building, Population & Online Counters */}
      <div className="flex items-center gap-3 sm:gap-4 text-xs text-[#B8AA92] whitespace-nowrap shrink-0">
        <span className="text-[#DAC8A8]/25 select-none hidden sm:inline">|</span>
        <span>
          შენობა{' '}
          <strong className="font-numeric tabular-nums text-[#F2E9D8]">
            {myBuildingsCount}/{params.limits.maxTotalBuildingsPerPlayer}
          </strong>
        </span>
        <span title="მოსახლეობის ლიმიტი იზრდება სახლების აშენებით">
          მოსახლეობა{' '}
          <strong
            className={`font-numeric tabular-nums ${
              myPopUsed >= myPopCap ? 'text-[#EF4444]' : 'text-[#F2E9D8]'
            }`}
          >
            {myPopUsed}/{myPopCap}
          </strong>
        </span>
        <span className="flex items-center gap-1 text-[#C89B3C]" title="ონლაინ მოთამაშეები">
          <Users className="w-3.5 h-3.5" />
          <strong className="font-numeric tabular-nums">{onlinePlayers.length}</strong>
        </span>
      </div>
    </footer>
  );
};
