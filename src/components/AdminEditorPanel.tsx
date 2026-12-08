import React, { useEffect, useState } from 'react';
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
} from 'lucide-react';
import {
  GameParameters,
  PermanentMapElement,
  RESOURCE_IDS,
  TERRAIN_TYPES,
  TerrainType,
  WorkerGender,
} from '../core/types.ts';
import { EntityRegistry } from '../core/registry/entityRegistry.ts';
import { getDefaultParameters } from '../core/parameters.ts';

export type EditorToolMode = 'place_entity' | 'paint_terrain' | 'delete_entity';

export interface EditorSelectionState {
  tool: EditorToolMode;
  moduleId: string;
  entityType: 'building' | 'unit';
  faction: 'enemy' | 'ally' | 'neutral' | 'admin';
  gender: WorkerGender;
  terrain: TerrainType;
}

interface AdminEditorPanelProps {
  parameters: GameParameters;
  permanentElements: PermanentMapElement[];
  editorState: EditorSelectionState;
  savingBusy: boolean;
  onChangeEditorState: (next: EditorSelectionState) => void;
  onDeletePermanentElement: (elementId: string) => Promise<void>;
  onSaveParameters: (nextParams: GameParameters) => Promise<void>;
  onRegenerateMap?: (nextParams: GameParameters, newSeed?: number) => Promise<void>;
  onResetMySession: () => void;
  onCheckAssetUpdates?: () => Promise<void>;
  onOpenStorageManager?: () => void;
  syncingAssets?: boolean;
  onClose?: () => void;
}

export const AdminEditorPanel: React.FC<AdminEditorPanelProps> = ({
  parameters,
  permanentElements,
  editorState,
  savingBusy,
  onChangeEditorState,
  onDeletePermanentElement,
  onSaveParameters,
  onRegenerateMap,
  onResetMySession,
  onCheckAssetUpdates,
  onOpenStorageManager,
  syncingAssets = false,
  onClose,
}) => {
  const [tab, setTab] = useState<'map' | 'params'>('map');
  const [paramSection, setParamSection] = useState<
    'general' | 'mapgen' | 'resources' | 'buildings' | 'units' | 'technologies' | 'modifiers'
  >('general');
  const [draft, setDraft] = useState<GameParameters>(() =>
    JSON.parse(JSON.stringify(parameters)),
  );
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (!dirty) {
      setDraft(JSON.parse(JSON.stringify(parameters)));
    }
  }, [parameters, dirty]);

  const updateDraft = (updater: (next: GameParameters) => void) => {
    setDraft((prev) => {
      const clone: GameParameters = JSON.parse(JSON.stringify(prev));
      updater(clone);
      return clone;
    });
    setDirty(true);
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

  const allBuildings = EntityRegistry.listBuildings();
  const allUnits = EntityRegistry.listUnits();

  return (
    <aside className="w-full lg:w-[390px] shrink-0 h-full bg-[#24201B] border-l border-[#C89B3C]/30 flex flex-col overflow-hidden">
      {/* Admin top tab switcher */}
      <div className="p-3 border-b border-[#DAC8A8]/15 bg-[#1D1915] space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-display text-sm font-bold text-[#C89B3C]">
            ადმინ-რედაქტორი
          </span>
          <div className="flex items-center gap-1.5">
            {onOpenStorageManager && (
              <button
                type="button"
                onClick={onOpenStorageManager}
                title="ლოკალური OPFS დისკის საცავის მართვა"
                className="inline-flex items-center gap-1 py-1 px-2 rounded bg-[#2E2923] hover:bg-[#3A342C] text-[11px] text-[#D6C9B4] hover:text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap"
              >
                <HardDrive className="w-3 h-3 text-[#C89B3C] shrink-0" />
                <span>დისკი</span>
              </button>
            )}
            {onCheckAssetUpdates ? (
              <button
                type="button"
                disabled={syncingAssets}
                onClick={() => void onCheckAssetUpdates()}
                title="ლოკალური რესურსებისა და ქეშის განახლება"
                className="inline-flex items-center gap-1 py-1 px-2 rounded bg-[#2E2923] hover:bg-[#3A342C] text-[11px] text-[#C89B3C] hover:text-[#F2E9D8] transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3 h-3 shrink-0 ${syncingAssets ? 'animate-spin' : ''}`}
                />
                <span>{syncingAssets ? 'განახლება...' : 'განახლება'}</span>
              </button>
            ) : (
              <span className="text-[11px] text-[#B8AA92]">მუდმივი შენახვა</span>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                title="რუკაზე დაბრუნება"
                className="lg:hidden p-1.5 rounded text-[#B8AA92] hover:text-[#F2E9D8] hover:bg-[#2E2923] transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-[#161310] p-1 rounded">
          <button
            type="button"
            onClick={() => setTab('map')}
            className={`py-1.5 px-2 text-xs font-semibold rounded flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'map'
                ? 'bg-[#C89B3C] text-[#1A1612]'
                : 'text-[#B8AA92] hover:text-[#F2E9D8]'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>რუკის რედაქტორი</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('params')}
            className={`py-1.5 px-2 text-xs font-semibold rounded flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
              tab === 'params'
                ? 'bg-[#C89B3C] text-[#1A1612]'
                : 'text-[#B8AA92] hover:text-[#F2E9D8]'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>პარამეტრები</span>
          </button>
        </div>
      </div>

      {/* TAB 1: MAP EDITOR */}
      {tab === 'map' && (
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Tool selection */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() =>
                onChangeEditorState({ ...editorState, tool: 'place_entity' })
              }
              className={`py-2 px-2 text-xs font-semibold rounded border transition-colors whitespace-nowrap cursor-pointer ${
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
              className={`py-2 px-2 text-xs font-semibold rounded border flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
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
              className={`py-2 px-2 text-xs font-semibold rounded border flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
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
              {/* Faction picker */}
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
                      className={`py-1.5 px-2 text-xs rounded border cursor-pointer transition-colors whitespace-nowrap ${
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

              {/* Buildings palette */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#B8AA92]">
                  შენობების მოდულები
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {allBuildings.map((b) => {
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
                        className={`p-2 text-left text-xs rounded border cursor-pointer transition-colors ${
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

              {/* Units palette */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#B8AA92]">
                  იუნიტების მოდულები
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {allUnits.map((u) => {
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
                        className={`p-2 text-left text-xs rounded border cursor-pointer transition-colors ${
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

              {/* Gender selector when placing worker */}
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
                          className={`py-1.5 text-xs rounded border cursor-pointer ${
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
                      className={`w-full p-2.5 text-left rounded border text-xs cursor-pointer transition-colors ${
                        editorState.terrain === tId
                          ? 'bg-[#362E24] border-[#C89B3C] text-[#F2E9D8]'
                          : 'bg-[#1E1B17] border-[#DAC8A8]/12 text-[#B8AA92]'
                      }`}
                    >
                      <div className="font-semibold">{t.name}</div>
                      <div className="text-[11px] text-[#8E8270] font-numeric mt-0.5">
                        სიჩქარე {t.speedModifierPercent}% · დაცვა +
                        {t.defenseModifierPercent}%
                        {t.gatherResource
                          ? ` · ${parameters.resources[t.gatherResource].name} +${t.gatherAmount}`
                          : tId === 'gold_deposit'
                            ? ' · მხოლოდ ოქროს მაღარო'
                            : tId === 'coal_deposit'
                              ? ' · მხოლოდ ნახშირის მაღარო'
                              : tId === 'iron_deposit'
                                ? ' · მხოლოდ რკინის მაღარო'
                                : ''}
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

          {/* Persisted Permanent Elements List */}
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
                        className="p-1 text-[#B8AA92] hover:text-[#EF4444] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Admin test reset helper */}
          <div className="pt-3 border-t border-[#DAC8A8]/15">
            <button
              type="button"
              onClick={onResetMySession}
              className="w-full py-2 px-3 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#DAC8A8]/18 text-xs text-[#F2E9D8] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#C89B3C]" />
              <span>ჩემი სესიის განულება (0 შენობა, {parameters.general.startingWorkersCount} გლეხი)</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: LIVE GAME PARAMETERS EDITOR */}
      {tab === 'params' && (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Sub-section bar */}
          <div className="px-3 py-2 border-b border-[#DAC8A8]/12 flex items-center gap-1 overflow-x-auto bg-[#1E1B17]">
            {(
              [
                { id: 'general', label: 'ლიმიტები' },
                { id: 'mapgen', label: 'რუკა / გენერაცია' },
                { id: 'resources', label: 'რესურსები' },
                { id: 'buildings', label: 'შენობები' },
                { id: 'units', label: 'იუნიტები' },
                { id: 'technologies', label: 'გამოგონებები' },
                { id: 'modifiers', label: 'პროცენტები' },
              ] as const
            ).map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => setParamSection(sec.id)}
                className={`px-2.5 py-1 text-[11px] font-semibold rounded whitespace-nowrap cursor-pointer transition-colors ${
                  paramSection === sec.id
                    ? 'bg-[#2E2923] text-[#C89B3C]'
                    : 'text-[#B8AA92] hover:text-[#F2E9D8]'
                }`}
              >
                {sec.label}
              </button>
            ))}
          </div>

          {/* Parameter inputs */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {paramSection === 'general' && (
              <div className="space-y-3">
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
                  label="იუნიტების ზომის კოეფიციენტი"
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
                  label="იუნიტების მინ. დისტანცია (უჯრა)"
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
                  label="დარბაზში ჩაბარების დაყოვნება (წმ)"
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
                <div className="pt-2 border-t border-[#DAC8A8]/12 space-y-2">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    კამერის ზუმი და შენობების ფიზიკა
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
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
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <NumberField
                      label="შენობის კოლიზიის მასშტაბი"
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
                  </div>
                </div>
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

                <div className="pt-2 border-t border-[#DAC8A8]/12 space-y-2">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    დიპლომატიური ფერები (დროშები და ჩარჩოები)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { key: 'ownColor', label: 'საკუთარი' },
                        { key: 'allyColor', label: 'მოკავშირე' },
                        { key: 'enemyColor', label: 'მტერი' },
                        { key: 'neutralColor', label: 'ნეიტრალური' },
                      ] as const
                    ).map((item) => (
                      <label key={item.key} className="flex items-center justify-between gap-2 p-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/15 text-[11px] text-[#D6C9B4]">
                        <span>{item.label}</span>
                        <input
                          type="color"
                          value={draft.factions[item.key]}
                          onChange={(e) =>
                            updateDraft((d) => {
                              d.factions[item.key] = e.target.value;
                            })
                          }
                          className="w-6 h-5 bg-transparent cursor-pointer border-0"
                        />
                      </label>
                    ))}
                  </div>
                </div>

                <div className="pt-2 border-t border-[#DAC8A8]/12 space-y-2">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    მაქსიმალური რაოდენობა შენობების მიხედვით
                  </div>
                  {Object.keys(draft.buildings).map((bId) => (
                    <NumberField
                      key={bId}
                      label={draft.buildings[bId].shortName}
                      value={draft.limits.maxBuildingCounts[bId] ?? 10}
                      min={0}
                      max={100}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.limits.maxBuildingCounts[bId] = v;
                        })
                      }
                    />
                  ))}
                </div>

                <div className="pt-2 border-t border-[#DAC8A8]/12 space-y-2">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    მაქსიმალური რაოდენობა იუნიტების მიხედვით
                  </div>
                  {Object.keys(draft.units).map((uId) => (
                    <NumberField
                      key={uId}
                      label={draft.units[uId].name}
                      value={draft.limits.maxUnitCounts[uId] ?? 20}
                      min={0}
                      max={200}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.limits.maxUnitCounts[uId] = v;
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            )}

            {paramSection === 'mapgen' && draft.mapGeneration && (
              <div className="space-y-3.5">
                {/* Map Dimensions & Presets */}
                <div className="p-2.5 rounded bg-[#1B1814] border border-[#DAC8A8]/15 space-y-2">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    ლოკალური რუკის ზომა (უჯრები)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <NumberField
                      label="სიგანე (24–256)"
                      value={draft.general.mapWidth}
                      min={24}
                      max={256}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.general.mapWidth = Math.max(24, Math.min(256, Math.round(v)));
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
                          d.general.mapHeight = Math.max(24, Math.min(256, Math.round(v)));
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
                        className={`flex-1 py-1 rounded text-[11px] font-numeric font-semibold cursor-pointer border transition-colors ${
                          draft.general.mapWidth === sz && draft.general.mapHeight === sz
                            ? 'bg-[#C89B3C] text-[#1A1612] border-[#E5B942]'
                            : 'bg-[#24201B] text-[#B8AA92] border-[#DAC8A8]/15 hover:text-[#F2E9D8]'
                        }`}
                      >
                        {sz}×{sz}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Seed & Starter Clearing */}
                <div className="p-2.5 rounded bg-[#1B1814] border border-[#DAC8A8]/15 space-y-2">
                  <div className="text-xs font-semibold text-[#C89B3C]">
                    საწყისი Seed და ცენტრალური მოედანი
                  </div>
                  <div className="grid grid-cols-2 gap-2">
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
                          d.mapGeneration.starterClearingRadius = Math.max(5, Math.min(28, Math.round(v)));
                        })
                      }
                    />
                  </div>
                </div>

                {/* Forest Clusters Min-Max */}
                <div className="p-2.5 rounded bg-[#1B1814] border border-[#DAC8A8]/15 space-y-2">
                  <div className="text-xs font-semibold text-[#86EFAC]">
                    ტყის კორომები (რანდომ დიაპაზონი Min–Max)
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
                      label="ზომა Min (უჯრა)"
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
                      label="ზომა Max (უჯრა)"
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

                {/* Quarry Clusters Min-Max */}
                <div className="p-2.5 rounded bg-[#1B1814] border border-[#DAC8A8]/15 space-y-2">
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
                      label="ზომა Min (უჯრა)"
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
                      label="ზომა Max (უჯრა)"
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

                {/* Hill Clusters Min-Max */}
                <div className="p-2.5 rounded bg-[#1B1814] border border-[#DAC8A8]/15 space-y-2">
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

                {/* Ore Deposit Ranges (Gold / Iron / Coal) */}
                <div className="p-2.5 rounded bg-[#1B1814] border border-[#DAC8A8]/15 space-y-2">
                  <div className="text-xs font-semibold text-[#FACC15]">
                    მადნის საბადოების რაოდენობა (Min–Max)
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

                {/* Depletable Tile Reserves & Farm Exhaustion */}
                <div className="p-2.5 rounded bg-[#1B1814] border border-[#DAC8A8]/15 space-y-2">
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
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-[#DAC8A8]/10">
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
                      label="დრო (წმ)"
                      value={draft.mapGeneration.farmEconomy.reseedTimeSec}
                      min={1}
                      max={60}
                      onChange={(v) =>
                        updateDraft((d) => {
                          d.mapGeneration.farmEconomy.reseedTimeSec = v;
                        })
                      }
                    />
                    <NumberField
                      label="ძებნის ინტერვალი (წმ)"
                      value={draft.mapGeneration.farmEconomy.farmRetryIntervalSec ?? 5}
                      min={1}
                      max={60}
                      onChange={(v) =>
                        updateDraft((d) => {
                          if (!d.mapGeneration.farmEconomy) {
                            d.mapGeneration.farmEconomy = {} as any;
                          }
                          d.mapGeneration.farmEconomy.farmRetryIntervalSec = v;
                        })
                      }
                    />
                  </div>
                </div>

                {/* Regenerate Map Buttons */}
                {onRegenerateMap && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingBusy}
                      onClick={() => {
                        setDirty(false);
                        void onRegenerateMap(draft, draft.mapGeneration.seed);
                      }}
                      className="py-2 px-2.5 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#C89B3C]/45 text-xs font-semibold text-[#F7E7B8] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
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
                      className="py-2 px-2.5 rounded bg-[#9E2A2B] hover:bg-[#B83234] text-xs font-bold text-[#F2E9D8] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>ახალი რანდომ რუკა</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {paramSection === 'resources' && (
              <div className="space-y-3">
                <div className="text-[11px] text-[#B8AA92] leading-relaxed">
                  მოპოვების სიჩქარე (ერთ./წმ) ერთიანი წყაროა როგორც გლეხებისთვის (ხე, ქვა, ფერმა), ისე მაღაროსთვის (რკინა, ოქრო, ნახშირი).
                </div>
                {RESOURCE_IDS.map((resId) => {
                  const sourceHint =
                    resId === 'food'
                      ? 'გლეხები · ფერმა'
                      : resId === 'wood'
                        ? 'გლეხები · ტყე'
                        : resId === 'stone'
                          ? 'გლეხები · ქვის კარიერი'
                          : 'მაღარო (შახტა)';
                  return (
                    <div
                      key={resId}
                      className="p-3 rounded bg-[#1E1B17] space-y-2 border border-[#DAC8A8]/10"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className="font-semibold"
                          style={{ color: draft.resources[resId].color }}
                        >
                          {draft.resources[resId].name}
                        </span>
                        <span className="text-[#8E8270]">{sourceHint}</span>
                      </div>
                      <TextField
                        label={`დასახელება (${resId})`}
                        value={draft.resources[resId].name}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.resources[resId].name = v;
                          })
                        }
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <NumberField
                          label="საწყისი რაოდენობა"
                          value={draft.resources[resId].startingAmount}
                          min={0}
                          max={50000}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.resources[resId].startingAmount = v;
                            })
                          }
                        />
                        <NumberField
                          label="მოპოვების სიჩქარე (ერთ./წმ)"
                          value={draft.resources[resId].gatherSpeedPerSec}
                          min={0.1}
                          max={200}
                          step={0.1}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.resources[resId].gatherSpeedPerSec = v;
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {paramSection === 'buildings' && (
              <div className="space-y-4">
                {Object.keys(draft.buildings).map((bId) => {
                  const b = draft.buildings[bId];
                  return (
                    <div
                      key={bId}
                      className="p-3 rounded bg-[#1E1B17] space-y-2.5 border border-[#DAC8A8]/10"
                    >
                      <div className="text-xs font-semibold text-[#C89B3C]">
                        {b.shortName} ({bId})
                      </div>
                      <TextField
                        label="სრული სახელი"
                        value={b.name}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.buildings[bId].name = v;
                          })
                        }
                      />
                      <div className="grid grid-cols-3 gap-2">
                        <NumberField
                          label="HP"
                          value={b.maxHp}
                          min={50}
                          max={5000}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].maxHp = v;
                            })
                          }
                        />
                        <NumberField
                          label="დაცვა"
                          value={b.baseDefense}
                          min={0}
                          max={100}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].baseDefense = v;
                            })
                          }
                        />
                        <NumberField
                          label="დრო (წმ)"
                          value={b.buildTimeSec}
                          min={1}
                          max={300}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].buildTimeSec = v;
                            })
                          }
                        />
                      </div>

                      <div className="grid grid-cols-4 gap-1.5">
                        <NumberField
                          label="სიგანე (W)"
                          value={b.footprintW}
                          min={1}
                          max={5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].footprintW = v;
                            })
                          }
                        />
                        <NumberField
                          label="სიგრძე (H)"
                          value={b.footprintH}
                          min={1}
                          max={5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].footprintH = v;
                            })
                          }
                        />
                        <NumberField
                          label="მასშტ. (×H)"
                          value={b.visualScale}
                          min={1.5}
                          max={10}
                          step={0.1}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].visualScale = v;
                            })
                          }
                        />
                        <NumberField
                          label="+მოსახლ."
                          value={b.populationBonus}
                          min={0}
                          max={50}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].populationBonus = v;
                            })
                          }
                        />
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <NumberField
                          label="მაქს. დონე"
                          value={b.maxLevel}
                          min={1}
                          max={5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].maxLevel = v;
                            })
                          }
                        />
                        <NumberField
                          label="განვით. (წმ)"
                          value={b.upgradeTimeSec}
                          min={2}
                          max={180}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].upgradeTimeSec = v;
                            })
                          }
                        />
                        <NumberField
                          label="+HP/დონე %"
                          value={b.hpBonusPerLevelPercent}
                          min={0}
                          max={200}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.buildings[bId].hpBonusPerLevelPercent = v;
                            })
                          }
                        />
                      </div>

                      <div className="text-[11px] text-[#B8AA92] pt-1">
                        ღირებულება (6 რესურსი):
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {RESOURCE_IDS.map((rid) => (
                          <NumberField
                            key={rid}
                            label={draft.resources[rid].name}
                            value={b.cost[rid]}
                            min={0}
                            max={10000}
                            onChange={(v) =>
                              updateDraft((d) => {
                                d.buildings[bId].cost[rid] = v;
                              })
                            }
                          />
                        ))}
                      </div>

                      {(b.extractsResources?.length ?? 0) > 0 && (
                        <div className="pt-1.5 border-t border-[#DAC8A8]/10 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px] text-[#B8AA92]">
                            <span>მოსაპოვებელი რესურსები („რესურსები“ სიჩქარით)</span>
                          </div>
                          <div className="grid grid-cols-2 gap-2 items-end">
                            <NumberField
                              label="ციკლი (წმ)"
                              value={b.productionCycleSec}
                              min={1}
                              max={60}
                              onChange={(v) =>
                                updateDraft((d) => {
                                  d.buildings[bId].productionCycleSec = v;
                                })
                              }
                            />
                            <div className="text-[11px] text-[#D6C9B4] font-numeric pb-1.5">
                              {b.extractsResources!.map((rid) => {
                                const r = draft.resources[rid];
                                const perCycle = Math.max(
                                  1,
                                  Math.round(r.gatherSpeedPerSec * b.productionCycleSec),
                                );
                                return `${r.name}: ${r.gatherSpeedPerSec.toFixed(1)}/წმ (+${perCycle})`;
                              }).join(' · ')}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {paramSection === 'units' && (
              <div className="space-y-4">
                {Object.keys(draft.units).map((uId) => {
                  const u = draft.units[uId];
                  return (
                    <div
                      key={uId}
                      className="p-3 rounded bg-[#1E1B17] space-y-2.5 border border-[#DAC8A8]/10"
                    >
                      <TextField
                        label={`დასახელება (${uId})`}
                        value={u.name}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.units[uId].name = v;
                          })
                        }
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <NumberField
                          label="სიცოცხლე (HP)"
                          value={u.maxHp}
                          min={10}
                          max={2000}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.units[uId].maxHp = v;
                            })
                          }
                        />
                        <NumberField
                          label="შეტევა"
                          value={u.baseAttack}
                          min={1}
                          max={500}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.units[uId].baseAttack = v;
                            })
                          }
                        />
                        <NumberField
                          label="დაცვა"
                          value={u.baseDefense}
                          min={0}
                          max={100}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.units[uId].baseDefense = v;
                            })
                          }
                        />
                        <NumberField
                          label="სიჩქარე"
                          value={u.baseSpeed}
                          step={0.1}
                          min={0.3}
                          max={10}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.units[uId].baseSpeed = v;
                            })
                          }
                        />
                        <NumberField
                          label="მანძილი"
                          value={u.attackRange}
                          step={0.1}
                          min={0.8}
                          max={10}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.units[uId].attackRange = v;
                            })
                          }
                        />
                        <NumberField
                          label="წვრთნა (წმ)"
                          value={u.trainTimeSec}
                          min={1}
                          max={120}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.units[uId].trainTimeSec = v;
                            })
                          }
                        />
                        <NumberField
                          label="ტვირთამწეობა"
                          value={u.carryCapacity}
                          min={0}
                          max={500}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.units[uId].carryCapacity = v;
                            })
                          }
                        />
                        <NumberField
                          label="საჭირო დონე"
                          value={u.requiredBuildingLevel}
                          min={1}
                          max={5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.units[uId].requiredBuildingLevel = v;
                            })
                          }
                        />
                      </div>

                      <div className="text-[11px] text-[#B8AA92] pt-1">
                        ღირებულება:
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {RESOURCE_IDS.map((rid) => (
                          <NumberField
                            key={rid}
                            label={draft.resources[rid].name}
                            value={u.cost[rid]}
                            min={0}
                            max={5000}
                            onChange={(v) =>
                              updateDraft((d) => {
                                d.units[uId].cost[rid] = v;
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {paramSection === 'technologies' && (
              <div className="space-y-4">
                <div className="text-[11px] text-[#B8AA92] leading-relaxed">
                  შენობები თავისთავად საბრძოლო ბონუსებს არ იძლევა — ყველა გაძლიერება კონტროლდება აქ არსებული გამოგონებებით.
                </div>
                {Object.keys(draft.technologies ?? {}).map((tId) => {
                  const tech = draft.technologies[tId];
                  const hostName =
                    draft.buildings[tech.buildingModuleId]?.shortName ??
                    tech.buildingModuleId;
                  return (
                    <div
                      key={tId}
                      className="p-3 rounded bg-[#1E1B17] space-y-2.5 border border-[#DAC8A8]/10"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#C89B3C] truncate">
                          {tech.name}
                        </span>
                        <span className="text-[10px] text-[#8E8270] shrink-0">
                          {hostName}
                        </span>
                      </div>
                      <TextField
                        label="დასახელება"
                        value={tech.name}
                        onChange={(v) =>
                          updateDraft((d) => {
                            d.technologies[tId].name = v;
                          })
                        }
                      />
                      <div className="grid grid-cols-3 gap-1.5">
                        <NumberField
                          label="ეფექტი (+% / +)"
                          value={tech.value}
                          min={0}
                          max={500}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.technologies[tId].value = v;
                            })
                          }
                        />
                        <NumberField
                          label="დრო (წმ)"
                          value={tech.researchTimeSec}
                          min={2}
                          max={240}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.technologies[tId].researchTimeSec = v;
                            })
                          }
                        />
                        <NumberField
                          label="დონე"
                          value={tech.requiredBuildingLevel}
                          min={1}
                          max={5}
                          onChange={(v) =>
                            updateDraft((d) => {
                              d.technologies[tId].requiredBuildingLevel = v;
                            })
                          }
                        />
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {RESOURCE_IDS.map((rid) => (
                          <NumberField
                            key={rid}
                            label={draft.resources[rid].name}
                            value={tech.cost[rid]}
                            min={0}
                            max={10000}
                            onChange={(v) =>
                              updateDraft((d) => {
                                d.technologies[tId].cost[rid] = v;
                              })
                            }
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {paramSection === 'modifiers' && (
              <div className="space-y-3">
                <div className="text-[11px] text-[#B8AA92] leading-relaxed">
                  საბრძოლო გაძლიერებები ირთვება მხოლოდ გამოკვლეული გამოგონებებით („გამოგონებები“ განყოფილებიდან).
                </div>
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
              </div>
            )}
          </div>

          {/* Sticky parameter actions footer */}
          <div className="p-3 border-t border-[#DAC8A8]/18 bg-[#1D1915] space-y-2">
            <button
              type="button"
              disabled={savingBusy}
              onClick={() => void handleSaveParams()}
              className="w-full py-2.5 px-4 rounded bg-[#9E2A2B] hover:bg-[#B43435] disabled:opacity-60 text-[#F2E9D8] text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>
                {savingBusy
                  ? 'ინახება...'
                  : dirty
                    ? 'პარამეტრების შენახვა და გამოყენება*'
                    : 'პარამეტრების შენახვა'}
              </span>
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleResetDefaults}
                className="py-1.5 px-2.5 rounded bg-[#2E2923] hover:bg-[#3A342C] text-[11px] text-[#B8AA92] hover:text-[#F2E9D8] flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>საწყისზე დაბრუნება</span>
              </button>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="py-1.5 px-2.5 rounded bg-[#2E2923] hover:bg-[#3A342C] text-[11px] text-[#B8AA92] hover:text-[#F2E9D8] flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>JSON გადმოწერა</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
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
      className="w-full px-2.5 py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-xs font-numeric text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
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
      className="w-full px-2.5 py-1.5 rounded bg-[#14120F] border border-[#DAC8A8]/18 text-xs text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C]"
    />
  </label>
);
