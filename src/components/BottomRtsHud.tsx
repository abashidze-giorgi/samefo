import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Crosshair,
  DoorClosed,
  DoorOpen,
  Eraser,
  Flag,
  Hammer,
  Loader2,
  Lock,
  Package,
  Pickaxe,
  Repeat,
  RotateCcw,
  Route,
  Scale,
  Shield,
  ShieldAlert,
  Skull,
  Square,
  Swords,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  Wheat,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import {
  CouncilEvaluationResult,
  EntityInstance,
  GameParameters,
  PlayerState,
  RESOURCE_IDS,
  ResourceId,
  UnitCombatStance,
  UnitUpgradeStat,
  WorkerGender,
  WorldSnapshot,
} from '../core/types.ts';
import {
  UniversalBuildingUpgradeIcon,
  UniversalMaxLevelSealIcon,
  UniversalModuleEmblemIcon,
  UniversalTechIcon,
} from './UniversalProgressionIcons.tsx';
import { EntityRegistry } from '../core/registry/entityRegistry.ts';
import {
  calculateMarketTradeQuote,
  canAfford,
  checkPrerequisites,
  formatResourceCost,
  formatUpgradeEffectsSummary,
  getBuildingEffectiveHealing,
  getBuildingFootprint,
  getBuildingLevelEffectTotal,
  getBuildingMaxLevel,
  getBuildingUpgradeCost,
  getBuildingUpgradeDuration,
  getBuildingUpgradeLevelDef,
  getDefaultUnitStance,
  getDiplomaticColor,
  getDiplomaticLabel,
  getFootprintCells,
  getRoadBuildConfig,
  getTechBonusTotal,
  getUnitEffectiveRange,
  getUnitEffectiveReloadSec,
  getUnitMinAttackRange,
  getUnitStatUpgradeLevel,
  getUnitUpgradeConfig,
  getUnitUpgradeCost,
  getUnitUpgradeMultiplier,
  hasNonZeroResources,
  isUnitEligibleForStatUpgrades,
  MARKET_TRADE_QUANTITIES,
  MINE_MODULE_IDS,
  resolveDiplomaticRelation,
  UNIFIED_MINE_BUILD_ID,
  UNIT_STANCE_LABELS,
} from '../core/parameters.ts';
import {
  checkLimitsAndUnlocks,
  getEffectivePopulationCap,
  getUsedPopulationCount,
} from '../core/actions/limits.action.ts';
import { calculateCost } from '../core/actions/cost.action.ts';
import { calculateAttack } from '../core/actions/attack.action.ts';
import { calculateDefense } from '../core/actions/defense.action.ts';
import { calculateSpeed } from '../core/actions/speed.action.ts';
import { calculateProduction } from '../core/actions/production.action.ts';
import { calculateGather } from '../core/actions/gather.action.ts';
import { getEffectiveTerrainAt } from '../core/map/defaultTerrain.ts';
import {
  getBuildingPortraitUrl,
  getUnitPortraitUrl,
} from '../game/regionalStyleRegistry.ts';

interface BottomRtsHudProps {
  snapshot: WorldSnapshot;
  currentPlayer: PlayerState | undefined;
  selectedEntities: EntityInstance[];
  pendingBuildModuleId: string | null;
  pendingRoadAction: 'build_or_upgrade' | 'delete' | null;
  pendingBridgeBuildActive?: boolean;
  pendingRallyBuildingId: string | null;
  pendingPatrolMode: boolean;
  onStartBuildPlacement: (buildingModuleId: string | null) => void;
  onStartRoadAction: (action: 'build_or_upgrade' | 'delete' | null) => void;
  onToggleBridgeBuildMode?: () => void;
  onStartRallyPlacement: (buildingEntityId: string | null) => void;
  onStartPatrolPlacement: (active: boolean) => void;
  onResetRallyPoint: (buildingEntityId: string) => void;
  onSelectAllMyWorkers: () => void;
  onSelectIdleMyWorkers: () => void;
  onFocusSingleEntity: (entity: EntityInstance) => void;
  onFocusSelection: () => void;
  onTrainUnit: (
    buildingEntityId: string,
    unitModuleId: string,
    gender?: WorkerGender,
    count?: number,
  ) => void;
  onUpgradeBuilding: (buildingEntityId: string) => void;
  onReseedFarm: (buildingEntityId: string) => void;
  onToggleFarmAutoReseed?: (buildingEntityId: string) => void;
  onResearchTech: (buildingEntityId: string, techId: string) => void;
  onResearchUnitUpgrade: (
    buildingEntityId: string,
    unitModuleId: string,
    stat: UnitUpgradeStat,
  ) => void;
  onCancelBuildingAction: (args: {
    buildingEntityId: string;
    action: 'train' | 'upgrade' | 'research' | 'reseed';
    unitModuleId?: string;
    techId?: string;
    count?: number;
  }) => void;
  onMarketTrade: (
    buildingEntityId: string,
    sellResourceId: ResourceId,
    buyResourceId: ResourceId,
    sellAmount: number,
  ) => void;
  onStopUnits: (unitIds: string[]) => void;
  onSetUnitsStance: (unitIds: string[], stance: UnitCombatStance) => void;
  onReturnCargo: (workerIds: string[]) => void;
  onDestroyEntities: (entityIds: string[]) => void;
  onToggleGate: (buildingEntityId: string) => void;
  onEvaluateCouncil: () => Promise<void>;
  councilLoading: boolean;
  councilError: string | null;
  councilResult: CouncilEvaluationResult | null;
}

interface ActionTooltipData {
  id: string;
  title: string;
  subtitle?: string;
  description: string;
  costs?: Array<{ id: ResourceId; name: string; amount: number; color: string }>;
  stats?: Array<{ label: string; value: string }>;
  warning?: string | null;
  statusTag?: string | null;
}

const ROMAN_LEVELS = ['', 'I', 'II', 'III', 'IV', 'V'];

const ORDERED_BUILDINGS = [
  'samamasakhliso',
  'house',
  'warehouse',
  'farm',
  'market',
  'smithy',
  'academy',
  'monastery',
  UNIFIED_MINE_BUILD_ID,
  'infantry_barracks',
  'archer_barracks',
  'cavalry_barracks',
  'artillery_foundry',
  'palisade',
  'wood_gate',
  'stone_wall',
  'gate',
  'watchtower',
];

function romanNumeral(lvl: number): string {
  return ROMAN_LEVELS[lvl] ?? String(lvl);
}

function describeEntityActivity(
  ent: EntityInstance,
  params: GameParameters,
  allEntities: Record<string, EntityInstance>,
): string {
  if (ent.entityType === 'building') {
    if (!ent.completed) {
      return `მშენებლობა ${Math.round(ent.buildProgress * 100)}%`;
    }
    if (ent.upgrading) {
      return `დონე ${ent.upgrading.targetLevel} (${Math.max(0, ent.upgrading.remainingSec).toFixed(0)}წმ)`;
    }
    if (ent.researching) {
      if (ent.researching.unitUpgrade) {
        const uu = ent.researching.unitUpgrade;
        const uName = params.units[uu.unitModuleId]?.name ?? uu.unitModuleId;
        const statLabel = uu.stat === 'attack' ? 'შეტევა' : 'დაცვა';
        return `${uName}: ${statLabel} Lv ${uu.targetLevel} (${Math.max(0, ent.researching.remainingSec).toFixed(0)}წმ)`;
      }
      const tName = params.technologies?.[ent.researching.techId]?.name ?? ent.researching.techId;
      return `კვლევა: ${tName} (${Math.max(0, ent.researching.remainingSec).toFixed(0)}წმ)`;
    }
    if (ent.trainingQueue.length > 0) {
      const q = ent.trainingQueue[0];
      const uName = params.units[q.unitModuleId]?.name ?? q.unitModuleId;
      return `წვრთნა: ${uName} (${Math.max(0, q.remainingSec).toFixed(0)}წმ)`;
    }
    if (params.buildings[ent.moduleId]?.isDropoff) {
      return 'რესურსების ჩაბარების პუნქტი';
    }
    if (ent.moduleId === 'farm') {
      if (ent.sowing) {
        return `გლეხი თესავს ყანას (${Math.max(0, ent.sowing.remainingSec).toFixed(0)}წმ)`;
      }
      if (ent.reseeding) {
        return `მოსავალი იზრდება (${Math.max(0, ent.reseeding.remainingSec).toFixed(0)}წმ)`;
      }
      if (ent.farmDepleted) {
        return 'გამოფიტული — საჭიროა დათესვა';
      }
      const maxF = Math.max(
        1,
        ent.farmFoodMax ?? params.mapGeneration?.farmEconomy?.initialFoodReserve ?? 900,
      );
      const remF = Math.max(0, Math.round(ent.farmFoodRemaining ?? maxF));
      return `მოსავლის მარაგი: ${remF} / ${Math.round(maxF)}`;
    }
    if (ent.moduleId === 'market') {
      return 'რესურსების გაცვლა';
    }
    if (params.buildings[ent.moduleId]?.isGate) {
      if (ent.gateLocked) {
        return 'კარიბჭე დალუქულია · სრულად ჩაკეტილია';
      }
      return ent.gateOpen
        ? 'კარიბჭე ღიაა · ავტომატური რეჟიმი'
        : 'კარიბჭე დახურულია · იღება საკუთარი იუნიტებისთვის';
    }
    if ((params.buildings[ent.moduleId]?.attackDamage ?? 0) > 0) {
      return 'დაცვითი კოშკი · ავტომატური სროლა';
    }
    return 'მზადყოფნაშია';
  }

  const uParams = params.units[ent.moduleId];
  const stance = ent.stance ?? getDefaultUnitStance(uParams?.branch);
  const stanceLabel = UNIT_STANCE_LABELS[stance] ?? stance;

  if (ent.waitingForGateId) return 'ელოდება კარიბჭის გაღებას';
  if (ent.dropoffInsideBuildingId) return 'აბარებს ტვირთს დარბაზში';
  if (ent.targetEntityId) return `ბრძოლაშია · ${stanceLabel}`;
  if (ent.buildTargetId) return 'აშენებს შენობას';
  if (ent.buildBridgeTargetId) return 'აშენებს ხიდს';
  if (ent.buildRoadTargetId) return 'აგებს გზას';
  if (ent.repairTargetId) return 'არემონტებს შენობას';
  if (ent.dropoffTargetId) {
    const d = allEntities[ent.dropoffTargetId];
    const dName = d ? params.buildings[d.moduleId]?.shortName ?? 'საწყობში' : 'საწყობში';
    return `მიაქვს ტვირთი (${dName})`;
  }
  if (ent.sowFarmTargetId) return 'თესავს ყანას';
  if (ent.gatherFarmId) return 'აგროვებს მოსავალს';
  if (ent.isWaitingForFarm) return 'ელოდება ფერმის მოსავალს';
  if (ent.gatherTile) return 'მოიპოვებს რესურსს';
  if (stance === 'patrol' && ent.patrolRoute) return 'პატრულირებს';
  if (ent.targetX != null && ent.targetY != null) return `გადაადგილდება · ${stanceLabel}`;
  if (uParams && uParams.branch !== 'civilian') {
    return `რეჟიმი: ${stanceLabel}`;
  }
  return 'თავისუფალია';
}

interface CossacksIconTileProps {
  tooltip: ActionTooltipData;
  onHoverTooltip: (tip: ActionTooltipData | null, pinned?: boolean) => void;
  onExecute: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onCancel?: (shiftKey: boolean) => void;
  disabled?: boolean;
  locked?: boolean;
  active?: boolean;
  completed?: boolean;
  progress?: number; // 0..1
  topLeftBadge?: string | number | null;
  bottomRightBadge?: string | null;
  oreDotColor?: string | null;
  isBuildingFrame?: boolean;
  sizeClass?: string;
  ariaLabel: string;
  children: React.ReactNode;
}

/**
 * Cossacks-authentic square icon button (>=48x48px touch target) supporting:
 * - Desktop: Hover shows rich tooltip banner; Left click executes/queues; Right click cancels active progress/queue (Shift+Right cancels 5).
 * - Touch: Quick tap executes/queues; Long-press cancels active progress/queue (without tooltip), or opens tooltip when idle.
 */
const CossacksIconTile: React.FC<CossacksIconTileProps> = ({
  tooltip,
  onHoverTooltip,
  onExecute,
  onCancel,
  disabled = false,
  locked = false,
  active = false,
  completed = false,
  progress,
  topLeftBadge,
  bottomRightBadge,
  oreDotColor,
  isBuildingFrame = false,
  sizeClass = 'w-12 h-12 sm:w-[52px] sm:h-[52px]',
  ariaLabel,
  children,
}) => {
  const longPressTimerRef = useRef<number | null>(null);
  const longPressFiredRef = useRef(false);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current != null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearLongPress(), [clearLongPress]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    longPressFiredRef.current = false;
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      clearLongPress();
      if (onCancel) {
        longPressTimerRef.current = window.setTimeout(() => {
          longPressFiredRef.current = true;
          onCancelRef.current?.(false);
        }, 420);
      } else {
        longPressTimerRef.current = window.setTimeout(() => {
          longPressFiredRef.current = true;
          onHoverTooltip(tooltip, true);
        }, 280);
      }
    }
  };

  const handlePointerUpOrCancel = () => {
    clearLongPress();
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    // Clicking NEVER opens the floating info banner above the HUD (only mouse hover or touch long-press does).
    if (disabled || locked) {
      return;
    }
    onExecute(e);
  };

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') {
          onHoverTooltip(tooltip, false);
        }
      }}
      onPointerLeave={(e) => {
        clearLongPress();
        if (e.pointerType === 'mouse') {
          onHoverTooltip(null, false);
        }
      }}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (longPressFiredRef.current) {
          longPressFiredRef.current = false;
          return;
        }
        if (onCancelRef.current) {
          onCancelRef.current(e.shiftKey);
        }
      }}
      onClick={handleClick}
      className={`group relative ${sizeClass} select-none touch-manipulation overflow-hidden transition-transform duration-100 active:scale-95 cursor-pointer flex items-center justify-center border ${
        active
          ? 'border-[#F2C94C] bg-[#3E311A]/95 shadow-[inset_0_0_0_1px_#F2C94C,0_0_10px_rgba(242,201,76,0.45)]'
          : completed
            ? 'border-[#3E8E4B] bg-[#182B1B]/90'
            : locked
              ? 'border-[#544636]/75 bg-[#191C16]/75 grayscale opacity-55 hover:opacity-80'
              : disabled
                ? 'border-[#734A3C]/85 bg-[#241B17]/85 opacity-75 hover:opacity-95'
                : 'border-[#8C6A3D] bg-[#201A13]/92 hover:border-[#E5C169] hover:bg-[#2C2318]/95 shadow-[inset_0_1px_0_rgba(255,232,175,0.2)]'
      }`}
    >
      {/* Classic Cossacks triangular house gable frame overlay for construction icons */}
      {isBuildingFrame && (
        <svg
          viewBox="0 0 52 52"
          className="pointer-events-none absolute inset-0 w-full h-full z-10"
          aria-hidden="true"
        >
          <polyline
            points="3,16 26,3 49,16"
            fill="none"
            stroke={active ? '#F5D36C' : locked ? '#7E766B' : '#C89B4B'}
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {/* Icon Content */}
      <div className="w-full h-full flex items-center justify-center p-1">
        {children}
      </div>

      {/* Live progress fill sweep (training / upgrading / researching) */}
      {typeof progress === 'number' && progress > 0 && progress < 1 && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 bg-[#E5B942]/35 border-t border-[#F2C94C] z-10"
          style={{ height: `${Math.max(8, Math.round(progress * 100))}%` }}
        />
      )}

      {/* Top-left badge (queue count or gender indicator) */}
      {topLeftBadge != null && topLeftBadge !== '' && (
        <span className="pointer-events-none absolute top-0.5 left-0.5 z-20 px-1 leading-tight bg-black/80 text-[10px] font-bold font-numeric text-[#F8E7B9] border border-[#8C6A3D]/60">
          {topLeftBadge}
        </span>
      )}

      {/* Bottom-left ore indicator dot (Coal / Iron / Gold mines) */}
      {oreDotColor && (
        <span
          className="pointer-events-none absolute bottom-1 left-1 z-20 w-2.5 h-2.5 rounded-full border border-white/80 shadow"
          style={{ backgroundColor: oreDotColor }}
        />
      )}

      {/* Bottom-right Roman tier / lock / checkmark badge */}
      {completed ? (
        <span className="pointer-events-none absolute bottom-0.5 right-0.5 z-20 bg-[#1B4324]/95 border border-[#4ADE80]/70 p-0.5">
          <Check className="w-2.5 h-2.5 text-[#4ADE80]" />
        </span>
      ) : locked ? (
        <span className="pointer-events-none absolute bottom-0.5 right-0.5 z-20 bg-black/80 p-0.5">
          <Lock className="w-2.5 h-2.5 text-[#D6C9B4]" />
        </span>
      ) : bottomRightBadge ? (
        <span className="pointer-events-none absolute bottom-0 right-0.5 z-20 text-[10px] font-bold font-numeric text-[#F6D365] drop-shadow-[0_1px_2px_rgba(0,0,0,1)]">
          {bottomRightBadge}
        </span>
      ) : null}
    </button>
  );
};

export const BottomRtsHud: React.FC<BottomRtsHudProps> = ({
  snapshot,
  currentPlayer,
  selectedEntities,
  pendingBuildModuleId,
  pendingRoadAction,
  pendingBridgeBuildActive = false,
  pendingRallyBuildingId,
  pendingPatrolMode,
  onStartBuildPlacement,
  onStartRoadAction,
  onToggleBridgeBuildMode,
  onStartRallyPlacement,
  onStartPatrolPlacement,
  onResetRallyPoint,
  onSelectAllMyWorkers,
  onSelectIdleMyWorkers,
  onFocusSingleEntity,
  onFocusSelection,
  onTrainUnit,
  onUpgradeBuilding,
  onReseedFarm,
  onToggleFarmAutoReseed,
  onResearchTech,
  onResearchUnitUpgrade,
  onCancelBuildingAction,
  onMarketTrade,
  onStopUnits,
  onSetUnitsStance,
  onReturnCargo,
  onDestroyEntities,
  onToggleGate,
  onEvaluateCouncil,
  councilLoading,
  councilError,
  councilResult,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState<'none' | 'formulas' | 'council'>('none');
  const [activeTooltip, setActiveTooltip] = useState<ActionTooltipData | null>(null);
  const [tooltipPinned, setTooltipPinned] = useState(false);
  const [marketSellRes, setMarketSellRes] = useState<ResourceId>('wood');
  const [marketBuyRes, setMarketBuyRes] = useState<ResourceId>('gold');
  const [marketSellAmount, setMarketSellAmount] = useState<number>(100);
  const [destroyArmed, setDestroyArmed] = useState(false);

  const params = snapshot.parameters;
  const uid = currentPlayer?.uid ?? '';
  const playerStyle = currentPlayer?.regionalStyle ?? params.general.defaultRegionalStyle ?? 'adjara';
  const myResearchedTechs = currentPlayer?.researchedTechs ?? [];

  const handleHoverTooltip = useCallback(
    (tip: ActionTooltipData | null, pinned = false) => {
      if (tip) {
        setActiveTooltip(tip);
        setTooltipPinned(pinned);
      } else {
        setTooltipPinned((isPinned) => {
          if (!isPinned) {
            setActiveTooltip(null);
          }
          return isPinned;
        });
      }
    },
    [],
  );

  // Clear pinned tooltip & armed destroy confirmation when selection changes
  const selectionKey = selectedEntities.map((e) => e.id).join(',');
  useEffect(() => {
    setActiveTooltip(null);
    setTooltipPinned(false);
    setDestroyArmed(false);
  }, [selectionKey]);

  // Auto-disarm 2-step kill/demolish button after 3.5s
  useEffect(() => {
    if (!destroyArmed) return;
    const t = window.setTimeout(() => setDestroyArmed(false), 3500);
    return () => window.clearTimeout(t);
  }, [destroyArmed]);

  const primary = selectedEntities[0] ?? null;

  // Auto-clear tooltip if its technology or building upgrade finishes and disappears from the menu
  const techsKey = myResearchedTechs.join(',');
  const primaryLevel = primary?.level ?? 0;
  const unitUpgradesKey = JSON.stringify(currentPlayer?.unitUpgrades ?? {});
  useEffect(() => {
    setActiveTooltip((prev) => {
      if (!prev) return null;
      if (prev.id.startsWith('tech_')) {
        const tId = prev.id.slice('tech_'.length);
        if (myResearchedTechs.includes(tId)) {
          setTooltipPinned(false);
          return null;
        }
      }
      if (
        primary &&
        prev.id === `upg_${primary.id}` &&
        primary.entityType === 'building'
      ) {
        const bp = params.buildings[primary.moduleId];
        if (bp && (primary.level || 1) >= getBuildingMaxLevel(bp)) {
          setTooltipPinned(false);
          return null;
        }
      }
      return prev;
    });
  }, [techsKey, primaryLevel, unitUpgradesKey, primary, myResearchedTechs, params.buildings]);

  const mySelectedUnits = useMemo(
    () =>
      selectedEntities.filter(
        (e) => e.entityType === 'unit' && e.ownerUid === uid,
      ),
    [selectedEntities, uid],
  );

  const mySelectedWorkers = useMemo(
    () => mySelectedUnits.filter((u) => params.units[u.moduleId]?.canBuild),
    [mySelectedUnits, params.units],
  );

  const workersWithCargo = useMemo(
    () =>
      mySelectedWorkers.filter(
        (w) => w.carriedResource && (w.carriedAmount ?? 0) > 0,
      ),
    [mySelectedWorkers],
  );

  const allMyWorkersList = useMemo(
    () =>
      Object.values(snapshot.entities).filter(
        (e) =>
          e.entityType === 'unit' &&
          e.ownerUid === uid &&
          !e.isPermanentEditorElement &&
          params.units[e.moduleId]?.canBuild,
      ),
    [snapshot.entities, uid, params.units],
  );
  const allMyWorkersCount = allMyWorkersList.length;

  const idleMyWorkersCount = useMemo(
    () =>
      allMyWorkersList.filter(
        (w) =>
          w.targetX == null &&
          w.targetY == null &&
          !w.targetEntityId &&
          !w.buildTargetId &&
          !w.buildBridgeTargetId &&
          !w.buildRoadTargetId &&
          !w.sowFarmTargetId &&
          !w.repairTargetId &&
          !w.gatherTile &&
          !w.gatherFarmId &&
          !w.dropoffTargetId &&
          !w.dropoffInsideBuildingId,
      ).length,
    [allMyWorkersList],
  );

  const usedPop = useMemo(
    () => (uid ? getUsedPopulationCount(uid, snapshot.entities) : 0),
    [uid, snapshot.entities],
  );
  const popCap = useMemo(
    () => (uid ? getEffectivePopulationCap(uid, snapshot.entities, params) : params.general.basePopulationCap),
    [uid, snapshot.entities, params],
  );

  const primaryRelation = primary
    ? resolveDiplomaticRelation(primary, uid, snapshot.players)
    : 'own';
  const primaryDipColor = getDiplomaticColor(
    primaryRelation,
    params,
    currentPlayer?.color,
  );
  const primaryDipLabel = getDiplomaticLabel(primaryRelation);

  const [workerCategory, setWorkerCategory] = useState<
    'none' | 'economic' | 'military' | 'fortifications'
  >('none');
  useEffect(() => {
    if (mySelectedWorkers.length === 0) {
      setWorkerCategory('none');
    }
  }, [mySelectedWorkers.length]);

  const ECONOMIC_BUILDING_IDS = useMemo(
    () => ['samamasakhliso', 'house', 'warehouse', 'farm', 'market', UNIFIED_MINE_BUILD_ID],
    [],
  );
  const MILITARY_TECH_BUILDING_IDS = useMemo(
    () => ['smithy', 'academy', 'monastery', 'infantry_barracks', 'archer_barracks', 'cavalry_barracks', 'artillery_foundry'],
    [],
  );
  const FORTIFICATION_BUILDING_IDS = useMemo(
    () => ['palisade', 'wood_gate', 'stone_wall', 'gate', 'watchtower'],
    [],
  );

  // Ordered building list for Cossacks 2x6 worker construction grid (3 mines unified into 1 Mine button)
  const buildingMenuItems = useMemo(() => {
    const all = EntityRegistry.listBuildings();
    const byId = new Map(all.map((b) => [b.id, b]));
    const items: Array<
      | { kind: 'unified_mine'; id: typeof UNIFIED_MINE_BUILD_ID }
      | { kind: 'building'; id: string; module: (typeof all)[number] }
    > = [];
    const hiddenMineSet = new Set<string>(MINE_MODULE_IDS);
    for (const id of ORDERED_BUILDINGS) {
      if (id === UNIFIED_MINE_BUILD_ID) {
        items.push({ kind: 'unified_mine', id: UNIFIED_MINE_BUILD_ID });
        continue;
      }
      const mod = byId.get(id);
      if (mod) items.push({ kind: 'building', id: mod.id, module: mod });
    }
    for (const b of all) {
      if (!ORDERED_BUILDINGS.includes(b.id) && !hiddenMineSet.has(b.id)) {
        items.push({ kind: 'building', id: b.id, module: b });
      }
    }
    return items;
  }, []);

  const activeBuildingItems = useMemo(() => {
    if (workerCategory === 'none') return [];
    return buildingMenuItems.filter((item) => {
      const id = item.kind === 'unified_mine' ? UNIFIED_MINE_BUILD_ID : item.module.id;
      if (workerCategory === 'economic') return ECONOMIC_BUILDING_IDS.includes(id);
      if (workerCategory === 'fortifications') return FORTIFICATION_BUILDING_IDS.includes(id);
      return MILITARY_TECH_BUILDING_IDS.includes(id);
    });
  }, [
    buildingMenuItems,
    workerCategory,
    ECONOMIC_BUILDING_IDS,
    MILITARY_TECH_BUILDING_IDS,
    FORTIFICATION_BUILDING_IDS,
  ]);

  const primaryBuildingTechs = useMemo(() => {
    if (!primary || primary.entityType !== 'building') return [];
    return Object.values(params.technologies ?? {}).filter(
      (t) => t.buildingModuleId === primary.moduleId,
    );
  }, [primary, params.technologies]);

  // Live modular formula breakdowns for portrait stats & Formulas drawer
  const liveFormulas = useMemo(() => {
    if (!primary) return null;
    const terrain = getEffectiveTerrainAt(
      Math.round(primary.x),
      Math.round(primary.y),
      snapshot.mapWidth,
      snapshot.mapHeight,
      snapshot.terrainOverrides,
      snapshot.mapSeed,
      snapshot.parameters.mapGeneration,
      snapshot.regionId,
    );
    const ownerPlayer = snapshot.players[primary.ownerUid];
    const ownerTechs = ownerPlayer?.researchedTechs ?? [];
    const ownerHalls = Object.values(snapshot.entities).filter(
      (e) =>
        e.entityType === 'building' &&
        e.ownerUid === primary.ownerUid &&
        e.completed &&
        e.moduleId === 'samamasakhliso',
    );
    const hasHall = ownerHalls.length > 0;
    const nearHall = ownerHalls.some(
      (h) => Math.hypot(h.x - primary.x, h.y - primary.y) <= 5.5,
    );

    const defRes = calculateDefense({
      entity: primary,
      terrain,
      researchedTechs: ownerTechs,
      unitUpgrades: ownerPlayer?.unitUpgrades,
      params,
    });

    if (primary.entityType === 'unit') {
      const uParams = params.units[primary.moduleId];
      const atkRes = calculateAttack({
        attacker: primary,
        defender: undefined,
        attackerTerrain: terrain,
        defenderTerrain: 'plain',
        attackerResearchedTechs: ownerTechs,
        defenderResearchedTechs: [],
        attackerUnitUpgrades: ownerPlayer?.unitUpgrades,
        attackerIsBankrupt: Boolean(ownerPlayer?.isBankrupt),
        params,
      });
      const spdRes = calculateSpeed({
        unit: primary,
        terrain,
        researchedTechs: ownerTechs,
        params,
      });

      let gatherPreview = null;
      if (uParams?.canBuild) {
        const activeFarm = primary.gatherFarmId
          ? snapshot.entities[primary.gatherFarmId]
          : null;
        let gatherTerrain = terrain;
        if (!activeFarm && primary.gatherTile) {
          gatherTerrain = getEffectiveTerrainAt(
            Math.round(primary.gatherTile.x),
            Math.round(primary.gatherTile.y),
            snapshot.mapWidth,
            snapshot.mapHeight,
            snapshot.terrainOverrides,
            snapshot.mapSeed,
            snapshot.parameters.mapGeneration,
            snapshot.regionId,
          );
        }
        const gatherNearHall = activeFarm
          ? ownerHalls.some(
              (h) => Math.hypot(h.x - activeFarm.x, h.y - activeFarm.y) <= 5.5,
            )
          : nearHall;
        gatherPreview = calculateGather({
          source: activeFarm ? 'farm' : 'terrain',
          terrain:
            gatherTerrain === 'forest' || gatherTerrain === 'quarry'
              ? gatherTerrain
              : 'forest',
          hasSamamasakhliso: hasHall,
          nearSamamasakhliso: gatherNearHall,
          farmLevel: activeFarm?.level ?? 1,
          researchedTechs: ownerTechs,
          cycleSec: Math.max(0.4, uParams.gatherCycleSec ?? 1),
          params,
        });
      }

      const baseAttack = uParams?.baseAttack ?? 0;
      const baseDefense = uParams?.baseDefense ?? 0;
      const baseSpeed = uParams?.baseSpeed ?? 0;
      const baseRange = uParams?.attackRange ?? 0;
      const effectiveRange = getUnitEffectiveRange(uParams, ownerTechs, params, terrain);
      const minRange = getUnitMinAttackRange(uParams);
      const baseReloadSec = uParams?.attackCooldownSec ?? 1;
      const effectiveReloadSec = getUnitEffectiveReloadSec(uParams, ownerTechs, params);
      const buildSpeedPct = uParams?.canBuild
        ? getTechBonusTotal(ownerTechs, 'build_speed_percent', params)
        : 0;
      const carryCap = uParams?.canBuild
        ? Math.max(
            1,
            Math.round(
              (uParams.carryCapacity ?? 15) +
                getTechBonusTotal(ownerTechs, 'carry_capacity_flat', params),
            ),
          )
        : 0;

      return {
        terrain,
        defense: defRes,
        attack: atkRes,
        speed: spdRes,
        production: null,
        productionRateText: '',
        gather: gatherPreview,
        baseAttack,
        baseDefense,
        baseSpeed,
        baseRange,
        effectiveRange,
        minRange,
        baseReloadSec,
        effectiveReloadSec,
        buildSpeedPct,
        carryCap,
        dropoffBonusPct: 0,
        trainSpeedPct: 0,
        farmProdBonusPct: 0,
        towerAttack: 0,
        towerBaseAttack: 0,
        towerRange: 0,
        towerBaseRange: 0,
        healRadius: 0,
        healHpPerSec: 0,
        healAllies: false,
        isRangedOrArtillery:
          uParams?.branch === 'ranged' || uParams?.branch === 'artillery',
      };
    }

    const bParams = params.buildings[primary.moduleId];
    const bLevel = Math.max(1, primary.level || 1);
    const hasProd =
      Boolean(bParams?.extractsResources && bParams.extractsResources.length > 0) ||
      Boolean(bParams && hasNonZeroResources(bParams.productionPerCycle));
    let effectiveProdTerrain = terrain;
    if (bParams?.requiredTerrain && effectiveProdTerrain !== bParams.requiredTerrain) {
      const fp = getBuildingFootprint(bParams);
      const cells = getFootprintCells(Math.round(primary.x), Math.round(primary.y), fp.w, fp.h);
      for (const c of cells) {
        const ct = getEffectiveTerrainAt(
          c.x,
          c.y,
          snapshot.mapWidth,
          snapshot.mapHeight,
          snapshot.terrainOverrides,
          snapshot.mapSeed,
          snapshot.parameters.mapGeneration,
          snapshot.regionId,
        );
        if (ct === bParams.requiredTerrain) {
          effectiveProdTerrain = ct;
          break;
        }
      }
    }
    const prodRes = hasProd
      ? calculateProduction({
          building: primary,
          terrain: effectiveProdTerrain,
          nearSamamasakhliso: nearHall,
          researchedTechs: ownerTechs,
          params,
        })
      : null;

    const prodCycleSec = Math.max(0.5, bParams?.productionCycleSec || 1);
    const productionRateText = prodRes
      ? RESOURCE_IDS.filter((rid) => (prodRes.production[rid] ?? 0) > 0)
          .map((rid) => {
            const perSec = Number(((prodRes.production[rid] ?? 0) / prodCycleSec).toFixed(2));
            const numTxt = Number.isInteger(perSec) ? String(perSec) : perSec.toFixed(2).replace(/0$/, '');
            return `+${numTxt} ${params.resources[rid]?.name ?? rid}/წმ`;
          })
          .join(', ')
      : '';

    const dropoffBonusPct = bParams
      ? getBuildingLevelEffectTotal(
          bParams,
          bLevel,
          'dropoff_bonus_percent',
          params.modifiers,
        )
      : 0;
    const trainSpeedPct = bParams
      ? getBuildingLevelEffectTotal(
          bParams,
          bLevel,
          'train_speed_percent',
          params.modifiers,
        )
      : 0;
    const farmProdBonusPct =
      bParams && primary.moduleId === 'farm'
        ? getBuildingLevelEffectTotal(
            bParams,
            bLevel,
            'production_percent',
            params.modifiers,
          )
        : 0;
    const towerBaseAttack = bParams?.attackDamage ?? 0;
    const towerBaseRange = bParams?.attackRange ?? 0;
    const towerAttack =
      towerBaseAttack > 0 && bParams
        ? towerBaseAttack +
          getBuildingLevelEffectTotal(
            bParams,
            bLevel,
            'tower_attack_flat',
            params.modifiers,
          )
        : 0;
    const towerRange =
      towerBaseRange > 0 && bParams
        ? Number(
            (
              towerBaseRange +
              getBuildingLevelEffectTotal(
                bParams,
                bLevel,
                'tower_range_flat',
                params.modifiers,
              )
            ).toFixed(1),
          )
        : 0;

    const healCfg = bParams
      ? getBuildingEffectiveHealing(bParams, bLevel, ownerTechs, params)
      : { healRadius: 0, healHpPerSec: 0, healAllies: false };

    return {
      terrain,
      defense: defRes,
      attack: null,
      speed: null,
      production: prodRes,
      productionRateText,
      gather: null,
      baseAttack: 0,
      baseDefense: bParams?.baseDefense ?? 0,
      baseSpeed: 0,
      baseRange: 0,
      effectiveRange: 0,
      minRange: 0,
      baseReloadSec: 0,
      effectiveReloadSec: 0,
      buildSpeedPct: 0,
      carryCap: 0,
      dropoffBonusPct,
      trainSpeedPct,
      farmProdBonusPct,
      towerAttack,
      towerBaseAttack,
      towerRange,
      towerBaseRange,
      healRadius: healCfg.healRadius,
      healHpPerSec: healCfg.healHpPerSec,
      healAllies: healCfg.healAllies,
      isRangedOrArtillery: false,
    };
  }, [primary, snapshot, params]);

  const effectiveWorkerCarryCap = useMemo(() => {
    const baseCap = params.units.worker?.carryCapacity ?? 15;
    const bonus = getTechBonusTotal(myResearchedTechs, 'carry_capacity_flat', params);
    return Math.max(1, Math.round(baseCap + bonus));
  }, [params, myResearchedTechs]);

  const primaryPortraitUrl = useMemo(() => {
    if (!primary) return getUnitPortraitUrl('worker', 'male', playerStyle);
    if (primary.entityType === 'building') {
      return getBuildingPortraitUrl(primary.regionalStyle ?? playerStyle, primary.moduleId);
    }
    return getUnitPortraitUrl(primary.moduleId, primary.gender, primary.regionalStyle ?? playerStyle);
  }, [primary, playerStyle]);

  const primaryTitle = useMemo(() => {
    if (!primary) return 'მზადყოფნა';
    if (primary.entityType === 'building') {
      return params.buildings[primary.moduleId]?.shortName ?? primary.moduleId;
    }
    const baseName = params.units[primary.moduleId]?.name ?? primary.moduleId;
    if (primary.moduleId === 'worker' && primary.gender) {
      return `${baseName} (${params.general.workerGenderLabels[primary.gender]})`;
    }
    return baseName;
  }, [primary, params]);

  const activeBuildParam = pendingBuildModuleId
    ? pendingBuildModuleId === UNIFIED_MINE_BUILD_ID
      ? {
          ...params.buildings.coal_mine,
          shortName: 'მაღარო',
          name: 'მაღარო (ნახშირი / რკინა / ოქრო)',
          footprintW: 2,
          footprintH: 2,
        }
      : params.buildings[pendingBuildModuleId]
    : null;

  const hasActivePlacementStrip = Boolean(
    activeBuildParam || pendingRoadAction || pendingRallyBuildingId,
  );

  if (selectedEntities.length === 0) {
    if (!hasActivePlacementStrip) {
      return null;
    }
    return (
      <section
        aria-label="მშენებლობის მართვის ზოლი"
        className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 sm:right-auto z-20 flex flex-col items-start gap-1.5 max-w-[calc(100vw-12px)] sm:max-w-[660px] pb-2"
      >
        {activeBuildParam && (
          <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 bg-[#282012]/95 border border-[#E5C169] text-[11px] text-[#F7DC8C] shadow">
            <Hammer className="w-3.5 h-3.5 shrink-0" />
            <span>
              დააწკაპუნეთ რუკაზე ასაშენებლად: <strong>{activeBuildParam.shortName}</strong> ({activeBuildParam.footprintW}×{activeBuildParam.footprintH})
            </span>
            <button
              type="button"
              onClick={() => onStartBuildPlacement(null)}
              className="ml-1 px-1.5 py-0.5 bg-black/50 hover:bg-black/80 border border-[#C89B3C]/60 text-[#F4E9D2] cursor-pointer"
            >
              გაუქმება
            </button>
          </div>
        )}
        {pendingRoadAction && !activeBuildParam && !pendingRallyBuildingId && (
          <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 bg-[#282012]/95 border border-[#E5C169] text-[11px] text-[#F7DC8C] shadow">
            {pendingRoadAction === 'delete' ? (
              <Eraser className="w-3.5 h-3.5 shrink-0 text-[#FCA5A5]" />
            ) : (
              <Route className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {pendingRoadAction === 'delete'
                ? 'დააწკაპუნეთ მოთამაშის გაყვანილ გზაზე წასაშლელად (საწყისი გზა დაცულია)'
                : 'დააწკაპუნეთ რუკაზე გზის დაგებისთვის / გასაუმჯობესებლად'}
            </span>
            <button
              type="button"
              onClick={() => onStartRoadAction(null)}
              className="ml-1 px-1.5 py-0.5 bg-black/50 hover:bg-black/80 border border-[#C89B3C]/60 text-[#F4E9D2] cursor-pointer"
            >
              გაუქმება
            </button>
          </div>
        )}
        {pendingRallyBuildingId && !activeBuildParam && (
          <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 bg-[#282012]/95 border border-[#F2C94C] text-[11px] text-[#F7DC8C] shadow">
            <Flag className="w-3.5 h-3.5 shrink-0" />
            <span>
              დააწკაპუნეთ რუკაზე <strong>შეკრების ადგილის</strong> დროშის დასაყენებლად
            </span>
            <button
              type="button"
              onClick={() => onStartRallyPlacement(null)}
              className="ml-1 px-1.5 py-0.5 bg-black/50 hover:bg-black/80 border border-[#C89B3C]/60 text-[#F4E9D2] cursor-pointer"
            >
              გაუქმება
            </button>
          </div>
        )}
      </section>
    );
  }

  if (collapsed) {
    return (
      <div className="pointer-events-none absolute bottom-2 left-2 z-20 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="pointer-events-auto flex items-center gap-2 px-3 py-2 bg-[#141D11]/90 border-2 border-[#7A5730] text-xs font-semibold text-[#F4E7C8] shadow-lg cursor-pointer hover:border-[#E5C169]"
        >
          <ChevronUp className="w-4 h-4 text-[#E5C169]" />
          <span>მენიუ ({primaryTitle})</span>
        </button>
        <button
          type="button"
          onClick={onFocusSelection}
          title="მონიშნულზე ფოკუსირება (F)"
          className="pointer-events-auto flex items-center gap-1 px-2.5 py-2 bg-[#141D11]/90 border-2 border-[#7A5730] text-xs font-semibold text-[#E5C169] shadow-lg cursor-pointer hover:border-[#E5C169]"
        >
          <Crosshair className="w-4 h-4 shrink-0" />
          <span>F</span>
        </button>
      </div>
    );
  }

  return (
    <section
      aria-label="სტრატეგიული მართვის პანელი"
      className="pointer-events-none absolute bottom-1.5 left-1.5 right-1.5 sm:right-auto z-20 flex flex-col items-start gap-1.5 max-w-[calc(100vw-12px)] sm:max-w-[660px] max-h-[calc(100dvh-54px)] overflow-y-auto touch-auto pb-2"
    >
      {/* 1. Cossacks-style Floating Hover / Long-Press Parameter Tooltip Banner */}
      {activeTooltip && (
        <div
          className="pointer-events-auto w-full sm:w-auto sm:min-w-[340px] sm:max-w-[560px] px-3 py-2 bg-[#121910]/94 border-2 border-[#9B7540] shadow-[0_6px_22px_rgba(0,0,0,0.75)] text-[#F4E9D2]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-baseline gap-2 flex-wrap">
                <span className="text-xs sm:text-[13px] font-bold text-[#F7DC8C]">
                  {activeTooltip.title}
                </span>
                {activeTooltip.subtitle && (
                  <span className="text-[11px] text-[#C8B99B]">
                    {activeTooltip.subtitle}
                  </span>
                )}
                {activeTooltip.statusTag && (
                  <span className="text-[11px] font-semibold text-[#4ADE80]">
                    · {activeTooltip.statusTag}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#DFD3BA] leading-snug mt-0.5">
                {activeTooltip.description}
              </p>
            </div>
            {tooltipPinned && (
              <button
                type="button"
                onClick={() => {
                  setTooltipPinned(false);
                  setActiveTooltip(null);
                }}
                aria-label="დახურვა"
                className="p-1 text-[#C8B99B] hover:text-white shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Resource Cost Strip (exact Cossacks style: Gold: 550 Food: 120) */}
          {activeTooltip.costs && activeTooltip.costs.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1.5 pt-1 border-t border-[#8C6A3D]/40 text-[11px] font-numeric">
              {activeTooltip.costs.map((ci) => {
                const have = currentPlayer?.resources[ci.id] ?? 0;
                const enough = have >= ci.amount;
                return (
                  <span key={ci.id} className="inline-flex items-center gap-1">
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: ci.color }}
                    />
                    <span className="text-[#C8B99B]">{ci.name}:</span>
                    <span className={enough ? 'font-bold text-[#F5ECD7]' : 'font-bold text-[#F87171]'}>
                      {ci.amount}
                    </span>
                  </span>
                );
              })}
            </div>
          )}

          {/* Parameters Row */}
          {activeTooltip.stats && activeTooltip.stats.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px] text-[#C8B99B] font-numeric">
              {activeTooltip.stats.map((st) => (
                <span key={st.label}>
                  {st.label}: <strong className="text-[#F4E9D2]">{st.value}</strong>
                </span>
              ))}
            </div>
          )}

          {/* Explicit Lock / Unavailability Reason */}
          {activeTooltip.warning && (
            <div className="mt-1.5 text-[11px] font-semibold text-[#FCA5A5]">
              ⚠ {activeTooltip.warning}
            </div>
          )}
        </div>
      )}

      {/* 2. Optional Floating Formulas / Royal Council Overlay Drawer */}
      {drawer !== 'none' && (
        <div className="pointer-events-auto w-full sm:w-[460px] max-h-[210px] overflow-y-auto px-3 py-2.5 bg-[#121910]/94 border-2 border-[#8C6A3D] shadow-xl text-[#F4E9D2]">
          <div className="flex items-center justify-between gap-2 pb-1.5 mb-2 border-b border-[#8C6A3D]/40">
            <span className="text-xs font-bold text-[#F7DC8C]">
              {drawer === 'formulas' ? 'ცოცხალი ფორმულების ჩაშლა' : 'სამეფო სავაზირეო შეფასება'}
            </span>
            <button
              type="button"
              onClick={() => setDrawer('none')}
              className="p-0.5 text-[#C8B99B] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {drawer === 'formulas' && (
            liveFormulas && primary ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {liveFormulas.attack && (
                  <FormulaMiniCard
                    title="შეტევა"
                    total={liveFormulas.attack.value.toFixed(1)}
                    steps={liveFormulas.attack.steps}
                  />
                )}
                <FormulaMiniCard
                  title="დაცვა"
                  total={liveFormulas.defense.value.toFixed(1)}
                  steps={liveFormulas.defense.steps}
                />
                {liveFormulas.speed && (
                  <FormulaMiniCard
                    title="სიჩქარე"
                    total={`${liveFormulas.speed.value.toFixed(2)} უჯ/წმ`}
                    steps={liveFormulas.speed.steps}
                  />
                )}
                {liveFormulas.gather && (
                  <FormulaMiniCard
                    title="მოპოვება"
                    total={`${liveFormulas.gather.outcome.ratePerSec.toFixed(2)}/წმ · ${liveFormulas.gather.outcome.effectiveCycleSec.toFixed(2)}წმ`}
                    steps={liveFormulas.gather.details.steps}
                  />
                )}
                {liveFormulas.production && (
                  <FormulaMiniCard
                    title="წარმოება"
                    total={liveFormulas.productionRateText}
                    steps={liveFormulas.production.steps}
                  />
                )}
                {(liveFormulas.buildSpeedPct > 0 ||
                  liveFormulas.dropoffBonusPct > 0 ||
                  liveFormulas.trainSpeedPct > 0 ||
                  liveFormulas.farmProdBonusPct > 0 ||
                  liveFormulas.towerAttack > 0 ||
                  liveFormulas.healHpPerSec > 0 ||
                  (liveFormulas.effectiveRange > liveFormulas.baseRange) ||
                  liveFormulas.minRange > 0 ||
                  liveFormulas.isRangedOrArtillery ||
                  (liveFormulas.baseReloadSec > 0 &&
                    liveFormulas.effectiveReloadSec < liveFormulas.baseReloadSec)) && (
                  <div className="sm:col-span-2 px-2 py-1.5 bg-[#120F0C] border border-[#6B4A27]/60 text-[10px] font-numeric text-[#D6C9B4] flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    {liveFormulas.buildSpeedPct > 0 && (
                      <span>
                        მშენებლობა / შეკეთება:{' '}
                        <strong className="text-[#86EFAC]">+{liveFormulas.buildSpeedPct}%</strong>
                      </span>
                    )}
                    {liveFormulas.dropoffBonusPct > 0 && (
                      <span>
                        ჩაბარების ბონუსი:{' '}
                        <strong className="text-[#86EFAC]">+{liveFormulas.dropoffBonusPct}%</strong>
                      </span>
                    )}
                    {liveFormulas.trainSpeedPct > 0 && (
                      <span>
                        წვრთნის სიჩქარე:{' '}
                        <strong className="text-[#86EFAC]">+{liveFormulas.trainSpeedPct}%</strong>
                      </span>
                    )}
                    {liveFormulas.farmProdBonusPct > 0 && (
                      <span>
                        ფერმის მოსავლიანობა:{' '}
                        <strong className="text-[#86EFAC]">+{liveFormulas.farmProdBonusPct}%</strong>
                      </span>
                    )}
                    {liveFormulas.towerAttack > 0 && (
                      <span>
                        კოშკის ცეცხლი:{' '}
                        <strong className="text-[#F8E7B9]">
                          {Math.round(liveFormulas.towerAttack)} · მანძ. {liveFormulas.towerRange}
                        </strong>
                      </span>
                    )}
                    {liveFormulas.healHpPerSec > 0 && (
                      <span>
                        სამკურნალო არეალი:{' '}
                        <strong className="text-[#4ADE80]">
                          +{liveFormulas.healHpPerSec} HP/წმ · რადიუსი {liveFormulas.healRadius}
                          {liveFormulas.healAllies ? ' (საკუთარი + მოკავშირე)' : ' (მხოლოდ საკუთარი)'}
                        </strong>
                      </span>
                    )}
                    {(liveFormulas.effectiveRange > liveFormulas.baseRange ||
                      liveFormulas.minRange > 0) && (
                      <span>
                        სროლის მანძილი:{' '}
                        <strong className="text-[#86EFAC]">
                          {liveFormulas.effectiveRange}
                          {liveFormulas.effectiveRange > liveFormulas.baseRange
                            ? ` (+${Number((liveFormulas.effectiveRange - liveFormulas.baseRange).toFixed(1))})`
                            : ''}
                        </strong>
                        {liveFormulas.minRange > 0 && (
                          <span className="text-[#FCA5A5]">
                            {' '}
                            · მკვდარი ზონა &lt;{liveFormulas.minRange}
                          </span>
                        )}
                      </span>
                    )}
                    {(liveFormulas.isRangedOrArtillery ||
                      (liveFormulas.baseReloadSec > 0 &&
                        liveFormulas.effectiveReloadSec < liveFormulas.baseReloadSec)) && (
                      <span>
                        გადატენვა:{' '}
                        <strong
                          className={
                            liveFormulas.effectiveReloadSec < liveFormulas.baseReloadSec
                              ? 'text-[#86EFAC]'
                              : 'text-[#F8E7B9]'
                          }
                        >
                          {liveFormulas.effectiveReloadSec}წმ
                        </strong>
                        {liveFormulas.effectiveReloadSec < liveFormulas.baseReloadSec && (
                          <>
                            {' '}
                            <span className="text-[#9E907B]">({liveFormulas.baseReloadSec}წმ)</span>
                          </>
                        )}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-[#C8B99B]">
                მონიშნეთ იუნიტი ან შენობა რუკაზე მისი ცოცხალი ფორმულების სანახავად.
              </div>
            )
          )}

          {drawer === 'council' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[#D6C9B4]">
                  შეაფასე სამფლობელოს თავდაცვა და ეკონომიკა
                </span>
                <button
                  type="button"
                  disabled={councilLoading}
                  onClick={() => void onEvaluateCouncil()}
                  className="py-1 px-2.5 bg-[#7B2828] hover:bg-[#963232] disabled:opacity-50 border border-[#C89B3C]/60 text-[11px] font-semibold text-[#F4E9D2] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  {councilLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Scale className="w-3.5 h-3.5" />
                  )}
                  <span>შეფასება</span>
                </button>
              </div>
              {councilError && (
                <div className="text-[11px] text-[#FCA5A5]">{councilError}</div>
              )}
              {councilResult && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 text-[11px]">
                  <div className="p-1.5 bg-black/35 border border-[#8C6A3D]/40">
                    <div className="text-[#B8AA92]">თავდაცვა / ეკონ.</div>
                    <div className="font-numeric font-bold text-[#F4E9D2]">
                      {Math.round(councilResult.defenseReady.probability * 100)}% ·{' '}
                      {Math.round(councilResult.economyBalanced.probability * 100)}%
                    </div>
                  </div>
                  <div className="p-1.5 bg-black/35 border border-[#8C6A3D]/40">
                    <div className="text-[#B8AA92]">პრიორიტეტი</div>
                    <div className="font-semibold text-[#F7DC8C] truncate">
                      {councilResult.nextPriority.label}
                    </div>
                  </div>
                  <div className="p-1.5 bg-black/35 border border-[#8C6A3D]/40">
                    <div className="text-[#B8AA92]">
                      სიმტკიცე ({councilResult.strongholdScore.score.toFixed(1)}/{councilResult.strongholdScore.maxScore})
                    </div>
                    <div className="text-[#D6C9B4] truncate">
                      {councilResult.strongholdScore.topLabel}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 3. Pending Building / Rally Placement Strip */}
      {activeBuildParam && (
        <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 bg-[#282012]/95 border border-[#E5C169] text-[11px] text-[#F7DC8C] shadow">
          <Hammer className="w-3.5 h-3.5 shrink-0" />
          <span>
            დააწკაპუნეთ რუკაზე ასაშენებლად: <strong>{activeBuildParam.shortName}</strong> ({activeBuildParam.footprintW}×{activeBuildParam.footprintH})
          </span>
          <button
            type="button"
            onClick={() => onStartBuildPlacement(null)}
            className="ml-1 px-1.5 py-0.5 bg-black/50 hover:bg-black/80 border border-[#C89B3C]/60 text-[#F4E9D2] cursor-pointer"
          >
            გაუქმება
          </button>
        </div>
      )}
      {pendingRoadAction && !activeBuildParam && !pendingRallyBuildingId && (
        <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 bg-[#282012]/95 border border-[#E5C169] text-[11px] text-[#F7DC8C] shadow">
          {pendingRoadAction === 'delete' ? (
            <Eraser className="w-3.5 h-3.5 shrink-0 text-[#FCA5A5]" />
          ) : (
            <Route className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>
            {pendingRoadAction === 'delete'
              ? 'დააწკაპუნეთ მოთამაშის გაყვანილ გზაზე წასაშლელად (საწყისი გზა დაცულია)'
              : 'დააწკაპუნეთ რუკაზე გზის დაგებისთვის / გასაუმჯობესებლად'}
          </span>
          <button
            type="button"
            onClick={() => onStartRoadAction(null)}
            className="ml-1 px-1.5 py-0.5 bg-black/50 hover:bg-black/80 border border-[#C89B3C]/60 text-[#F4E9D2] cursor-pointer"
          >
            გაუქმება
          </button>
        </div>
      )}
      {pendingRallyBuildingId && !activeBuildParam && (
        <div className="pointer-events-auto flex items-center gap-2 px-3 py-1 bg-[#282012]/95 border border-[#F2C94C] text-[11px] text-[#F7DC8C] shadow">
          <Flag className="w-3.5 h-3.5 shrink-0" />
          <span>
            დააწკაპუნეთ რუკაზე <strong>შეკრების ადგილის</strong> დროშის დასაყენებლად
          </span>
          <button
            type="button"
            onClick={() => onStartRallyPlacement(null)}
            className="ml-1 px-1.5 py-0.5 bg-black/50 hover:bg-black/80 border border-[#C89B3C]/60 text-[#F4E9D2] cursor-pointer"
          >
            გაუქმება
          </button>
        </div>
      )}

      {/* 4. MAIN COSSACKS DOUBLE-FRAMED TRANSPARENT BOTTOM HUD */}
      <div className="pointer-events-auto w-full sm:w-auto flex items-stretch bg-[#152012]/80 backdrop-blur-[2px] border-2 border-[#6B4A27] ring-1 ring-[#B89054]/60 shadow-[0_8px_28px_rgba(0,0,0,0.68)]">
        {/* LEFT COMPARTMENT: Cossacks Portrait + Stats + Left Building Upgrade + Population */}
        <div className="w-[152px] sm:w-[178px] shrink-0 border-r-2 border-[#6B4A27] p-2 flex flex-col justify-between bg-[#10180E]/55">
          {/* Top anchor group: Title + Portrait + Left-side Building Upgrade/Demolish */}
          <div className="space-y-1.5">
            {/* Top title & diplomatic label */}
            <div className="flex items-center justify-between gap-1">
              <span className="text-[11px] font-bold text-[#F6E8C8] truncate leading-tight">
                {primaryTitle}
              </span>
              {primary && (
                <span
                  className="w-2.5 h-2.5 rounded-xs shrink-0 border border-black/70"
                  style={{ backgroundColor: primaryDipColor }}
                  title={primaryDipLabel}
                />
              )}
            </div>

            {/* Portrait + Classic Sword/Shield Side Readout (kept right beneath title) */}
            <div className="flex items-start gap-2">
              <div className="relative w-14 h-14 shrink-0 border-2 border-[#8C6A3D] bg-[#221C14]/90 overflow-hidden flex items-center justify-center">
                {primaryPortraitUrl ? (
                  <img
                    src={primaryPortraitUrl}
                    alt={primaryTitle}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain p-0.5"
                  />
                ) : primary ? (
                  <UniversalModuleEmblemIcon
                    moduleId={primary.moduleId}
                    className="w-11 h-11"
                  />
                ) : (
                  <Users className="w-6 h-6 text-[#C89B3C]" />
                )}
                {/* Top-left count or level badge */}
                {selectedEntities.length > 1 ? (
                  <span className="absolute top-0 left-0 px-1 bg-black/80 text-[10px] font-bold font-numeric text-[#F8E7B9]">
                    {selectedEntities.length}
                  </span>
                ) : primary?.entityType === 'building' ? (
                  <span className="absolute top-0 left-0 px-1 bg-black/80 text-[10px] font-bold font-numeric text-[#F7DC8C]">
                    {romanNumeral(primary.level || 1)}
                  </span>
                ) : null}
              </div>

              {/* Live Bonus-Adjusted Stats right next to Portrait (Cossacks layout, zero-pill tabular-nums) */}
              <div className="min-w-0 flex-1 space-y-0.5 text-[11px] font-numeric">
                {primary && liveFormulas ? (
                  <>
                    {liveFormulas.attack && (
                      <div
                        className="flex items-center gap-1 text-[#F4E9D2] whitespace-nowrap"
                        title="ეფექტური შეტევის ძალა (ბონუსებით)"
                      >
                        <Swords className="w-3.5 h-3.5 text-[#E8C468] shrink-0" />
                        <span className="font-bold">{Math.round(liveFormulas.attack.value)}</span>
                        {Math.round(liveFormulas.attack.value) !== Math.round(liveFormulas.baseAttack) && (
                          <span
                            className={
                              liveFormulas.attack.value > liveFormulas.baseAttack
                                ? 'text-[9.5px] text-[#86EFAC]'
                                : 'text-[9.5px] text-[#FCA5A5]'
                            }
                          >
                            ({liveFormulas.attack.value > liveFormulas.baseAttack ? '+' : ''}
                            {Math.round(liveFormulas.attack.value - liveFormulas.baseAttack)})
                          </span>
                        )}
                      </div>
                    )}
                    {liveFormulas.towerAttack > 0 && (
                      <div
                        className="flex items-center gap-1 text-[#F4E9D2] whitespace-nowrap"
                        title="კოშკის რეალური შეტევა და სროლის მანძილი"
                      >
                        <Swords className="w-3.5 h-3.5 text-[#E8C468] shrink-0" />
                        <span className="font-bold">{Math.round(liveFormulas.towerAttack)}</span>
                        {liveFormulas.towerAttack > liveFormulas.towerBaseAttack && (
                          <span className="text-[9.5px] text-[#86EFAC]">
                            (+{Math.round(liveFormulas.towerAttack - liveFormulas.towerBaseAttack)})
                          </span>
                        )}
                        <span className="text-[9.5px] text-[#C8B99B]">· {liveFormulas.towerRange}</span>
                      </div>
                    )}
                    <div
                      className="flex items-center gap-1 text-[#F4E9D2] whitespace-nowrap"
                      title="ეფექტური დაცვა (ბონუსებით)"
                    >
                      <Shield className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                      <span className="font-bold">{Math.round(liveFormulas.defense.value)}</span>
                      {Math.round(liveFormulas.defense.value) !== Math.round(liveFormulas.baseDefense) && (
                        <span
                          className={
                            liveFormulas.defense.value > liveFormulas.baseDefense
                              ? 'text-[9.5px] text-[#86EFAC]'
                              : 'text-[9.5px] text-[#FCA5A5]'
                          }
                        >
                          ({liveFormulas.defense.value > liveFormulas.baseDefense ? '+' : ''}
                          {Math.round(liveFormulas.defense.value - liveFormulas.baseDefense)})
                        </span>
                      )}
                    </div>
                    {liveFormulas.speed && (
                      <div
                        className="flex items-center gap-1 text-[#D6C9B4] text-[10px] whitespace-nowrap"
                        title="გადაადგილების სიჩქარე (უჯრა/წმ)"
                      >
                        <Wind className="w-3 h-3 text-[#A5D8FF] shrink-0" />
                        <span className="font-semibold text-[#F4E9D2]">
                          {liveFormulas.speed.value.toFixed(2)}
                        </span>
                        {liveFormulas.baseSpeed > 0 &&
                          Math.abs(liveFormulas.speed.value - liveFormulas.baseSpeed) >= 0.02 && (
                            <span
                              className={
                                liveFormulas.speed.value > liveFormulas.baseSpeed
                                  ? 'text-[9.5px] text-[#86EFAC]'
                                  : 'text-[9.5px] text-[#FCA5A5]'
                              }
                            >
                              ({liveFormulas.speed.value > liveFormulas.baseSpeed ? '+' : ''}
                              {Math.round(
                                ((liveFormulas.speed.value - liveFormulas.baseSpeed) /
                                  liveFormulas.baseSpeed) *
                                  100,
                              )}
                              %)
                            </span>
                          )}
                      </div>
                    )}
                    {primary.entityType === 'unit' &&
                      params.units[primary.moduleId]?.canBuild && (
                        <>
                          {liveFormulas.gather && liveFormulas.gather.outcome.ratePerSec > 0 && (
                            <div
                              className="flex items-center gap-1 text-[#E5C169] text-[10px] whitespace-nowrap"
                              title={`მოპოვების სიჩქარე (${liveFormulas.gather.outcome.effectiveCycleSec.toFixed(2)} წმ/ერთ.)`}
                            >
                              <Pickaxe className="w-3 h-3 shrink-0" />
                              <span>{liveFormulas.gather.outcome.ratePerSec.toFixed(2)}/წმ</span>
                              {liveFormulas.gather.outcome.bonusPercent > 0 && (
                                <span className="text-[9.5px] text-[#86EFAC]">
                                  (+{liveFormulas.gather.outcome.bonusPercent}%)
                                </span>
                              )}
                            </div>
                          )}
                          <div
                            className="flex items-center gap-1 text-[#E5C169] text-[10px] whitespace-nowrap"
                            title="ტვირთის ტევადობა და მშენებლობის/შეკეთების ბონუსი"
                          >
                            <Package className="w-3 h-3 shrink-0" />
                            <span>
                              {Math.round(primary.carriedAmount ?? 0)}/{liveFormulas.carryCap || effectiveWorkerCarryCap}
                            </span>
                            {liveFormulas.buildSpeedPct > 0 && (
                              <span className="text-[9.5px] text-[#86EFAC]">
                                · +{liveFormulas.buildSpeedPct}%
                              </span>
                            )}
                          </div>
                        </>
                      )}
                    {primary.entityType === 'unit' &&
                      !params.units[primary.moduleId]?.canBuild &&
                      (liveFormulas.effectiveRange > 1.5 ||
                        liveFormulas.minRange > 0 ||
                        liveFormulas.isRangedOrArtillery ||
                        (liveFormulas.baseReloadSec > 0 &&
                          liveFormulas.effectiveReloadSec < liveFormulas.baseReloadSec)) && (
                        <div
                          className="text-[9.5px] text-[#C8B99B] whitespace-nowrap truncate"
                          title="სროლის მანძილი, მკვდარი ზონა და გადატენვის დრო"
                        >
                          მანძ.{' '}
                          <span className="text-[#F4E9D2] font-semibold">
                            {liveFormulas.effectiveRange}
                          </span>
                          {liveFormulas.effectiveRange > liveFormulas.baseRange && (
                            <span className="text-[#86EFAC]">
                              {' '}
                              (+{Number((liveFormulas.effectiveRange - liveFormulas.baseRange).toFixed(1))})
                            </span>
                          )}
                          {liveFormulas.minRange > 0 && (
                            <span className="text-[#FCA5A5]">
                              {' '}
                              · მინ. {liveFormulas.minRange}
                            </span>
                          )}
                          {(liveFormulas.isRangedOrArtillery ||
                            (liveFormulas.baseReloadSec > 0 &&
                              liveFormulas.effectiveReloadSec < liveFormulas.baseReloadSec)) && (
                            <span
                              className={
                                liveFormulas.effectiveReloadSec < liveFormulas.baseReloadSec
                                  ? 'text-[#86EFAC]'
                                  : 'text-[#F8E7B9]'
                              }
                            >
                              {' '}
                              · {liveFormulas.effectiveReloadSec}წმ
                            </span>
                          )}
                        </div>
                      )}
                    {primary.entityType === 'building' && liveFormulas.productionRateText && (
                      <div
                        className="flex items-center gap-1 text-[#86EFAC] text-[10px] whitespace-nowrap truncate"
                        title="შენობის რეალური გამომუშავება წამში"
                      >
                        <Pickaxe className="w-3 h-3 shrink-0" />
                        <span className="truncate">{liveFormulas.productionRateText}</span>
                      </div>
                    )}
                    {primary.entityType === 'building' && liveFormulas.dropoffBonusPct > 0 && (
                      <div
                        className="flex items-center gap-1 text-[#86EFAC] text-[10px] whitespace-nowrap"
                        title="ჩაბარებული რესურსების ბონუსი"
                      >
                        <Package className="w-3 h-3 shrink-0" />
                        <span>+{liveFormulas.dropoffBonusPct}% ჩაბარება</span>
                      </div>
                    )}
                    {primary.entityType === 'building' && liveFormulas.trainSpeedPct > 0 && (
                      <div
                        className="flex items-center gap-1 text-[#86EFAC] text-[10px] whitespace-nowrap"
                        title="იუნიტების წვრთნის აჩქარება"
                      >
                        <Users className="w-3 h-3 shrink-0" />
                        <span>+{liveFormulas.trainSpeedPct}% წვრთნა</span>
                      </div>
                    )}
                    {primary.entityType === 'building' && liveFormulas.farmProdBonusPct > 0 && (
                      <div
                        className="flex items-center gap-1 text-[#86EFAC] text-[10px] whitespace-nowrap"
                        title="ფერმის მოსავლიანობის ბონუსი"
                      >
                        <Wheat className="w-3 h-3 shrink-0" />
                        <span>+{liveFormulas.farmProdBonusPct}% მოსავალი</span>
                      </div>
                    )}
                    {primary.entityType === 'building' && liveFormulas.healHpPerSec > 0 && (
                      <div
                        className="flex items-center gap-1 text-[#4ADE80] text-[10px] whitespace-nowrap"
                        title="საკუთარი იუნიტების განკურნების სიჩქარე და რადიუსი"
                      >
                        <span>+{liveFormulas.healHpPerSec} HP/წმ · რად. {liveFormulas.healRadius}</span>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="text-[10px] text-[#C8B99B] leading-tight">
                    აირჩიეთ გლეხი ან შენობა
                  </div>
                )}
              </div>
            </div>

            {/* Left-Column Building Upgrade & Demolish right below Building Icon */}
            {mySelectedWorkers.length === 0 &&
              primary?.entityType === 'building' &&
              primary.ownerUid === uid &&
              primary.completed &&
              (() => {
                const bParamsLeft = params.buildings[primary.moduleId];
                if (!bParamsLeft) return null;
                const curLvlLeft = Math.max(1, primary.level || 1);
                const maxLvlLeft = getBuildingMaxLevel(bParamsLeft);
                const canUpgMoreLeft = curLvlLeft < maxLvlLeft;
                const nextUpgDefLeft = canUpgMoreLeft
                  ? getBuildingUpgradeLevelDef(bParamsLeft, curLvlLeft + 1, params.modifiers)
                  : null;
                const upgCostLeft = canUpgMoreLeft
                  ? getBuildingUpgradeCost(bParamsLeft, curLvlLeft)
                  : null;
                const upgDurLeft = canUpgMoreLeft
                  ? getBuildingUpgradeDuration(bParamsLeft, curLvlLeft)
                  : 0;
                const upgCostItemsLeft = upgCostLeft
                  ? formatResourceCost(upgCostLeft, params)
                  : [];
                const canAffordUpgLeft =
                  upgCostLeft && currentPlayer
                    ? canAfford(currentPlayer.resources, upgCostLeft)
                    : false;
                const upgPrereqLeft =
                  nextUpgDefLeft?.requirements &&
                  nextUpgDefLeft.requirements.length > 0
                    ? checkPrerequisites({
                        rules: nextUpgDefLeft.requirements,
                        ownerUid: uid,
                        allEntities: snapshot.entities,
                        researchedTechs: myResearchedTechs,
                        params,
                      })
                    : { ok: true, missingLabels: [] as string[] };
                const upgProgressLeft = primary.upgrading
                  ? 1 -
                    primary.upgrading.remainingSec /
                      Math.max(1, primary.upgrading.totalSec)
                  : undefined;
                const isUpgHere = Boolean(primary.upgrading);
                const isResHere = Boolean(primary.researching?.techId);
                const isSowHere = Boolean(primary.sowing);
                const isSeedHere = Boolean(primary.reseeding || primary.sowing);
                const isTrnHere = primary.trainingQueue.length > 0;
                const hasAnyActionLeft = isUpgHere || isResHere || isSeedHere || isTrnHere;
                const busyTxtLeft = isUpgHere
                  ? `შენობა დაკავებულია: მიმდინარეობს განვითარება (დონე ${romanNumeral(primary.upgrading!.targetLevel)})`
                  : isResHere
                    ? primary.researching?.unitUpgrade
                      ? `შენობა დაკავებულია: მიმდინარეობს კვლევა (${params.units[primary.researching.unitUpgrade.unitModuleId]?.name ?? primary.researching.unitUpgrade.unitModuleId} Lv ${primary.researching.unitUpgrade.targetLevel})`
                      : `შენობა დაკავებულია: მიმდინარეობს კვლევა (${params.technologies?.[primary.researching!.techId]?.name ?? primary.researching!.techId})`
                    : isSowHere
                      ? 'შენობა დაკავებულია: გლეხი თესავს ყანას'
                      : isSeedHere
                        ? 'შენობა დაკავებულია: მოსავალი იზრდება'
                        : isTrnHere
                          ? `შენობა დაკავებულია: მიმდინარეობს წვრთნა (${params.units[primary.trainingQueue[0].unitModuleId]?.name ?? primary.trainingQueue[0].unitModuleId})`
                          : null;
                const canDemolishLeft = !primary.isPermanentEditorElement;

                return (
                  <div className="pt-1 border-t border-[#6B4A27]/50 flex items-center justify-between gap-1.5">
                    {canUpgMoreLeft ? (
                      (() => {
                        const blockedOther = hasAnyActionLeft && !isUpgHere;
                        const missingPre = !upgPrereqLeft.ok;
                        const effectStatsLeft = formatUpgradeEffectsSummary(
                          nextUpgDefLeft?.effects,
                        );
                        return (
                          <CossacksIconTile
                            sizeClass="w-11 h-11 sm:w-12 sm:h-12"
                            ariaLabel={`შენობის დონე ${curLvlLeft + 1}`}
                            active={isUpgHere}
                            locked={!isUpgHere && missingPre}
                            disabled={
                              isUpgHere ||
                              blockedOther ||
                              missingPre ||
                              !canAffordUpgLeft
                            }
                            progress={upgProgressLeft}
                            bottomRightBadge={romanNumeral(curLvlLeft + 1)}
                            tooltip={{
                              id: `upg_${primary.id}`,
                              title:
                                nextUpgDefLeft?.name &&
                                nextUpgDefLeft.name.trim().length > 0
                                  ? `${nextUpgDefLeft.name} (დონე ${romanNumeral(curLvlLeft + 1)})`
                                  : `განვითარება → დონე ${romanNumeral(curLvlLeft + 1)}`,
                              description:
                                nextUpgDefLeft?.description &&
                                nextUpgDefLeft.description.trim().length > 0
                                  ? nextUpgDefLeft.description
                                  : 'ავითარებს შენობას შემდეგ დონეზე და ააქტიურებს დონის ბონუსებს.',
                              costs: upgCostItemsLeft,
                              stats: [
                                { label: 'დრო', value: `${upgDurLeft}წმ` },
                                ...effectStatsLeft,
                              ],
                              statusTag: primary.upgrading
                                ? `მიმდინარეობს (${Math.max(0, primary.upgrading.remainingSec).toFixed(0)}წმ) — მარჯვენა კლიკით / დაჭერით გაუქმება`
                                : null,
                              warning: missingPre
                                ? `საჭიროა: ${upgPrereqLeft.missingLabels.join(', ')}`
                                : blockedOther
                                  ? busyTxtLeft
                                  : !isUpgHere && !canAffordUpgLeft
                                    ? 'არასაკმარისი რესურსები'
                                    : null,
                            }}
                            onHoverTooltip={handleHoverTooltip}
                            onExecute={() => onUpgradeBuilding(primary.id)}
                            onCancel={
                              isUpgHere
                                ? () =>
                                    onCancelBuildingAction({
                                      buildingEntityId: primary.id,
                                      action: 'upgrade',
                                    })
                                : undefined
                            }
                          >
                            <UniversalBuildingUpgradeIcon
                              buildingId={primary.moduleId}
                              targetLevel={curLvlLeft + 1}
                              className="w-9 h-9 sm:w-10 sm:h-10 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
                            />
                          </CossacksIconTile>
                        );
                      })()
                    ) : (
                      <CossacksIconTile
                        sizeClass="w-11 h-11 sm:w-12 sm:h-12"
                        ariaLabel="მაქსიმალური დონე მიღწეულია"
                        completed
                        disabled
                        bottomRightBadge="MAX"
                        tooltip={{
                          id: `upg_max_${primary.id}`,
                          title: `${bParamsLeft.shortName} — მაქსიმალური დონე (${romanNumeral(curLvlLeft)})`,
                          description:
                            'ეს შენობა უკვე განვითარებულია მაქსიმალურ დონემდე.',
                          statusTag: 'მაქსიმუმი',
                        }}
                        onHoverTooltip={handleHoverTooltip}
                        onExecute={() => {}}
                      >
                        <UniversalMaxLevelSealIcon className="w-9 h-9 sm:w-10 sm:h-10 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]" />
                      </CossacksIconTile>
                    )}

                    <div className="min-w-0 flex-1 flex flex-col items-end justify-between gap-1">
                      <span className="text-[10px] font-numeric font-bold text-[#F7DC8C] whitespace-nowrap">
                        დონე {romanNumeral(curLvlLeft)} / {romanNumeral(maxLvlLeft)}
                      </span>
                      {primary.moduleId !== 'market' && (
                        <CossacksIconTile
                          sizeClass="w-8 h-8"
                          ariaLabel="შენობის დანგრევა"
                          active={destroyArmed}
                          disabled={!canDemolishLeft}
                          topLeftBadge={destroyArmed ? '!' : null}
                          tooltip={{
                            id: `demolish_${primary.id}`,
                            title: destroyArmed
                              ? 'დაადასტურეთ დანგრევა (კვლავ დააჭირეთ)'
                              : 'შენობის დანგრევა',
                            description: `ორმაგი დაჭერით დაანგრევს არჩეულ შენობას და დააბრუნებს საბაზო ღირებულების +${Math.round((bParamsLeft.demolishRefundRatio ?? params.modifiers.demolishRefundRatio ?? 0.5) * 100)}%-ს.`,
                            statusTag: destroyArmed
                              ? 'კვლავ დააჭირეთ დასანგრევად!'
                              : null,
                            warning: !canDemolishLeft
                              ? 'მუდმივი ელემენტის წაშლა შეუძლებელია'
                              : null,
                          }}
                          onHoverTooltip={handleHoverTooltip}
                          onExecute={() => {
                            if (!destroyArmed) {
                              setDestroyArmed(true);
                            } else {
                              setDestroyArmed(false);
                              onDestroyEntities([primary.id]);
                            }
                          }}
                        >
                          <Trash2
                            className={`w-4 h-4 ${
                              destroyArmed ? 'text-[#EF4444]' : 'text-[#FCA5A5]'
                            }`}
                          />
                        </CossacksIconTile>
                      )}
                    </div>
                  </div>
                );
              })()}
          </div>

          {/* Bottom Stats: HP + Population + Activity */}
          <div className="mt-1.5 space-y-1">
            {primary ? (
              <>
                <div className="flex items-center justify-between text-[10px] font-numeric">
                  <span className="text-[#C8B99B]" style={{ color: primaryDipColor }}>
                    {primaryDipLabel}
                  </span>
                  <span className="font-bold text-[#F4E9D2]">
                    {Math.round(primary.hp)}/{primary.maxHp}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-black/70 border border-[#6B4A27]/70 overflow-hidden">
                  <div
                    className="h-full transition-all"
                    style={{
                      width: `${Math.max(0, Math.min(100, (primary.hp / Math.max(1, primary.maxHp)) * 100))}%`,
                      backgroundColor: primaryDipColor,
                    }}
                  />
                </div>
                <div className="text-[10px] text-[#D6C9B4] truncate">
                  {describeEntityActivity(primary, params, snapshot.entities)}
                </div>
              </>
            ) : (
              <div className="text-[10px] text-[#B8AA92]">
                გლეხები: <strong className="font-numeric text-[#F4E9D2]">{allMyWorkersCount}</strong>
              </div>
            )}

            {/* Focus Camera Button (1 entity or average centroid of multi-selection) */}
            <button
              type="button"
              onClick={onFocusSelection}
              title={
                selectedEntities.length > 1
                  ? 'ჯგუფის საშუალო ცენტრზე ფოკუსირება (F)'
                  : 'მონიშნულ ობიექტზე ფოკუსირება (F)'
              }
              className="w-full py-1 px-2 bg-[#1D2818] hover:bg-[#273820] border border-[#C89B3C]/55 text-[11px] font-semibold text-[#F7DC8C] flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Crosshair className="w-3.5 h-3.5 text-[#E5C169] shrink-0" />
              <span>ფოკუსი (F)</span>
            </button>

            {/* Always-clear Cossacks Population Counter */}
            <div className="pt-1 border-t border-[#6B4A27]/60 flex items-center justify-between text-[10px] font-numeric">
              <span className="text-[#C8B99B]">მოსახლეობა:</span>
              <span
                className={
                  usedPop >= popCap
                    ? 'font-bold text-[#FCA5A5]'
                    : 'font-bold text-[#F7DC8C]'
                }
              >
                {usedPop} / {popCap}
              </span>
            </div>

            {/* Compact Multi-Unit Roster Strip */}
            {selectedEntities.length > 1 && (
              <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
                {selectedEntities.slice(0, 6).map((ent) => {
                  const pUrl =
                    ent.entityType === 'unit'
                      ? getUnitPortraitUrl(ent.moduleId, ent.gender, ent.regionalStyle ?? playerStyle)
                      : getBuildingPortraitUrl(ent.regionalStyle ?? playerStyle, ent.moduleId);
                  return (
                    <button
                      key={ent.id}
                      type="button"
                      onClick={() => onFocusSingleEntity(ent)}
                      className="w-6 h-6 shrink-0 border border-[#8C6A3D] bg-[#1E1912] overflow-hidden cursor-pointer hover:border-[#F2C94C]"
                      title={params.units[ent.moduleId]?.name ?? ent.moduleId}
                    >
                      {pUrl ? (
                        <img
                          src={pUrl}
                          alt=""
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <UniversalModuleEmblemIcon
                          moduleId={ent.moduleId}
                          className="w-full h-full"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COMPARTMENT: Cossacks 3-Row Pictorial Icon Grid */}
        <div className="flex-1 p-2 flex flex-col justify-between gap-1.5 min-w-0">
          {/* Top micro-header with quick utility triggers & collapse button */}
          <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#6B4A27]/60">
            <span className="text-[10px] font-semibold text-[#D6C9B4] truncate">
              {mySelectedWorkers.length > 0
                ? 'მშენებლობა · დააჭირე ან გააჩერე პარამეტრებისთვის'
                : primary?.entityType === 'building' && primary.ownerUid === uid
                  ? primary.moduleId === 'market'
                    ? 'ბაზარი · რესურსების დინამიკური გაცვლა'
                    : 'წარმოება, დონე და გამოგონებები'
                  : primary
                    ? `${primaryTitle} · ბრძანებები`
                    : 'სწრაფი მართვა'}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onSelectAllMyWorkers}
                title="ყველა გლეხის მონიშვნა"
                className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#211B13]/90 hover:bg-[#32281C] border border-[#8C6A3D] text-[#E5C169] cursor-pointer whitespace-nowrap"
              >
                გლეხები ({allMyWorkersCount})
              </button>
              <button
                type="button"
                onClick={() => setDrawer((d) => (d === 'formulas' ? 'none' : 'formulas'))}
                title="ცოცხალი ფორმულები"
                className={`p-1 border cursor-pointer ${
                  drawer === 'formulas'
                    ? 'bg-[#7A5730] border-[#F2C94C] text-white'
                    : 'bg-[#211B13]/90 border-[#8C6A3D] text-[#D6C9B4] hover:text-white'
                }`}
              >
                <Coins className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDrawer((d) => (d === 'council' ? 'none' : 'council'))}
                title="სამეფო სავაზირეო"
                className={`p-1 border cursor-pointer ${
                  drawer === 'council'
                    ? 'bg-[#7B2828] border-[#F2C94C] text-white'
                    : 'bg-[#211B13]/90 border-[#8C6A3D] text-[#D6C9B4] hover:text-white'
                }`}
              >
                <Scale className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                title="მენიუს ჩაკეცვა"
                className="p-1 bg-[#211B13]/90 border border-[#8C6A3D] text-[#D6C9B4] hover:text-white cursor-pointer"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* CONTEXTUAL COSSACKS ICON GRID */}
          <div className="flex-1 flex flex-col justify-between gap-1.5">
            {/* CASE A: OWNED WORKER(S) SELECTED → 12-BUILDING PICTORIAL ICON GRID */}
            {mySelectedWorkers.length > 0 && (
              <div className="space-y-1.5">
                {workerCategory === 'none' ? (
                  <div className="grid grid-cols-3 gap-1.5 py-1.5 px-1">
                    <button
                      onClick={() => setWorkerCategory('economic')}
                      className="flex flex-col items-center justify-center gap-1 p-2.5 bg-[#201C17] border border-[#DAC8A8]/30 rounded-lg hover:border-[#DAC8A8] hover:bg-[#2A241E] transition-all group shadow-md cursor-pointer"
                    >
                      <Coins className="w-6 h-6 text-[#E5C169] group-hover:scale-110 transition-transform" />
                      <span className="text-[11px] font-bold text-[#F2E9D8]">ეკონომიკური</span>
                      <span className="text-[9px] text-[#B8AA92] text-center leading-tight">
                        დარბაზი, სახლი, საწყობი, ფერმა, მაღარო, ბაზარი
                      </span>
                    </button>
                    <button
                      onClick={() => setWorkerCategory('military')}
                      className="flex flex-col items-center justify-center gap-1 p-2.5 bg-[#201C17] border border-[#DAC8A8]/30 rounded-lg hover:border-[#DAC8A8] hover:bg-[#2A241E] transition-all group shadow-md cursor-pointer"
                    >
                      <Swords className="w-6 h-6 text-[#EF4444] group-hover:scale-110 transition-transform" />
                      <span className="text-[11px] font-bold text-[#F2E9D8]">სამხედრო</span>
                      <span className="text-[9px] text-[#B8AA92] text-center leading-tight">
                        სამჭედლო, სასწავლებელი, მონასტერი, ყაზარმები, სახელოსნო
                      </span>
                    </button>
                    <button
                      onClick={() => setWorkerCategory('fortifications')}
                      className="flex flex-col items-center justify-center gap-1 p-2.5 bg-[#201C17] border border-[#DAC8A8]/30 rounded-lg hover:border-[#DAC8A8] hover:bg-[#2A241E] transition-all group shadow-md cursor-pointer"
                    >
                      <Shield className="w-6 h-6 text-[#93C5FD] group-hover:scale-110 transition-transform" />
                      <span className="text-[11px] font-bold text-[#F2E9D8]">თავდაცვა</span>
                      <span className="text-[9px] text-[#B8AA92] text-center leading-tight">
                        ხის მესერი, ქვის გალავანი, კარიბჭე, კოშკი
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-[11px] font-bold text-[#E5D3A6]">
                        {workerCategory === 'economic'
                          ? 'ეკონომიკური ნაგებობები'
                          : workerCategory === 'fortifications'
                            ? 'თავდაცვითი ნაგებობები'
                            : 'სამხედრო და ტექნოლოგიური ნაგებობები'}
                      </span>
                      <button
                        onClick={() => setWorkerCategory('none')}
                        className="px-2.5 py-0.5 bg-[#332C24] hover:bg-[#443C32] border border-[#DAC8A8]/30 rounded text-[10px] text-[#DAC8A8] transition-colors cursor-pointer"
                      >
                        ← უკან
                      </button>
                    </div>
                    <div className="grid grid-cols-6 gap-1.5">
                      {activeBuildingItems.map((item) => {
                    if (item.kind === 'unified_mine') {
                      const baseMineParams = params.buildings.coal_mine;
                      const mineChecks = MINE_MODULE_IDS.map((mId) =>
                        checkLimitsAndUnlocks({
                          ownerUid: uid,
                          moduleId: mId,
                          entityType: 'building',
                          allEntities: snapshot.entities,
                          params,
                          researchedTechs: myResearchedTechs,
                        }),
                      );
                      const anyAllowed = mineChecks.some((c) => c.allowed);
                      const isLocked = mineChecks.every(
                        (c) => c.missingRequirements.length > 0,
                      );
                      const totalBuiltMines = mineChecks.reduce(
                        (sum, c) => sum + c.currentCount,
                        0,
                      );
                      const totalMaxMines = mineChecks.reduce(
                        (sum, c) => sum + c.maxCount,
                        0,
                      );
                      const sharedCost = baseMineParams.cost;
                      const affordable = currentPlayer
                        ? canAfford(currentPlayer.resources, sharedCost)
                        : false;
                      const costItems = formatResourceCost(sharedCost, params);
                      const isActive = pendingBuildModuleId === UNIFIED_MINE_BUILD_ID;
                      const spriteUrl = getBuildingPortraitUrl(playerStyle, 'coal_mine');
                      const warning = !anyAllowed
                        ? mineChecks[0]?.reason ?? 'მაღაროების ლიმიტი ამოიწურა'
                        : !affordable
                          ? 'არასაკმარისი რესურსები'
                          : null;

                      return (
                        <CossacksIconTile
                          key={UNIFIED_MINE_BUILD_ID}
                          ariaLabel="მაღარო"
                          isBuildingFrame
                          locked={isLocked}
                          disabled={!anyAllowed || !affordable}
                          active={isActive}
                          topLeftBadge={totalBuiltMines > 0 ? totalBuiltMines : null}
                          tooltip={{
                            id: 'bld_unified_mine',
                            title: 'მაღარო',
                            subtitle: '(2×2 · ავტომატური ტიპი)',
                            description:
                              'იდგმება ნებისმიერ 4-უჯრიან მადნის საბადოზე (ნახშირი, რკინა ან ოქრო). დაჭერისას ავტომატურად განლაგდება ოთხივე უჯრაზე და ააშენებს შესაბამისი მადნის მაღაროს.',
                            costs: costItems,
                            stats: [
                              { label: 'ზომა', value: '2×2 (4 უჯრა)' },
                              { label: 'დრო', value: `${baseMineParams.buildTimeSec}წმ` },
                              { label: 'ადგილი', value: 'ნახშირი / რკინა / ოქრო' },
                              { label: 'ლიმიტი', value: `${totalBuiltMines}/${totalMaxMines}` },
                            ],
                            warning,
                          }}
                          onHoverTooltip={handleHoverTooltip}
                          onExecute={() =>
                            onStartBuildPlacement(
                              isActive ? null : UNIFIED_MINE_BUILD_ID,
                            )
                          }
                        >
                          {spriteUrl ? (
                            <img
                              src={spriteUrl}
                              alt="მაღარო"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain pt-1"
                            />
                          ) : (
                            <Pickaxe className="w-5 h-5 text-[#E5C169]" />
                          )}
                        </CossacksIconTile>
                      );
                    }

                    const bMod = item.module;
                    const bParams = bMod.getParams(params);
                    const limitCheck = checkLimitsAndUnlocks({
                      ownerUid: uid,
                      moduleId: bMod.id,
                      entityType: 'building',
                      allEntities: snapshot.entities,
                      params,
                      researchedTechs: myResearchedTechs,
                    });
                    const costRes = calculateCost({
                      moduleId: bMod.id,
                      entityType: 'building',
                      existingSameTypeCount: limitCheck.currentCount,
                      params,
                    });
                    const affordable = currentPlayer
                      ? canAfford(currentPlayer.resources, costRes.cost)
                      : false;
                    const costItems = formatResourceCost(costRes.cost, params);
                    const isLocked = limitCheck.missingRequirements.length > 0;
                    const isActive = pendingBuildModuleId === bMod.id;
                    const spriteUrl = getBuildingPortraitUrl(playerStyle, bMod.id);
                    const { w: fw, h: fh } = getBuildingFootprint(bParams);

                    const stats: Array<{ label: string; value: string }> = [
                      { label: 'ზომა', value: `${fw}×${fh}` },
                      { label: 'დრო', value: `${bParams.buildTimeSec}წმ` },
                      { label: 'HP', value: String(bParams.maxHp) },
                      { label: 'ლიმიტი', value: `${limitCheck.currentCount}/${limitCheck.maxCount}` },
                    ];
                    if (bParams.populationBonus > 0) {
                      stats.push({ label: 'მოსახლეობა', value: `+${bParams.populationBonus}` });
                    }
                    if ((bParams.attackDamage ?? 0) > 0) {
                      stats.push({
                        label: 'შეტევა',
                        value: `${bParams.attackDamage} (მანძ. ${bParams.attackRange ?? 6})`,
                      });
                    }
                    if ((bParams.healHpPerSec ?? 0) > 0) {
                      stats.push({
                        label: 'განკურნება',
                        value: `+${bParams.healHpPerSec} HP/წმ (რად. ${bParams.healRadius ?? 5.5})`,
                      });
                    }
                    if (bParams.requiredTerrain) {
                      stats.push({
                        label: 'ადგილი',
                        value: params.terrain[bParams.requiredTerrain]?.name ?? bParams.requiredTerrain,
                      });
                    }

                    const warning = !limitCheck.allowed
                      ? limitCheck.reason
                      : !affordable
                        ? 'არასაკმარისი რესურსები'
                        : null;

                    return (
                      <CossacksIconTile
                        key={bMod.id}
                        ariaLabel={bParams.shortName}
                        isBuildingFrame
                        locked={isLocked}
                        disabled={!limitCheck.allowed || !affordable}
                        active={isActive}
                        topLeftBadge={
                          limitCheck.currentCount > 0 ? limitCheck.currentCount : null
                        }
                        tooltip={{
                          id: `bld_${bMod.id}`,
                          title: bParams.name,
                          subtitle: `(${fw}×${fh})`,
                          description: bParams.description,
                          costs: costItems,
                          stats,
                          warning,
                        }}
                        onHoverTooltip={handleHoverTooltip}
                        onExecute={() =>
                          onStartBuildPlacement(isActive ? null : bMod.id)
                        }
                      >
                        {spriteUrl ? (
                          <img
                            src={spriteUrl}
                            alt={bParams.shortName}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain pt-1"
                          />
                        ) : (
                          <UniversalModuleEmblemIcon
                            moduleId={bMod.id}
                            className="w-10 h-10 sm:w-11 sm:h-11 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
                          />
                        )}
                      </CossacksIconTile>
                    );
                  })}
                </div>
              </div>
            )}

                {/* Row 3 utility actions for peasants (Roads + Return Cargo + Stop + 2-step Kill) */}
                <div className="flex items-center justify-end gap-1.5">
                  {(() => {
                    const dirtCfg = getRoadBuildConfig(params, 'road_dirt');
                    const cobbleCfg = getRoadBuildConfig(params, 'road_cobble');
                    const royalCfg = getRoadBuildConfig(params, 'road_royal');
                    const fmtCfg = (cfg: typeof dirtCfg) => {
                      const items = formatResourceCost(cfg.cost, params);
                      const costTxt =
                        items.length > 0
                          ? items.map((i) => `${i.amount} ${i.name}`).join(' · ')
                          : 'უფასო';
                      return `${costTxt} (${cfg.buildTimeSec}წმ)`;
                    };
                    return (
                      <CossacksIconTile
                        ariaLabel="გზის დაგება და გაუმჯობესება"
                        active={pendingRoadAction === 'build_or_upgrade'}
                        tooltip={{
                          id: 'worker_road_build',
                          title: 'გზის გაყვანა (დასაწყისი → დასასრული)',
                          subtitle: '2 წკაპი · A* შემოვლითი ბლუპრინტი',
                          description:
                            '1-ლი წკაპი: საწყისი (A) · მე-2 წკაპი: დასასრული (B). დაბრკოლებებს ავტომატურად უვლის გარს; მწვანე უჯრებზე რესურსი ყოფნის, წითელზე — არა.',
                          costs: formatResourceCost(dirtCfg.cost, params),
                          stats: [
                            { label: 'სოფლის გზა', value: fmtCfg(dirtCfg) },
                            { label: 'ფილაქნის გზა', value: fmtCfg(cobbleCfg) },
                            { label: 'სამეფო გზა', value: fmtCfg(royalCfg) },
                          ],
                        }}
                        onHoverTooltip={handleHoverTooltip}
                        onExecute={() =>
                          onStartRoadAction(
                            pendingRoadAction === 'build_or_upgrade'
                              ? null
                              : 'build_or_upgrade',
                          )
                        }
                      >
                        <Route className="w-5 h-5 text-[#E5C169]" />
                      </CossacksIconTile>
                    );
                  })()}
                  <CossacksIconTile
                    ariaLabel="გზის წაშლა"
                    active={pendingRoadAction === 'delete'}
                    tooltip={{
                      id: 'worker_road_delete',
                      title: 'გზის წაშლა',
                      description:
                        'შლის მხოლოდ მოთამაშის გაყვანილ გზებს (+50% რესურსი ბრუნდება). რუკაზე თავიდანვე არსებული გზები დაცულია.',
                    }}
                    onHoverTooltip={handleHoverTooltip}
                    onExecute={() =>
                      onStartRoadAction(
                        pendingRoadAction === 'delete' ? null : 'delete',
                      )
                    }
                  >
                    <Eraser className="w-5 h-5 text-[#FCA5A5]" />
                  </CossacksIconTile>
                  {onToggleBridgeBuildMode && (
                    <CossacksIconTile
                      ariaLabel="ხიდის აშენება"
                      active={pendingBridgeBuildActive}
                      tooltip={{
                        id: 'worker_bridge_build',
                        title: 'ხიდის აშენება (სექციური)',
                        subtitle: '1 ნაპირი → მეორე ნაპირი',
                        description:
                          'დააჭირე მდინარის ერთ მშრალ ნაპირზე და მიაბი მოპირდაპირე ნაპირს. ხის ხიდზე მძიმე არტილერია ვერ გადადის — ქვის ხიდზე კი ყველა ჯარი +45% სიჩქარით.',
                        stats: [
                          { label: 'ხის სექცია', value: '35 ხე · 400 HP' },
                          { label: 'ქვის სექცია', value: '55 ქვა · 15 ხე · 1400 HP' },
                          { label: 'გაფართოება', value: '1 → 2 → 3 ზოლი' },
                        ],
                      }}
                      onHoverTooltip={handleHoverTooltip}
                      onExecute={onToggleBridgeBuildMode}
                    >
                      <Anchor className="w-5 h-5 text-[#93C5FD]" />
                    </CossacksIconTile>
                  )}
                  {workersWithCargo.length > 0 && (
                    <CossacksIconTile
                      ariaLabel="ტვირთის ჩაბარება"
                      tooltip={{
                        id: 'worker_dropoff',
                        title: 'ტვირთის ჩაბარება',
                        description:
                          'მონიშნულ გლეხებს მოპოვებული რესურსი მიაქვთ უახლოეს საწყობში ან დარბაზში.',
                        stats: [
                          {
                            label: 'დატვირთული გლეხები',
                            value: String(workersWithCargo.length),
                          },
                        ],
                      }}
                      onHoverTooltip={handleHoverTooltip}
                      onExecute={() =>
                        onReturnCargo(workersWithCargo.map((w) => w.id))
                      }
                    >
                      <Package className="w-5 h-5 text-[#F2C94C]" />
                    </CossacksIconTile>
                  )}
                  <CossacksIconTile
                    ariaLabel="გაჩერება"
                    tooltip={{
                      id: 'worker_stop',
                      title: 'გაჩერება',
                      description: 'აუქმებს მონიშნული გლეხების მიმდინარე ბრძანებას.',
                    }}
                    onHoverTooltip={handleHoverTooltip}
                    onExecute={() => onStopUnits(mySelectedUnits.map((u) => u.id))}
                  >
                    <Square className="w-5 h-5 text-[#E2D5BE]" />
                  </CossacksIconTile>
                  {(() => {
                    const killIds = mySelectedWorkers
                      .filter((w) => !w.isPermanentEditorElement)
                      .map((w) => w.id);
                    return (
                      <CossacksIconTile
                        ariaLabel="გლეხის მოკვლა / დათხოვნა"
                        active={destroyArmed}
                        disabled={killIds.length === 0}
                        topLeftBadge={destroyArmed ? '!' : null}
                        tooltip={{
                          id: 'worker_kill',
                          title: destroyArmed
                            ? 'დაადასტურეთ მოკვლა (კვლავ დააჭირეთ)'
                            : 'გლეხის მოკვლა / დათხოვნა',
                          description:
                            'ორმაგი დაჭერით წაშლის მონიშნულ გლეხებს მოსახლეობის გასათავისუფლებლად (რესურსები არ ბრუნდება).',
                          statusTag: destroyArmed ? 'კვლავ დააჭირეთ წასაშლელად!' : null,
                          warning:
                            killIds.length === 0
                              ? 'მუდმივი ელემენტის წაშლა შეუძლებელია'
                              : null,
                        }}
                        onHoverTooltip={handleHoverTooltip}
                        onExecute={() => {
                          if (!destroyArmed) {
                            setDestroyArmed(true);
                          } else {
                            setDestroyArmed(false);
                            onDestroyEntities(killIds);
                          }
                        }}
                      >
                        <Skull
                          className={`w-5 h-5 ${
                            destroyArmed ? 'text-[#EF4444]' : 'text-[#FCA5A5]'
                          }`}
                        />
                      </CossacksIconTile>
                    );
                  })()}
                </div>
              </div>
            )}

            {/* CASE B: OWNED BUILDING SELECTED → 3 SEPARATED ZONES (PERMANENT UPGRADE + INVENTIONS + UNITS) */}
            {mySelectedWorkers.length === 0 &&
              primary?.entityType === 'building' &&
              primary.ownerUid === uid && (() => {
                const bParams = params.buildings[primary.moduleId];
                if (!bParams) return null;

                if (!primary.completed) {
                  const canDemolish = !primary.isPermanentEditorElement;
                  return (
                    <div className="py-2 px-1.5 flex items-center justify-between gap-3">
                      <div className="text-xs text-[#E5C169] flex items-center gap-2 min-w-0">
                        <Hammer className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          მიმდინარეობს მშენებლობა ({Math.round(primary.buildProgress * 100)}%) — გაიხსნება დასრულების შემდეგ.
                        </span>
                      </div>
                      {canDemolish && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!destroyArmed) {
                              setDestroyArmed(true);
                            } else {
                              setDestroyArmed(false);
                              onDestroyEntities([primary.id]);
                            }
                          }}
                          className={`px-2.5 py-1 text-[11px] font-bold border shrink-0 cursor-pointer transition-colors flex items-center gap-1 ${
                            destroyArmed
                              ? 'bg-[#7F1D1D] border-[#EF4444] text-white'
                              : 'bg-[#2A1715] hover:bg-[#421D19] border-[#9E2A2B] text-[#FCA5A5]'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{destroyArmed ? 'დაადასტურეთ!' : 'დანგრევა'}</span>
                        </button>
                      )}
                    </div>
                  );
                }

                // Pure Resource-Exchange UI for Market (ბაზარი)
                if (primary.moduleId === 'market') {
                  const activeQuote = calculateMarketTradeQuote({
                    sellResourceId: marketSellRes,
                    buyResourceId: marketBuyRes,
                    sellAmount: marketSellAmount,
                    marketRates: currentPlayer?.marketRates,
                  });
                  const sellResParam = params.resources[marketSellRes];
                  const buyResParam = params.resources[marketBuyRes];
                  const haveSellAmount = Math.floor(
                    currentPlayer?.resources[marketSellRes] ?? 0,
                  );
                  const canExecuteTrade =
                    marketSellRes !== marketBuyRes &&
                    haveSellAmount >= marketSellAmount;

                  return (
                    <div className="space-y-1.5 min-w-[300px] sm:min-w-[440px]">
                      {/* Top Bar: Sell Quantity Switcher (10, 50, 100, 500, 1000) */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5 bg-[#121910]/80 border border-[#6B4A27]/80 px-2 py-1">
                        <span className="text-[10px] font-semibold text-[#D6C9B4]">
                          გასაყიდი რაოდენობა:
                        </span>
                        <div className="flex items-center gap-1">
                          {MARKET_TRADE_QUANTITIES.map((qty) => {
                            const selected = marketSellAmount === qty;
                            const enough = haveSellAmount >= qty;
                            return (
                              <button
                                key={qty}
                                type="button"
                                onClick={() => setMarketSellAmount(qty)}
                                className={`px-2 py-0.5 text-[11px] font-bold font-numeric border cursor-pointer transition-colors ${
                                  selected
                                    ? 'bg-[#7A5730] border-[#F2C94C] text-[#FFF7E0] shadow-[inset_0_0_0_1px_#F2C94C]'
                                    : enough
                                      ? 'bg-[#201A13]/95 border-[#8C6A3D] text-[#E5C169] hover:border-[#E5C169]'
                                      : 'bg-[#1A1510]/80 border-[#544636]/70 text-[#9CA3AF] hover:border-[#8C6A3D]'
                                }`}
                              >
                                {qty}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Middle Split: Left = Resources to Sell | Right = Resources to Buy */}
                      <div className="grid grid-cols-2 gap-2">
                        {/* LEFT HALF: გასაყიდი რესურსები */}
                        <div className="p-1.5 bg-[#19150F]/85 border border-[#7A5230] space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-bold text-[#F59E0B] border-b border-[#6B4A27]/60 pb-0.5">
                            <span>გასაყიდი რესურსი</span>
                            <span className="font-numeric text-[#C8B99B]">მარაგი</span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                            {RESOURCE_IDS.map((rId) => {
                              const rParam = params.resources[rId];
                              const stock = Math.floor(
                                currentPlayer?.resources[rId] ?? 0,
                              );
                              const rateIdx = Math.round(
                                (currentPlayer?.marketRates?.[rId] ?? 1) * 100,
                              );
                              const isSelected = marketSellRes === rId;
                              const enoughForQty = stock >= marketSellAmount;
                              return (
                                <button
                                  key={`sell_${rId}`}
                                  type="button"
                                  onClick={() => {
                                    setMarketSellRes(rId);
                                    if (rId === marketBuyRes) {
                                      setMarketBuyRes(
                                        marketSellRes !== rId
                                          ? marketSellRes
                                          : rId === 'gold'
                                            ? 'wood'
                                            : 'gold',
                                      );
                                    }
                                  }}
                                  className={`px-1.5 py-1 text-left border cursor-pointer transition-colors flex flex-col justify-between ${
                                    isSelected
                                      ? 'bg-[#3E2E17] border-[#F2C94C] shadow-[inset_0_0_0_1px_#F2C94C]'
                                      : 'bg-[#211B13]/90 border-[#6B4A27]/80 hover:border-[#C89B3C]'
                                  }`}
                                >
                                  <div className="flex items-center gap-1 min-w-0">
                                    <span
                                      className="w-2 h-2 rounded-xs shrink-0"
                                      style={{
                                        backgroundColor: rParam?.color ?? '#D99B26',
                                      }}
                                    />
                                    <span className="text-[10px] font-semibold text-[#F4E9D2] truncate">
                                      {rParam?.name ?? rId}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-1 mt-0.5 font-numeric text-[10px]">
                                    <span
                                      className={
                                        enoughForQty
                                          ? 'font-bold text-[#F7DC8C]'
                                          : 'font-bold text-[#F87171]'
                                      }
                                    >
                                      {stock}
                                    </span>
                                    <span className="text-[9px] text-[#B8AA92]">
                                      {rateIdx}%
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* RIGHT HALF: საყიდელი რესურსები */}
                        <div className="p-1.5 bg-[#121B12]/85 border border-[#3E6B48] space-y-1">
                          <div className="flex items-center justify-between text-[10px] font-bold text-[#4ADE80] border-b border-[#3E6B48]/60 pb-0.5">
                            <span>საყიდელი რესურსი</span>
                            <span className="font-numeric text-[#C8B99B]">მიიღებთ</span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                            {RESOURCE_IDS.map((rId) => {
                              const rParam = params.resources[rId];
                              const isSameAsSell = rId === marketSellRes;
                              const isSelected = marketBuyRes === rId;
                              const previewQuote = isSameAsSell
                                ? null
                                : calculateMarketTradeQuote({
                                    sellResourceId: marketSellRes,
                                    buyResourceId: rId,
                                    sellAmount: marketSellAmount,
                                    marketRates: currentPlayer?.marketRates,
                                  });
                              const rateIdx = Math.round(
                                (currentPlayer?.marketRates?.[rId] ?? 1) * 100,
                              );
                              return (
                                <button
                                  key={`buy_${rId}`}
                                  type="button"
                                  disabled={isSameAsSell}
                                  onClick={() => {
                                    if (!isSameAsSell) {
                                      setMarketBuyRes(rId);
                                    }
                                  }}
                                  className={`px-1.5 py-1 text-left border transition-colors flex flex-col justify-between ${
                                    isSameAsSell
                                      ? 'bg-[#171815]/60 border-[#4A4338]/40 opacity-40 cursor-not-allowed'
                                      : isSelected
                                        ? 'bg-[#1C3824] border-[#4ADE80] shadow-[inset_0_0_0_1px_#4ADE80] cursor-pointer'
                                        : 'bg-[#182218]/90 border-[#3E6B48]/80 hover:border-[#4ADE80] cursor-pointer'
                                  }`}
                                >
                                  <div className="flex items-center gap-1 min-w-0">
                                    <span
                                      className="w-2 h-2 rounded-xs shrink-0"
                                      style={{
                                        backgroundColor: rParam?.color ?? '#D99B26',
                                      }}
                                    />
                                    <span className="text-[10px] font-semibold text-[#F4E9D2] truncate">
                                      {rParam?.name ?? rId}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between gap-1 mt-0.5 font-numeric text-[10px]">
                                    <span className="font-bold text-[#4ADE80]">
                                      {previewQuote
                                        ? `+${previewQuote.receiveAmount}`
                                        : '—'}
                                    </span>
                                    <span className="text-[9px] text-[#B8AA92]">
                                      {rateIdx}%
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Bottom Strip: Exchange Rate Indicator & Execute Trade Button */}
                      <div className="flex flex-wrap items-center justify-between gap-2 bg-[#16130E]/95 border border-[#8C6A3D] px-2.5 py-1.5">
                        <div className="flex flex-col text-[11px]">
                          <div className="flex items-center gap-1.5 font-numeric">
                            <span className="text-[#F87171] font-bold">
                              -{marketSellAmount} {sellResParam?.name ?? marketSellRes}
                            </span>
                            <span className="text-[#C8B99B]">→</span>
                            <span className="text-[#4ADE80] font-bold">
                              +{activeQuote.receiveAmount}{' '}
                              {buyResParam?.name ?? marketBuyRes}
                            </span>
                          </div>
                          <div className="text-[10px] text-[#C8B99B] font-numeric">
                            დინამიკური კურსი: 100 {sellResParam?.name ?? marketSellRes} ={' '}
                            <strong className="text-[#F7DC8C]">
                              {activeQuote.effectiveRatePer100}{' '}
                              {buyResParam?.name ?? marketBuyRes}
                            </strong>{' '}
                            ({activeQuote.sellPriceIndex}% → {activeQuote.buyPriceIndex}%)
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!canExecuteTrade}
                            onClick={() =>
                              onMarketTrade(
                                primary.id,
                                marketSellRes,
                                marketBuyRes,
                                marketSellAmount,
                              )
                            }
                            className={`px-3 py-1 text-xs font-bold border transition-colors ${
                              canExecuteTrade
                                ? 'bg-[#7A5730] hover:bg-[#936A3B] border-[#F2C94C] text-[#FFF7E0] cursor-pointer shadow'
                                : 'bg-[#241E18] border-[#544636] text-[#9CA3AF] opacity-65 cursor-not-allowed'
                            }`}
                          >
                            {canExecuteTrade
                              ? `გაცვლა (-${marketSellAmount} → +${activeQuote.receiveAmount})`
                              : `არასაკმარისი ${sellResParam?.name ?? marketSellRes}`}
                          </button>
                          {!primary.isPermanentEditorElement && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!destroyArmed) {
                                  setDestroyArmed(true);
                                } else {
                                  setDestroyArmed(false);
                                  onDestroyEntities([primary.id]);
                                }
                              }}
                              title="შენობის დანგრევა (ორმაგი დაჭერით)"
                              className={`px-2 py-1 text-xs font-bold border cursor-pointer transition-colors flex items-center gap-1 ${
                                destroyArmed
                                  ? 'bg-[#7F1D1D] border-[#EF4444] text-white'
                                  : 'bg-[#2A1715] hover:bg-[#421D19] border-[#9E2A2B] text-[#FCA5A5]'
                              }`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>{destroyArmed ? 'დაადასტურეთ!' : 'დანგრევა'}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }

                const curLevel = Math.max(1, primary.level || 1);
                const maxLevel = getBuildingMaxLevel(bParams);
                const trainSpeedPct = getBuildingLevelEffectTotal(
                  bParams,
                  curLevel,
                  'train_speed_percent',
                  params.modifiers,
                );
                const unitUpgradeCfg = getUnitUpgradeConfig(params);

                // Trainable units
                const trainTiles: Array<{
                  key: string;
                  unitId: string;
                }> = [];
                for (const unitId of bParams.trainsUnits) {
                  const uMod = EntityRegistry.getUnit(unitId);
                  if (!uMod) continue;
                  trainTiles.push({ key: unitId, unitId });
                }

                const isDarbazi = primary.moduleId === 'samamasakhliso';
                const canHaveRally = bParams.trainsUnits.length > 0;
                const isSettingRally = pendingRallyBuildingId === primary.id;

                // Mutual-exclusion state across building operations
                const isUpgrading = Boolean(primary.upgrading);
                const activeResearchTechId = primary.researching?.techId ?? null;
                const activeUnitUpgrade = primary.researching?.unitUpgrade ?? null;
                const isResearching = Boolean(activeResearchTechId);
                const isSowing = Boolean(primary.sowing);
                const isReseeding = Boolean(primary.reseeding || primary.sowing);
                const activeTrainingUnitId =
                  primary.trainingQueue.length > 0
                    ? primary.trainingQueue[0].unitModuleId
                    : null;
                const isTraining = Boolean(activeTrainingUnitId);
                // Training supports mixed queues across unit types, so `isTraining` only blocks non-training operations
                const blockedFromTraining = isUpgrading || isResearching || isReseeding;
                const hasAnyBuildingAction =
                  isUpgrading || isResearching || isReseeding || isTraining;
                const busyActionText = isUpgrading
                  ? `შენობა დაკავებულია: მიმდინარეობს განვითარება (დონე ${romanNumeral(primary.upgrading!.targetLevel)})`
                  : isResearching
                    ? activeUnitUpgrade
                      ? `შენობა დაკავებულია: მიმდინარეობს კვლევა (${params.units[activeUnitUpgrade.unitModuleId]?.name ?? activeUnitUpgrade.unitModuleId} · ${activeUnitUpgrade.stat === 'attack' ? 'შეტევა' : 'დაცვა'} Lv ${activeUnitUpgrade.targetLevel})`
                      : `შენობა დაკავებულია: მიმდინარეობს კვლევა (${params.technologies?.[activeResearchTechId!]?.name ?? activeResearchTechId})`
                    : isSowing
                      ? 'შენობა დაკავებულია: გლეხი თესავს ყანას'
                      : isReseeding
                        ? 'შენობა დაკავებულია: მოსავალი იზრდება'
                        : isTraining
                          ? `შენობა დაკავებულია: მიმდინარეობს წვრთნა (${params.units[activeTrainingUnitId!]?.name ?? activeTrainingUnitId})`
                          : null;

                // Unresearched inventions housed in this building
                const unresearchedBuildingTechs = primaryBuildingTechs.filter(
                  (tech) => !myResearchedTechs.includes(tech.id),
                );
                const hasAnyStatUpgradesInBuilding = trainTiles.some((t) =>
                  isUnitEligibleForStatUpgrades(params.units[t.unitId]),
                );

                return (
                  <div className="space-y-2">
                    {/* ZONE 1 (TOP): UNIT TRAINING & PER-UNIT 1–12 ATTACK/DEFENSE UPGRADES */}
                    {(trainTiles.length > 0 || isDarbazi) && (
                      <div className="p-1.5 bg-[#10180E]/55 border border-[#6B4A27]/60 space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] font-semibold text-[#C8B99B]">
                          <span>
                            {hasAnyStatUpgradesInBuilding
                              ? 'იუნიტები და 1–12 დონის საბრძოლო განვითარება'
                              : 'იუნიტების გამოშვება'}
                          </span>
                          {primary.trainingQueue.length > 0 && (
                            <span className="font-numeric text-[#F7DC8C]">
                              რიგში: {primary.trainingQueue.length}/30
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-start gap-2">
                          {trainTiles.map(({ key, unitId }) => {
                            const uParams = params.units[unitId];
                            if (!uParams) return null;

                            const reqLvl = Math.max(1, uParams.requiredBuildingLevel ?? 1);
                            const levelLocked = curLevel < reqLvl;
                            const limitCheck = checkLimitsAndUnlocks({
                              ownerUid: uid,
                              moduleId: unitId,
                              entityType: 'unit',
                              allEntities: snapshot.entities,
                              params,
                              researchedTechs: myResearchedTechs,
                            });
                            const costRes = calculateCost({
                              moduleId: unitId,
                              entityType: 'unit',
                              existingSameTypeCount: limitCheck.currentCount,
                              params,
                            });
                            const affordable = currentPlayer
                              ? canAfford(currentPlayer.resources, costRes.cost)
                              : false;
                            const costItems = formatResourceCost(costRes.cost, params);
                            const queuedCount = primary.trainingQueue.filter(
                              (q) => q.unitModuleId === unitId,
                            ).length;
                            const isThisUnitTraining = activeTrainingUnitId === unitId;
                            const blockedByOtherAction = blockedFromTraining;
                            const activeFront =
                              isThisUnitTraining && primary.trainingQueue[0]
                                ? primary.trainingQueue[0]
                                : null;
                            const popFullPaused = Boolean(
                              activeFront && activeFront.remainingSec <= 0.05 && usedPop >= popCap,
                            );
                            const trainProgress = activeFront
                              ? popFullPaused
                                ? 0.99
                                : 1 -
                                  activeFront.remainingSec /
                                    Math.max(1, activeFront.totalSec)
                              : undefined;
                            const effectiveTrainSec = Math.max(
                              0.5,
                              Number(
                                (
                                  uParams.trainTimeSec /
                                  (1 + Math.max(0, trainSpeedPct) / 100)
                                ).toFixed(1),
                              ),
                            );

                            const unitPrereq =
                              uParams.requirements && uParams.requirements.length > 0
                                ? checkPrerequisites({
                                    rules: uParams.requirements,
                                    ownerUid: uid,
                                    allEntities: snapshot.entities,
                                    researchedTechs: myResearchedTechs,
                                    params,
                                  })
                                : { ok: true, missingLabels: [] as string[] };
                            const unitPrereqLocked = !unitPrereq.ok;

                            const portraitUrl = getUnitPortraitUrl(
                              unitId,
                              'male',
                              primary.regionalStyle ?? playerStyle,
                            );

                            const warning = levelLocked
                              ? `საჭიროა შენობის დონე ${romanNumeral(reqLvl)}`
                              : unitPrereqLocked
                                ? `საჭიროა: ${unitPrereq.missingLabels.join(', ')}`
                                : blockedByOtherAction
                                  ? busyActionText
                                  : !limitCheck.allowed
                                    ? limitCheck.reason
                                    : !affordable
                                      ? 'არასაკმარისი რესურსები'
                                      : null;

                            const upkeepParts: string[] = [];
                            if (uParams.upkeepPerSec?.food) {
                              upkeepParts.push(`${uParams.upkeepPerSec.food} საჭმ./წმ`);
                            }
                            if (uParams.upkeepPerSec?.gold) {
                              upkeepParts.push(`${uParams.upkeepPerSec.gold} ოქრო/წმ`);
                            }
                            const ammoParts: string[] = [];
                            if (uParams.ammoCostPerShot?.iron) {
                              ammoParts.push(`${uParams.ammoCostPerShot.iron} რკინა`);
                            }
                            if (uParams.ammoCostPerShot?.coal) {
                              ammoParts.push(`${uParams.ammoCostPerShot.coal} ნახშირი`);
                            }

                            const eligibleForStatUpg = isUnitEligibleForStatUpgrades(uParams);
                            const atkLv = eligibleForStatUpg
                              ? getUnitStatUpgradeLevel(
                                  currentPlayer?.unitUpgrades,
                                  unitId,
                                  'attack',
                                  unitUpgradeCfg.maxLevel,
                                )
                              : 0;
                            const defLv = eligibleForStatUpg
                              ? getUnitStatUpgradeLevel(
                                  currentPlayer?.unitUpgrades,
                                  unitId,
                                  'defense',
                                  unitUpgradeCfg.maxLevel,
                                )
                              : 0;
                            const atkMult = getUnitUpgradeMultiplier(
                              atkLv,
                              unitUpgradeCfg.bonusPerLevelPercent,
                            );
                            const defMult = getUnitUpgradeMultiplier(
                              defLv,
                              unitUpgradeCfg.bonusPerLevelPercent,
                            );
                            const effectiveBaseAtk = Math.round(uParams.baseAttack * atkMult);
                            const effectiveBaseDef = Math.round(uParams.baseDefense * defMult);

                            return (
                              <div key={key} className="flex flex-col items-center gap-1">
                                <CossacksIconTile
                                  ariaLabel={uParams.name}
                                  active={isThisUnitTraining || queuedCount > 0}
                                  locked={levelLocked || unitPrereqLocked}
                                  disabled={
                                    levelLocked ||
                                    unitPrereqLocked ||
                                    blockedByOtherAction ||
                                    !limitCheck.allowed ||
                                    !affordable
                                  }
                                  progress={trainProgress}
                                  topLeftBadge={queuedCount > 0 ? `×${queuedCount}` : null}
                                  bottomRightBadge={
                                    reqLvl > 1 ? romanNumeral(reqLvl) : null
                                  }
                                  tooltip={{
                                    id: `train_${key}`,
                                    title: uParams.name,
                                    subtitle:
                                      reqLvl > 1
                                        ? `· დონე ${romanNumeral(reqLvl)}`
                                        : unitId === 'worker'
                                          ? '· ქალი / კაცი (შემთხვევით)'
                                          : undefined,
                                    description: `${uParams.description} (Shift + კლიკი: ×5 რიგში · მარჯვენა კლიკი / დაჭერა: გაუქმება)`,
                                    costs: costItems,
                                    stats: [
                                      {
                                        label: 'შეტევა',
                                        value:
                                          atkLv > 0
                                            ? `${effectiveBaseAtk} (საბაზო ${uParams.baseAttack} · Lv ${atkLv})`
                                            : String(uParams.baseAttack),
                                      },
                                      {
                                        label: 'დაცვა',
                                        value:
                                          defLv > 0
                                            ? `${effectiveBaseDef} (საბაზო ${uParams.baseDefense} · Lv ${defLv})`
                                            : String(uParams.baseDefense),
                                      },
                                      { label: 'HP', value: String(uParams.maxHp) },
                                      { label: 'დრო', value: `${effectiveTrainSec}წმ` },
                                      ...((uParams.branch === 'ranged' ||
                                        uParams.branch === 'artillery') &&
                                      uParams.attackCooldownSec > 0
                                        ? [
                                            {
                                              label: 'გადატენვა',
                                              value: `${getUnitEffectiveReloadSec(uParams, myResearchedTechs, params)}წმ`,
                                            },
                                          ]
                                        : []),
                                      ...(upkeepParts.length > 0
                                        ? [{ label: 'შენახვა', value: upkeepParts.join(' · ') }]
                                        : []),
                                      ...(ammoParts.length > 0
                                        ? [{ label: 'გასროლა', value: ammoParts.join(' · ') }]
                                        : []),
                                      ...(uParams.splashRadius && uParams.splashRadius > 0
                                        ? [
                                            {
                                              label: 'სპლეშ რადიუსი',
                                              value: `${uParams.splashRadius} უჯრა`,
                                            },
                                          ]
                                        : []),
                                      ...(uParams.buildingDamageMultiplier &&
                                      uParams.buildingDamageMultiplier > 1
                                        ? [
                                            {
                                              label: 'შენობებზე',
                                              value: `×${uParams.buildingDamageMultiplier}`,
                                            },
                                          ]
                                        : []),
                                      {
                                        label: 'რაოდენობა',
                                        value: `${limitCheck.currentCount}/${limitCheck.maxCount}`,
                                      },
                                    ],
                                    statusTag: popFullPaused
                                      ? 'მზადაა — ელოდება მოსახლეობის ადგილს (ააშენეთ სახლი)'
                                      : isThisUnitTraining && activeFront
                                        ? `იწვრთნება ×${queuedCount} (${Math.max(0, activeFront.remainingSec).toFixed(0)}წმ) — მარჯვენა კლიკით -1 (Shift: -5)`
                                        : queuedCount > 0
                                          ? `რიგშია ×${queuedCount} — მარჯვენა კლიკით გაუქმება`
                                          : usedPop >= popCap
                                            ? 'მოსახლეობა სავსეა — შეგიძლიათ ჩასვათ რიგში'
                                            : null,
                                    warning,
                                  }}
                                  onHoverTooltip={handleHoverTooltip}
                                  onExecute={(e) =>
                                    onTrainUnit(
                                      primary.id,
                                      unitId,
                                      undefined,
                                      e.shiftKey ? 5 : 1,
                                    )
                                  }
                                  onCancel={
                                    queuedCount > 0
                                      ? (shiftKey) =>
                                          onCancelBuildingAction({
                                            buildingEntityId: primary.id,
                                            action: 'train',
                                            unitModuleId: unitId,
                                            count: shiftKey ? 5 : 1,
                                          })
                                      : undefined
                                  }
                                >
                                  {portraitUrl ? (
                                    <img
                                      src={portraitUrl}
                                      alt={uParams.name}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-contain"
                                    />
                                  ) : (
                                    <UniversalModuleEmblemIcon
                                      moduleId={unitId}
                                      className="w-10 h-10 sm:w-11 sm:h-11 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
                                    />
                                  )}
                                </CossacksIconTile>

                                {/* 2 STACKED UPGRADE SECTIONS UNDER EACH ELIGIBLE COMBAT UNIT */}
                                {eligibleForStatUpg &&
                                  (['attack', 'defense'] as const).map((stat) => {
                                    const curStatLv = stat === 'attack' ? atkLv : defLv;
                                    const isStatMax = curStatLv >= unitUpgradeCfg.maxLevel;
                                    const nextStatLv = Math.min(
                                      unitUpgradeCfg.maxLevel,
                                      curStatLv + 1,
                                    );
                                    const researchingThis =
                                      activeUnitUpgrade?.unitModuleId === unitId &&
                                      activeUnitUpgrade?.stat === stat;
                                    const researchingElsewhere =
                                      !researchingThis &&
                                      Object.values(snapshot.entities).some(
                                        (e) =>
                                          e.ownerUid === uid &&
                                          e.entityType === 'building' &&
                                          e.researching?.unitUpgrade?.unitModuleId ===
                                            unitId &&
                                          e.researching?.unitUpgrade?.stat === stat,
                                      );
                                    const blockedByOther =
                                      hasAnyBuildingAction && !researchingThis;
                                    const statCost = getUnitUpgradeCost(
                                      params,
                                      stat,
                                      nextStatLv,
                                    );
                                    const statCostItems = formatResourceCost(
                                      statCost,
                                      params,
                                    );
                                    const canAffordStat = currentPlayer
                                      ? canAfford(currentPlayer.resources, statCost)
                                      : false;
                                    const statProgress =
                                      researchingThis && primary.researching
                                        ? 1 -
                                          primary.researching.remainingSec /
                                            Math.max(1, primary.researching.totalSec)
                                        : undefined;
                                    const curMult = getUnitUpgradeMultiplier(
                                      curStatLv,
                                      unitUpgradeCfg.bonusPerLevelPercent,
                                    );
                                    const nextMult = getUnitUpgradeMultiplier(
                                      nextStatLv,
                                      unitUpgradeCfg.bonusPerLevelPercent,
                                    );
                                    const baseVal =
                                      stat === 'attack'
                                        ? uParams.baseAttack
                                        : uParams.baseDefense;
                                    const curPreview = Math.round(baseVal * curMult);
                                    const nextPreview = Math.round(baseVal * nextMult);
                                    const statTitle =
                                      stat === 'attack' ? 'შეტევის მომატება' : 'დაცვის მომატება';
                                    const statWarning = levelLocked
                                      ? `საჭიროა შენობის დონე ${romanNumeral(reqLvl)}`
                                      : unitPrereqLocked
                                        ? `საჭიროა: ${unitPrereq.missingLabels.join(', ')}`
                                        : researchingElsewhere
                                          ? 'უკვე იკვლევა სხვა ყაზარმაში'
                                          : blockedByOther
                                            ? busyActionText
                                            : !researchingThis && !isStatMax && !canAffordStat
                                              ? 'არასაკმარისი რესურსები'
                                              : null;

                                    return (
                                      <CossacksIconTile
                                        key={`${unitId}_${stat}`}
                                        sizeClass="w-12 h-10 sm:w-[52px] sm:h-11"
                                        ariaLabel={`${uParams.name} — ${statTitle} (${curStatLv}/${unitUpgradeCfg.maxLevel})`}
                                        active={researchingThis}
                                        completed={isStatMax}
                                        locked={
                                          !researchingThis &&
                                          !isStatMax &&
                                          (levelLocked || unitPrereqLocked)
                                        }
                                        disabled={
                                          researchingThis ||
                                          isStatMax ||
                                          levelLocked ||
                                          unitPrereqLocked ||
                                          researchingElsewhere ||
                                          blockedByOther ||
                                          !canAffordStat
                                        }
                                        progress={statProgress}
                                        tooltip={{
                                          id: `uupg_${unitId}_${stat}`,
                                          title: isStatMax
                                            ? `${uParams.name} — ${statTitle} (${unitUpgradeCfg.maxLevel}/${unitUpgradeCfg.maxLevel})`
                                            : `${uParams.name} — ${statTitle} (დონე ${nextStatLv}/${unitUpgradeCfg.maxLevel})`,
                                          subtitle: `· +${unitUpgradeCfg.bonusPerLevelPercent}% დონეზე (რთული პროცენტით)`,
                                          description:
                                            stat === 'attack'
                                              ? 'ზრდის ამ ტიპის ყველა არსებული და მომავალი მეომრის შეტევის ძალას (ოქრო + რკინა).'
                                              : 'ზრდის ამ ტიპის ყველა არსებული და მომავალი მეომრის დაცვას (ოქრო + ნახშირი).',
                                          costs: isStatMax ? undefined : statCostItems,
                                          stats: [
                                            {
                                              label: 'დონე',
                                              value: `${curStatLv}/${unitUpgradeCfg.maxLevel}`,
                                            },
                                            {
                                              label:
                                                stat === 'attack'
                                                  ? 'შეტევის მამრავლი'
                                                  : 'დაცვის მამრავლი',
                                              value: isStatMax
                                                ? `×${curMult.toFixed(2)} (${curPreview})`
                                                : `×${curMult.toFixed(2)} → ×${nextMult.toFixed(2)} (${curPreview} → ${nextPreview})`,
                                            },
                                            ...(!isStatMax
                                              ? [
                                                  {
                                                    label: 'კვლევის დრო',
                                                    value: `${unitUpgradeCfg.researchTimeSec}წმ`,
                                                  },
                                                ]
                                              : []),
                                          ],
                                          statusTag:
                                            researchingThis && primary.researching
                                              ? `მიმდინარეობს (${Math.max(0, primary.researching.remainingSec).toFixed(0)}წმ) — მარჯვენა კლიკით / დაჭერით გაუქმება`
                                              : isStatMax
                                                ? 'მაქსიმალური დონე (12/12)'
                                                : null,
                                          warning: statWarning,
                                        }}
                                        onHoverTooltip={handleHoverTooltip}
                                        onExecute={() =>
                                          onResearchUnitUpgrade(primary.id, unitId, stat)
                                        }
                                        onCancel={
                                          researchingThis && primary.researching
                                            ? () =>
                                                onCancelBuildingAction({
                                                  buildingEntityId: primary.id,
                                                  action: 'research',
                                                  techId: primary.researching!.techId,
                                                })
                                            : undefined
                                        }
                                      >
                                        <div className="flex flex-col items-center justify-center leading-none gap-0.5">
                                          {stat === 'attack' ? (
                                            <Swords className="w-4 h-4 text-[#FCA5A5]" />
                                          ) : (
                                            <Shield className="w-4 h-4 text-[#93C5FD]" />
                                          )}
                                          <span className="text-[9.5px] font-bold font-numeric text-[#F8E7B9]">
                                            {curStatLv}/{unitUpgradeCfg.maxLevel}
                                          </span>
                                        </div>
                                      </CossacksIconTile>
                                    );
                                  })}
                              </div>
                            );
                          })}

                          {isDarbazi && (
                            <>
                              <CossacksIconTile
                                ariaLabel="ყველა გლეხის მონიშვნა"
                                disabled={allMyWorkersCount === 0}
                                topLeftBadge={allMyWorkersCount}
                                tooltip={{
                                  id: 'darbazi_select_all_peasants',
                                  title: 'ყველა გლეხი',
                                  description:
                                    'მონიშნავს თქვენს ყველა გლეხს რუკის კამერის გადაადგილების გარეშე.',
                                  stats: [
                                    { label: 'სულ გლეხი', value: String(allMyWorkersCount) },
                                    { label: 'უსაქმური', value: String(idleMyWorkersCount) },
                                  ],
                                  warning:
                                    allMyWorkersCount === 0 ? 'გლეხები არ გყავთ' : null,
                                }}
                                onHoverTooltip={handleHoverTooltip}
                                onExecute={() => onSelectAllMyWorkers()}
                              >
                                <Users className="w-5 h-5 text-[#E5C169]" />
                              </CossacksIconTile>

                              <CossacksIconTile
                                ariaLabel="უსაქმური გლეხების მონიშვნა"
                                disabled={idleMyWorkersCount === 0}
                                active={idleMyWorkersCount > 0}
                                topLeftBadge={idleMyWorkersCount}
                                tooltip={{
                                  id: 'darbazi_select_idle_peasants',
                                  title: 'უსაქმური გლეხები',
                                  description:
                                    'მონიშნავს მხოლოდ თავისუფალ (დავალების გარეშე მყოფ) გლეხებს, კამერის გადაადგილების გარეშე.',
                                  stats: [
                                    { label: 'უსაქმური გლეხი', value: String(idleMyWorkersCount) },
                                  ],
                                  warning:
                                    idleMyWorkersCount === 0
                                      ? 'უსაქმური გლეხი არ არის'
                                      : null,
                                }}
                                onHoverTooltip={handleHoverTooltip}
                                onExecute={() => onSelectIdleMyWorkers()}
                              >
                                <UserCheck className="w-5 h-5 text-[#F7DC8C]" />
                              </CossacksIconTile>
                            </>
                          )}

                          {canHaveRally && (
                            <>
                              <CossacksIconTile
                                ariaLabel="შეკრების ადგილი"
                                active={isSettingRally}
                                tooltip={{
                                  id: `rally_set_${primary.id}`,
                                  title: 'შეკრების ადგილი',
                                  statusTag: primary.rallyPoint
                                    ? `(${Math.round(primary.rallyPoint.x)}, ${Math.round(primary.rallyPoint.y)})`
                                    : 'დეფოლტი (კარის წინ)',
                                  description: isDarbazi
                                    ? 'დააყენეთ შეკრების დროშა რუკის ნებისმიერ წერტილზე (ან მარჯვენა კლიკით). ტყეზე, ქვაზე ან ფერმაზე დაყენებისას ახალი გლეხი ავტომატურად იწყებს მოპოვებას.'
                                    : 'დააყენეთ შეკრების დროშა რუკის ნებისმიერ წერტილზე (ან მარჯვენა კლიკით), სადაც გაწვრთნილი მეომრები ავტომატურად შეიკრიბებიან.',
                                }}
                                onHoverTooltip={handleHoverTooltip}
                                onExecute={() =>
                                  onStartRallyPlacement(isSettingRally ? null : primary.id)
                                }
                              >
                                <Flag
                                  className={`w-5 h-5 ${
                                    primary.rallyPoint ? 'text-[#4ADE80]' : 'text-[#F2C94C]'
                                  }`}
                                />
                              </CossacksIconTile>

                              {primary.rallyPoint && (
                                <CossacksIconTile
                                  ariaLabel="შეკრების ადგილის დეფოლტზე დაბრუნება"
                                  tooltip={{
                                    id: `rally_reset_${primary.id}`,
                                    title: 'დეფოლტზე დაბრუნება',
                                    description:
                                      'აუქმებს შეკრების დროშას და ახალ იუნიტებს კვლავ შენობის კარის წინ გამოუშვებს.',
                                  }}
                                  onHoverTooltip={handleHoverTooltip}
                                  onExecute={() => onResetRallyPoint(primary.id)}
                                >
                                  <RotateCcw className="w-5 h-5 text-[#CBD5E1]" />
                                </CossacksIconTile>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    )}

                    {/* ZONE 2: FARM & GATE OPERATIONS */}
                    {(primary.moduleId === 'farm' || bParams.isGate) && (
                      <div className="p-1.5 bg-[#10180E]/55 border border-[#6B4A27]/60 space-y-1">
                        <div className="text-[10px] font-semibold text-[#C8B99B]">
                          {primary.moduleId === 'farm' ? 'ყანის მართვა' : 'კარიბჭის მართვა'}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {primary.moduleId === 'farm' && (() => {
                            const farmMax = Math.max(
                              1,
                              primary.farmFoodMax ??
                                params.mapGeneration?.farmEconomy?.initialFoodReserve ??
                                900,
                            );
                            const farmRem = Math.max(
                              0,
                              Math.round(primary.farmFoodRemaining ?? farmMax),
                            );
                            const reseedWood = Math.max(
                              0,
                              params.mapGeneration?.farmEconomy?.reseedWoodCost ?? 45,
                            );
                            const sowSec = Math.max(
                              0.5,
                              params.mapGeneration?.farmEconomy?.sowTimeSec ?? 3,
                            );
                            const reseedSec = Math.max(
                              0.5,
                              params.mapGeneration?.farmEconomy?.reseedTimeSec ?? 4,
                            );
                            const reseedCostMap = {
                              food: 0,
                              wood: reseedWood,
                              stone: 0,
                              iron: 0,
                              gold: 0,
                              coal: 0,
                            };
                            const reseedCostItems = formatResourceCost(reseedCostMap, params);
                            const canAffordReseed = currentPlayer
                              ? canAfford(currentPlayer.resources, reseedCostMap)
                              : false;
                            const isFull = !primary.farmDepleted && farmRem >= farmMax;
                            const blockedByOtherAction =
                              hasAnyBuildingAction && !isReseeding;
                            const reseedProgress = primary.sowing
                              ? 1 -
                                primary.sowing.remainingSec /
                                  Math.max(0.1, primary.sowing.totalSec)
                              : primary.reseeding
                                ? 1 -
                                  primary.reseeding.remainingSec /
                                    Math.max(0.1, primary.reseeding.totalSec)
                                : undefined;

                            const assignedWorkersCount = Object.values(snapshot.entities).filter(
                              (e) => e.entityType === 'unit' && e.hp > 0 && e.gatherFarmId === primary.id,
                            ).length;
                            const maxFarmWorkers = params.buildings.farm?.maxWorkers ?? 6;
                            const autoReseedEnabled = primary.autoReseed !== false;

                            return (
                              <>
                                <CossacksIconTile
                                  ariaLabel="ფერმის ხელახლა დათესვა"
                                  active={Boolean(isReseeding || primary.farmDepleted)}
                                  disabled={
                                    isReseeding ||
                                    blockedByOtherAction ||
                                    isFull ||
                                    !canAffordReseed
                                  }
                                  progress={reseedProgress}
                                  topLeftBadge={`${assignedWorkersCount}/${maxFarmWorkers}`}
                                  bottomRightBadge={
                                    primary.farmDepleted ? '0' : `${farmRem}`
                                  }
                                  tooltip={{
                                    id: `reseed_${primary.id}`,
                                    title: 'ხელახლა დათესვა',
                                    subtitle: `მარაგი: ${farmRem} / ${Math.round(farmMax)} საჭმელი · მუშა: ${assignedWorkersCount}/${maxFarmWorkers}`,
                                    description:
                                      'გამოფიტულ ან ნაწილობრივ ათვისებულ ფერმას ხელახლა თესავს და აღადგენს მოსავლის სრულ მარაგს.',
                                    costs: reseedCostItems,
                                    stats: [
                                      { label: 'მუშები', value: `${assignedWorkersCount}/${maxFarmWorkers}` },
                                      { label: 'მუშის დათესვა', value: `${sowSec}წმ` },
                                      { label: 'მოსავლის გაზრდა', value: `${reseedSec}წმ` },
                                      {
                                        label: 'აღდგენადი მარაგი',
                                        value: `${Math.round(farmMax)} საჭმელი`,
                                      },
                                    ],
                                    statusTag: primary.sowing
                                      ? `გლეხი თესავს (${Math.max(0, primary.sowing.remainingSec).toFixed(0)}წმ) — მარჯვენა კლიკით გაუქმება`
                                      : primary.reseeding
                                        ? `მოსავალი იზრდება (${Math.max(0, primary.reseeding.remainingSec).toFixed(0)}წმ) — მარჯვენა კლიკით გაუქმება`
                                        : primary.farmDepleted
                                          ? 'გამოფიტულია — დათესე!'
                                          : isFull
                                            ? 'მოსავალი სავსეა'
                                            : null,
                                    warning: blockedByOtherAction
                                      ? busyActionText
                                      : !isFull && !isReseeding && !canAffordReseed
                                        ? 'არასაკმარისი ხე დასათესად'
                                        : null,
                                  }}
                                  onHoverTooltip={handleHoverTooltip}
                                  onExecute={() => onReseedFarm(primary.id)}
                                  onCancel={
                                    isReseeding
                                      ? () =>
                                          onCancelBuildingAction({
                                            buildingEntityId: primary.id,
                                            action: 'reseed',
                                          })
                                      : undefined
                                  }
                                >
                                  <Wheat
                                    className={`w-6 h-6 ${
                                      primary.farmDepleted
                                        ? 'text-[#F59E0B]'
                                        : 'text-[#4ADE80]'
                                    }`}
                                  />
                                </CossacksIconTile>
                                {onToggleFarmAutoReseed && (
                                  <CossacksIconTile
                                    ariaLabel="ავტომატური დათესვის ჩართვა/გამორთვა"
                                    active={autoReseedEnabled}
                                    bottomRightBadge={autoReseedEnabled ? 'ავტო' : 'ხელ.'}
                                    tooltip={{
                                      id: `auto_reseed_${primary.id}`,
                                      title: autoReseedEnabled
                                        ? 'ავტომატური დათესვა: ჩართულია'
                                        : 'ავტომატური დათესვა: გამორთულია',
                                      description:
                                        'ჩართვისას გლეხები გამოფიტულ ყანას ავტომატურად დათესავენ ხელახლა (-40 ხე). გამორთვისას დათესავთ მხოლოდ ხელით.',
                                      statusTag: autoReseedEnabled
                                        ? 'აქტიური (ავტო)'
                                        : 'გამორთული (ხელით)',
                                    }}
                                    onHoverTooltip={handleHoverTooltip}
                                    onExecute={() => onToggleFarmAutoReseed(primary.id)}
                                  >
                                    <Repeat
                                      className={`w-5 h-5 ${
                                        autoReseedEnabled ? 'text-[#4ADE80]' : 'text-[#8E8270]'
                                      }`}
                                    />
                                  </CossacksIconTile>
                                )}
                              </>
                            );
                          })()}

                          {bParams.isGate && (
                            <CossacksIconTile
                              ariaLabel={
                                primary.gateLocked ? 'კარიბჭის განბლოკვა' : 'კარიბჭის დალუქვა'
                              }
                              active={Boolean(primary.gateLocked)}
                              bottomRightBadge={primary.gateLocked ? 'დალ.' : 'ავტო'}
                              tooltip={{
                                id: `gate_toggle_${primary.id}`,
                                title: primary.gateLocked
                                  ? 'კარიბჭის განბლოკვა'
                                  : 'კარიბჭის დალუქვა',
                                description: primary.gateLocked
                                  ? 'ხსნის ლუქს: კარი დახურულია, მაგრამ საკუთარი იუნიტების მიახლოებისას ავტომატურად იღება და გასვლის შემდეგ იკეტება.'
                                  : 'სრულად ლუქავს კარიბჭეს — არ გაიღება არც საკუთარი იუნიტებისთვის, რათა ღია კარში მტერმა შემოჭრა ვერ შეძლოს.',
                                statusTag: primary.gateLocked
                                  ? 'ამჟამად დალუქულია (ჩაკეტილია ყველასთვის)'
                                  : primary.gateOpen
                                    ? 'ავტომატური · ამჟამად ღიაა'
                                    : 'ავტომატური · ამჟამად დახურულია',
                              }}
                              onHoverTooltip={handleHoverTooltip}
                              onExecute={() => onToggleGate(primary.id)}
                            >
                              {primary.gateLocked ? (
                                <Lock className="w-6 h-6 text-[#F87171]" />
                              ) : (
                                <Unlock className="w-6 h-6 text-[#4ADE80]" />
                              )}
                            </CossacksIconTile>
                          )}
                        </div>
                      </div>
                    )}

                    {/* ZONE 3: INVENTIONS (ONLY IN BUILDINGS THAT HOUSE GLOBAL TECHS: SMITHY, ACADEMY, DARBAZI) */}
                    {primaryBuildingTechs.length > 0 && (
                      <div className="p-1.5 bg-[#10180E]/55 border border-[#6B4A27]/60 space-y-1">
                        <div className="flex items-center justify-between text-[10px] font-semibold text-[#C8B99B]">
                          <span>გამოგონებები</span>
                          <span className="font-numeric text-[#8E8270]">
                            {unresearchedBuildingTechs.length} ხელმისაწვდომი
                          </span>
                        </div>
                        {unresearchedBuildingTechs.length === 0 ? (
                          <div className="text-[11px] text-[#4ADE80] py-1">
                            ამ შენობის ყველა გამოგონება შესწავლილია.
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {unresearchedBuildingTechs.map((tech) => {
                              const researchingHere =
                                primary.researching?.techId === tech.id;
                              const blockedByOtherAction =
                                hasAnyBuildingAction && !researchingHere;
                              const levelLocked = curLevel < tech.requiredBuildingLevel;
                              const techPrereq =
                                tech.requirements && tech.requirements.length > 0
                                  ? checkPrerequisites({
                                      rules: tech.requirements,
                                      ownerUid: uid,
                                      allEntities: snapshot.entities,
                                      researchedTechs: myResearchedTechs,
                                      params,
                                    })
                                  : { ok: true, missingLabels: [] as string[] };
                              const prereqLocked = !techPrereq.ok;
                              const affordable = currentPlayer
                                ? canAfford(currentPlayer.resources, tech.cost)
                                : false;
                              const costItems = formatResourceCost(tech.cost, params);
                              const techProgress =
                                researchingHere && primary.researching
                                  ? 1 -
                                    primary.researching.remainingSec /
                                      Math.max(1, primary.researching.totalSec)
                                  : undefined;

                              const warning = levelLocked
                                ? `საჭიროა შენობის დონე ${romanNumeral(tech.requiredBuildingLevel)}`
                                : prereqLocked
                                  ? `საჭიროა: ${techPrereq.missingLabels.join(', ')}`
                                  : blockedByOtherAction
                                    ? busyActionText
                                    : !researchingHere && !affordable
                                      ? 'არასაკმარისი რესურსები'
                                      : null;

                              return (
                                <CossacksIconTile
                                  key={tech.id}
                                  ariaLabel={tech.name}
                                  active={researchingHere}
                                  locked={!researchingHere && (levelLocked || prereqLocked)}
                                  disabled={
                                    researchingHere ||
                                    levelLocked ||
                                    prereqLocked ||
                                    blockedByOtherAction ||
                                    !affordable
                                  }
                                  progress={techProgress}
                                  bottomRightBadge={romanNumeral(tech.requiredBuildingLevel)}
                                  tooltip={{
                                    id: `tech_${tech.id}`,
                                    title: tech.name,
                                    subtitle: `· გამოგონება (დონე ${romanNumeral(tech.requiredBuildingLevel)})`,
                                    description: tech.description,
                                    costs: costItems,
                                    stats: [
                                      {
                                        label: 'კვლევის დრო',
                                        value: `${tech.researchTimeSec}წმ`,
                                      },
                                      {
                                        label: 'ეფექტი',
                                        value:
                                          tech.effectKind.includes('percent')
                                            ? `+${tech.value}%`
                                            : `+${tech.value}`,
                                      },
                                    ],
                                    statusTag:
                                      researchingHere && primary.researching
                                        ? `მიმდინარეობს (${Math.max(0, primary.researching.remainingSec).toFixed(0)}წმ) — მარჯვენა კლიკით / დაჭერით გაუქმება`
                                        : null,
                                    warning,
                                  }}
                                  onHoverTooltip={handleHoverTooltip}
                                  onExecute={() => onResearchTech(primary.id, tech.id)}
                                  onCancel={
                                    researchingHere
                                      ? () =>
                                          onCancelBuildingAction({
                                            buildingEntityId: primary.id,
                                            action: 'research',
                                            techId: tech.id,
                                          })
                                      : undefined
                                  }
                                >
                                  <UniversalTechIcon
                                    techId={tech.id}
                                    effectKind={tech.effectKind}
                                    className="w-10 h-10 sm:w-11 sm:h-11 drop-shadow-[0_1px_2px_rgba(0,0,0,0.85)]"
                                  />
                                </CossacksIconTile>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* PASSIVE / FORTIFICATION BUILDINGS INFO SUMMARY WHEN NO UNITS/TECHS/FARM/GATE */}
                    {trainTiles.length === 0 &&
                      !isDarbazi &&
                      primaryBuildingTechs.length === 0 &&
                      primary.moduleId !== 'farm' &&
                      !bParams.isGate && (
                        <div className="p-2 bg-[#10180E]/55 border border-[#6B4A27]/60 space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-[#E5C169] font-semibold">
                            <span>{bParams.name}</span>
                            <span className="font-numeric text-[#F7DC8C]">
                              დონე {romanNumeral(curLevel)} / {romanNumeral(maxLevel)}
                            </span>
                          </div>
                          <p className="text-[10.5px] text-[#C8B99B] leading-snug">
                            {bParams.description}
                          </p>
                          {primary.upgrading && (
                            <div className="text-[10.5px] text-[#F7DC8C] font-numeric">
                              მიმდინარეობს განვითარება დონე {romanNumeral(primary.upgrading.targetLevel)}-ზე ({Math.max(0, primary.upgrading.remainingSec).toFixed(0)}წმ) — გაუქმება მარცხენა ღილაკით.
                            </div>
                          )}
                        </div>
                      )}
                  </div>
                );
              })()}

            {/* CASE C: OWNED MILITARY UNITS SELECTED → 6 COMBAT STANCE MODES + STOP */}
            {mySelectedWorkers.length === 0 &&
              mySelectedUnits.length > 0 && (() => {
                const selectedUnitIds = mySelectedUnits.map((u) => u.id);
                const firstUnit = mySelectedUnits[0];
                const firstUParams = firstUnit ? params.units[firstUnit.moduleId] : undefined;
                const activeStance: UnitCombatStance =
                  firstUnit?.stance ?? getDefaultUnitStance(firstUParams?.branch);
                const hasRangedSelected = mySelectedUnits.some((u) => {
                  const up = params.units[u.moduleId];
                  return (up?.attackRange ?? 0) >= 2.0 || up?.branch === 'ranged';
                });

                const stanceDefs: Array<{
                  stance: UnitCombatStance;
                  title: string;
                  shortTag: string;
                  description: string;
                  icon: React.ReactNode;
                  disabled?: boolean;
                  warning?: string | null;
                }> = [
                  {
                    stance: 'stand_ground',
                    title: '1. დარაჯის რეჟიმი',
                    shortTag: 'I',
                    description:
                      'მეომარი არ გაექანება ადგილიდან — დგას მყარად და ებრძვის მხოლოდ დარტყმის/სროლის მანძილზე მოახლოებულ შემთხვევით მტერს.',
                    icon: <Anchor className="w-5 h-5 text-[#93C5FD]" />,
                  },
                  {
                    stance: 'pursuit',
                    title: '2. ადევნების რეჟიმი',
                    shortTag: 'II',
                    description:
                      'მეომარი ავტომატურად ირჩევს არეალში შემოსულ შემთხვევით მტერს, აედევნება და სდევს, სანამ არ მოკლავს ან თვითონ არ დაეცემა.',
                    icon: <Swords className="w-5 h-5 text-[#F87171]" />,
                  },
                  {
                    stance: 'self_defense',
                    title: '3. დაცვის რეჟიმი',
                    shortTag: 'III',
                    description:
                      'მეომარი პირველი არ დაესხმება თავს მტერს — იბრძვის მხოლოდ მაშინ, როცა მტერი თავად დაესხმება თავზე.',
                    icon: <Shield className="w-5 h-5 text-[#4ADE80]" />,
                  },
                  {
                    stance: 'skirmish',
                    title: '4. თავის არიდების რეჟიმი (Kiting)',
                    shortTag: 'IV',
                    description:
                      'შორსმსროლელი იუნიტი ისვრის შორიდან; როცა მტერი სროლის მანძილის ნახევარზე მიუახლოვდება, ესვრის უკან დახევისას და გარბის საპირისპირო მიმართულებით.',
                    icon: <Wind className="w-5 h-5 text-[#38BDF8]" />,
                    disabled: !hasRangedSelected,
                    warning: !hasRangedSelected
                      ? 'ეს რეჟიმი განკუთვნილია შორსმსროლელი იუნიტებისთვის (მშვილდოსანი, მეარბალეტე)'
                      : null,
                  },
                  {
                    stance: 'defend_area',
                    title: '5. პოზიციის დაცვის რეჟიმი',
                    shortTag: 'V',
                    description:
                      'იცავს მიმდინარე პოზიციას: უტევს არეალში შემოსულ შემთხვევით მტერს შეზღუდულ რადიუსში და ბრძოლის შემდეგ ბრუნდება საწყის ადგილას.',
                    icon: <ShieldAlert className="w-5 h-5 text-[#FBBF24]" />,
                  },
                  {
                    stance: 'patrol',
                    title: '6. პატრულირების რეჟიმი',
                    shortTag: 'VI',
                    description:
                      'დააჭირეთ და მონიშნეთ წერტილი რუკაზე — რაზმი იმორიგევებს ორ წერტილს შორის და გზად ავტომატურად შეებრძოლება ნებისმიერ მტერს.',
                    icon: <Repeat className="w-5 h-5 text-[#C084FC]" />,
                  },
                ];

                return (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {stanceDefs.map((s) => {
                        const isCurrent =
                          s.stance === 'patrol'
                            ? pendingPatrolMode || activeStance === 'patrol'
                            : !pendingPatrolMode && activeStance === s.stance;
                        return (
                          <CossacksIconTile
                            key={s.stance}
                            ariaLabel={s.title}
                            active={isCurrent}
                            disabled={Boolean(s.disabled)}
                            bottomRightBadge={s.shortTag}
                            tooltip={{
                              id: `stance_${s.stance}`,
                              title: s.title,
                              statusTag: isCurrent ? 'ჩართულია' : null,
                              description: s.description,
                              warning: s.warning ?? null,
                            }}
                            onHoverTooltip={handleHoverTooltip}
                            onExecute={() => {
                              if (s.stance === 'patrol') {
                                onStartPatrolPlacement(!pendingPatrolMode);
                              } else {
                                onStartPatrolPlacement(false);
                                onSetUnitsStance(selectedUnitIds, s.stance);
                              }
                            }}
                          >
                            {s.icon}
                          </CossacksIconTile>
                        );
                      })}

                      <CossacksIconTile
                        ariaLabel="გაჩერება"
                        tooltip={{
                          id: 'mil_stop',
                          title: 'რაზმის გაჩერება',
                          description:
                            'აჩერებს მონიშნულ მეომრებს და აუქმებს მიმდინარე იერიშს, პატრულს ან გადაადგილებას.',
                        }}
                        onHoverTooltip={handleHoverTooltip}
                        onExecute={() => {
                          onStartPatrolPlacement(false);
                          onStopUnits(selectedUnitIds);
                        }}
                      >
                        <Square className="w-5 h-5 text-[#E5C169]" />
                      </CossacksIconTile>

                      {(() => {
                        const killIds = mySelectedUnits
                          .filter((u) => !u.isPermanentEditorElement)
                          .map((u) => u.id);
                        return (
                          <CossacksIconTile
                            ariaLabel="იუნიტების მოკვლა / დათხოვნა"
                            active={destroyArmed}
                            disabled={killIds.length === 0}
                            topLeftBadge={destroyArmed ? '!' : null}
                            tooltip={{
                              id: 'mil_kill',
                              title: destroyArmed
                                ? 'დაადასტურეთ მოკვლა (კვლავ დააჭირეთ)'
                                : 'მეომრის მოკვლა / დათხოვნა',
                              description:
                                'ორმაგი დაჭერით წაშლის მონიშნულ იუნიტებს მოსახლეობის ლიმიტის გასათავისუფლებლად (რესურსები არ ბრუნდება).',
                              statusTag: destroyArmed
                                ? 'კვლავ დააჭირეთ წასაშლელად!'
                                : null,
                              warning:
                                killIds.length === 0
                                  ? 'მუდმივი ელემენტის წაშლა შეუძლებელია'
                                  : null,
                            }}
                            onHoverTooltip={handleHoverTooltip}
                            onExecute={() => {
                              if (!destroyArmed) {
                                setDestroyArmed(true);
                              } else {
                                setDestroyArmed(false);
                                onDestroyEntities(killIds);
                              }
                            }}
                          >
                            <Skull
                              className={`w-5 h-5 ${
                                destroyArmed ? 'text-[#EF4444]' : 'text-[#FCA5A5]'
                              }`}
                            />
                          </CossacksIconTile>
                        );
                      })()}
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#D6C9B4]">
                      <span>
                        აქტიური რეჟიმი:{' '}
                        <strong className="text-[#F7DC8C]">
                          {pendingPatrolMode
                            ? 'აირჩიეთ პატრულის წერტილი რუკაზე...'
                            : UNIT_STANCE_LABELS[activeStance]}
                        </strong>
                      </span>
                      {pendingPatrolMode && (
                        <button
                          type="button"
                          onClick={() => onStartPatrolPlacement(false)}
                          className="px-1.5 py-0.5 bg-black/50 hover:bg-black/80 border border-[#C89B3C]/60 text-[10px] text-[#F4E9D2] cursor-pointer"
                        >
                          გაუქმება
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

            {/* CASE D: NON-OWNED ENTITY OR NOTHING SELECTED */}
            {mySelectedWorkers.length === 0 &&
              mySelectedUnits.length === 0 &&
              !(primary?.entityType === 'building' && primary.ownerUid === uid) && (
                <div className="flex items-center gap-2 py-1">
                  <CossacksIconTile
                    ariaLabel="გლეხების არჩევა"
                    topLeftBadge={allMyWorkersCount}
                    tooltip={{
                      id: 'quick_workers',
                      title: 'ყველა გლეხის მონიშვნა',
                      description:
                        'მონიშნავს თქვენს ყველა გლეხს და გახსნის მშენებლობის ხატულების ბადეს.',
                    }}
                    onHoverTooltip={handleHoverTooltip}
                    onExecute={onSelectAllMyWorkers}
                  >
                    {getUnitPortraitUrl('worker', 'male', playerStyle) ? (
                      <img
                        src={getUnitPortraitUrl('worker', 'male', playerStyle)!}
                        alt="გლეხი"
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <Users className="w-5 h-5 text-[#E5C169]" />
                    )}
                  </CossacksIconTile>
                  <div className="text-[11px] text-[#C8B99B] leading-snug max-w-[270px]">
                    {primary
                      ? `${primaryDipLabel} ობიექტი (${primary.ownerName}). დააწკაპუნეთ საკუთარ გლეხზე ან შენობაზე სამართავად.`
                      : 'აირჩიეთ გლეხი მშენებლობისთვის, ან შენობა იუნიტების წვრთნისა და გამოგონებებისთვის.'}
                  </div>
                </div>
              )}
          </div>
        </div>
      </div>
    </section>
  );
};

const FormulaMiniCard: React.FC<{
  title: string;
  total: string;
  steps: Array<{ moduleId: string; label: string; delta: number; reason: string }>;
}> = ({ title, total, steps }) => (
  <div className="p-2 bg-black/40 border border-[#8C6A3D]/45 space-y-1 text-[11px]">
    <div className="flex items-center justify-between gap-2">
      <span className="font-semibold text-[#F7DC8C]">{title}</span>
      <span className="font-numeric font-bold text-[#F4E9D2]">{total}</span>
    </div>
    <div className="space-y-0.5 text-[10px]">
      {steps.map((s) => (
        <div
          key={`${s.moduleId}_${s.reason}`}
          className="flex items-center justify-between gap-2 text-[#C8B99B]"
        >
          <span className="truncate">{s.label}</span>
          <span className="font-numeric text-[#E5C169] shrink-0">
            {s.delta >= 0 ? `+${s.delta}` : s.delta}
          </span>
        </div>
      ))}
    </div>
  </div>
);
