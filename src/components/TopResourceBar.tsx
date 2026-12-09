import React from 'react';
import {
  Pause,
  Play,
  FastForward,
  Volume2,
  VolumeX,
  Wrench,
  Swords,
  LogOut,
  Users,
  Map as MapIcon,
  Save,
  Flag,
  ShieldAlert,
  Crown,
} from 'lucide-react';
import type {
  GameParameters,
  PlayerState,
  UserProfileDoc,
  WorldSnapshot,
} from '../core/types.ts';
import { RESOURCE_IDS } from '../core/types.ts';
import {
  getEffectivePopulationCap,
  getUsedPopulationCount,
} from '../core/actions/limits.action.ts';
import { resolveHierarchyContextForSector } from '../core/map/georgiaHierarchy.ts';

interface TopResourceBarProps {
  snapshot: WorldSnapshot;
  currentPlayer: PlayerState | undefined;
  userProfile: UserProfileDoc | null;
  isAdmin: boolean;
  mode: 'play' | 'editor';
  muted: boolean;
  isRaiding: boolean;
  savingEstate: boolean;
  raidAlert: { sectorId: string; attackerName: string } | null;
  onOpenGlobalMap: () => void;
  onOpenIdentityModal: () => void;
  onSaveEstateNow: () => void;
  onRetreatHome: () => void;
  onDefendHomeEstate: () => void;
  onToggleMute: () => void;
  onSetMode: (mode: 'play' | 'editor') => void;
  onSetTime: (paused: boolean, speed: number) => void;
  onSignOut: () => void;
}

export const TopResourceBar: React.FC<TopResourceBarProps> = ({
  snapshot,
  currentPlayer,
  userProfile,
  isAdmin,
  mode,
  muted,
  isRaiding,
  savingEstate,
  raidAlert,
  onOpenGlobalMap,
  onOpenIdentityModal,
  onSaveEstateNow,
  onRetreatHome,
  onDefendHomeEstate,
  onToggleMute,
  onSetMode,
  onSetTime,
  onSignOut,
}) => {
  const params: GameParameters = snapshot.parameters;
  const resources = currentPlayer?.resources;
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

  const ctx = resolveHierarchyContextForSector(snapshot.sectorId);
  const activeKingdomLabel =
    currentPlayer?.allianceKingdomName ||
    userProfile?.allianceKingdomName ||
    currentPlayer?.kingdomName ||
    userProfile?.kingdomName ||
    ctx.region.name;
  const locationLabel = `${ctx.municipality.name} · ${ctx.village.name} #${ctx.slotIndex + 1}`;
  const playerTitle =
    currentPlayer?.displayName || userProfile?.displayName || 'ფეოდალი';

  return (
    <header className="w-full bg-[#24201B] border-b border-[#DAC8A8]/18 px-2.5 sm:px-4 py-1.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-x-3 gap-y-1.5 shrink-0 z-20">
      {/* Zone 1: Brand + Profile/Kingdom + Georgia Global Map Switcher */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 order-1">
        <span className="font-display text-base sm:text-lg font-bold tracking-tight text-[#F2E9D8] whitespace-nowrap">
          {params.general.gameTitle}
        </span>

        <button
          type="button"
          onClick={onOpenIdentityModal}
          title="სახელის, საკუთარი სამეფოს და ალიანსის მართვა"
          className="px-2 py-1 rounded bg-[#1B1814] hover:bg-[#2E2923] border border-[#DAC8A8]/25 text-[11px] sm:text-xs font-semibold text-[#F7E7B8] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors max-w-[190px]"
        >
          <Crown className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
          <span className="truncate">
            {playerTitle} · {activeKingdomLabel}
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenGlobalMap}
          title={`${ctx.region.name} · ${ctx.adminUnit.name} · ${ctx.village.name} (ნაკვეთი #${ctx.slotIndex + 1})`}
          className="px-2 py-1 rounded bg-[#1B1814] hover:bg-[#2E2923] border border-[#C89B3C]/40 text-[11px] sm:text-xs font-semibold text-[#E5D3A6] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors max-w-[180px] sm:max-w-[230px]"
        >
          <MapIcon className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
          <span className="truncate">{locationLabel}</span>
        </button>

        {isRaiding ? (
          <button
            type="button"
            onClick={onRetreatHome}
            title="ლაშქრობის დასრულება და შინ დაბრუნება"
            className="px-2.5 py-1 rounded bg-[#9E2A2B] hover:bg-[#B83234] border border-[#EF4444]/60 text-[11px] sm:text-xs font-bold text-[#FEE2E2] flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5 shrink-0" />
            <span>უკან დახევა</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={savingEstate}
            onClick={onSaveEstateNow}
            title="სამფლობელოს შენახვა (ბრაუზერი + ღრუბელი)"
            className="p-1.5 sm:px-2 sm:py-1 rounded bg-[#1B1814] hover:bg-[#2E2923] border border-[#DAC8A8]/20 text-[11px] text-[#CFC3AB] hover:text-[#F2E9D8] flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
            <span className="hidden xl:inline">{savingEstate ? 'ინახება...' : 'შენახვა'}</span>
          </button>
        )}

        {raidAlert && (
          <button
            type="button"
            onClick={onDefendHomeEstate}
            className="px-2 py-1 rounded bg-[#7F1D1D] hover:bg-[#991B1B] border border-[#EF4444] text-[11px] font-bold text-[#FEE2E2] flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <ShieldAlert className="w-3.5 h-3.5 text-[#FCA5A5] shrink-0" />
            <span>თავდასხმა! ({raidAlert.attackerName})</span>
          </button>
        )}
      </div>

      {/* Zone 2: 6 Cossacks Resources + Limits */}
      <div className="flex items-center gap-3 sm:gap-4 overflow-x-auto py-0.5 order-3 lg:order-2 w-full lg:w-auto border-t border-[#DAC8A8]/10 lg:border-t-0 pt-1.5 lg:pt-0.5">
        {RESOURCE_IDS.map((resId) => {
          const rParam = params.resources[resId];
          const val = Math.floor(resources?.[resId] ?? 0);
          return (
            <div
              key={resId}
              className="flex items-center gap-1.5 whitespace-nowrap shrink-0 text-[11px] sm:text-xs"
              title={rParam.name}
            >
              <span
                className="w-2.5 h-2.5 rounded-xs shrink-0"
                style={{ backgroundColor: rParam.color }}
              />
              <span className="text-[#B8AA92]">{rParam.name}</span>
              <span className="font-numeric tabular-nums font-semibold text-[#F2E9D8]">
                {val}
              </span>
            </div>
          );
        })}

        <span className="text-[#DAC8A8]/25 select-none">|</span>

        <div className="flex items-center gap-2.5 sm:gap-3 text-[11px] sm:text-xs text-[#B8AA92] whitespace-nowrap shrink-0">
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
          <span className="flex items-center gap-1 text-[#C89B3C]">
            <Users className="w-3.5 h-3.5" />
            <strong className="font-numeric tabular-nums">{onlinePlayers.length}</strong>
          </span>
        </div>
      </div>

      {/* Zone 3: RTS Time Controls + Admin Mode Toggle + Audio + Sign Out */}
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 order-2 lg:order-3">
        <div className="flex items-center bg-[#1B1814] border border-[#DAC8A8]/15 rounded p-0.5">
          <button
            type="button"
            disabled={!isAdmin}
            onClick={() => onSetTime(!snapshot.paused, snapshot.speed)}
            title={
              isAdmin
                ? snapshot.paused
                  ? 'გაგრძელება'
                  : 'პაუზა'
                : 'სამყაროს დროს მართავს ადმინი'
            }
            className={`px-1.5 sm:px-2 py-1 text-[11px] sm:text-xs rounded flex items-center gap-1 whitespace-nowrap transition-colors ${
              snapshot.paused
                ? 'bg-[#9E2A2B] text-[#F2E9D8]'
                : 'text-[#B8AA92] hover:text-[#F2E9D8]'
            } ${isAdmin ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'}`}
          >
            {snapshot.paused ? (
              <>
                <Play className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">პაუზა</span>
              </>
            ) : (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">ცოცხალი</span>
              </>
            )}
          </button>

          {params.general.speedMultipliers.map((spd) => (
            <button
              key={spd}
              type="button"
              disabled={!isAdmin}
              onClick={() => onSetTime(false, spd)}
              className={`px-1.5 sm:px-2 py-1 text-[11px] sm:text-xs font-numeric rounded whitespace-nowrap transition-colors ${
                !snapshot.paused && snapshot.speed === spd
                  ? 'bg-[#C89B3C] text-[#1A1612] font-semibold'
                  : 'text-[#B8AA92] hover:text-[#F2E9D8]'
              } ${isAdmin ? 'cursor-pointer' : 'opacity-70 cursor-not-allowed'}`}
            >
              {spd === 2 ? (
                <span className="inline-flex items-center gap-0.5">
                  <FastForward className="w-3 h-3" />
                  {spd}x
                </span>
              ) : (
                `${spd}x`
              )}
            </button>
          ))}
        </div>

        {isAdmin && (
          <div className="flex items-center bg-[#1B1814] border border-[#C89B3C]/35 rounded p-0.5">
            <button
              type="button"
              onClick={() => onSetMode('play')}
              className={`px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs rounded flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'play'
                  ? 'bg-[#9E2A2B] text-[#F2E9D8] font-semibold'
                  : 'text-[#B8AA92] hover:text-[#F2E9D8]'
              }`}
            >
              <Swords className="w-3.5 h-3.5" />
              <span>თამაში</span>
            </button>
            <button
              type="button"
              onClick={() => onSetMode('editor')}
              className={`px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs rounded flex items-center gap-1 whitespace-nowrap transition-colors cursor-pointer ${
                mode === 'editor'
                  ? 'bg-[#C89B3C] text-[#1A1612] font-semibold'
                  : 'text-[#B8AA92] hover:text-[#F2E9D8]'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>რედაქტორი</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onToggleMute}
          title={muted ? 'ხმის ჩართვა' : 'ხმის გამორთვა'}
          className="p-1.5 sm:p-2 rounded text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] transition-colors cursor-pointer"
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onSignOut}
          title="გასვლა"
          className="p-1.5 sm:p-2 rounded text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </div>
    </header>
  );
};
