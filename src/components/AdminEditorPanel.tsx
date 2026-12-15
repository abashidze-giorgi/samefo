import React, { useEffect, useMemo, useState } from 'react';
import {
  MapPin,
  Sliders,
  Trash2,
  Mountain,
  Save,
  RotateCcw,
  Download,
  RefreshCw,
  HardDrive,
  X,
  Plus,
  ArrowLeft,
  ChevronRight,
  Lock,
} from 'lucide-react';
import {
  BridgeMaterial,
  BuildingUpgradeLevelParam,
  GameParameters,
  PermanentMapElement,
  PrerequisiteRule,
  RESOURCE_IDS,
  ResourceId,
  RoadTerrainType,
  TERRAIN_TYPES,
  TechnologyEffectKind,
  TechnologyParam,
  TerrainType,
  UnitBranch,
  UpgradeEffectKind,
  WorkerGender,
} from '../core/types.ts';
import { EntityRegistry } from '../core/registry/entityRegistry.ts';
import {
  DEFAULT_BRIDGE_CONSTRUCTION,
  DEFAULT_ROAD_CONSTRUCTION,
  TECH_EFFECT_LABELS,
  UPGRADE_EFFECT_LABELS,
  createEmptyResources,
  formatUpgradeEffectsSummary,
  getDefaultParameters,
  getEffectiveBuildingUpgradeLevels,
} from '../core/parameters.ts';
import {
  UniversalBuildingUpgradeIcon,
  UniversalTechIcon,
} from './UniversalProgressionIcons.tsx';

export type EditorToolMode = 'place_entity' | 'paint_terrain' | 'delete_entity';

export interface EditorSelectionState {
  tool: EditorToolMode;
  moduleId: string;
  entityType: 'building' | 'unit';
  faction: 'enemy' | 'ally' | 'neutral' | 'admin';
  gender: WorkerGender;
  terrain: TerrainType;
}

type ParamSectionId =
  | 'general'
  | 'mapgen'
  | 'resources'
  | 'buildings'
  | 'units'
  | 'technologies'
  | 'modifiers';

type MobileViewStep =
  | { screen: 'hub' }
  | { screen: 'general_menu' }
  | { screen: 'general_sub'; sub: 'core' | 'diplomacy' | 'counts' }
  | { screen: 'mapgen_menu' }
  | { screen: 'mapgen_sub'; sub: 'dimensions' | 'terrain' | 'economy' | 'roads' }
  | { screen: 'resources_list' }
  | { screen: 'resource_detail'; resourceId: ResourceId }
  | { screen: 'buildings_list' }
  | { screen: 'building_detail'; buildingId: string }
  | { screen: 'building_levels_list'; buildingId: string }
  | { screen: 'building_level_detail'; buildingId: string; level: number }
  | { screen: 'building_techs_list'; buildingId: string }
  | { screen: 'units_list' }
  | { screen: 'unit_detail'; unitId: string }
  | { screen: 'technologies_list' }
  | { screen: 'tech_detail'; techId: string }
  | { screen: 'modifiers' };

interface AdminEditorPanelProps {
  parameters: GameParameters;
  permanentElements: PermanentMapElement[];
  editorState: EditorSelectionState;
  savingBusy: boolean;
  mapEditorEnabled: boolean;
  onToggleMapEditor: (enabled: boolean) => void;
  onChangeEditorState: (next: EditorSelectionState) => void;
  onDeletePermanentElement: (elementId: string) => Promise<void>;
  onSaveParameters: (nextParams: GameParameters) => Promise<void>;
  onRegenerateMap?: (nextParams: GameParameters, newSeed?: number) => Promise<void>;
  onResetMySession: () => void;
  onCheckAssetUpdates?: () => Promise<void>;
  onOpenStorageManager?: () => void;
  syncingAssets?: boolean;
  onClose?: () => void;
  onExitEditorMode?: () => void;
}

const PARAM_TABS: Array<{ id: ParamSectionId; label: string }> = [
  { id: 'general', label: 'ლიმიტები' },
  { id: 'mapgen', label: 'რუკა / გენერაცია' },
  { id: 'resources', label: 'რესურსები' },
  { id: 'buildings', label: 'შენობები' },
  { id: 'units', label: 'იუნიტები' },
  { id: 'technologies', label: 'გამოგონებები' },
  { id: 'modifiers', label: 'პროცენტები' },
];

const UNIT_BRANCH_LABELS: Record<UnitBranch, string> = {
  civilian: 'სამოქალაქო (გლეხი)',
  infantry: 'ქვეითი',
  ranged: 'მსროლელი',
  cavalry: 'მხედრობა',
  artillery: 'არტილერია',
};

export const AdminEditorPanel: React.FC<AdminEditorPanelProps> = ({
  parameters,
  permanentElements,
  editorState,
  savingBusy,
  mapEditorEnabled,
  onToggleMapEditor,
  onChangeEditorState,
  onDeletePermanentElement,
  onSaveParameters,
  onRegenerateMap,
  onResetMySession,
  onCheckAssetUpdates,
  onOpenStorageManager,
  syncingAssets = false,
  onClose,
  onExitEditorMode,
}) => {
  const [paramSection, setParamSection] = useState<ParamSectionId>('general');
  const [mobileStack, setMobileStack] = useState<MobileViewStep[]>([
    { screen: 'hub' },
  ]);
  const [draft, setDraft] = useState<GameParameters>(() =>
    JSON.parse(JSON.stringify(parameters)),
  );
  const [dirty, setDirty] = useState(false);

  // Selected entity keys inside list->detail views
  const [selectedResourceId, setSelectedResourceId] = useState(RESOURCE_IDS[0]);
  const [selectedBuildingId, setSelectedBuildingId] = useState<string>(() => {
    const keys = Object.keys(parameters.buildings);
    return keys.includes('samamasakhliso') ? 'samamasakhliso' : keys[0] ?? '';
  });
  const [selectedUpgradeLevel, setSelectedUpgradeLevel] = useState<number>(2);
  const [selectedUnitId, setSelectedUnitId] = useState<string>(() => {
    const keys = Object.keys(parameters.units);
    return keys[0] ?? '';
  });
  const [selectedTechId, setSelectedTechId] = useState<string>(() => {
    const keys = Object.keys(parameters.technologies ?? {});
    return keys[0] ?? '';
  });
  const [techBuildingFilter, setTechBuildingFilter] = useState<string>('all');

  useEffect(() => {
    if (!dirty) {
      setDraft(JSON.parse(JSON.stringify(parameters)));
    }
  }, [parameters, dirty]);

  const buildingIds = useMemo(() => Object.keys(draft.buildings), [draft.buildings]);
  const unitIds = useMemo(() => Object.keys(draft.units), [draft.units]);
  const allTechIds = useMemo(
    () => Object.keys(draft.technologies ?? {}),
    [draft.technologies],
  );

  // Ensure valid selection keys when draft changes
  useEffect(() => {
    if (!draft.buildings[selectedBuildingId] && buildingIds.length > 0) {
      setSelectedBuildingId(buildingIds[0]);
    }
  }, [draft.buildings, selectedBuildingId, buildingIds]);

  useEffect(() => {
    if (!draft.units[selectedUnitId] && unitIds.length > 0) {
      setSelectedUnitId(unitIds[0]);
    }
  }, [draft.units, selectedUnitId, unitIds]);

  useEffect(() => {
    if (!draft.technologies?.[selectedTechId]) {
      setSelectedTechId(allTechIds[0] ?? '');
    }
  }, [draft.technologies, selectedTechId, allTechIds]);

  const updateDraft = (updater: (next: GameParameters) => void) => {
    setDraft((prev) => {
      const clone: GameParameters = JSON.parse(JSON.stringify(prev));
      updater(clone);
      return clone;
    });
    setDirty(true);
  };

  const pushMobileView = (step: MobileViewStep) => {
    switch (step.screen) {
      case 'general_menu':
      case 'general_sub':
        setParamSection('general');
        break;
      case 'mapgen_menu':
      case 'mapgen_sub':
        setParamSection('mapgen');
        break;
      case 'resources_list':
        setParamSection('resources');
        break;
      case 'resource_detail':
        setParamSection('resources');
        setSelectedResourceId(step.resourceId);
        break;
      case 'buildings_list':
        setParamSection('buildings');
        break;
      case 'building_detail':
      case 'building_levels_list':
      case 'building_techs_list': {
        setParamSection('buildings');
        setSelectedBuildingId(step.buildingId);
        const lvls = getEffectiveBuildingUpgradeLevels(
          draft.buildings[step.buildingId],
          draft.modifiers,
        );
        if (lvls.length > 0) {
          setSelectedUpgradeLevel((prev) =>
            lvls.some((l) => l.level === prev) ? prev : lvls[0].level,
          );
        }
        break;
      }
      case 'building_level_detail':
        setParamSection('buildings');
        setSelectedBuildingId(step.buildingId);
        setSelectedUpgradeLevel(step.level);
        break;
      case 'units_list':
        setParamSection('units');
        break;
      case 'unit_detail':
        setParamSection('units');
        setSelectedUnitId(step.unitId);
        break;
      case 'technologies_list':
        setParamSection('technologies');
        break;
      case 'tech_detail':
        setParamSection('technologies');
        setSelectedTechId(step.techId);
        break;
      case 'modifiers':
        setParamSection('modifiers');
        break;
      default:
        break;
    }
    setMobileStack((prev) => [...prev, step]);
  };

  const popMobileView = () => {
    setMobileStack((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  };

  const handleSaveParams = async () => {
    await onSaveParameters(draft);
    setDirty(false);
  };

  const handleResetDefaults = () => {
    setDraft(getDefaultParameters());
    setDirty(true);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([JSON.stringify(draft, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'game-parameters.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateTech = (
    hostBuildingId?: string,
    openMobileDetail = false,
  ) => {
    const targetBId = hostBuildingId || buildingIds[0] || 'samamasakhliso';
    const newId = `tech_${Date.now().toString(36)}_${Math.floor(Math.random() * 99)}`;
    const newTech: TechnologyParam = {
      id: newId,
      name: 'ახალი გამოგონება',
      description: 'გამოგონების აღწერა.',
      buildingModuleId: targetBId,
      requiredBuildingLevel: 1,
      researchTimeSec: 20,
      cost: {
        food: 0,
        wood: 120,
        stone: 60,
        iron: 40,
        gold: 80,
        coal: 0,
      },
      effectKind: 'attack_percent',
      value: 10,
      requirements: [],
    };
    updateDraft((d) => {
      if (!d.technologies) d.technologies = {};
      d.technologies[newId] = newTech;
    });
    setParamSection('technologies');
    setTechBuildingFilter('all');
    setSelectedTechId(newId);
    if (openMobileDetail) {
      setMobileStack((prev) => [...prev, { screen: 'tech_detail', techId: newId }]);
    }
  };

  const handleDeleteTech = (techId: string, popMobile = false) => {
    updateDraft((d) => {
      if (d.technologies) {
        delete d.technologies[techId];
        for (const other of Object.values(d.technologies)) {
          if (other.requirements) {
            other.requirements = other.requirements.filter(
              (r) => !(r.kind === 'tech' && r.techId === techId),
            );
          }
        }
      }
      for (const b of Object.values(d.buildings)) {
        if (b.requirements) {
          b.requirements = b.requirements.filter(
            (r) => !(r.kind === 'tech' && r.techId === techId),
          );
        }
        if (b.upgradeLevels) {
          for (const ul of b.upgradeLevels) {
            ul.requirements = (ul.requirements ?? []).filter(
              (r) => !(r.kind === 'tech' && r.techId === techId),
            );
          }
        }
      }
    });
    if (popMobile) {
      popMobileView();
    }
  };

  const handleCreateBuildingLevel = (
    buildingId: string,
    openMobileDetail = false,
  ) => {
    const bTarget = draft.buildings[buildingId];
    if (!bTarget) return;
    const lvls = getEffectiveBuildingUpgradeLevels(bTarget, draft.modifiers);
    if (lvls.length >= 9) return;
    const nextLvlNum =
      lvls.length > 0 ? Math.max(...lvls.map((l) => l.level)) + 1 : 2;
    if (nextLvlNum > 10) return;
    const newLevelObj: BuildingUpgradeLevelParam = {
      level: nextLvlNum,
      name: `დონე ${nextLvlNum}`,
      description: '',
      upgradeTimeSec: Math.max(5, bTarget.upgradeTimeSec || 12),
      cost: createEmptyResources(),
      effects: [{ kind: 'hp_percent', value: 25 }],
      requirements: [],
    };
    updateDraft((d) => {
      const target = d.buildings[buildingId];
      const existing = getEffectiveBuildingUpgradeLevels(target, d.modifiers);
      const nextArr = [...existing, newLevelObj];
      target.upgradeLevels = nextArr;
      target.maxLevel = Math.max(1, ...nextArr.map((l) => l.level));
    });
    setSelectedUpgradeLevel(nextLvlNum);
    if (openMobileDetail) {
      setMobileStack((prev) => [
        ...prev,
        { screen: 'building_level_detail', buildingId, level: nextLvlNum },
      ]);
    }
  };

  const handleDeleteBuildingLevel = (
    buildingId: string,
    removingLvl: number,
    popMobile = false,
  ) => {
    updateDraft((d) => {
      const target = d.buildings[buildingId];
      const existing = getEffectiveBuildingUpgradeLevels(target, d.modifiers);
      const remaining = existing
        .filter((u) => u.level !== removingLvl)
        .map((u, idx) => ({
          ...u,
          level: idx + 2,
        }));
      target.upgradeLevels = remaining;
      target.maxLevel =
        remaining.length > 0
          ? Math.max(...remaining.map((u) => u.level))
          : 1;
    });
    setSelectedUpgradeLevel(Math.max(2, removingLvl - 1));
    if (popMobile) {
      popMobileView();
    }
  };

  const syncBuildingRequiresStrings = (
    b: GameParameters['buildings'][string],
  ) => {
    const reqBuildings = (b.requirements ?? [])
      .filter(
        (r): r is Extract<PrerequisiteRule, { kind: 'building' }> =>
          r.kind === 'building',
      )
      .map((r) => r.buildingId);
    b.requiresBuildings = Array.from(new Set(reqBuildings));
  };

  const allRegistryBuildings = EntityRegistry.listBuildings();
  const allRegistryUnits = EntityRegistry.listUnits();

  // ============================================================================
  // COMPACT SIDEBAR MODE: MAP EDITOR ACTIVE (mapEditorEnabled === true)
  // ============================================================================
  if (mapEditorEnabled) {
    return (
      <aside className="w-full lg:w-[370px] shrink-0 h-full bg-[#24201B] border-l border-[#C89B3C]/35 flex flex-col overflow-hidden">
        <div className="p-3 border-b border-[#DAC8A8]/15 bg-[#1D1915] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <MapPin className="w-4 h-4 text-[#C89B3C] shrink-0" />
              <span className="font-display text-sm font-bold text-[#C89B3C] truncate">
                რუკის რედაქტორი
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenStorageManager && (
                <button
                  type="button"
                  onClick={onOpenStorageManager}
                  title="ლოკალური დისკის საცავის მართვა"
                  className="inline-flex items-center justify-center gap-1 min-h-[44px] lg:min-h-0 py-1 px-2.5 lg:px-2 rounded bg-[#2E2923] hover:bg-[#3A342C] text-xs lg:text-[11px] text-[#D6C9B4] hover:text-[#F2E9D8] transition-colors cursor-pointer"
                >
                  <HardDrive className="w-3.5 h-3.5 lg:w-3 lg:h-3 text-[#C89B3C]" />
                  <span>დისკი</span>
                </button>
              )}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  title="დახურვა"
                  className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onToggleMapEditor(false)}
            className="w-full min-h-[44px] lg:min-h-0 py-2 px-3 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/50 text-xs font-semibold text-[#F7E7B8] flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#C89B3C]" />
            <span>პარამეტრების მენიუზე დაბრუნება</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Tool selection */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() =>
                onChangeEditorState({ ...editorState, tool: 'place_entity' })
              }
              className={`min-h-[44px] lg:min-h-0 py-2 px-2 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer ${
                editorState.tool === 'place_entity'
                  ? 'bg-[#9E2A2B] border-[#C89B3C] text-[#F2E9D8]'
                  : 'bg-[#1E1B17] border-[#DAC8A8]/15 text-[#B8AA92] hover:text-[#F2E9D8]'
              }`}
            >
              დამატება
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeEditorState({ ...editorState, tool: 'paint_terrain' })
              }
              className={`min-h-[44px] lg:min-h-0 py-2 px-2 text-xs font-semibold rounded border flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                editorState.tool === 'paint_terrain'
                  ? 'bg-[#9E2A2B] border-[#C89B3C] text-[#F2E9D8]'
                  : 'bg-[#1E1B17] border-[#DAC8A8]/15 text-[#B8AA92] hover:text-[#F2E9D8]'
              }`}
            >
              <Mountain className="w-3.5 h-3.5" />
              <span>რელიეფი</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeEditorState({ ...editorState, tool: 'delete_entity' })
              }
              className={`min-h-[44px] lg:min-h-0 py-2 px-2 text-xs font-semibold rounded border flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                editorState.tool === 'delete_entity'
                  ? 'bg-[#7F1D1D] border-[#EF4444] text-[#F2E9D8]'
                  : 'bg-[#1E1B17] border-[#DAC8A8]/15 text-[#B8AA92] hover:text-[#F2E9D8]'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>წაშლა</span>
            </button>
          </div>

          {editorState.tool === 'place_entity' && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#C89B3C]">
                  ფრაქცია
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'enemy', label: 'მტერი' },
                      { id: 'ally', label: 'მოკავშირე' },
                      { id: 'neutral', label: 'ნეიტრალური' },
                      { id: 'admin', label: 'საკუთარი' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() =>
                        onChangeEditorState({ ...editorState, faction: f.id })
                      }
                      className={`min-h-[44px] lg:min-h-0 py-1.5 px-2 text-xs rounded border cursor-pointer transition-colors whitespace-nowrap ${
                        editorState.faction === f.id
                          ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8] font-semibold'
                          : 'bg-[#1E1B17] border-[#DAC8A8]/12 text-[#B8AA92]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#B8AA92]">
                  შენობების მოდულები
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {allRegistryBuildings.map((b) => {
                    const bParam = b.getParams(parameters);
                    if (!bParam) return null;
                    const active =
                      editorState.entityType === 'building' &&
                      editorState.moduleId === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() =>
                          onChangeEditorState({
                            ...editorState,
                            entityType: 'building',
                            moduleId: b.id,
                          })
                        }
                        className={`min-h-[48px] lg:min-h-0 p-2 text-left text-xs rounded border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8] font-semibold'
                            : 'bg-[#1E1B17] border-[#DAC8A8]/12 text-[#B8AA92] hover:text-[#F2E9D8]'
                        }`}
                      >
                        <div className="truncate">{bParam.shortName}</div>
                        <div className="text-[10px] text-[#8E8270] font-numeric">
                          HP {bParam.maxHp}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#B8AA92]">
                  იუნიტების მოდულები
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {allRegistryUnits.map((u) => {
                    const uParam = u.getParams(parameters);
                    if (!uParam) return null;
                    const active =
                      editorState.entityType === 'unit' &&
                      editorState.moduleId === u.id;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() =>
                          onChangeEditorState({
                            ...editorState,
                            entityType: 'unit',
                            moduleId: u.id,
                          })
                        }
                        className={`min-h-[48px] lg:min-h-0 p-2 text-left text-xs rounded border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8] font-semibold'
                            : 'bg-[#1E1B17] border-[#DAC8A8]/12 text-[#B8AA92] hover:text-[#F2E9D8]'
                        }`}
                      >
                        <div className="truncate">{uParam.name}</div>
                        <div className="text-[10px] text-[#8E8270] font-numeric">
                          შეტ. {uParam.baseAttack} · HP {uParam.maxHp}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {editorState.entityType === 'unit' &&
                editorState.moduleId === 'worker' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#C89B3C]">
                      გლეხის სქესი
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['male', 'female'] as WorkerGender[]).map((g) => (
                        <button
                          key={g}
                          type="button"
                          onClick={() =>
                            onChangeEditorState({ ...editorState, gender: g })
                          }
                          className={`min-h-[44px] lg:min-h-0 py-1.5 text-xs rounded border cursor-pointer ${
                            editorState.gender === g
                              ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8] font-semibold'
                              : 'bg-[#1E1B17] border-[#DAC8A8]/12 text-[#B8AA92]'
                          }`}
                        >
                          {parameters.general.workerGenderLabels[g]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

              <p className="text-[11px] text-[#B8AA92] leading-relaxed">
                დააკლიკე რუკის ნებისმიერ უჯრაზე — ელემენტი სამუდამოდ შეინახება
                Firestore-ში და გამოჩნდება ყველა მოთამაშისთვის.
              </p>
            </div>
          )}

          {editorState.tool === 'paint_terrain' && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[#C89B3C]">
                აირჩიე რელიეფის ფილა
              </div>
              <div className="space-y-1.5">
                {TERRAIN_TYPES.map((tId) => {
                  const t = parameters.terrain[tId];
                  return (
                    <button
                      key={tId}
                      type="button"
                      onClick={() =>
                        onChangeEditorState({ ...editorState, terrain: tId })
                      }
                      className={`w-full min-h-[52px] lg:min-h-0 p-2.5 text-left rounded border text-xs cursor-pointer transition-colors ${
                        editorState.terrain === tId
                          ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8]'
                          : 'bg-[#1E1B17] border-[#DAC8A8]/12 text-[#B8AA92]'
                      }`}
                    >
                      <div className="font-semibold">{t.name}</div>
                      <div className="text-[11px] text-[#8E8270] font-numeric mt-0.5">
                        {t.passable === false || t.speedModifierPercent <= -100
                          ? 'გაუვალია'
                          : `სიჩქარე ${t.speedModifierPercent >= 0 ? '+' : ''}${t.speedModifierPercent}%`}{' '}
                        · დაცვა +{t.defenseModifierPercent}%
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {editorState.tool === 'delete_entity' && (
            <div className="p-3 rounded bg-[#3A1C1C]/60 border border-[#9E2A2B] text-xs text-[#F2E9D8] leading-relaxed">
              დააკლიკე რუკაზე ნებისმიერ მუდმივ ელემენტზე მისი სამუდამოდ წასაშლელად,
              ან გამოიყენე ქვემოთ მოცემული სია.
            </div>
          )}

          <div className="pt-3 border-t border-[#DAC8A8]/15 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F2E9D8]">
                მუდმივად შენახული ელემენტები
              </span>
              <span className="font-numeric text-[#C89B3C]">
                {permanentElements.length}
              </span>
            </div>

            {permanentElements.length === 0 ? (
              <div className="text-xs text-[#8E8270] py-2">
                რუკაზე მუდმივი ელემენტები ჯერ არ არის დამატებული.
              </div>
            ) : (
              <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                {permanentElements.map((el) => {
                  const label =
                    el.entityType === 'building'
                      ? parameters.buildings[el.moduleId]?.shortName ?? el.moduleId
                      : parameters.units[el.moduleId]?.name ?? el.moduleId;
                  return (
                    <div
                      key={el.id}
                      className="flex items-center justify-between gap-2 py-1.5 px-2.5 rounded bg-[#1E1B17] text-xs"
                    >
                      <div className="truncate">
                        <span className="text-[#F2E9D8]">{label}</span>
                        <span className="text-[#8E8270] font-numeric ml-2">
                          ({el.gridX},{el.gridY})
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={savingBusy}
                        onClick={() => void onDeletePermanentElement(el.id)}
                        title="სამუდამოდ წაშლა"
                        className="min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 flex items-center justify-center p-1 text-[#B8AA92] hover:text-[#EF4444] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-[#DAC8A8]/15">
            <button
              type="button"
              onClick={onResetMySession}
              className="w-full min-h-[44px] lg:min-h-0 py-2 px-3 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#DAC8A8]/18 text-xs text-[#F2E9D8] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#C89B3C]" />
              <span>
                ჩემი სესიის განულება (0 შენობა,{' '}
                {parameters.general.startingWorkersCount} გლეხი)
              </span>
            </button>
          </div>
        </div>
      </aside>
    );
  }

  // ============================================================================
  // CENTERED NEAR-FULLSCREEN MODAL MODE: PARAMETERS WORKBENCH (DEFAULT)
  // ============================================================================
  const selectedBuilding = draft.buildings[selectedBuildingId];
  const buildingLevels = selectedBuilding
    ? getEffectiveBuildingUpgradeLevels(selectedBuilding, draft.modifiers)
    : [];
  const activeLevelDef: BuildingUpgradeLevelParam | null =
    buildingLevels.find((u) => u.level === selectedUpgradeLevel) ??
    buildingLevels[0] ??
    null;

  const selectedUnit = draft.units[selectedUnitId];
  const selectedTech = draft.technologies?.[selectedTechId];

  const filteredTechIds = allTechIds.filter((tId) => {
    if (techBuildingFilter === 'all') return true;
    return draft.technologies?.[tId]?.buildingModuleId === techBuildingFilter;
  });

  const hostedTechsInSelectedBuilding = allTechIds.filter(
    (tId) => draft.technologies?.[tId]?.buildingModuleId === selectedBuildingId,
  );

  const currentMobileStep: MobileViewStep =
    mobileStack[mobileStack.length - 1] ?? { screen: 'hub' };

  const isMobileListOrHub =
    currentMobileStep.screen === 'hub' ||
    currentMobileStep.screen === 'general_menu' ||
    currentMobileStep.screen === 'mapgen_menu' ||
    currentMobileStep.screen === 'resources_list' ||
    currentMobileStep.screen === 'buildings_list' ||
    currentMobileStep.screen === 'building_levels_list' ||
    currentMobileStep.screen === 'building_techs_list' ||
    currentMobileStep.screen === 'units_list' ||
    currentMobileStep.screen === 'technologies_list';

  const getMobileTitle = (step: MobileViewStep): string => {
    switch (step.screen) {
      case 'hub':
        return 'ადმინისტრირება';
      case 'general_menu':
        return 'ლიმიტები';
      case 'general_sub':
        return step.sub === 'core'
          ? 'ძირითადი და კამერა'
          : step.sub === 'diplomacy'
            ? 'დიპლომატიური ფერები'
            : 'რაოდენობის ლიმიტები';
      case 'mapgen_menu':
        return 'რუკა / გენერაცია';
      case 'mapgen_sub':
        return step.sub === 'dimensions'
          ? 'ზომა და Seed'
          : step.sub === 'terrain'
            ? 'რელიეფი და კლასტერები'
            : step.sub === 'roads'
              ? 'გზები და ხიდები'
              : 'საბადოები და ფერმა';
      case 'resources_list':
        return 'რესურსები';
      case 'resource_detail':
        return draft.resources[step.resourceId]?.name ?? 'რესურსი';
      case 'buildings_list':
        return 'შენობები';
      case 'building_detail':
        return draft.buildings[step.buildingId]?.shortName ?? 'შენობა';
      case 'building_levels_list':
        return `დონეები · ${draft.buildings[step.buildingId]?.shortName ?? ''}`;
      case 'building_level_detail':
        return `${draft.buildings[step.buildingId]?.shortName ?? ''} · დონე ${step.level}`;
      case 'building_techs_list':
        return `გამოგონებები · ${draft.buildings[step.buildingId]?.shortName ?? ''}`;
      case 'units_list':
        return 'იუნიტები';
      case 'unit_detail':
        return draft.units[step.unitId]?.name ?? 'იუნიტი';
      case 'technologies_list':
        return 'გამოგონებები';
      case 'tech_detail':
        return draft.technologies?.[step.techId]?.name ?? 'გამოგონება';
      case 'modifiers':
        return 'პროცენტები';
    }
  };

  const renderMobileHubAndLists = () => {
    if (currentMobileStep.screen === 'hub') {
      const categoryRows: Array<{
        title: string;
        subtitle: string;
        metric?: string;
        onClick: () => void;
      }> = [
        {
          title: 'ლიმიტები',
          subtitle: 'საწყისი პირობები, კამერა, ფერები, რაოდენობა',
          onClick: () => pushMobileView({ screen: 'general_menu' }),
        },
        {
          title: 'რუკა / გენერაცია',
          subtitle: 'ზომა, Seed, ტყე/კარიერი, საბადოები',
          onClick: () => pushMobileView({ screen: 'mapgen_menu' }),
        },
        {
          title: 'რესურსები',
          subtitle: 'საწყისი მარაგები და მოპოვების სიჩქარე',
          metric: `${RESOURCE_IDS.length}`,
          onClick: () => pushMobileView({ screen: 'resources_list' }),
        },
        {
          title: 'შენობები',
          subtitle: 'მახასიათებლები, დონეები და გამოგონებები',
          metric: `${buildingIds.length}`,
          onClick: () => pushMobileView({ screen: 'buildings_list' }),
        },
        {
          title: 'იუნიტები',
          subtitle: 'საბრძოლო, სატრანსპორტო და წვრთნის ფასები',
          metric: `${unitIds.length}`,
          onClick: () => pushMobileView({ screen: 'units_list' }),
        },
        {
          title: 'გამოგონებები',
          subtitle: 'ტექნოლოგიები, ეფექტები და მოთხოვნები',
          metric: `${allTechIds.length}`,
          onClick: () => pushMobileView({ screen: 'technologies_list' }),
        },
        {
          title: 'პროცენტები',
          subtitle: 'ეკონომიკური და საბრძოლო მოდიფიკატორები',
          onClick: () => pushMobileView({ screen: 'modifiers' }),
        },
      ];

      return (
        <div className="flex-1 min-h-0 overflow-y-auto bg-[#1B1814] pb-4">
          <div className="px-4 pt-4 pb-2 text-xs font-semibold text-[#A89B86]">
            პარამეტრების კატეგორიები
          </div>
          <div className="divide-y divide-[#DAC8A8]/10 border-y border-[#DAC8A8]/12 bg-[#1E1A16]">
            {categoryRows.map((row) => (
              <button
                key={row.title}
                type="button"
                onClick={row.onClick}
                className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F2E9D8] truncate">
                    {row.title}
                  </div>
                  <div className="text-xs text-[#9E917B] truncate mt-0.5">
                    {row.subtitle}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {row.metric && (
                    <span className="text-xs font-numeric tabular-nums text-[#C89B3C]">
                      {row.metric}
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[#8E8270]" />
                </div>
              </button>
            ))}
          </div>

          <div className="px-4 pt-5 pb-2 text-xs font-semibold text-[#A89B86]">
            ინსტრუმენტები და ქმედებები
          </div>
          <div className="divide-y divide-[#DAC8A8]/10 border-y border-[#DAC8A8]/12 bg-[#1E1A16]">
            <button
              type="button"
              onClick={() => onToggleMapEditor(true)}
              className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <MapPin className="w-4 h-4 text-[#C89B3C] shrink-0" />
                <span className="text-sm font-semibold text-[#F7E7B8] truncate">
                  რუკის რედაქტორის ჩართვა
                </span>
              </div>
              <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
            </button>

            {onOpenStorageManager && (
              <button
                type="button"
                onClick={onOpenStorageManager}
                className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <HardDrive className="w-4 h-4 text-[#C89B3C] shrink-0" />
                  <span className="text-sm text-[#D6C9B4] truncate">
                    ლოკალური დისკის მართვა
                  </span>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
              </button>
            )}

            {onCheckAssetUpdates && (
              <button
                type="button"
                disabled={syncingAssets}
                onClick={() => void onCheckAssetUpdates()}
                className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer disabled:opacity-50"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <RefreshCw
                    className={`w-4 h-4 text-[#C89B3C] shrink-0 ${syncingAssets ? 'animate-spin' : ''}`}
                  />
                  <span className="text-sm text-[#D6C9B4] truncate">
                    {syncingAssets ? 'ქეშის განახლება...' : 'სპრაიტების ქეშის განახლება'}
                  </span>
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadJson}
              className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Download className="w-4 h-4 text-[#B8AA92] shrink-0" />
                <span className="text-sm text-[#D6C9B4] truncate">
                  JSON გადმოწერა
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-3 min-w-0">
                <RotateCcw className="w-4 h-4 text-[#B8AA92] shrink-0" />
                <span className="text-sm text-[#D6C9B4] truncate">
                  საწყის პარამეტრებზე დაბრუნება
                </span>
              </div>
            </button>
          </div>
        </div>
      );
    }

    if (currentMobileStep.screen === 'general_menu') {
      const subRows: Array<{
        sub: 'core' | 'diplomacy' | 'counts';
        title: string;
        subtitle: string;
      }> = [
        {
          sub: 'core',
          title: 'ძირითადი პარამეტრები და კამერა',
          subtitle: 'სათაური, საწყისი გლეხები, ზუმი, ფიზიკა',
        },
        {
          sub: 'diplomacy',
          title: 'დიპლომატიური ფერები',
          subtitle: 'საკუთარი, მოკავშირე, მტერი, ნეიტრალური',
        },
        {
          sub: 'counts',
          title: 'შენობებისა და იუნიტების ლიმიტები',
          subtitle: 'მაქსიმალური რაოდენობები ტიპების მიხედვით',
        },
      ];
      return (
        <div className="flex-1 min-h-0 overflow-y-auto bg-[#1B1814]">
          <div className="divide-y divide-[#DAC8A8]/10 border-b border-[#DAC8A8]/12 bg-[#1E1A16]">
            {subRows.map((item) => (
              <button
                key={item.sub}
                type="button"
                onClick={() => pushMobileView({ screen: 'general_sub', sub: item.sub })}
                className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F2E9D8] truncate">
                    {item.title}
                  </div>
                  <div className="text-xs text-[#9E917B] truncate mt-0.5">
                    {item.subtitle}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (currentMobileStep.screen === 'mapgen_menu') {
      const subRows: Array<{
        sub: 'dimensions' | 'terrain' | 'economy' | 'roads';
        title: string;
        subtitle: string;
      }> = [
        {
          sub: 'dimensions',
          title: 'რუკის ზომა, Seed და გენერაცია',
          subtitle: 'უჯრების ზომა, საწყისი მოედანი და რუკის შექმნა',
        },
        {
          sub: 'terrain',
          title: 'რელიეფი, გამავლობა და კლასტერები',
          subtitle: 'ტყის გამავლობა, კორომები, კარიერები, ბორცვები, მთები',
        },
        {
          sub: 'economy',
          title: 'საბადოები და ფერმის ეკონომიკა',
          subtitle: 'ოქრო/რკინა/ნახშირი, ხე/ქვის მარაგი, დათესვა',
        },
        {
          sub: 'roads',
          title: 'გზები და ხიდები (ფასი, დრო, HP)',
          subtitle: 'სოფლის, ფილაქნის, სამეფო გზები და ხის/ქვის ხიდები',
        },
      ];
      return (
        <div className="flex-1 min-h-0 overflow-y-auto bg-[#1B1814]">
          <div className="divide-y divide-[#DAC8A8]/10 border-b border-[#DAC8A8]/12 bg-[#1E1A16]">
            {subRows.map((item) => (
              <button
                key={item.sub}
                type="button"
                onClick={() => pushMobileView({ screen: 'mapgen_sub', sub: item.sub })}
                className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F2E9D8] truncate">
                    {item.title}
                  </div>
                  <div className="text-xs text-[#9E917B] truncate mt-0.5">
                    {item.subtitle}
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      );
    }

    if (currentMobileStep.screen === 'resources_list') {
      return (
        <div className="flex-1 min-h-0 overflow-y-auto bg-[#1B1814]">
          <div className="divide-y divide-[#DAC8A8]/10 border-b border-[#DAC8A8]/12 bg-[#1E1A16]">
            {RESOURCE_IDS.map((resId) => {
              const res = draft.resources[resId];
              return (
                <button
                  key={resId}
                  type="button"
                  onClick={() =>
                    pushMobileView({ screen: 'resource_detail', resourceId: resId })
                  }
                  className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className="w-3.5 h-3.5 rounded-xs shrink-0"
                      style={{ backgroundColor: res.color }}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#F2E9D8] truncate">
                        {res.name}
                      </div>
                      <div className="text-xs text-[#9E917B] font-numeric tabular-nums truncate mt-0.5">
                        საწყისი {res.startingAmount} · სიჩქარე {res.gatherSpeedPerSec}/წმ
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (currentMobileStep.screen === 'buildings_list') {
      return (
        <div className="flex-1 min-h-0 overflow-y-auto bg-[#1B1814]">
          <div className="divide-y divide-[#DAC8A8]/10 border-b border-[#DAC8A8]/12 bg-[#1E1A16]">
            {buildingIds.map((bId) => {
              const b = draft.buildings[bId];
              const bLevels = getEffectiveBuildingUpgradeLevels(b, draft.modifiers);
              const maxLvl =
                bLevels.length > 0
                  ? Math.max(1, ...bLevels.map((l) => l.level))
                  : Math.max(1, b.maxLevel || 1);
              return (
                <button
                  key={bId}
                  type="button"
                  onClick={() =>
                    pushMobileView({ screen: 'building_detail', buildingId: bId })
                  }
                  className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#F2E9D8] truncate">
                      {b.shortName}
                    </div>
                    <div className="text-xs text-[#9E917B] font-numeric tabular-nums truncate mt-0.5">
                      HP {b.maxHp} · დონე 1–{maxLvl}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (currentMobileStep.screen === 'building_levels_list') {
      const bId = currentMobileStep.buildingId;
      const b = draft.buildings[bId];
      const lvls = b
        ? getEffectiveBuildingUpgradeLevels(b, draft.modifiers)
        : [];
      return (
        <div className="flex-1 min-h-0 flex flex-col bg-[#1B1814] overflow-hidden">
          <div className="p-3 border-b border-[#DAC8A8]/12 bg-[#171411] shrink-0">
            <button
              type="button"
              disabled={lvls.length >= 9}
              onClick={() => handleCreateBuildingLevel(bId, true)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#2E2923] active:bg-[#3A342C] border border-[#C89B3C]/50 text-xs font-semibold text-[#F7E7B8] flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-4 h-4 text-[#C89B3C]" />
              <span>დონის დამატება</span>
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {lvls.length === 0 ? (
              <div className="p-5 text-sm text-[#8E8270]">
                ამ შენობას ჯერ არ აქვს დამატებული აპგრეიდის დონეები (ჩერდება დონე 1-ზე).
              </div>
            ) : (
              <div className="divide-y divide-[#DAC8A8]/10 border-b border-[#DAC8A8]/12 bg-[#1E1A16]">
                {lvls.map((lvl) => {
                  const sum = formatUpgradeEffectsSummary(lvl.effects);
                  return (
                    <button
                      key={lvl.level}
                      type="button"
                      onClick={() =>
                        pushMobileView({
                          screen: 'building_level_detail',
                          buildingId: bId,
                          level: lvl.level,
                        })
                      }
                      className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UniversalBuildingUpgradeIcon
                          buildingId={bId}
                          targetLevel={lvl.level}
                          className="w-8 h-8 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F2E9D8] font-numeric truncate">
                            {lvl.name || `დონე ${lvl.level}`}
                          </div>
                          <div className="text-xs text-[#9E917B] font-numeric truncate mt-0.5">
                            {sum.length > 0
                              ? sum.map((s) => s.value).join(' · ')
                              : 'უეფექტო'}{' '}
                            · {lvl.upgradeTimeSec}წმ
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (currentMobileStep.screen === 'building_techs_list') {
      const bId = currentMobileStep.buildingId;
      const hosted = allTechIds.filter(
        (tId) => draft.technologies?.[tId]?.buildingModuleId === bId,
      );
      return (
        <div className="flex-1 min-h-0 flex flex-col bg-[#1B1814] overflow-hidden">
          <div className="p-3 border-b border-[#DAC8A8]/12 bg-[#171411] shrink-0">
            <button
              type="button"
              onClick={() => handleCreateTech(bId, true)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#C89B3C] active:bg-[#D9AC4A] text-[#1A1612] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>გამოგონების დამატება შენობაში</span>
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {hosted.length === 0 ? (
              <div className="p-5 text-sm text-[#8E8270]">
                ამ შენობაში გამოგონებები ჯერ არ არის მიბმული.
              </div>
            ) : (
              <div className="divide-y divide-[#DAC8A8]/10 border-b border-[#DAC8A8]/12 bg-[#1E1A16]">
                {hosted.map((tId) => {
                  const t = draft.technologies[tId];
                  const effMeta = TECH_EFFECT_LABELS[t.effectKind];
                  return (
                    <button
                      key={tId}
                      type="button"
                      onClick={() => pushMobileView({ screen: 'tech_detail', techId: tId })}
                      className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UniversalTechIcon
                          techId={t.id}
                          effectKind={t.effectKind}
                          className="w-8 h-8 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F2E9D8] truncate">
                            {t.name}
                          </div>
                          <div className="text-xs text-[#9E917B] font-numeric truncate mt-0.5">
                            დონე {t.requiredBuildingLevel}+ ·{' '}
                            {effMeta?.label ?? t.effectKind} +{t.value}
                            {effMeta?.suffix ?? ''} · {t.researchTimeSec}წმ
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (currentMobileStep.screen === 'units_list') {
      return (
        <div className="flex-1 min-h-0 overflow-y-auto bg-[#1B1814]">
          <div className="divide-y divide-[#DAC8A8]/10 border-b border-[#DAC8A8]/12 bg-[#1E1A16]">
            {unitIds.map((uId) => {
              const u = draft.units[uId];
              return (
                <button
                  key={uId}
                  type="button"
                  onClick={() => pushMobileView({ screen: 'unit_detail', unitId: uId })}
                  className="w-full min-h-[60px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#F2E9D8] truncate">
                      {u.name}
                    </div>
                    <div className="text-xs text-[#9E917B] font-numeric tabular-nums truncate mt-0.5">
                      შეტ. {u.baseAttack} · HP {u.maxHp} · {UNIT_BRANCH_LABELS[u.branch]}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (currentMobileStep.screen === 'technologies_list') {
      return (
        <div className="flex-1 min-h-0 flex flex-col bg-[#1B1814] overflow-hidden">
          <div className="p-3 border-b border-[#DAC8A8]/12 bg-[#171411] space-y-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                handleCreateTech(
                  techBuildingFilter !== 'all' ? techBuildingFilter : undefined,
                  true,
                )
              }
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#C89B3C] active:bg-[#D9AC4A] text-[#1A1612] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ახალი გამოგონება</span>
            </button>
            <select
              value={techBuildingFilter}
              onChange={(e) => setTechBuildingFilter(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-[#14120F] border border-[#DAC8A8]/18 text-sm text-[#D6C9B4] focus:outline-none focus:border-[#C89B3C]"
            >
              <option value="all">ყველა შენობა ({allTechIds.length})</option>
              {buildingIds.map((bId) => (
                <option key={bId} value={bId}>
                  {draft.buildings[bId].shortName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex-1 min-h-0 overflow-y-auto">
            {filteredTechIds.length === 0 ? (
              <div className="p-5 text-sm text-[#8E8270]">
                გამოგონებები არ მოიძებნა.
              </div>
            ) : (
              <div className="divide-y divide-[#DAC8A8]/10 border-b border-[#DAC8A8]/12 bg-[#1E1A16]">
                {filteredTechIds.map((tId) => {
                  const tech = draft.technologies[tId];
                  const hostName =
                    draft.buildings[tech.buildingModuleId]?.shortName ??
                    tech.buildingModuleId;
                  return (
                    <button
                      key={tId}
                      type="button"
                      onClick={() =>
                        pushMobileView({ screen: 'tech_detail', techId: tId })
                      }
                      className="w-full min-h-[64px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UniversalTechIcon
                          techId={tech.id}
                          effectKind={tech.effectKind}
                          className="w-8 h-8 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F2E9D8] truncate">
                            {tech.name}
                          </div>
                          <div className="text-xs text-[#9E917B] truncate mt-0.5">
                            {hostName} · დონე {tech.requiredBuildingLevel}+
                          </div>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#8E8270] shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      );
    }

    return null;
  };

  return (
    <section className="w-full h-[100dvh] md:h-[90dvh] md:max-h-[90dvh] md:max-w-[1380px] bg-[#1E1A16] md:border md:border-[#C89B3C]/40 md:rounded-lg flex flex-col overflow-hidden md:shadow-2xl md:my-auto">
      {/* Mobile Compact Top App Bar (52px) */}
      <header className="md:hidden h-[52px] px-2 border-b border-[#DAC8A8]/15 bg-[#171411] flex items-center justify-between gap-2 shrink-0">
        {mobileStack.length > 1 ? (
          <button
            type="button"
            onClick={popMobileView}
            className="min-h-[44px] px-2.5 rounded-lg inline-flex items-center gap-1.5 text-sm font-semibold text-[#F7E7B8] active:bg-[#2E2923] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4 text-[#C89B3C]" />
            <span>უკან</span>
          </button>
        ) : (
          <div className="min-h-[44px] min-w-[44px] flex items-center justify-center shrink-0">
            <Sliders className="w-4 h-4 text-[#C89B3C]" />
          </div>
        )}

        <h1 className="text-sm font-bold text-[#F2E9D8] truncate text-center flex-1 min-w-0">
          {getMobileTitle(currentMobileStep)}
        </h1>

        {onExitEditorMode ? (
          <button
            type="button"
            onClick={onExitEditorMode}
            title="დახურვა"
            aria-label="დახურვა"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#D6C9B4] active:bg-[#3A2222] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <div className="min-w-[44px] shrink-0" />
        )}
      </header>

      {/* Desktop Top Modal Bar */}
      <header className="hidden md:flex px-4 py-3 border-b border-[#DAC8A8]/15 bg-[#171411] flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Sliders className="w-4 h-4 text-[#C89B3C] shrink-0" />
          <span className="font-display text-sm sm:text-base font-bold text-[#C89B3C] truncate">
            ადმინისტრირება და თამაშის პარამეტრები
          </span>
          {dirty && (
            <span className="text-[11px] font-semibold text-[#FACC15] border border-[#FACC15]/40 px-2 py-0.5 rounded whitespace-nowrap">
              შეუნახავი ცვლილებები
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onToggleMapEditor(true)}
            className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/50 text-xs font-semibold text-[#F7E7B8] transition-colors cursor-pointer whitespace-nowrap"
          >
            <MapPin className="w-3.5 h-3.5 text-[#C89B3C]" />
            <span>რუკის რედაქტორის ჩართვა</span>
          </button>

          {onOpenStorageManager && (
            <button
              type="button"
              onClick={onOpenStorageManager}
              className="inline-flex items-center gap-1 py-1.5 px-2.5 rounded bg-[#24201B] hover:bg-[#302A23] border border-[#DAC8A8]/18 text-xs text-[#D6C9B4] hover:text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <HardDrive className="w-3.5 h-3.5 text-[#C89B3C]" />
              <span>დისკი</span>
            </button>
          )}

          {onCheckAssetUpdates && (
            <button
              type="button"
              disabled={syncingAssets}
              onClick={() => void onCheckAssetUpdates()}
              className="inline-flex items-center gap-1 py-1.5 px-2.5 rounded bg-[#24201B] hover:bg-[#302A23] border border-[#DAC8A8]/18 text-xs text-[#C89B3C] hover:text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${syncingAssets ? 'animate-spin' : ''}`}
              />
              <span>{syncingAssets ? 'განახლება...' : 'ქეში'}</span>
            </button>
          )}

          {onExitEditorMode && (
            <button
              type="button"
              onClick={onExitEditorMode}
              title="თამაშის რეჟიმში დაბრუნება"
              className="inline-flex items-center gap-1 py-1.5 px-3 rounded bg-[#24201B] hover:bg-[#3A2222] border border-[#DAC8A8]/20 text-xs font-semibold text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span>დახურვა</span>
            </button>
          )}
        </div>
      </header>

      {/* Desktop Primary Section Tabs */}
      <nav className="hidden md:flex px-4 py-2 border-b border-[#DAC8A8]/15 bg-[#191612] items-center gap-1.5 overflow-x-auto shrink-0">
        {PARAM_TABS.map((sec) => {
          const active = paramSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setParamSection(sec.id)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded border whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? 'bg-[#C89B3C] border-[#E5B942] text-[#1A1612]'
                  : 'bg-[#231F1A] border-[#DAC8A8]/12 text-[#B8AA92] hover:text-[#F2E9D8] hover:border-[#DAC8A8]/30'
              }`}
            >
              {sec.label}
            </button>
          );
        })}
      </nav>

      {/* Mobile Full-Screen Hub & List Views */}
      {isMobileListOrHub && (
        <div className="md:hidden flex-1 min-h-0 flex flex-col overflow-hidden">
          {renderMobileHubAndLists()}
        </div>
      )}

      {/* Main Content Area (Desktop always visible; Mobile visible on detail steps) */}
      <div
        className={`${
          isMobileListOrHub ? 'hidden md:flex' : 'flex'
        } flex-1 min-h-0 overflow-hidden`}
      >
        {/* TAB: GENERAL & LIMITS */}
        {paramSection === 'general' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#1B1814] md:bg-transparent">
            <div className="max-w-5xl mx-auto space-y-6">
              <div className="hidden md:block">
                <h2 className="font-display text-base font-bold text-[#C89B3C]">
                  ზოგადი პარამეტრები და ლიმიტები
                </h2>
                <p className="text-xs text-[#A89B86] mt-0.5">
                  საწყისი პირობები, კამერის მასშტაბირება, დიპლომატიური ფერები და რაოდენობრივი შეზღუდვები.
                </p>
              </div>

              <div
                className={`${
                  currentMobileStep.screen === 'general_sub' &&
                  currentMobileStep.sub === 'core'
                    ? 'block space-y-6'
                    : 'hidden md:block space-y-6'
                }`}
              >
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 md:border-t md:border-[#DAC8A8]/12 md:pt-5">
                  <TextField
                    label="თამაშის დასახელება"
                    value={draft.general.gameTitle}
                    onChange={(v) =>
                      updateDraft((d) => {
                        d.general.gameTitle = v;
                      })
                    }
                  />
                  <NumberField
                    label="საწყისი გლეხების რაოდენობა"
                    value={draft.general.startingWorkersCount}
                    min={1}
                    max={20}
                    onChange={(v) =>
                      updateDraft((d) => {
                        d.general.startingWorkersCount = v;
                      })
                    }
                  />
                  <NumberField
                    label="საწყისი მოსახლეობის ლიმიტი (სახლების გარეშე)"
                    value={draft.general.basePopulationCap}
                    min={3}
                    max={100}
                    onChange={(v) =>
                      updateDraft((d) => {
                        d.general.basePopulationCap = v;
                      })
                    }
                  />
                  <NumberField
                    label="მაქს. შენობები (ჯამური / მოთამაშეზე)"
                    value={draft.limits.maxTotalBuildingsPerPlayer}
                    min={1}
                    max={500}
                    onChange={(v) =>
                      updateDraft((d) => {
                        d.limits.maxTotalBuildingsPerPlayer = v;
                      })
                    }
                  />
                  <NumberField
                    label="მაქს. იუნიტები (აბსოლუტური ზღვარი)"
                    value={draft.limits.maxTotalUnitsPerPlayer}
                    min={5}
                    max={500}
                    onChange={(v) =>
                      updateDraft((d) => {
                        d.limits.maxTotalUnitsPerPlayer = v;
                      })
                    }
                  />
                  <NumberField
                    label="შეკეთების სიჩქარე (HP/წმ)"
                    value={draft.general.repairHpPerSecond}
                    min={1}
                    max={200}
                    onChange={(v) =>
                      updateDraft((d) => {
                        d.general.repairHpPerSecond = v;
                      })
                    }
                  />
                </div>

                <div className="border-t border-[#DAC8A8]/12 pt-5 space-y-3">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    კამერა, მასშტაბი და ფიზიკა
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <NumberField
                      label="იუნიტების ზომა"
                      value={draft.general.unitVisualScale ?? 1}
                      min={0.5}
                      max={2}
                      step={0.05}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.unitVisualScale = v;
                        })
                      }
                    />
                    <NumberField
                      label="იუნიტების მინ. დისტანცია"
                      value={draft.general.unitMinSpacing ?? 0.42}
                      min={0.2}
                      max={1.2}
                      step={0.05}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.unitMinSpacing = v;
                        })
                      }
                    />
                    <NumberField
                      label="დარბაზში ჩაბარება (წმ)"
                      value={draft.general.darbaziDropoffDurationSec ?? 1}
                      min={0.2}
                      max={5}
                      step={0.1}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.darbaziDropoffDurationSec = v;
                        })
                      }
                    />
                    <NumberField
                      label="შენობების დაშორება (უჯრა)"
                      value={draft.general.buildingMinSpacingTiles ?? 1}
                      min={0}
                      max={4}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.buildingMinSpacingTiles = v;
                        })
                      }
                    />
                    <NumberField
                      label="Zoom Out (მინ.)"
                      value={draft.general.minZoom ?? 0.45}
                      min={0.2}
                      max={1.5}
                      step={0.05}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.minZoom = v;
                          if ((d.general.maxZoom ?? 2.5) < v + 0.2) {
                            d.general.maxZoom = Number((v + 0.2).toFixed(2));
                          }
                        })
                      }
                    />
                    <NumberField
                      label="Zoom In (მაქს.)"
                      value={draft.general.maxZoom ?? 2.5}
                      min={0.8}
                      max={5}
                      step={0.1}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.maxZoom = v;
                        })
                      }
                    />
                    <NumberField
                      label="საწყისი ზუმი"
                      value={draft.general.defaultZoom ?? 1}
                      min={0.2}
                      max={5}
                      step={0.05}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.defaultZoom = v;
                        })
                      }
                    />
                    <NumberField
                      label="კოლიზიის მასშტაბი"
                      value={draft.general.buildingCollisionScale ?? 0.72}
                      min={0.4}
                      max={1}
                      step={0.02}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.buildingCollisionScale = v;
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div
                className={`${
                  currentMobileStep.screen === 'general_sub' &&
                  currentMobileStep.sub === 'diplomacy'
                    ? 'block'
                    : 'hidden md:block'
                } md:border-t md:border-[#DAC8A8]/12 md:pt-5 space-y-3`}
              >
                <div className="text-xs font-semibold text-[#C89B3C]">
                  დიპლომატიური ფერები
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  {(
                    [
                      { key: 'ownColor', label: 'საკუთარი' },
                      { key: 'allyColor', label: 'მოკავშირე' },
                      { key: 'enemyColor', label: 'მტერი' },
                      { key: 'neutralColor', label: 'ნეიტრალური' },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between gap-2 min-h-[48px] md:min-h-0 px-3 py-2 rounded bg-[#14120F] border border-[#DAC8A8]/15 text-sm md:text-xs text-[#D6C9B4]"
                    >
                      <span>{item.label}</span>
                      <input
                        type="color"
                        value={draft.factions[item.key]}
                        onChange={(e) =>
                          updateDraft((d) => {
                            d.factions[item.key] = e.target.value;
                          })
                        }
                        className="w-8 h-6 md:w-6 md:h-5 bg-transparent cursor-pointer border-0"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div
                className={`${
                  currentMobileStep.screen === 'general_sub' &&
                  currentMobileStep.sub === 'counts'
                    ? 'grid'
                    : 'hidden md:grid'
                } md:border-t md:border-[#DAC8A8]/12 md:pt-5 grid-cols-1 lg:grid-cols-2 gap-6`}
              >
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    მაქსიმალური რაოდენობა შენობების მიხედვით
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {buildingIds.map((bId) => (
                      <NumberField
                        key={bId}
                        label={draft.buildings[bId].shortName}
                        value={draft.limits.maxBuildingCounts[bId] ?? 10}
                        min={0}
                        max={500}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.limits.maxBuildingCounts[bId] = v;
                          })
                        }
                      />
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    მაქსიმალური რაოდენობა იუნიტების მიხედვით
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    {unitIds.map((uId) => (
                      <NumberField
                        key={uId}
                        label={draft.units[uId].name}
                        value={draft.limits.maxUnitCounts[uId] ?? 20}
                        min={0}
                        max={9999}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.limits.maxUnitCounts[uId] = v;
                          })
                        }
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: MAP GENERATION */}
        {paramSection === 'mapgen' && draft.mapGeneration && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#1B1814] md:bg-transparent">
            <div className="max-w-5xl mx-auto space-y-6">
              <div className="hidden md:block">
                <h2 className="font-display text-base font-bold text-[#C89B3C]">
                  რუკის ზომა და პროცედურული გენერაცია
                </h2>
                <p className="text-xs text-[#A89B86] mt-0.5">
                  რუკის განზომილება, Seed, ტყეები, ქვის კარიერები, საბადოები და ფერმის მარაგი.
                </p>
              </div>

              <div
                className={`${
                  currentMobileStep.screen === 'mapgen_sub' &&
                  currentMobileStep.sub === 'dimensions'
                    ? 'grid'
                    : 'hidden md:grid'
                } md:border-t md:border-[#DAC8A8]/12 md:pt-5 grid-cols-1 md:grid-cols-2 gap-6`}
              >
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    ლოკალური რუკის ზომა (უჯრები)
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <NumberField
                      label="სიგანე (24–256)"
                      value={draft.general.mapWidth}
                      min={24}
                      max={256}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.mapWidth = Math.max(
                            24,
                            Math.min(256, Math.round(v)),
                          );
                        })
                      }
                    />
                    <NumberField
                      label="სიმაღლე (24–256)"
                      value={draft.general.mapHeight}
                      min={24}
                      max={256}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.mapHeight = Math.max(
                            24,
                            Math.min(256, Math.round(v)),
                          );
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    {[64, 128, 192, 256].map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() =>
                          updateDraft((d) => {
                            d.general.mapWidth = sz;
                            d.general.mapHeight = sz;
                          })
                        }
                        className={`flex-1 min-h-[44px] md:min-h-0 py-1.5 rounded text-xs font-numeric tabular-nums font-semibold cursor-pointer border transition-colors ${
                          draft.general.mapWidth === sz &&
                          draft.general.mapHeight === sz
                            ? 'bg-[#C89B3C] text-[#1A1612] border-[#E5B942]'
                            : 'bg-[#24201B] text-[#B8AA92] border-[#DAC8A8]/15 hover:text-[#F2E9D8]'
                        }`}
                      >
                        {sz}×{sz}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    საწყისი Seed და ცენტრალური მოედანი
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <NumberField
                      label="რუკის Seed"
                      value={draft.mapGeneration.seed}
                      min={1}
                      max={999999999}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.seed = Math.max(1, Math.round(v));
                        })
                      }
                    />
                    <NumberField
                      label="თავისუფალი რადიუსი (უჯრა)"
                      value={draft.mapGeneration.starterClearingRadius}
                      min={5}
                      max={28}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.starterClearingRadius = Math.max(
                            5,
                            Math.min(28, Math.round(v)),
                          );
                        })
                      }
                    />
                  </div>
                  {onRegenerateMap && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={savingBusy}
                        onClick={() => {
                          setDirty(false);
                          void onRegenerateMap(draft, draft.mapGeneration.seed);
                        }}
                        className="min-h-[44px] md:min-h-0 py-2 px-3 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/45 text-xs font-semibold text-[#F7E7B8] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-[#C89B3C]" />
                        <span>ამ Seed-ით გენერაცია</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingBusy}
                        onClick={() => {
                          const rnd = Math.floor(1000 + Math.random() * 899999);
                          updateDraft((d) => {
                            d.mapGeneration.seed = rnd;
                          });
                          setDirty(false);
                          void onRegenerateMap(draft, rnd);
                        }}
                        className="min-h-[44px] md:min-h-0 py-2 px-3 rounded bg-[#9E2A2B] hover:bg-[#B83234] text-xs font-bold text-[#F2E9D8] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>ახალი რანდომ რუკა</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div
                className={`${
                  currentMobileStep.screen === 'mapgen_sub' &&
                  currentMobileStep.sub === 'terrain'
                    ? 'block'
                    : 'hidden md:block'
                } md:border-t md:border-[#DAC8A8]/12 md:pt-5`}
              >
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 p-3.5 rounded bg-[#1A1713] border border-[#DAC8A8]/15">
                  <div>
                    <div className="text-xs font-semibold text-[#86EFAC]">
                      ტყის გამავლობა
                    </div>
                    <p className="text-[11px] text-[#9E917B] mt-0.5">
                      {draft.terrain.forest.passable === true
                        ? 'ტყე გასავლელია — იუნიტები შედიან კორომში შენელებით და დაცვის ბონუსით.'
                        : 'ტყე გაუვალია — იუნიტები ტყეში ვერ შედიან, ხოლო გლეხები ხეს კიდიდან ჭრიან.'}
                    </p>
                  </div>
                  <div
                    role="group"
                    aria-label="ტყის გამავლობა"
                    className="inline-flex rounded border border-[#DAC8A8]/25 bg-[#12100D] p-0.5 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((d) => {
                          d.terrain.forest.passable = false;
                        })
                      }
                      className={`flex-1 sm:flex-none min-h-[44px] md:min-h-0 px-3 py-1.5 rounded-sm text-xs font-semibold cursor-pointer transition-colors ${
                        draft.terrain.forest.passable !== true
                          ? 'bg-[#C89B3C] text-[#1A1612]'
                          : 'text-[#B8AA92] hover:text-[#F2E9D8]'
                      }`}
                    >
                      გაუვალი
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraft((d) => {
                          d.terrain.forest.passable = true;
                        })
                      }
                      className={`flex-1 sm:flex-none min-h-[44px] md:min-h-0 px-3 py-1.5 rounded-sm text-xs font-semibold cursor-pointer transition-colors ${
                        draft.terrain.forest.passable === true
                          ? 'bg-[#C89B3C] text-[#1A1612]'
                          : 'text-[#B8AA92] hover:text-[#F2E9D8]'
                      }`}
                    >
                      გასავლელი
                    </button>
                  </div>
                </div>
              </div>

              <div
                className={`${
                  currentMobileStep.screen === 'mapgen_sub' &&
                  currentMobileStep.sub === 'terrain'
                    ? 'grid'
                    : 'hidden md:grid'
                } border-t border-[#DAC8A8]/12 pt-5 grid-cols-1 md:grid-cols-2 gap-6`}
              >
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#86EFAC]">
                    ტყის კორომები (Min–Max)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField
                      label="კორომები Min"
                      value={draft.mapGeneration.forestClusters.minCount}
                      min={0}
                      max={250}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.forestClusters.minCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="კორომები Max"
                      value={draft.mapGeneration.forestClusters.maxCount}
                      min={0}
                      max={250}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.forestClusters.maxCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="ზომა Min"
                      value={draft.mapGeneration.forestClusters.minSize}
                      min={1}
                      max={140}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.forestClusters.minSize = v;
                        })
                      }
                    />
                    <NumberField
                      label="ზომა Max"
                      value={draft.mapGeneration.forestClusters.maxSize}
                      min={1}
                      max={140}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.forestClusters.maxSize = v;
                        })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#D6D3D1]">
                    ქვის კარიერები (Min–Max)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField
                      label="კარიერები Min"
                      value={draft.mapGeneration.quarryClusters.minCount}
                      min={0}
                      max={150}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.quarryClusters.minCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="კარიერები Max"
                      value={draft.mapGeneration.quarryClusters.maxCount}
                      min={0}
                      max={150}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.quarryClusters.maxCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="ზომა Min"
                      value={draft.mapGeneration.quarryClusters.minSize}
                      min={1}
                      max={80}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.quarryClusters.minSize = v;
                        })
                      }
                    />
                    <NumberField
                      label="ზომა Max"
                      value={draft.mapGeneration.quarryClusters.maxSize}
                      min={1}
                      max={80}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.quarryClusters.maxSize = v;
                        })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#BEF264]">
                    ბორცვები და მაღლობები (Min–Max)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField
                      label="ბორცვები Min"
                      value={draft.mapGeneration.hillClusters.minCount}
                      min={0}
                      max={120}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.hillClusters.minCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="ბორცვები Max"
                      value={draft.mapGeneration.hillClusters.maxCount}
                      min={0}
                      max={120}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.hillClusters.maxCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="ზომა Min"
                      value={draft.mapGeneration.hillClusters.minSize}
                      min={1}
                      max={120}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.hillClusters.minSize = v;
                        })
                      }
                    />
                    <NumberField
                      label="ზომა Max"
                      value={draft.mapGeneration.hillClusters.maxSize}
                      min={1}
                      max={120}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.hillClusters.maxSize = v;
                        })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#E7E0D2]">
                    კლდოვანი მთები (გაუვალი, Min–Max)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField
                      label="მთები Min"
                      value={
                        draft.mapGeneration.mountainClusters?.minCount ??
                        getDefaultParameters().mapGeneration.mountainClusters.minCount
                      }
                      min={0}
                      max={80}
                      onChange={(v) =>
                        updateDraft((d) => {
                          if (!d.mapGeneration.mountainClusters) {
                            d.mapGeneration.mountainClusters = {
                              ...getDefaultParameters().mapGeneration.mountainClusters,
                            };
                          }
                          d.mapGeneration.mountainClusters.minCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="მთები Max"
                      value={
                        draft.mapGeneration.mountainClusters?.maxCount ??
                        getDefaultParameters().mapGeneration.mountainClusters.maxCount
                      }
                      min={0}
                      max={80}
                      onChange={(v) =>
                        updateDraft((d) => {
                          if (!d.mapGeneration.mountainClusters) {
                            d.mapGeneration.mountainClusters = {
                              ...getDefaultParameters().mapGeneration.mountainClusters,
                            };
                          }
                          d.mapGeneration.mountainClusters.maxCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="ზომა Min"
                      value={
                        draft.mapGeneration.mountainClusters?.minSize ??
                        getDefaultParameters().mapGeneration.mountainClusters.minSize
                      }
                      min={1}
                      max={80}
                      onChange={(v) =>
                        updateDraft((d) => {
                          if (!d.mapGeneration.mountainClusters) {
                            d.mapGeneration.mountainClusters = {
                              ...getDefaultParameters().mapGeneration.mountainClusters,
                            };
                          }
                          d.mapGeneration.mountainClusters.minSize = v;
                        })
                      }
                    />
                    <NumberField
                      label="ზომა Max"
                      value={
                        draft.mapGeneration.mountainClusters?.maxSize ??
                        getDefaultParameters().mapGeneration.mountainClusters.maxSize
                      }
                      min={1}
                      max={80}
                      onChange={(v) =>
                        updateDraft((d) => {
                          if (!d.mapGeneration.mountainClusters) {
                            d.mapGeneration.mountainClusters = {
                              ...getDefaultParameters().mapGeneration.mountainClusters,
                            };
                          }
                          d.mapGeneration.mountainClusters.maxSize = v;
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div
                className={`${
                  currentMobileStep.screen === 'mapgen_sub' &&
                  currentMobileStep.sub === 'economy'
                    ? 'grid'
                    : 'hidden md:grid'
                } md:border-t md:border-[#DAC8A8]/12 md:pt-5 grid-cols-1 md:grid-cols-2 gap-6`}
              >
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#FACC15]">
                    მადნის საბადოები (Min–Max)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField
                      label="ოქროს მადანი Min"
                      value={draft.mapGeneration.goldDeposits.minCount}
                      min={0}
                      max={40}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.goldDeposits.minCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="ოქროს მადანი Max"
                      value={draft.mapGeneration.goldDeposits.maxCount}
                      min={0}
                      max={40}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.goldDeposits.maxCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="რკინის მადანი Min"
                      value={draft.mapGeneration.ironDeposits.minCount}
                      min={0}
                      max={40}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.ironDeposits.minCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="რკინის მადანი Max"
                      value={draft.mapGeneration.ironDeposits.maxCount}
                      min={0}
                      max={40}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.ironDeposits.maxCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="ნახშირის მადანი Min"
                      value={draft.mapGeneration.coalDeposits.minCount}
                      min={0}
                      max={40}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.coalDeposits.minCount = v;
                        })
                      }
                    />
                    <NumberField
                      label="ნახშირის მადანი Max"
                      value={draft.mapGeneration.coalDeposits.maxCount}
                      min={0}
                      max={40}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.coalDeposits.maxCount = v;
                        })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-[#FDBA74]">
                    მილევადი რესურსები და ფერმის მარაგი
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField
                      label="ხე უჯრაზე Min"
                      value={draft.mapGeneration.tileReserves.woodMin}
                      min={10}
                      max={5000}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.tileReserves.woodMin = v;
                        })
                      }
                    />
                    <NumberField
                      label="ხე უჯრაზე Max"
                      value={draft.mapGeneration.tileReserves.woodMax}
                      min={10}
                      max={5000}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.tileReserves.woodMax = v;
                        })
                      }
                    />
                    <NumberField
                      label="ქვა უჯრაზე Min"
                      value={draft.mapGeneration.tileReserves.stoneMin}
                      min={10}
                      max={5000}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.tileReserves.stoneMin = v;
                        })
                      }
                    />
                    <NumberField
                      label="ქვა უჯრაზე Max"
                      value={draft.mapGeneration.tileReserves.stoneMax}
                      min={10}
                      max={5000}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.tileReserves.stoneMax = v;
                        })
                      }
                    />
                    <NumberField
                      label="ფერმის მარაგი"
                      value={draft.mapGeneration.farmEconomy.initialFoodReserve}
                      min={50}
                      max={20000}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.farmEconomy.initialFoodReserve = v;
                        })
                      }
                    />
                    <NumberField
                      label="დათესვა (ხე)"
                      value={draft.mapGeneration.farmEconomy.reseedWoodCost}
                      min={0}
                      max={2000}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.farmEconomy.reseedWoodCost = v;
                        })
                      }
                    />
                    <NumberField
                      label="მუშის დათესვის დრო (წმ)"
                      value={draft.mapGeneration.farmEconomy.sowTimeSec ?? 30}
                      min={0.5}
                      max={300}
                      step={0.5}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.farmEconomy.sowTimeSec = v;
                        })
                      }
                    />
                    <NumberField
                      label="მოსავლის გაზრდის დრო (წმ)"
                      value={draft.mapGeneration.farmEconomy.reseedTimeSec}
                      min={0.5}
                      max={300}
                      step={0.5}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.farmEconomy.reseedTimeSec = v;
                        })
                      }
                    />
                    <NumberField
                      label="ძებნის ინტერვალი (წმ)"
                      value={
                        draft.mapGeneration.farmEconomy.farmRetryIntervalSec ?? 5
                      }
                      min={1}
                      max={60}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.farmEconomy.farmRetryIntervalSec = v;
                        })
                      }
                    />
                  </div>
                </div>
              </div>

              <div
                className={`${
                  currentMobileStep.screen === 'mapgen_sub' &&
                  currentMobileStep.sub === 'roads'
                    ? 'block'
                    : 'hidden md:block'
                } md:border-t md:border-[#DAC8A8]/12 md:pt-5 space-y-6`}
              >
                <div className="space-y-4">
                  <div>
                    <div className="text-xs font-semibold text-[#C89B3C]">
                      გზების მშენებლობა (3 დონე · ფასი, დრო, HP, სიჩქარე)
                    </div>
                    <div className="text-[11px] text-[#8E8270] mt-0.5">
                      განსაზღვრავს გლეხების მიერ სოფლის, ფილაქნის და სამეფო გზის აშენების ღირებულებას, გამძლეობასა და სიჩქარის ბონუსს.
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    {(
                      [
                        { id: 'road_dirt', title: '1. სოფლის (გრუნტის) გზა' },
                        { id: 'road_cobble', title: '2. ფილაქნის გზა' },
                        { id: 'road_royal', title: '3. სამეფო შარაგზა' },
                      ] as Array<{ id: RoadTerrainType; title: string }>
                    ).map(({ id, title }) => {
                      const rc =
                        draft.roadConstruction?.[id] ??
                        DEFAULT_ROAD_CONSTRUCTION[id];
                      return (
                        <div
                          key={id}
                          className="p-3 rounded border border-[#DAC8A8]/12 bg-[#16130F] space-y-2.5"
                        >
                          <div className="text-xs font-semibold text-[#F2E9D8]">
                            {title}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <NumberField
                              label="მშენებლობის დრო (წმ)"
                              value={rc.buildTimeSec}
                              min={0.5}
                              max={120}
                              step={0.5}
                              onChange={(v) =>
                                updateDraft((d) => {
                                  const rcMap =
                                    d.roadConstruction ??
                                    JSON.parse(
                                      JSON.stringify(DEFAULT_ROAD_CONSTRUCTION),
                                    );
                                  rcMap[id].buildTimeSec = v;
                                  d.roadConstruction = rcMap;
                                })
                              }
                            />
                            <NumberField
                              label="გამძლეობა (HP)"
                              value={rc.hp ?? DEFAULT_ROAD_CONSTRUCTION[id].hp ?? 150}
                              min={50}
                              max={5000}
                              onChange={(v) =>
                                updateDraft((d) => {
                                  const rcMap =
                                    d.roadConstruction ??
                                    JSON.parse(
                                      JSON.stringify(DEFAULT_ROAD_CONSTRUCTION),
                                    );
                                  rcMap[id].hp = v;
                                  d.roadConstruction = rcMap;
                                })
                              }
                            />
                            <NumberField
                              label="სიჩქარის ბონუსი (%)"
                              value={
                                rc.speedBonusPercent ??
                                draft.terrain[id]?.speedModifierPercent ??
                                DEFAULT_ROAD_CONSTRUCTION[id].speedBonusPercent ??
                                25
                              }
                              min={0}
                              max={300}
                              onChange={(v) =>
                                updateDraft((d) => {
                                  const rcMap =
                                    d.roadConstruction ??
                                    JSON.parse(
                                      JSON.stringify(DEFAULT_ROAD_CONSTRUCTION),
                                    );
                                  rcMap[id].speedBonusPercent = v;
                                  d.roadConstruction = rcMap;
                                  if (d.terrain[id]) {
                                    d.terrain[id].speedModifierPercent = v;
                                  }
                                })
                              }
                            />
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                            {RESOURCE_IDS.map((rid) => (
                              <NumberField
                                key={rid}
                                label={draft.resources[rid].name}
                                value={rc.cost[rid] ?? 0}
                                min={0}
                                max={5000}
                                onChange={(v) =>
                                  updateDraft((d) => {
                                    const rcMap =
                                      d.roadConstruction ??
                                      JSON.parse(
                                        JSON.stringify(DEFAULT_ROAD_CONSTRUCTION),
                                      );
                                    rcMap[id].cost[rid] = v;
                                    d.roadConstruction = rcMap;
                                  })
                                }
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Bridges (Wood & Stone) */}
                <div className="border-t border-[#DAC8A8]/12 pt-5 space-y-4">
                  <div>
                    <div className="text-xs font-semibold text-[#C89B3C]">
                      ხიდების მშენებლობა (ხის და ქვის ხიდი · უჯრაზე)
                    </div>
                    <div className="text-[11px] text-[#8E8270] mt-0.5">
                      ხის ხიდი აფერხებს მძიმე არტილერიას, ხოლო ქვის ხიდი იძლევა სიჩქარის ბონუსს და ატარებს მძიმე ქვემეხებს.
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4">
                    {(
                      [
                        { id: 'wood', title: '1. ხის ხიდი' },
                        { id: 'stone', title: '2. ქვის თაღოვანი ხიდი' },
                      ] as Array<{ id: BridgeMaterial; title: string }>
                    ).map(({ id, title }) => {
                      const bc =
                        draft.bridgeConstruction?.[id] ??
                        DEFAULT_BRIDGE_CONSTRUCTION[id];
                      return (
                        <div
                          key={id}
                          className="p-3 rounded border border-[#DAC8A8]/12 bg-[#16130F] space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#F2E9D8]">
                              {title}
                            </span>
                            <label className="inline-flex items-center gap-2 min-h-[44px] md:min-h-0 text-xs text-[#D6C9B4] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={Boolean(bc.blocksHeavyArtillery)}
                                onChange={(e) =>
                                  updateDraft((d) => {
                                    const bcMap =
                                      d.bridgeConstruction ??
                                      JSON.parse(
                                        JSON.stringify(DEFAULT_BRIDGE_CONSTRUCTION),
                                      );
                                    bcMap[id].blocksHeavyArtillery = e.target.checked;
                                    d.bridgeConstruction = bcMap;
                                  })
                                }
                                className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                              />
                              <span>მძიმე არტილერიას ბლოკავს</span>
                            </label>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                            <NumberField
                              label="დრო უჯრაზე (წმ)"
                              value={bc.buildTimePerTileSec}
                              min={0.5}
                              max={600}
                              step={0.5}
                              onChange={(v) =>
                                updateDraft((d) => {
                                  const bcMap =
                                    d.bridgeConstruction ??
                                    JSON.parse(
                                      JSON.stringify(DEFAULT_BRIDGE_CONSTRUCTION),
                                    );
                                  bcMap[id].buildTimePerTileSec = v;
                                  d.bridgeConstruction = bcMap;
                                })
                              }
                            />
                            <NumberField
                              label="გამძლეობა უჯრაზე (HP)"
                              value={bc.hpPerTile}
                              min={50}
                              max={5000}
                              onChange={(v) =>
                                updateDraft((d) => {
                                  const bcMap =
                                    d.bridgeConstruction ??
                                    JSON.parse(
                                      JSON.stringify(DEFAULT_BRIDGE_CONSTRUCTION),
                                    );
                                  bcMap[id].hpPerTile = v;
                                  d.bridgeConstruction = bcMap;
                                })
                              }
                            />
                            <NumberField
                              label="სიჩქარის ბონუსი (%)"
                              value={bc.speedBonusPercent}
                              min={0}
                              max={200}
                              onChange={(v) =>
                                updateDraft((d) => {
                                  const bcMap =
                                    d.bridgeConstruction ??
                                    JSON.parse(
                                      JSON.stringify(DEFAULT_BRIDGE_CONSTRUCTION),
                                    );
                                  bcMap[id].speedBonusPercent = v;
                                  d.bridgeConstruction = bcMap;
                                })
                              }
                            />
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                            {RESOURCE_IDS.map((rid) => (
                              <NumberField
                                key={rid}
                                label={draft.resources[rid].name}
                                value={bc.costPerTile[rid] ?? 0}
                                min={0}
                                max={10000}
                                onChange={(v) =>
                                  updateDraft((d) => {
                                    const bcMap =
                                      d.bridgeConstruction ??
                                      JSON.parse(
                                        JSON.stringify(DEFAULT_BRIDGE_CONSTRUCTION),
                                      );
                                    bcMap[id].costPerTile[rid] = v;
                                    d.bridgeConstruction = bcMap;
                                  })
                                }
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB: RESOURCES (List Buttons -> Detail Card) */}
        {paramSection === 'resources' && (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            <div className="hidden md:block w-full md:w-[250px] shrink-0 border-b md:border-b-0 md:border-r border-[#DAC8A8]/15 bg-[#171411] overflow-y-auto p-3 space-y-1.5">
              <div className="px-1 pb-1 text-[11px] font-semibold text-[#A89B86]">
                რესურსების ჩამონათვალი
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-1 gap-1.5">
                {RESOURCE_IDS.map((resId) => {
                  const res = draft.resources[resId];
                  const active = selectedResourceId === resId;
                  return (
                    <button
                      key={resId}
                      type="button"
                      onClick={() => setSelectedResourceId(resId)}
                      className={`w-full px-3 py-2 rounded border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8]'
                          : 'bg-[#1D1915] border-[#DAC8A8]/12 text-[#B8AA92] hover:text-[#F2E9D8] hover:border-[#DAC8A8]/30'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: res.color }}
                        />
                        <span className="text-xs font-semibold truncate">
                          {res.name}
                        </span>
                      </div>
                      <span className="text-[11px] font-numeric text-[#8E8270] shrink-0">
                        {res.startingAmount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#1B1814]">
              {(() => {
                const res = draft.resources[selectedResourceId];
                const sourceHint =
                  selectedResourceId === 'food'
                    ? 'მოიპოვება გლეხებით ფერმიდან'
                    : selectedResourceId === 'wood'
                      ? 'მოიპოვება გლეხებით ტყიდან'
                      : selectedResourceId === 'stone'
                        ? 'მოიპოვება გლეხებით ქვის კარიერიდან'
                        : 'მოიპოვება შესაბამისი მაღაროთი (შახტით) საბადოზე';

                return (
                  <div className="max-w-3xl space-y-6">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2.5">
                          <span
                            className="w-3.5 h-3.5 rounded-xs shrink-0"
                            style={{ backgroundColor: res.color }}
                          />
                          <h2 className="font-display text-lg font-bold text-[#F2E9D8]">
                            {res.name}
                          </h2>
                        </div>
                        <p className="text-xs text-[#A89B86] mt-1">
                          {sourceHint} · იდენტიფიკატორი:{' '}
                          <span className="font-numeric text-[#D6C9B4]">
                            {selectedResourceId}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="border-t border-[#DAC8A8]/12 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <TextField
                        label="დასახელება"
                        value={res.name}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.resources[selectedResourceId].name = v;
                          })
                        }
                      />
                      <label className="block space-y-1">
                        <span className="block text-[11px] text-[#B8AA92]">
                          ფერი ინტერფეისში
                        </span>
                        <div className="flex items-center gap-2 min-h-[44px] md:min-h-0 px-2.5 py-1 rounded bg-[#14120F] border border-[#DAC8A8]/18">
                          <input
                            type="color"
                            value={res.color}
                            onChange={(e) =>
                              updateDraft((d) => {
                                d.resources[selectedResourceId].color =
                                  e.target.value;
                              })
                            }
                            className="w-7 h-6 bg-transparent cursor-pointer border-0"
                          />
                          <span className="text-xs font-numeric text-[#D6C9B4]">
                            {res.color}
                          </span>
                        </div>
                      </label>

                      <NumberField
                        label="საწყისი რაოდენობა (თამაშის დაწყებისას)"
                        value={res.startingAmount}
                        min={0}
                        max={50000}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.resources[selectedResourceId].startingAmount = v;
                          })
                        }
                      />
                      <NumberField
                        label="მოპოვების სიჩქარე (ერთეული / წმ)"
                        value={res.gatherSpeedPerSec}
                        min={0.1}
                        max={200}
                        step={0.1}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.resources[selectedResourceId].gatherSpeedPerSec = v;
                          })
                        }
                      />
                    </div>

                    <div className="border-t border-[#DAC8A8]/12 pt-4 text-xs text-[#A89B86] leading-relaxed">
                      მოპოვების სიჩქარე ერთიანი წყაროა როგორც გლეხებისთვის (ხე, ქვა, ფერმა),
                      ისე მაღაროსთვის (რკინა, ოქრო, ნახშირი).
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        )}

        {/* TAB: BUILDINGS (List Buttons -> Full Card + Dynamic Level Cards + Inventions) */}
        {paramSection === 'buildings' && (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            <div className="hidden md:block w-full md:w-[250px] shrink-0 border-b md:border-b-0 md:border-r border-[#DAC8A8]/15 bg-[#171411] overflow-y-auto p-3 space-y-1.5">
              <div className="px-1 pb-1 text-[11px] font-semibold text-[#A89B86]">
                შენობების ჩამონათვალი ({buildingIds.length})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-1 gap-1.5">
                {buildingIds.map((bId) => {
                  const b = draft.buildings[bId];
                  const active = selectedBuildingId === bId;
                  const bLevels = getEffectiveBuildingUpgradeLevels(
                    b,
                    draft.modifiers,
                  );
                  const maxLvl =
                    bLevels.length > 0
                      ? Math.max(1, ...bLevels.map((l) => l.level))
                      : Math.max(1, b.maxLevel || 1);
                  return (
                    <button
                      key={bId}
                      type="button"
                      onClick={() => {
                        setSelectedBuildingId(bId);
                        const nextLevels = getEffectiveBuildingUpgradeLevels(
                          draft.buildings[bId],
                          draft.modifiers,
                        );
                        setSelectedUpgradeLevel(nextLevels[0]?.level ?? 2);
                      }}
                      className={`w-full px-3 py-2 rounded border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8]'
                          : 'bg-[#1D1915] border-[#DAC8A8]/12 text-[#B8AA92] hover:text-[#F2E9D8] hover:border-[#DAC8A8]/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {b.shortName}
                        </div>
                        <div className="text-[10px] text-[#8E8270] font-numeric">
                          HP {b.maxHp} · დონე 1–{maxLvl}
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-[#8E8270] shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#1B1814]">
              {selectedBuilding ? (
                <div className="max-w-4xl space-y-6">
                  {/* Card Header */}
                  <div
                    className={`${
                      currentMobileStep.screen === 'building_level_detail'
                        ? 'hidden md:flex'
                        : 'flex'
                    } flex-wrap items-start justify-between gap-3`}
                  >
                    <div>
                      <h2 className="font-display text-lg font-bold text-[#F2E9D8]">
                        {selectedBuilding.name}
                      </h2>
                      <div className="text-xs text-[#A89B86] mt-0.5 font-numeric">
                        მოდული: {selectedBuildingId} · მაქს. დონე:{' '}
                        {buildingLevels.length > 0
                          ? Math.max(...buildingLevels.map((l) => l.level))
                          : 1}
                      </div>
                    </div>
                  </div>

                  {/* Mobile Sub-Menu Navigation Rows inside Building Detail */}
                  {currentMobileStep.screen === 'building_detail' && (
                    <div className="md:hidden divide-y divide-[#DAC8A8]/10 border border-[#DAC8A8]/15 rounded-lg bg-[#1E1A16] overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          pushMobileView({
                            screen: 'building_levels_list',
                            buildingId: selectedBuildingId,
                          })
                        }
                        className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F2E9D8]">
                            დონეები და აპგრეიდები
                          </div>
                          <div className="text-xs text-[#9E917B]">
                            დონეების დამატება, ფასები და ეფექტები
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-numeric tabular-nums text-[#C89B3C]">
                            {buildingLevels.length}
                          </span>
                          <ChevronRight className="w-4 h-4 text-[#8E8270]" />
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          pushMobileView({
                            screen: 'building_techs_list',
                            buildingId: selectedBuildingId,
                          })
                        }
                        className="w-full min-h-[56px] px-4 py-3 flex items-center justify-between gap-3 text-left active:bg-[#2B251E] cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-[#F2E9D8]">
                            შენობის გამოგონებები
                          </div>
                          <div className="text-xs text-[#9E917B]">
                            ამ შენობაში არსებული ტექნოლოგიები
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-numeric tabular-nums text-[#C89B3C]">
                            {hostedTechsInSelectedBuilding.length}
                          </span>
                          <ChevronRight className="w-4 h-4 text-[#8E8270]" />
                        </div>
                      </button>
                    </div>
                  )}

                  {/* Section 1: Core Properties */}
                  <div
                    className={`${
                      currentMobileStep.screen === 'building_level_detail'
                        ? 'hidden md:block'
                        : 'block'
                    } border-t border-[#DAC8A8]/12 pt-5 space-y-4`}
                  >
                    <div className="text-xs font-semibold text-[#C89B3C]">
                      ძირითადი მახასიათებლები
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <TextField
                        label="სრული სახელი"
                        value={selectedBuilding.name}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].name = v;
                          })
                        }
                      />
                      <TextField
                        label="მოკლე სახელი"
                        value={selectedBuilding.shortName}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].shortName = v;
                          })
                        }
                      />
                    </div>
                    <TextAreaField
                      label="აღწერა"
                      value={selectedBuilding.description}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.buildings[selectedBuildingId].description = v;
                        })
                      }
                    />
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <NumberField
                        label="სიცოცხლე (HP)"
                        value={selectedBuilding.maxHp}
                        min={50}
                        max={10000}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].maxHp = v;
                          })
                        }
                      />
                      <NumberField
                        label="დაცვა"
                        value={selectedBuilding.baseDefense}
                        min={0}
                        max={200}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].baseDefense = v;
                          })
                        }
                      />
                      <NumberField
                        label="მშენებლობის დრო (წმ)"
                        value={selectedBuilding.buildTimeSec}
                        min={1}
                        max={300}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].buildTimeSec = v;
                          })
                        }
                      />
                      <NumberField
                        label="მაქს. რაოდენობა რუკაზე"
                        value={
                          draft.limits.maxBuildingCounts[selectedBuildingId] ?? 10
                        }
                        min={0}
                        max={500}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.limits.maxBuildingCounts[selectedBuildingId] = v;
                          })
                        }
                      />
                      <NumberField
                        label="სიგანე (უჯრა)"
                        value={selectedBuilding.footprintW}
                        min={1}
                        max={5}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].footprintW = v;
                          })
                        }
                      />
                      <NumberField
                        label="სიგრძე (უჯრა)"
                        value={selectedBuilding.footprintH}
                        min={1}
                        max={5}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].footprintH = v;
                          })
                        }
                      />
                      <NumberField
                        label="ვიზუალური მასშტაბი (×H)"
                        value={selectedBuilding.visualScale}
                        min={1.5}
                        max={10}
                        step={0.1}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].visualScale = v;
                          })
                        }
                      />
                      <NumberField
                        label="+მოსახლეობა (დონე 1)"
                        value={selectedBuilding.populationBonus}
                        min={0}
                        max={100}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].populationBonus = v;
                          })
                        }
                      />
                      <NumberField
                        label="ფასის მამრავლი (+შენობაზე)"
                        value={selectedBuilding.costMultiplierPerExisting ?? 1}
                        min={1}
                        max={5}
                        step={0.05}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].costMultiplierPerExisting = v;
                          })
                        }
                      />
                      <NumberField
                        label="დანგრევის დაბრუნება (0–1)"
                        value={
                          selectedBuilding.demolishRefundRatio ??
                          draft.modifiers.demolishRefundRatio ??
                          0.5
                        }
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[selectedBuildingId].demolishRefundRatio = v;
                          })
                        }
                      />
                      {(selectedBuildingId === 'farm' ||
                        selectedBuilding.maxWorkers != null) && (
                        <NumberField
                          label="მაქს. მუშები შენობაზე"
                          value={selectedBuilding.maxWorkers ?? 6}
                          min={1}
                          max={30}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].maxWorkers = v;
                            })
                          }
                        />
                      )}
                      <label className="block space-y-1">
                        <span className="block text-[11px] text-[#B8AA92] truncate">
                          განლაგების რეჟიმი
                        </span>
                        <select
                          value={selectedBuilding.placementMode ?? 'single'}
                          onChange={(e) => {
                            const nextMode = e.target.value as
                              | 'single'
                              | 'drag_line_tile';
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].placementMode =
                                nextMode;
                            });
                          }}
                          className="w-full min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-sm md:text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
                        >
                          <option value="single">ერთჯერადი</option>
                          <option value="drag_line_tile">ხაზოვანი A* (ღობე/კედელი)</option>
                        </select>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 pt-1">
                      <label className="inline-flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-sm md:text-xs text-[#D6C9B4] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedBuilding.isDropoff)}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].isDropoff =
                                e.target.checked;
                            })
                          }
                          className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                        />
                        <span>რესურსების ჩაბარების პუნქტი (Dropoff)</span>
                      </label>

                      <label className="inline-flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-sm md:text-xs text-[#D6C9B4] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedBuilding.isFortification)}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].isFortification =
                                e.target.checked;
                            })
                          }
                          className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                        />
                        <span>თავდაცვითი გამაგრება (კედელი/კოშკი)</span>
                      </label>

                      <label className="inline-flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-sm md:text-xs text-[#D6C9B4] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedBuilding.isGate)}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].isGate =
                                e.target.checked;
                            })
                          }
                          className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                        />
                        <span>კარიბჭე (გაღება/დაკეტვა)</span>
                      </label>

                      <label className="inline-flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-sm md:text-xs text-[#D6C9B4] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedBuilding.allowAdjacentWall)}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].allowAdjacentWall =
                                e.target.checked;
                            })
                          }
                          className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                        />
                        <span>მიბმული განლაგება (0 უჯრა შუალედი)</span>
                      </label>

                      {(selectedBuilding.extractsResources?.length ?? 0) > 0 && (
                        <div className="flex items-center gap-3">
                          <NumberField
                            label="წარმოების ციკლი (წმ)"
                            value={selectedBuilding.productionCycleSec}
                            min={1}
                            max={60}
                            onChange={(v) =>
                              updateDraft((d) => {
                                d.buildings[
                                  selectedBuildingId
                                ].productionCycleSec = v;
                              })
                            }
                          />
                        </div>
                      )}
                    </div>

                    {(selectedBuilding.isFortification ||
                      (selectedBuilding.attackDamage ?? 0) > 0 ||
                      selectedBuildingId === 'watchtower') && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-[#DAC8A8]/10">
                        <NumberField
                          label="კოშკის შეტევა"
                          value={selectedBuilding.attackDamage ?? 0}
                          min={0}
                          max={500}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].attackDamage = v;
                            })
                          }
                        />
                        <NumberField
                          label="სროლის მანძილი (უჯრა)"
                          value={selectedBuilding.attackRange ?? 0}
                          min={0}
                          max={20}
                          step={0.5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].attackRange = v;
                            })
                          }
                        />
                        <NumberField
                          label="სროლის ინტერვალი (წმ)"
                          value={selectedBuilding.attackCooldownSec ?? 1.8}
                          min={0.3}
                          max={15}
                          step={0.1}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].attackCooldownSec =
                                v;
                            })
                          }
                        />
                      </div>
                    )}

                    {((selectedBuilding.healHpPerSec ?? 0) > 0 ||
                      selectedBuildingId === 'monastery') && (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2 border-t border-[#DAC8A8]/10 items-end">
                        <NumberField
                          label="განკურნების რადიუსი (უჯრა)"
                          value={selectedBuilding.healRadius ?? 5.5}
                          min={1}
                          max={20}
                          step={0.5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].healRadius = v;
                            })
                          }
                        />
                        <NumberField
                          label="განკურნება (HP/წმ)"
                          value={selectedBuilding.healHpPerSec ?? 6}
                          min={0}
                          max={100}
                          step={0.5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].healHpPerSec = v;
                            })
                          }
                        />
                        <label className="flex items-center gap-2 text-xs text-[#D6C9B4] cursor-pointer pb-1.5">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedBuilding.healAllies)}
                            onChange={(e) =>
                              updateDraft((d) => {
                                d.buildings[selectedBuildingId].healAllies =
                                  e.target.checked;
                              })
                            }
                            className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                          />
                          <span>მოკავშირეების განკურნებაც</span>
                        </label>
                      </div>
                    )}
                  </div>

                  {/* Section 1.5: Farm Economy & Sowing Parameters (only for Farm building) */}
                  {selectedBuildingId === 'farm' && (
                    <div
                      className={`${
                        currentMobileStep.screen === 'building_level_detail'
                          ? 'hidden md:block'
                          : 'block'
                      } border-t border-[#DAC8A8]/12 pt-5 space-y-3`}
                    >
                      <div>
                        <div className="text-xs font-semibold text-[#FDBA74]">
                          ფერმის ეკონომიკა და დათესვის პარამეტრები
                        </div>
                        <div className="text-[11px] text-[#8E8270]">
                          სინქრონიზებულია „ლიმიტები“ ჩანართის ფერმის ეკონომიკის პარამეტრებთან.
                        </div>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
                        <NumberField
                          label="ფერმის მარაგი"
                          value={draft.mapGeneration.farmEconomy.initialFoodReserve}
                          min={50}
                          max={20000}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.mapGeneration.farmEconomy.initialFoodReserve = v;
                            })
                          }
                        />
                        <NumberField
                          label="დათესვა (ხე)"
                          value={draft.mapGeneration.farmEconomy.reseedWoodCost}
                          min={0}
                          max={2000}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.mapGeneration.farmEconomy.reseedWoodCost = v;
                            })
                          }
                        />
                        <NumberField
                          label="მუშის დათესვის დრო (წმ)"
                          value={draft.mapGeneration.farmEconomy.sowTimeSec ?? 30}
                          min={0.5}
                          max={300}
                          step={0.5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.mapGeneration.farmEconomy.sowTimeSec = v;
                            })
                          }
                        />
                        <NumberField
                          label="მოსავლის გაზრდის დრო (წმ)"
                          value={draft.mapGeneration.farmEconomy.reseedTimeSec}
                          min={0.5}
                          max={300}
                          step={0.5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.mapGeneration.farmEconomy.reseedTimeSec = v;
                            })
                          }
                        />
                        <NumberField
                          label="ძებნის ინტერვალი (წმ)"
                          value={
                            draft.mapGeneration.farmEconomy.farmRetryIntervalSec ?? 5
                          }
                          min={1}
                          max={60}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.mapGeneration.farmEconomy.farmRetryIntervalSec = v;
                            })
                          }
                        />
                      </div>
                    </div>
                  )}

                  {/* Section 2: Construction Cost */}
                  <div
                    className={`${
                      currentMobileStep.screen === 'building_level_detail'
                        ? 'hidden md:block'
                        : 'block'
                    } border-t border-[#DAC8A8]/12 pt-5 space-y-3`}
                  >
                    <div className="text-xs font-semibold text-[#C89B3C]">
                      მშენებლობის ღირებულება (6 რესურსი)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                      {RESOURCE_IDS.map((rid) => (
                        <NumberField
                          key={rid}
                          label={draft.resources[rid].name}
                          value={selectedBuilding.cost[rid]}
                          min={0}
                          max={20000}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[selectedBuildingId].cost[rid] = v;
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  {/* Section 3: Construction Requirements (Dynamic) */}
                  <div
                    className={`${
                      currentMobileStep.screen === 'building_level_detail'
                        ? 'hidden md:block'
                        : 'block'
                    } border-t border-[#DAC8A8]/12 pt-5 space-y-3`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[#C89B3C]">
                          მშენებლობის მოთხოვნები (პირობები)
                        </div>
                        <div className="text-[11px] text-[#8E8270]">
                          შენობის ასაშენებლად აუცილებელი სხვა შენობა (მინ. დონით) ან გამოკვლეული გამოგონება.
                        </div>
                      </div>
                    </div>
                    <PrerequisiteEditor
                      rules={
                        selectedBuilding.requirements ??
                        selectedBuilding.requiresBuildings.map((id) => ({
                          kind: 'building' as const,
                          buildingId: id,
                          minLevel: 1,
                        }))
                      }
                      buildings={draft.buildings}
                      technologies={draft.technologies ?? {}}
                      excludeBuildingId={selectedBuildingId}
                      onChange={(nextRules) =>
                        updateDraft((d) => {
                          const target = d.buildings[selectedBuildingId];
                          target.requirements = nextRules;
                          syncBuildingRequiresStrings(target);
                        })
                      }
                    />
                  </div>

                  {/* Section 4: Trainable Units */}
                  <div
                    className={`${
                      currentMobileStep.screen === 'building_level_detail'
                        ? 'hidden md:block'
                        : 'block'
                    } border-t border-[#DAC8A8]/12 pt-5 space-y-3`}
                  >
                    <div className="text-xs font-semibold text-[#C89B3C]">
                      ამ შენობიდან გამოსაშვები იუნიტები
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {unitIds.map((uId) => {
                        const checked =
                          selectedBuilding.trainsUnits.includes(uId);
                        return (
                          <button
                            key={uId}
                            type="button"
                            onClick={() =>
                              updateDraft((d) => {
                                const list =
                                  d.buildings[selectedBuildingId].trainsUnits;
                                if (list.includes(uId)) {
                                  d.buildings[selectedBuildingId].trainsUnits =
                                    list.filter((x) => x !== uId);
                                } else {
                                  d.buildings[selectedBuildingId].trainsUnits = [
                                    ...list,
                                    uId,
                                  ];
                                }
                              })
                            }
                            className={`min-h-[44px] md:min-h-0 px-3 py-2 md:px-2.5 md:py-1.5 rounded border text-xs cursor-pointer transition-colors ${
                              checked
                                ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8] font-semibold'
                                : 'bg-[#14120F] border-[#DAC8A8]/12 text-[#8E8270] hover:text-[#D6C9B4]'
                            }`}
                          >
                            {checked ? '✓ ' : ''}
                            {draft.units[uId].name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Section 5: Dynamic Per-Level Upgrades (Each level has its own card!) */}
                  <div
                    className={`${
                      currentMobileStep.screen === 'building_level_detail'
                        ? 'block'
                        : 'hidden md:block'
                    } md:border-t md:border-[#DAC8A8]/12 md:pt-5 space-y-4`}
                  >
                    <div className="hidden md:flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[#C89B3C]">
                          დონეები და დინამიური აპგრეიდები
                        </div>
                        <div className="text-[11px] text-[#8E8270]">
                          თითოეული დონე ცალკე ბარათია თავისი ღირებულებით, დროით, მოქმედებებითა და მოთხოვნებით.
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={buildingLevels.length >= 9}
                        onClick={() => {
                          const nextLvlNum =
                            buildingLevels.length > 0
                              ? Math.max(...buildingLevels.map((l) => l.level)) +
                                1
                              : 2;
                          if (nextLvlNum > 10) return;
                          const newLevelObj: BuildingUpgradeLevelParam = {
                            level: nextLvlNum,
                            name: `დონე ${nextLvlNum}`,
                            description: '',
                            upgradeTimeSec: Math.max(
                              5,
                              selectedBuilding.upgradeTimeSec || 12,
                            ),
                            cost: createEmptyResources(),
                            effects: [{ kind: 'hp_percent', value: 25 }],
                            requirements: [],
                          };
                          updateDraft((d) => {
                            const target = d.buildings[selectedBuildingId];
                            const existing = getEffectiveBuildingUpgradeLevels(
                              target,
                              d.modifiers,
                            );
                            const nextArr = [...existing, newLevelObj];
                            target.upgradeLevels = nextArr;
                            target.maxLevel = Math.max(
                              1,
                              ...nextArr.map((l) => l.level),
                            );
                          });
                          setSelectedUpgradeLevel(nextLvlNum);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/50 text-xs font-semibold text-[#F7E7B8] cursor-pointer disabled:opacity-40"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#C89B3C]" />
                        <span>დონის დამატება</span>
                      </button>
                    </div>

                    {/* Level Selector Buttons */}
                    {buildingLevels.length === 0 ? (
                      <div className="hidden md:block text-xs text-[#8E8270] py-2">
                        ამ შენობას ჯერ არ აქვს დამატებული აპგრეიდის დონეები (ჩერდება დონე 1-ზე).
                      </div>
                    ) : (
                      <>
                        <div className="hidden md:flex flex-wrap items-center gap-1.5">
                          {buildingLevels.map((lvl) => {
                            const active = activeLevelDef?.level === lvl.level;
                            const sum = formatUpgradeEffectsSummary(lvl.effects);
                            return (
                              <button
                                key={lvl.level}
                                type="button"
                                onClick={() => setSelectedUpgradeLevel(lvl.level)}
                                className={`px-3 py-1.5 rounded border text-left transition-colors cursor-pointer flex items-center gap-2 ${
                                  active
                                    ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8]'
                                    : 'bg-[#14120F] border-[#DAC8A8]/14 text-[#B8AA92] hover:text-[#F2E9D8]'
                                }`}
                              >
                                <UniversalBuildingUpgradeIcon
                                  buildingId={selectedBuildingId}
                                  targetLevel={lvl.level}
                                  className="w-7 h-7 shrink-0"
                                />
                                <div>
                                  <div className="text-xs font-semibold font-numeric">
                                    დონე {lvl.level}
                                  </div>
                                  <div className="text-[10px] text-[#8E8270] font-numeric">
                                    {sum.length > 0
                                      ? sum.map((s) => s.value).join(' · ')
                                      : 'უეფექტო'}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        {/* Active Upgrade Level Full Sub-Card */}
                        {activeLevelDef && (
                          <div className="md:pt-4 md:border-t md:border-[#DAC8A8]/12 space-y-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2.5">
                                <UniversalBuildingUpgradeIcon
                                  buildingId={selectedBuildingId}
                                  targetLevel={activeLevelDef.level}
                                  className="w-9 h-9 shrink-0"
                                />
                                <div>
                                  <div className="text-xs font-bold text-[#F7E7B8] font-numeric">
                                    დონე {activeLevelDef.level} — ბარათის რედაქტირება
                                  </div>
                                  <div className="text-[10px] text-[#8E8270]">
                                    ყველა ფრაქციისთვის საერთო ხატულა და სისტემა
                                  </div>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  handleDeleteBuildingLevel(
                                    selectedBuildingId,
                                    activeLevelDef.level,
                                    currentMobileStep.screen ===
                                      'building_level_detail',
                                  )
                                }
                                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-1.5 md:px-2.5 md:py-1 rounded bg-[#3A1C1C] hover:bg-[#522424] border border-[#EF4444]/40 text-xs md:text-[11px] font-semibold text-[#FCA5A5] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                                <span>დონის წაშლა</span>
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <TextField
                                label="დონის სახელი"
                                value={
                                  activeLevelDef.name ??
                                  `დონე ${activeLevelDef.level}`
                                }
                                onChange={(v) =>
                                  updateDraft((d) => {
                                    const target =
                                      d.buildings[selectedBuildingId];
                                    const list =
                                      getEffectiveBuildingUpgradeLevels(
                                        target,
                                        d.modifiers,
                                      );
                                    const item = list.find(
                                      (u) => u.level === activeLevelDef.level,
                                    );
                                    if (item) item.name = v;
                                    target.upgradeLevels = list;
                                  })
                                }
                              />
                              <TextField
                                label="მოკლე აღწერა"
                                value={activeLevelDef.description ?? ''}
                                onChange={(v) =>
                                  updateDraft((d) => {
                                    const target =
                                      d.buildings[selectedBuildingId];
                                    const list =
                                      getEffectiveBuildingUpgradeLevels(
                                        target,
                                        d.modifiers,
                                      );
                                    const item = list.find(
                                      (u) => u.level === activeLevelDef.level,
                                    );
                                    if (item) item.description = v;
                                    target.upgradeLevels = list;
                                  })
                                }
                              />
                              <NumberField
                                label="განვითარების დრო (წმ)"
                                value={activeLevelDef.upgradeTimeSec}
                                min={2}
                                max={600}
                                onChange={(v) =>
                                  updateDraft((d) => {
                                    const target =
                                      d.buildings[selectedBuildingId];
                                    const list =
                                      getEffectiveBuildingUpgradeLevels(
                                        target,
                                        d.modifiers,
                                      );
                                    const item = list.find(
                                      (u) => u.level === activeLevelDef.level,
                                    );
                                    if (item) item.upgradeTimeSec = v;
                                    target.upgradeLevels = list;
                                  })
                                }
                              />
                            </div>

                            <div>
                              <div className="text-[11px] text-[#B8AA92] mb-2">
                                დონე {activeLevelDef.level}-ის ღირებულება (6 რესურსი)
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                                {RESOURCE_IDS.map((rid) => (
                                  <NumberField
                                    key={rid}
                                    label={draft.resources[rid].name}
                                    value={activeLevelDef.cost[rid] ?? 0}
                                    min={0}
                                    max={20000}
                                    onChange={(v) =>
                                      updateDraft((d) => {
                                        const target =
                                          d.buildings[selectedBuildingId];
                                        const list =
                                          getEffectiveBuildingUpgradeLevels(
                                            target,
                                            d.modifiers,
                                          );
                                        const item = list.find(
                                          (u) =>
                                            u.level === activeLevelDef.level,
                                        );
                                        if (item) item.cost[rid] = v;
                                        target.upgradeLevels = list;
                                      })
                                    }
                                  />
                                ))}
                              </div>
                            </div>

                            {/* Dynamic Upgrade Effects */}
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold text-[#B8AA92]">
                                  დონის მოქმედებები / ეფექტები
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateDraft((d) => {
                                      const target =
                                        d.buildings[selectedBuildingId];
                                      const list =
                                        getEffectiveBuildingUpgradeLevels(
                                          target,
                                          d.modifiers,
                                        );
                                      const item = list.find(
                                        (u) => u.level === activeLevelDef.level,
                                      );
                                      if (item) {
                                        item.effects = [
                                          ...(item.effects ?? []),
                                          { kind: 'hp_percent', value: 25 },
                                        ];
                                      }
                                      target.upgradeLevels = list;
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-1.5 md:px-2.5 md:py-1 rounded bg-[#2E2923] hover:bg-[#3A342C] text-xs md:text-[11px] font-semibold text-[#C89B3C] cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5 md:w-3 md:h-3" />
                                  <span>მოქმედების დამატება</span>
                                </button>
                              </div>

                              {(activeLevelDef.effects ?? []).length === 0 ? (
                                <div className="text-[11px] text-[#8E8270]">
                                  მოქმედება დამატებული არ არის.
                                </div>
                              ) : (
                                <div className="space-y-2">
                                  {activeLevelDef.effects.map((eff, idx) => (
                                    <div
                                      key={idx}
                                      className="grid grid-cols-1 sm:grid-cols-[1fr_120px_auto] gap-2 items-center"
                                    >
                                      <select
                                        value={eff.kind}
                                        onChange={(e) => {
                                          const nextKind = e.target
                                            .value as UpgradeEffectKind;
                                          updateDraft((d) => {
                                            const target =
                                              d.buildings[selectedBuildingId];
                                            const list =
                                              getEffectiveBuildingUpgradeLevels(
                                                target,
                                                d.modifiers,
                                              );
                                            const item = list.find(
                                              (u) =>
                                                u.level ===
                                                activeLevelDef.level,
                                            );
                                            if (item && item.effects[idx]) {
                                              item.effects[idx].kind = nextKind;
                                            }
                                            target.upgradeLevels = list;
                                          });
                                        }}
                                        className="min-h-[44px] md:min-h-0 px-3 py-2 md:px-2.5 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-sm md:text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
                                      >
                                        {(
                                          Object.keys(
                                            UPGRADE_EFFECT_LABELS,
                                          ) as UpgradeEffectKind[]
                                        ).map((k) => (
                                          <option key={k} value={k}>
                                            {UPGRADE_EFFECT_LABELS[k].label}
                                          </option>
                                        ))}
                                      </select>

                                      <div className="grid grid-cols-[1fr_auto] sm:contents gap-2">
                                        <input
                                          type="number"
                                          value={eff.value}
                                          onChange={(e) => {
                                            const val = Number(e.target.value);
                                            if (!Number.isFinite(val)) return;
                                            updateDraft((d) => {
                                              const target =
                                                d.buildings[selectedBuildingId];
                                              const list =
                                                getEffectiveBuildingUpgradeLevels(
                                                  target,
                                                  d.modifiers,
                                                );
                                              const item = list.find(
                                                (u) =>
                                                  u.level ===
                                                  activeLevelDef.level,
                                              );
                                              if (item && item.effects[idx]) {
                                                item.effects[idx].value = val;
                                              }
                                              target.upgradeLevels = list;
                                            });
                                          }}
                                          className="min-h-[44px] md:min-h-0 px-3 py-2 md:px-2.5 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-sm md:text-xs font-numeric tabular-nums text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
                                        />

                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateDraft((d) => {
                                              const target =
                                                d.buildings[selectedBuildingId];
                                              const list =
                                                getEffectiveBuildingUpgradeLevels(
                                                  target,
                                                  d.modifiers,
                                                );
                                              const item = list.find(
                                                (u) =>
                                                  u.level ===
                                                  activeLevelDef.level,
                                              );
                                              if (item) {
                                                item.effects =
                                                  item.effects.filter(
                                                    (_, i) => i !== idx,
                                                  );
                                              }
                                              target.upgradeLevels = list;
                                            })
                                          }
                                          title="მოქმედების წაშლა"
                                          className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center p-1.5 rounded bg-[#14120F] hover:bg-[#3A1C1C] text-[#B8AA92] hover:text-[#EF4444] cursor-pointer"
                                        >
                                          <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Dynamic Upgrade Prerequisites */}
                            <div className="space-y-2 pt-1">
                              <span className="block text-[11px] font-semibold text-[#B8AA92]">
                                დონე {activeLevelDef.level}-ზე გადასვლის მოთხოვნები
                              </span>
                              <PrerequisiteEditor
                                rules={activeLevelDef.requirements ?? []}
                                buildings={draft.buildings}
                                technologies={draft.technologies ?? {}}
                                onChange={(nextRules) =>
                                  updateDraft((d) => {
                                    const target =
                                      d.buildings[selectedBuildingId];
                                    const list =
                                      getEffectiveBuildingUpgradeLevels(
                                        target,
                                        d.modifiers,
                                      );
                                    const item = list.find(
                                      (u) => u.level === activeLevelDef.level,
                                    );
                                    if (item) {
                                      item.requirements = nextRules;
                                    }
                                    target.upgradeLevels = list;
                                  })
                                }
                              />
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Section 6: Hosted Inventions in This Building */}
                  <div className="hidden md:block border-t border-[#DAC8A8]/12 pt-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[#C89B3C]">
                          ამ შენობაში არსებული გამოგონებები (
                          {hostedTechsInSelectedBuilding.length})
                        </div>
                        <div className="text-[11px] text-[#8E8270]">
                          შეგიძლიათ პირდაპირ დაამატოთ ახალი გამოგონება ან გახსნათ მისი სრული ბარათი.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCreateTech(selectedBuildingId)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/50 text-xs font-semibold text-[#F7E7B8] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-[#C89B3C]" />
                        <span>გამოგონების დამატება შენობაში</span>
                      </button>
                    </div>

                    {hostedTechsInSelectedBuilding.length === 0 ? (
                      <div className="text-xs text-[#8E8270]">
                        ამ შენობაში გამოგონებები ჯერ არ არის მიბმული.
                      </div>
                    ) : (
                      <div className="divide-y divide-[#DAC8A8]/10 border border-[#DAC8A8]/12 rounded bg-[#14120F]">
                        {hostedTechsInSelectedBuilding.map((tId) => {
                          const t = draft.technologies[tId];
                          const effMeta = TECH_EFFECT_LABELS[t.effectKind];
                          return (
                            <div
                              key={tId}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[#F2E9D8] truncate">
                                  {t.name}
                                </div>
                                <div className="text-[11px] text-[#8E8270] font-numeric">
                                  დონე {t.requiredBuildingLevel}+ ·{' '}
                                  {effMeta?.label ?? t.effectKind} +{t.value}
                                  {effMeta?.suffix ?? ''} · {t.researchTimeSec}წმ
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setParamSection('technologies');
                                    setTechBuildingFilter('all');
                                    setSelectedTechId(tId);
                                  }}
                                  className="px-2.5 py-1 rounded bg-[#24201B] hover:bg-[#362E24] border border-[#DAC8A8]/20 text-[11px] text-[#C89B3C] font-semibold cursor-pointer"
                                >
                                  ბარათზე გადასვლა
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTech(tId)}
                                  title="გამოგონების წაშლა"
                                  className="p-1.5 rounded hover:bg-[#3A1C1C] text-[#8E8270] hover:text-[#EF4444] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {/* TAB: UNITS (List Buttons -> Full Detail Card) */}
        {paramSection === 'units' && (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            <div className="hidden md:block w-full md:w-[250px] shrink-0 border-b md:border-b-0 md:border-r border-[#DAC8A8]/15 bg-[#171411] overflow-y-auto p-3 space-y-1.5">
              <div className="px-1 pb-1 text-[11px] font-semibold text-[#A89B86]">
                იუნიტების ჩამონათვალი ({unitIds.length})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-1 gap-1.5">
                {unitIds.map((uId) => {
                  const u = draft.units[uId];
                  const active = selectedUnitId === uId;
                  return (
                    <button
                      key={uId}
                      type="button"
                      onClick={() => setSelectedUnitId(uId)}
                      className={`w-full px-3 py-2 rounded border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                        active
                          ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8]'
                          : 'bg-[#1D1915] border-[#DAC8A8]/12 text-[#B8AA92] hover:text-[#F2E9D8] hover:border-[#DAC8A8]/30'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">
                          {u.name}
                        </div>
                        <div className="text-[10px] text-[#8E8270] font-numeric">
                          შეტ. {u.baseAttack} · HP {u.maxHp}
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-[#8E8270] shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#1B1814]">
              {selectedUnit ? (
                <div className="max-w-4xl space-y-6">
                  <div>
                    <h2 className="font-display text-lg font-bold text-[#F2E9D8]">
                      {selectedUnit.name}
                    </h2>
                    <p className="text-xs text-[#A89B86] mt-0.5 font-numeric tabular-nums">
                      იდენტიფიკატორი: {selectedUnitId} ·{' '}
                      {UNIT_BRANCH_LABELS[selectedUnit.branch]}
                    </p>
                  </div>

                  <div className="border-t border-[#DAC8A8]/12 pt-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <TextField
                        label="დასახელება"
                        value={selectedUnit.name}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].name = v;
                          })
                        }
                      />
                      <label className="block space-y-1">
                        <span className="block text-[11px] text-[#B8AA92]">
                          სამხედრო შტო (კლასი)
                        </span>
                        <select
                          value={selectedUnit.branch}
                          onChange={(e) => {
                            const nextBranch = e.target
                              .value as typeof selectedUnit.branch;
                            updateDraft((d) => {
                              d.units[selectedUnitId].branch = nextBranch;
                            });
                          }}
                          className="w-full min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-sm md:text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
                        >
                          {Object.entries(UNIT_BRANCH_LABELS).map(
                            ([k, lbl]) => (
                              <option key={k} value={k}>
                                {lbl}
                              </option>
                            ),
                          )}
                        </select>
                      </label>
                    </div>
                    <TextAreaField
                      label="აღწერა"
                      value={selectedUnit.description}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.units[selectedUnitId].description = v;
                        })
                      }
                    />

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <NumberField
                        label="სიცოცხლე (HP)"
                        value={selectedUnit.maxHp}
                        min={10}
                        max={5000}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].maxHp = v;
                          })
                        }
                      />
                      <NumberField
                        label="შეტევა"
                        value={selectedUnit.baseAttack}
                        min={0}
                        max={500}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].baseAttack = v;
                          })
                        }
                      />
                      <NumberField
                        label="დაცვა"
                        value={selectedUnit.baseDefense}
                        min={0}
                        max={100}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].baseDefense = v;
                          })
                        }
                      />
                      <NumberField
                        label="სიჩქარე (უჯრა/წმ)"
                        value={selectedUnit.baseSpeed}
                        step={0.05}
                        min={0.1}
                        max={12}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].baseSpeed = v;
                          })
                        }
                      />
                      <NumberField
                        label="შეტევის მანძილი"
                        value={selectedUnit.attackRange}
                        step={0.1}
                        min={0.8}
                        max={15}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].attackRange = v;
                          })
                        }
                      />
                      <NumberField
                        label={
                          selectedUnit.branch === 'ranged' ||
                          selectedUnit.branch === 'artillery'
                            ? 'გადატენვის დრო (წმ)'
                            : 'დარტყმის ინტერვალი (წმ)'
                        }
                        value={selectedUnit.attackCooldownSec}
                        step={0.1}
                        min={0.2}
                        max={10}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].attackCooldownSec = v;
                          })
                        }
                      />
                      {selectedUnit.branch === 'ranged' && (
                        <>
                          <NumberField
                            label="მინ. მანძილი (მკვდარი ზონა)"
                            value={selectedUnit.minAttackRange ?? 1.35}
                            step={0.05}
                            min={0}
                            max={5}
                            onChange={(v) =>
                              updateDraft((d) => {
                                d.units[selectedUnitId].minAttackRange = v;
                              })
                            }
                          />
                          <NumberField
                            label="გორაკის მანძილის ბონუსი (+)"
                            value={selectedUnit.highGroundRangeBonus ?? 0.8}
                            step={0.1}
                            min={0}
                            max={5}
                            onChange={(v) =>
                              updateDraft((d) => {
                                d.units[selectedUnitId].highGroundRangeBonus = v;
                              })
                            }
                          />
                          <NumberField
                            label="ისრის სიჩქარე (უჯრა/წმ)"
                            value={selectedUnit.projectileSpeed ?? 10}
                            step={0.5}
                            min={3}
                            max={40}
                            onChange={(v) =>
                              updateDraft((d) => {
                                d.units[selectedUnitId].projectileSpeed = v;
                              })
                            }
                          />
                          <NumberField
                            label="სროლის სიზუსტე (0.2–1)"
                            value={selectedUnit.projectileAccuracy ?? 0.85}
                            step={0.02}
                            min={0.2}
                            max={1}
                            onChange={(v) =>
                              updateDraft((d) => {
                                d.units[selectedUnitId].projectileAccuracy = v;
                              })
                            }
                          />
                          <NumberField
                            label="რკალის სიმაღლე"
                            value={selectedUnit.projectileArcHeight ?? 1.35}
                            step={0.05}
                            min={0.05}
                            max={4}
                            onChange={(v) =>
                              updateDraft((d) => {
                                d.units[selectedUnitId].projectileArcHeight = v;
                              })
                            }
                          />
                          <label className="flex flex-col gap-1 text-[11px] text-[#C8B99B]">
                            <span>ტრაექტორიის სტილი</span>
                            <select
                              value={selectedUnit.projectileStyle ?? 'arc'}
                              onChange={(e) => {
                                const style = e.target.value === 'flat' ? 'flat' : 'arc';
                                updateDraft((d) => {
                                  d.units[selectedUnitId].projectileStyle = style;
                                });
                              }}
                              className="px-2 py-1.5 bg-[#120F0C] border border-[#5A4228] text-[#F4E9D2] text-xs"
                            >
                              <option value="arc">პარაბოლური რკალი (გალავანზე გადატარება)</option>
                              <option value="flat">სწორი გამჭოლი (კედელი ბლოკავს)</option>
                            </select>
                          </label>
                        </>
                      )}
                      <NumberField
                        label="წვრთნის დრო (წმ)"
                        value={selectedUnit.trainTimeSec}
                        min={1}
                        max={180}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].trainTimeSec = v;
                          })
                        }
                      />
                      <NumberField
                        label="საჭირო შენობის დონე"
                        value={selectedUnit.requiredBuildingLevel}
                        min={1}
                        max={10}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].requiredBuildingLevel = v;
                          })
                        }
                      />
                      <NumberField
                        label="ტვირთამწეობა"
                        value={selectedUnit.carryCapacity}
                        min={0}
                        max={500}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].carryCapacity = v;
                          })
                        }
                      />
                      <NumberField
                        label="მოპოვების ციკლი (წმ)"
                        value={selectedUnit.gatherCycleSec}
                        step={0.1}
                        min={0.5}
                        max={30}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].gatherCycleSec = v;
                          })
                        }
                      />
                      <NumberField
                        label="მაქს. რაოდენობა (ლიმიტი)"
                        value={draft.limits.maxUnitCounts[selectedUnitId] ?? 40}
                        min={0}
                        max={9999}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.limits.maxUnitCounts[selectedUnitId] = v;
                          })
                        }
                      />
                      <NumberField
                        label="სპლეშ რადიუსი (უჯრა)"
                        value={selectedUnit.splashRadius ?? 0}
                        min={0}
                        max={10}
                        step={0.1}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].splashRadius = v;
                          })
                        }
                      />
                      <NumberField
                        label="შენობებზე მამრავლი (×)"
                        value={selectedUnit.buildingDamageMultiplier ?? 1}
                        min={0.5}
                        max={20}
                        step={0.1}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].buildingDamageMultiplier = v;
                          })
                        }
                      />
                      <NumberField
                        label="ბონუსი მხედრობაზე (+შეტევა)"
                        value={selectedUnit.vsCavalryAttackAdd ?? 0}
                        min={0}
                        max={200}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].vsCavalryAttackAdd = v;
                          })
                        }
                      />
                      <NumberField
                        label="მაღლობის მამრავლი (×)"
                        value={selectedUnit.highGroundDamageMult ?? 1}
                        min={1}
                        max={5}
                        step={0.05}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].highGroundDamageMult = v;
                          })
                        }
                      />
                      <NumberField
                        label="აბჯარგამტანობა (0–1)"
                        value={selectedUnit.armorPiercing ?? 0}
                        min={0}
                        max={1}
                        step={0.05}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[selectedUnitId].armorPiercing = v;
                          })
                        }
                      />
                    </div>

                    {/* Upkeep & Artillery Ammo */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#DAC8A8]/10">
                      <NumberField
                        label="შენახვა: საკვები/წმ"
                        value={selectedUnit.upkeepPerSec?.food ?? 0}
                        min={0}
                        max={50}
                        step={0.05}
                        onChange={(v) =>
                          updateDraft((d) => {
                            const u = d.units[selectedUnitId];
                            u.upkeepPerSec = { ...(u.upkeepPerSec ?? {}), food: v };
                          })
                        }
                      />
                      <NumberField
                        label="შენახვა: ოქრო/წმ"
                        value={selectedUnit.upkeepPerSec?.gold ?? 0}
                        min={0}
                        max={50}
                        step={0.05}
                        onChange={(v) =>
                          updateDraft((d) => {
                            const u = d.units[selectedUnitId];
                            u.upkeepPerSec = { ...(u.upkeepPerSec ?? {}), gold: v };
                          })
                        }
                      />
                      <NumberField
                        label="ტყვია-წამალი: რკინა/გასროლა"
                        value={selectedUnit.ammoCostPerShot?.iron ?? 0}
                        min={0}
                        max={200}
                        step={1}
                        onChange={(v) =>
                          updateDraft((d) => {
                            const u = d.units[selectedUnitId];
                            u.ammoCostPerShot = { ...(u.ammoCostPerShot ?? {}), iron: v };
                          })
                        }
                      />
                      <NumberField
                        label="ტყვია-წამალი: ნახშირი/გასროლა"
                        value={selectedUnit.ammoCostPerShot?.coal ?? 0}
                        min={0}
                        max={200}
                        step={1}
                        onChange={(v) =>
                          updateDraft((d) => {
                            const u = d.units[selectedUnitId];
                            u.ammoCostPerShot = { ...(u.ammoCostPerShot ?? {}), coal: v };
                          })
                        }
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
                      <label className="inline-flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-xs text-[#D6C9B4] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedUnit.canBuild)}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.units[selectedUnitId].canBuild = e.target.checked;
                            })
                          }
                          className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                        />
                        <span>მშენებლობა / მოპოვება (გლეხი)</span>
                      </label>

                      <label className="inline-flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-xs text-[#D6C9B4] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedUnit.fireWhileMoving)}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.units[selectedUnitId].fireWhileMoving = e.target.checked;
                            })
                          }
                          className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                        />
                        <span>სროლა მოძრაობისას</span>
                      </label>

                      <label className="inline-flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-xs text-[#D6C9B4] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedUnit.capturableWhenUnguarded)}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.units[selectedUnitId].capturableWhenUnguarded = e.target.checked;
                            })
                          }
                          className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                        />
                        <span>დატყვევებადი დაუცველობისას</span>
                      </label>

                      <label className="inline-flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-xs text-[#D6C9B4] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedUnit.isHeavyArtillery)}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.units[selectedUnitId].isHeavyArtillery = e.target.checked;
                            })
                          }
                          className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                        />
                        <span>მძიმე არტილერია (ხის ხიდზე დაბლოკილი)</span>
                      </label>

                      <label className="inline-flex items-center gap-2.5 min-h-[44px] md:min-h-0 text-xs text-[#D6C9B4] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedUnit.isMounted)}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.units[selectedUnitId].isMounted = e.target.checked;
                            })
                          }
                          className="w-4 h-4 accent-[#C89B3C] cursor-pointer"
                        />
                        <span>ცხენოსანი / მხედრობა</span>
                      </label>
                    </div>
                  </div>

                  <div className="border-t border-[#DAC8A8]/12 pt-5 space-y-3">
                    <div className="text-xs font-semibold text-[#C89B3C]">
                      წვრთნის ღირებულება (6 რესურსი)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                      {RESOURCE_IDS.map((rid) => (
                        <NumberField
                          key={rid}
                          label={draft.resources[rid].name}
                          value={selectedUnit.cost[rid]}
                          min={0}
                          max={10000}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.units[selectedUnitId].cost[rid] = v;
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[#DAC8A8]/12 pt-5 space-y-3">
                    <div className="text-xs font-semibold text-[#C89B3C]">
                      რომელ შენობებში იწვრთნება
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {buildingIds.map((bId) => {
                        const b = draft.buildings[bId];
                        const trains = b.trainsUnits.includes(selectedUnitId);
                        return (
                          <button
                            key={bId}
                            type="button"
                            onClick={() =>
                              updateDraft((d) => {
                                const list = d.buildings[bId].trainsUnits;
                                if (list.includes(selectedUnitId)) {
                                  d.buildings[bId].trainsUnits = list.filter(
                                    (x) => x !== selectedUnitId,
                                  );
                                } else {
                                  d.buildings[bId].trainsUnits = [
                                    ...list,
                                    selectedUnitId,
                                  ];
                                }
                              })
                            }
                            className={`min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 rounded border text-xs cursor-pointer transition-colors ${
                              trains
                                ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8] font-semibold'
                                : 'bg-[#14120F] border-[#DAC8A8]/12 text-[#8E8270] hover:text-[#D6C9B4]'
                            }`}
                          >
                            {trains ? '✓ ' : ''}
                            {b.shortName}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-[#DAC8A8]/12 pt-5 space-y-3">
                    <div>
                      <div className="text-xs font-semibold text-[#C89B3C]">
                        წვრთნის დამატებითი მოთხოვნები (პირობები)
                      </div>
                      <div className="text-[11px] text-[#8E8270]">
                        აუცილებელი შენობა (დონით) ან გამოკვლეული ტექნოლოგია ამ იუნიტის გასახსნელად.
                      </div>
                    </div>
                    <PrerequisiteEditor
                      rules={selectedUnit.requirements ?? []}
                      buildings={draft.buildings}
                      technologies={draft.technologies ?? {}}
                      onChange={(nextRules) =>
                        updateDraft((d) => {
                          d.units[selectedUnitId].requirements = nextRules;
                        })
                      }
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        )}

        {/* TAB: INVENTIONS / TECHNOLOGIES (Dynamic Create/Delete + Button List -> Full Card) */}
        {paramSection === 'technologies' && (
          <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
            <div className="hidden md:flex w-full md:w-[270px] shrink-0 border-b md:border-b-0 md:border-r border-[#DAC8A8]/15 bg-[#171411] flex-col overflow-hidden">
              <div className="p-3 border-b border-[#DAC8A8]/12 space-y-2">
                <button
                  type="button"
                  onClick={() =>
                    handleCreateTech(
                      techBuildingFilter !== 'all'
                        ? techBuildingFilter
                        : undefined,
                    )
                  }
                  className="w-full py-2 px-3 rounded bg-[#C89B3C] hover:bg-[#D9AC4A] text-[#1A1612] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>ახალი გამოგონება</span>
                </button>
                <select
                  value={techBuildingFilter}
                  onChange={(e) => setTechBuildingFilter(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-xs text-[#D6C9B4] focus:outline-none focus:border-[#C89B3C]"
                >
                  <option value="all">ყველა შენობა ({allTechIds.length})</option>
                  {buildingIds.map((bId) => (
                    <option key={bId} value={bId}>
                      {draft.buildings[bId].shortName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {filteredTechIds.length === 0 ? (
                  <div className="text-xs text-[#8E8270] py-2">
                    გამოგონებები არ მოიძებნა.
                  </div>
                ) : (
                  filteredTechIds.map((tId) => {
                    const tech = draft.technologies[tId];
                    const hostName =
                      draft.buildings[tech.buildingModuleId]?.shortName ??
                      tech.buildingModuleId;
                    const active = selectedTechId === tId;
                    return (
                      <button
                        key={tId}
                        type="button"
                        onClick={() => setSelectedTechId(tId)}
                        className={`w-full px-3 py-2 rounded border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                          active
                            ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8]'
                            : 'bg-[#1D1915] border-[#DAC8A8]/12 text-[#B8AA92] hover:text-[#F2E9D8] hover:border-[#DAC8A8]/30'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UniversalTechIcon
                            techId={tech.id}
                            effectKind={tech.effectKind}
                            className="w-7 h-7 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-semibold truncate">
                              {tech.name}
                            </div>
                            <div className="text-[10px] text-[#8E8270] truncate">
                              {hostName} · დონე {tech.requiredBuildingLevel}+
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-3.5 h-3.5 text-[#8E8270] shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#1B1814]">
              {selectedTech ? (
                <div className="max-w-4xl space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <UniversalTechIcon
                        techId={selectedTech.id}
                        effectKind={selectedTech.effectKind}
                        className="w-11 h-11 shrink-0"
                      />
                      <div>
                        <h2 className="font-display text-lg font-bold text-[#F2E9D8]">
                          {selectedTech.name}
                        </h2>
                        <p className="text-xs text-[#A89B86] mt-0.5 font-numeric tabular-nums">
                          იდენტიფიკატორი: {selectedTechId} · ყველა ფრაქციისთვის საერთო
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        handleDeleteTech(
                          selectedTechId,
                          currentMobileStep.screen === 'tech_detail',
                        )
                      }
                      className="min-h-[44px] md:min-h-0 inline-flex items-center gap-1.5 px-3 py-2 md:py-1.5 rounded bg-[#3A1C1C] hover:bg-[#522424] border border-[#EF4444]/40 text-xs font-semibold text-[#FCA5A5] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>გამოგონების წაშლა</span>
                    </button>
                  </div>

                  <div className="border-t border-[#DAC8A8]/12 pt-5 space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <TextField
                        label="გამოგონების დასახელება"
                        value={selectedTech.name}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.technologies[selectedTechId].name = v;
                          })
                        }
                      />
                      <label className="block space-y-1">
                        <span className="block text-[11px] text-[#B8AA92]">
                          მასპინძელი შენობა (სად იკვლევა)
                        </span>
                        <select
                          value={selectedTech.buildingModuleId}
                          onChange={(e) => {
                            const nextBId = e.target.value;
                            updateDraft((d) => {
                              d.technologies[selectedTechId].buildingModuleId =
                                nextBId;
                            });
                          }}
                          className="w-full min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-sm md:text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
                        >
                          {buildingIds.map((bId) => (
                            <option key={bId} value={bId}>
                              {draft.buildings[bId].shortName} ({bId})
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <TextAreaField
                      label="აღწერა"
                      value={selectedTech.description}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.technologies[selectedTechId].description = v;
                        })
                      }
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                      <label className="block space-y-1 md:col-span-2">
                        <span className="block text-[11px] text-[#B8AA92]">
                          მოქმედების ტიპი (ეფექტი)
                        </span>
                        <select
                          value={selectedTech.effectKind}
                          onChange={(e) => {
                            const nextKind = e.target
                              .value as TechnologyEffectKind;
                            updateDraft((d) => {
                              d.technologies[selectedTechId].effectKind =
                                nextKind;
                            });
                          }}
                          className="w-full min-h-[44px] md:min-h-0 px-3 md:px-2.5 py-2 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-sm md:text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
                        >
                          {(
                            Object.keys(
                              TECH_EFFECT_LABELS,
                            ) as TechnologyEffectKind[]
                          ).map((k) => (
                            <option key={k} value={k}>
                              {TECH_EFFECT_LABELS[k].label}
                            </option>
                          ))}
                        </select>
                      </label>

                      <NumberField
                        label={`მნიშვნელობა (${
                          TECH_EFFECT_LABELS[selectedTech.effectKind]?.suffix ||
                          'ერთ.'
                        })`}
                        value={selectedTech.value}
                        min={0}
                        max={500}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.technologies[selectedTechId].value = v;
                          })
                        }
                      />

                      <NumberField
                        label="კვლევის დრო (წმ)"
                        value={selectedTech.researchTimeSec}
                        min={2}
                        max={300}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.technologies[selectedTechId].researchTimeSec = v;
                          })
                        }
                      />
                    </div>

                    <div className="max-w-xs">
                      <NumberField
                        label="შენობის მინიმალური დონე კვლევისთვის"
                        value={selectedTech.requiredBuildingLevel}
                        min={1}
                        max={10}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.technologies[
                              selectedTechId
                            ].requiredBuildingLevel = v;
                          })
                        }
                      />
                    </div>
                  </div>

                  <div className="border-t border-[#DAC8A8]/12 pt-5 space-y-3">
                    <div className="text-xs font-semibold text-[#C89B3C]">
                      კვლევის ღირებულება (6 რესურსი)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                      {RESOURCE_IDS.map((rid) => (
                        <NumberField
                          key={rid}
                          label={draft.resources[rid].name}
                          value={selectedTech.cost[rid]}
                          min={0}
                          max={20000}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.technologies[selectedTechId].cost[rid] = v;
                            })
                          }
                        />
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[#DAC8A8]/12 pt-5 space-y-3">
                    <div>
                      <div className="text-xs font-semibold text-[#C89B3C]">
                        კვლევის დამატებითი მოთხოვნები (პირობები)
                      </div>
                      <div className="text-[11px] text-[#8E8270]">
                        აუცილებელი სხვა შენობა (დონით) ან წინამორბედი გამოგონება.
                      </div>
                    </div>
                    <PrerequisiteEditor
                      rules={selectedTech.requirements ?? []}
                      buildings={draft.buildings}
                      technologies={draft.technologies ?? {}}
                      excludeTechId={selectedTechId}
                      onChange={(nextRules) =>
                        updateDraft((d) => {
                          d.technologies[selectedTechId].requirements =
                            nextRules;
                        })
                      }
                    />
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[#8E8270]">
                  აირჩიეთ გამოგონება მარცხენა სიიდან ან დაამატეთ ახალი.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB: MODIFIERS */}
        {paramSection === 'modifiers' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-[#1B1814] md:bg-transparent">
            <div className="max-w-4xl mx-auto space-y-5">
              <div className="hidden md:block">
                <h2 className="font-display text-base font-bold text-[#C89B3C]">
                  ეკონომიკური და საბრძოლო პროცენტები
                </h2>
                <p className="text-xs text-[#A89B86] mt-0.5">
                  საბრძოლო გაძლიერებები ირთვება მხოლოდ გამოკვლეული გამოგონებებით („გამოგონებები“ განყოფილებიდან).
                </p>
              </div>
              <div className="md:border-t md:border-[#DAC8A8]/12 md:pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <NumberField
                  label="დამატებითი გლეხის მშენებლობის აჩქარება (%)"
                  value={draft.modifiers.extraWorkerBuildSpeedPercent}
                  min={0}
                  max={200}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.extraWorkerBuildSpeedPercent = v;
                    })
                  }
                />
                <NumberField
                  label="მაღაროს ბონუსი საბადოზე (%)"
                  value={draft.modifiers.mineOnDepositBonusPercent}
                  min={0}
                  max={300}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.mineOnDepositBonusPercent = v;
                    })
                  }
                />
                <NumberField
                  label="შახტის ინდივიდუალური დონის ბონუსი (%/დონე)"
                  value={draft.modifiers.mineOutputBonusPerLevelPercent ?? 50}
                  min={0}
                  max={300}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.mineOutputBonusPerLevelPercent = v;
                    })
                  }
                />
                <NumberField
                  label="ფერმის ბონუსი დარბაზთან (%)"
                  value={draft.modifiers.farmAdjacentHallBonusPercent}
                  min={0}
                  max={200}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.farmAdjacentHallBonusPercent = v;
                    })
                  }
                />
                <NumberField
                  label="დაცვის შემცირება ქულაზე (%)"
                  value={draft.modifiers.defenseMitigationPercentPerPoint}
                  min={0}
                  max={20}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.defenseMitigationPercentPerPoint = v;
                    })
                  }
                />
                <NumberField
                  label="დაცვის მაქს. შემცირება (%)"
                  value={draft.modifiers.maxDefenseMitigationPercent}
                  min={0}
                  max={95}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.maxDefenseMitigationPercent = v;
                    })
                  }
                />
                <NumberField
                  label="მრავალი შენობის გაძვირება (%)"
                  value={draft.modifiers.bulkBuildingCostIncreasePercent}
                  min={0}
                  max={100}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.bulkBuildingCostIncreasePercent = v;
                    })
                  }
                />
                <NumberField
                  label="დარბაზის შეგროვების ბონუსი (%)"
                  value={draft.modifiers.gatherVillageBonusPercent}
                  min={0}
                  max={200}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.gatherVillageBonusPercent = v;
                    })
                  }
                />
                <NumberField
                  label="დანგრევის დაბრუნების წილი (0–1)"
                  value={draft.modifiers.demolishRefundRatio ?? 0.5}
                  min={0}
                  max={1}
                  step={0.05}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.demolishRefundRatio = v;
                    })
                  }
                />
                <NumberField
                  label="შიმშილით HP კლება (HP/წმ)"
                  value={draft.modifiers.starvationHpLossPerSec ?? 5}
                  min={0}
                  max={100}
                  step={0.5}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.starvationHpLossPerSec = v;
                    })
                  }
                />
                <NumberField
                  label="გაკოტრების შეტევის ჯარიმა (0–1)"
                  value={draft.modifiers.bankruptcyAttackPenalty ?? 0.5}
                  min={0}
                  max={0.95}
                  step={0.05}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.bankruptcyAttackPenalty = v;
                    })
                  }
                />
                <NumberField
                  label="ბაზრის საბაზო საკომისიო (%)"
                  value={draft.modifiers.marketBaseFeePercent ?? 20}
                  min={0}
                  max={80}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.marketBaseFeePercent = v;
                    })
                  }
                />
                <NumberField
                  label="ბაზრის ფასის ძვრა (100 ერთეულზე)"
                  value={draft.modifiers.marketPriceShiftPer100 ?? 0.05}
                  min={0}
                  max={1}
                  step={0.01}
                  onChange={(v) =>
                    updateDraft((d) => {
                      d.modifiers.marketPriceShiftPer100 = v;
                    })
                  }
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Sticky Bottom Save CTA */}
      <footer className="md:hidden px-3 py-2 border-t border-[#DAC8A8]/18 bg-[#171411] shrink-0">
        <button
          type="button"
          disabled={savingBusy}
          onClick={() => void handleSaveParams()}
          className="w-full min-h-[44px] py-2.5 px-4 rounded bg-[#9E2A2B] hover:bg-[#B43435] active:bg-[#B43435] disabled:opacity-60 text-[#F2E9D8] text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Save className="w-4 h-4" />
          <span>
            {savingBusy
              ? 'ინახება...'
              : dirty
                ? 'შენახვა და გამოყენება*'
                : 'შენახვა და გამოყენება'}
          </span>
        </button>
      </footer>

      {/* Desktop Bottom Save & Utility Action Bar */}
      <footer className="hidden md:flex px-4 py-3 border-t border-[#DAC8A8]/18 bg-[#171411] flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="py-1.5 px-3 rounded bg-[#24201B] hover:bg-[#322C25] border border-[#DAC8A8]/15 text-xs text-[#B8AA92] hover:text-[#F2E9D8] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>საწყისზე დაბრუნება</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadJson}
            className="py-1.5 px-3 rounded bg-[#24201B] hover:bg-[#322C25] border border-[#DAC8A8]/15 text-xs text-[#B8AA92] hover:text-[#F2E9D8] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>JSON გადმოწერა</span>
          </button>
        </div>

        <button
          type="button"
          disabled={savingBusy}
          onClick={() => void handleSaveParams()}
          className="py-2 px-5 rounded bg-[#9E2A2B] hover:bg-[#B43435] disabled:opacity-60 text-[#F2E9D8] text-xs font-bold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Save className="w-4 h-4" />
          <span>
            {savingBusy
              ? 'ინახება...'
              : dirty
                ? 'შენახვა და გამოყენება*'
                : 'შენახვა და გამოყენება'}
          </span>
        </button>
      </footer>
    </section>
  );
};

// ============================================================================
// DYNAMIC PREREQUISITE RULE BUILDER (Buildings w/ minLevel OR Technologies)
// ============================================================================
const PrerequisiteEditor: React.FC<{
  rules: PrerequisiteRule[];
  buildings: GameParameters['buildings'];
  technologies: GameParameters['technologies'];
  excludeBuildingId?: string;
  excludeTechId?: string;
  onChange: (next: PrerequisiteRule[]) => void;
}> = ({
  rules,
  buildings,
  technologies,
  excludeBuildingId,
  excludeTechId,
  onChange,
}) => {
  const availableBuildings = Object.keys(buildings).filter(
    (id) => id !== excludeBuildingId,
  );
  const availableTechs = Object.keys(technologies ?? {}).filter(
    (id) => id !== excludeTechId,
  );

  const addBuildingRule = () => {
    const firstB = availableBuildings[0];
    if (!firstB) return;
    onChange([...rules, { kind: 'building', buildingId: firstB, minLevel: 1 }]);
  };

  const addTechRule = () => {
    const firstT = availableTechs[0];
    if (!firstT) return;
    onChange([...rules, { kind: 'tech', techId: firstT }]);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={availableBuildings.length === 0}
          onClick={addBuildingRule}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-2 md:px-2.5 md:py-1 rounded bg-[#24201B] hover:bg-[#322C25] border border-[#DAC8A8]/18 text-xs md:text-[11px] font-semibold text-[#D6C9B4] cursor-pointer disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#C89B3C]" />
          <span>შენობის მოთხოვნა</span>
        </button>
        <button
          type="button"
          disabled={availableTechs.length === 0}
          onClick={addTechRule}
          className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3 py-2 md:px-2.5 md:py-1 rounded bg-[#24201B] hover:bg-[#322C25] border border-[#DAC8A8]/18 text-xs md:text-[11px] font-semibold text-[#D6C9B4] cursor-pointer disabled:opacity-40"
        >
          <Plus className="w-3.5 h-3.5 md:w-3 md:h-3 text-[#C89B3C]" />
          <span>გამოგონების მოთხოვნა</span>
        </button>
      </div>

      {rules.length === 0 ? (
        <div className="text-xs md:text-[11px] text-[#8E8270]">
          დამატებითი მოთხოვნები მითითებული არ არის.
        </div>
      ) : (
        <div className="space-y-2 md:space-y-1.5">
          {rules.map((rule, idx) => (
            <div
              key={idx}
              className="flex flex-wrap items-center gap-2 py-2 px-2.5 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/14"
            >
              <Lock className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
              {rule.kind === 'building' ? (
                <>
                  <span className="text-[11px] text-[#A89B86] shrink-0">
                    შენობა:
                  </span>
                  <select
                    value={rule.buildingId}
                    onChange={(e) => {
                      const next = [...rules];
                      next[idx] = {
                        kind: 'building',
                        buildingId: e.target.value,
                        minLevel: rule.minLevel,
                      };
                      onChange(next);
                    }}
                    className="flex-1 min-w-[140px] min-h-[44px] md:min-h-0 px-2.5 py-2 md:px-2 md:py-1 rounded bg-[#1B1814] border border-[#DAC8A8]/18 text-sm md:text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
                  >
                    {availableBuildings.map((bId) => (
                      <option key={bId} value={bId}>
                        {buildings[bId].shortName}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11px] text-[#A89B86] shrink-0">
                    მინ. დონე:
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={rule.minLevel}
                    onChange={(e) => {
                      const lvl = Math.max(
                        1,
                        Math.min(10, Math.round(Number(e.target.value) || 1)),
                      );
                      const next = [...rules];
                      next[idx] = {
                        kind: 'building',
                        buildingId: rule.buildingId,
                        minLevel: lvl,
                      };
                      onChange(next);
                    }}
                    className="w-20 md:w-16 min-h-[44px] md:min-h-0 px-2.5 py-2 md:px-2 md:py-1 rounded bg-[#1B1814] border border-[#DAC8A8]/18 text-sm md:text-xs font-numeric tabular-nums text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
                  />
                </>
              ) : (
                <>
                  <span className="text-[11px] text-[#A89B86] shrink-0">
                    გამოგონება:
                  </span>
                  <select
                    value={rule.techId}
                    onChange={(e) => {
                      const next = [...rules];
                      next[idx] = {
                        kind: 'tech',
                        techId: e.target.value,
                      };
                      onChange(next);
                    }}
                    className="flex-1 min-w-[150px] min-h-[44px] md:min-h-0 px-2.5 py-2 md:px-2 md:py-1 rounded bg-[#1B1814] border border-[#DAC8A8]/18 text-sm md:text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
                  >
                    {availableTechs.map((tId) => (
                      <option key={tId} value={tId}>
                        {technologies[tId].name}
                      </option>
                    ))}
                  </select>
                </>
              )}
              <button
                type="button"
                onClick={() => onChange(rules.filter((_, i) => i !== idx))}
                title="მოთხოვნის წაშლა"
                className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 flex items-center justify-center p-1 text-[#8E8270] hover:text-[#EF4444] cursor-pointer ml-auto"
              >
                <Trash2 className="w-4 h-4 md:w-3.5 md:h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const NumberField: React.FC<{
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
}> = ({ label, value, min, max, step = 1, onChange }) => (
  <label className="block space-y-1">
    <span className="block text-[11px] text-[#B8AA92] truncate">{label}</span>
    <input
      type="number"
      value={value}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const parsed = Number(e.target.value);
        if (Number.isFinite(parsed)) {
          onChange(parsed);
        }
      }}
      className="w-full min-h-[44px] md:min-h-0 px-3 py-2 md:px-2.5 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-sm md:text-xs font-numeric tabular-nums text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
    />
  </label>
);

const TextField: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
}> = ({ label, value, onChange }) => (
  <label className="block space-y-1">
    <span className="block text-[11px] text-[#B8AA92] truncate">{label}</span>
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full min-h-[44px] md:min-h-0 px-3 py-2 md:px-2.5 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-sm md:text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
    />
  </label>
);

const TextAreaField: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
}> = ({ label, value, onChange }) => (
  <label className="block space-y-1">
    <span className="block text-[11px] text-[#B8AA92] truncate">{label}</span>
    <textarea
      rows={2}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full min-h-[72px] md:min-h-0 px-3 py-2 md:px-2.5 md:py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-sm md:text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C] resize-y"
    />
  </label>
);
