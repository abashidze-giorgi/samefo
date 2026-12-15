import type {
  RegionalStyleId,
  ResourceId,
  WorkerGender,
} from '../core/types.ts';
import {
  BUILDING_SPRITE_STATES,
  PRINCIPALITY_IDS,
  PRINCIPALITY_NAMES_KA,
  UNIT_SPRITE_STATES,
  hasIndexedSpriteForElement,
  normalizePrincipalityId,
  resolveElementSpritePath,
  resolveUnitElementId,
  type BuildingSpriteState,
  type ResourceSpriteState,
  type SpriteDirection8,
  type UnitActionSubState,
  type UnitSpriteElementId,
  type UnitSpriteState,
} from './spritePathResolver.ts';

export interface BuildingSpriteSpec {
  url: string;
  /** Flagpole anchor X as fraction (0..1) of trimmed sprite width */
  flagAnchorX: number;
  /** Flagpole anchor Y as fraction (0..1) of trimmed sprite height from top */
  flagAnchorY: number;
  /** Vertical baseline offset (0..1) where sprite ground base aligns with isometric center */
  groundAnchorY: number;
  /** Extra interior white flood-fill keying (used for open fenced courtyard like farm) */
  keyInteriorWhite?: boolean;
}

export interface UnitSpriteSpec {
  url: string;
  /** True when the resolved sprite already depicts a specific 8-way direction (skip horizontal mirroring) */
  isDirectional?: boolean;
  /** Horizontal sprite-sheet frame count (1 = static image, >1 = horizontal frame strip) */
  frameCount?: number;
  /** Height multiplier relative to HUMAN_REF_HEIGHT_PX on the isometric map */
  heightMultiplier: number;
  /** Vertical baseline (0..1) where unit feet align with ground tile center */
  groundAnchorY: number;
  /** Key enclosed pure-white gaps (between legs, bowstring, basket handle) */
  keyInteriorWhite?: boolean;
  /** Optional Tier-2 visual accent overlay for upgraded classes */
  tier2Overlay?:
    | 'crossbow'
    | 'heavy_cavalry'
    | 'monaspa_infantry'
    | 'kipchak_horse_archer'
    | 'monaspa_cavalry';
}

export interface PrincipalityArchitecturalCanon {
  id: RegionalStyleId;
  nameKa: string;
  materialsKa: string;
  roofAndStructureKa: string;
  masterPromptEn: string;
}

/**
 * Canonical 12-Principality Architectural Style Registry & AI Master Prompts.
 * Preserves the exact Adjarian ('adjara') style used for all existing Adjara buildings,
 * and defines distinct historical architectural canons for the other 11 Georgian principalities.
 */
export const PRINCIPALITY_ARCHITECTURAL_CANONS: Record<
  RegionalStyleId,
  PrincipalityArchitecturalCanon
> = {
  adjara: {
    id: 'adjara',
    nameKa: 'აჭარა (ოქროს სტანდარტი)',
    materialsKa:
      'რუხი მდინარის თლილი ქვის ქვედა სართული, მუქი წაბლისა და მუხის ჩუქურთმიანი მეორე სართული, წითელი კრამიტისა და ხის ყავრის კომბინირებული სახურავი.',
    roofAndStructureKa:
      'ორსართულიანი აჭარული ლაზურ-მთიანი სახლი (ოდა/დარბაზი) ღია ხის რიკულებიანი აივნებით, თაღოვანი ქვის სარდაფითა და ქვაფენილიანი ეზოთი.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Adjarian architectural style: sturdy grey river-stone lower foundation with arched masonry, rich dark carved chestnut-wood upper veranda with traditional Georgian wooden balusters, warm terracotta tile and wood-shingle pitched roof, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background with clean outer margins.',
  },
  guria: {
    id: 'guria',
    nameKa: 'გურია',
    materialsKa:
      'ამაღლებული ქვის ბოძები (ბოკონი), თაფლისფერი თელისა და წაბლის ფიცრული კედლები, ფართო აჟურული ხის აივნები და კრამიტის სახურავი.',
    roofAndStructureKa:
      'გურული ოდა-სახლი მაღალ ქვის სვეტებზე, განიერი მოჩუქურთმებული ჭვირული აივნითა და ოთხფერდა კრამიტის სახურავით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Gurian (Guria) architectural style: traditional Gurian Oda house elevated on cut stone pillars (bokoni), warm honey-toned carved wood walls, wide ornate fretwork wooden veranda running across the front, four-sloped red clay tile roof, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  samegrelo: {
    id: 'samegrelo',
    nameKa: 'სამეგრელო',
    materialsKa:
      'კოლხური თეთრი კირქვის ცოკოლი, წაბლის მორების ჯარგვალი და პალატი, მაღალი წვეტიანი ყავრისა და ისლის/კრამიტის სახურავი.',
    roofAndStructureKa:
      'მეგრული პალატი და ოდა მაღალი ორფერდა ან ოთხფერდა სახურავით, მოჩუქურთმებული სვეტებითა და კოლხური ორნამენტებით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Megrelian (Samegrelo / Colchis) architectural style: white limestone plinth, dark chestnut timber Jargvali and Palati structure with steep high-pitched shingle and terracotta roof, Colchian carved wooden pillars and arched gallery, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  abkhazia: {
    id: 'abkhazia',
    nameKa: 'აფხაზეთი',
    materialsKa:
      'ზღვისპირა თეთრი კირქვის თლილი ბლოკები, მუქი კაკლისა და წაბლის ხის გადახურული გალერეები, კრამიტის დაბალი სახურავები.',
    roofAndStructureKa:
      'შავი ზღვის სანაპირო ქვის ციხე-დარბაზი თაღოვანი კირქვის კარიბჭით, თავდაცვითი კოშკურით და ფართო ხის ჩარდახით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Abkhazian coastal architectural style: bright coastal white-grey limestone masonry arches, defensive stone corner watchtower, dark walnut timber portico and red terracotta roof tiles, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  svaneti: {
    id: 'svaneti',
    nameKa: 'სვანეთი',
    materialsKa:
      'მთის მუქი ნაცრისფერი ფიქალის ქვა, მძიმე ქვითკირის კედლები, ფიქალის ფილების სახურავი და ქონგურებიანი სვანური კოშკი.',
    roofAndStructureKa:
      'სვანური მაჩუბი (ქვის ორსართულიანი საცხოვრებელი-ციხე) მიდგმული მაღალი ოთხკუთხა სვანური საბრძოლო კოშკითა და სათოფურებით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Svanetian (Svaneti) alpine architectural style: rugged grey-brown mountain slate stone Machubi fortress-house attached to an iconic tall square Svan defensive stone tower with corbeled machicolation crown and heavy slate slab roof, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  racha_lechkhumi: {
    id: 'racha_lechkhumi',
    nameKa: 'რაჭა-ლეჩხუმი',
    materialsKa:
      'მთის თლილი ქვითკირის მაღალი პირველი სართული (დურო), მდიდრულად მოჩუქურთმებული მუხის ზედა სართული და ყავრის სახურავი.',
    roofAndStructureKa:
      'რაჭული დუროიანი ციხე-სახლი ქვის სათოფურებიანი კედლებითა და უხვად მოჩუქურთმებული ხის აივნით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Rachian (Racha-Lechkhumi) mountain architectural style: fortified two-story Duro stone-and-timber house with thick ashlar stone ground floor with arrow slits, intricately carved oak upper balcony with floral Georgian motifs, and split-wood shingle roof, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  imereti: {
    id: 'imereti',
    nameKa: 'იმერეთი',
    materialsKa:
      'თეთრი კირქვის თლილი თაღები, მოწითალო-ოქროსფერი ხის წყობა, მრგვალი ჩუქურთმიანი სვეტები და კაშკაშა წითელი კრამიტი.',
    roofAndStructureKa:
      'იმერული ორსართულიანი სასახლე-ოდა თეთრი ქვის თაღოვანი ქვედა სართულითა და ნათელი ხის აივნით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Imeretian (Imereti) royal architectural style: bright dressed white-cream limestone arcade on the ground floor, warm amber carved timber upper gallery with turned wooden columns, bright red Georgian ceramic tile roof, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  samtskhe_javakheti: {
    id: 'samtskhe_javakheti',
    nameKa: 'სამცხე-ჯავახეთი',
    materialsKa:
      'მუქი ბაზალტისა და მოწითალო ტუფის მძიმე თლილი ქვა, დარბაზული გვირგვინისებრი ხის გუმბათი (დარბაზი) და ბრტყელი/ტერასული გადახურვა.',
    roofAndStructureKa:
      'მესხური ქვის დარბაზი სქელი ბაზალტის კედლებით, რვაკუთხა გვირგვინული ერდოთი და ციხე-გალავნის ელემენტებით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Meskhetian (Samtskhe-Javakheti) fortress architectural style: heavy dressed dark basalt and warm reddish tuff stone walls, traditional stepped octagonal Darbazi wooden crown skylight roof with stone parapet terraces, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  shida_kartli: {
    id: 'shida_kartli',
    nameKa: 'შიდა ქართლი',
    materialsKa:
      'რიყის ქვისა და კვადრატული ქართული აგურის შერეული წყობა, მრგვალი კუთხის ბურჯები და ღარიანი კრამიტის სახურავი.',
    roofAndStructureKa:
      'ქართლური ფეოდალური სასახლე-დარბაზი აგურის თაღებით, ქონგურებიანი ქვის გალავნითა და მრგვალი საგუშაგო ბურჯით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Kartlian (Shida Kartli) feudal architectural style: alternating courses of river cobble stone and warm red square Georgian brick masonry, pointed brick arches, rounded defensive corner turret with battlements, and curved terracotta tile roof, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  kvemo_kartli: {
    id: 'kvemo_kartli',
    nameKa: 'ქვემო ქართლი',
    materialsKa:
      'ბოლნისის ოქროსფერ-მომწვანო თლილი ტუფი, მძიმე ქვის თაღედები, სპილენძისა და რკინის ჭედური დეტალები და კრამიტის სახურავი.',
    roofAndStructureKa:
      'ქვემო ქართლის თლილი ქვის ქარვასლა-ციხე ოქროსფერი ტუფის რელიეფური ჯვრებითა და მასიური თაღოვანი შესასვლელით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Kvemo Kartli architectural style: finely dressed golden-ochre Bolnisi tuff stone masonry, heavy carved stone relief arches, iron-bound oak gates, and warm terracotta tiled roofs, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  mtskheta_mtianeti: {
    id: 'mtskheta_mtianeti',
    nameKa: 'მცხეთა-მთიანეთი',
    materialsKa:
      'არაგვის ხეობის ნათელი თლილი ქვიშაქვა და მთის ფიქალი, პირამიდულ-საფეხუროვანი ქვის კოშკები და მწვანე-რუხი კრამიტი.',
    roofAndStructureKa:
      'მთიულურ-ხევსურული და სატახტო მცხეთური ქვის ციხე-დარბაზი საფეხუროვანი ფიქალის სახურავითა და ჩუქურთმიანი ქვის ფასადით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Mtskheta-Mtianeti (Khevsureti / Aragvi) highland architectural style: carved pale sandstone and layered mountain slate fortress architecture with stepped pyramidal slate-slab tower roof and medieval Georgian stone relief carvings, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
  kakheti: {
    id: 'kakheti',
    nameKa: 'კახეთი',
    materialsKa:
      'ალაზნის რიყის ქვისა და წითელი კახური აგურის წყობა, ფართო ნახევარწრიული აგურის თაღები, ქონგურები და ღვინის მარნის ელემენტები.',
    roofAndStructureKa:
      'კახური ციხე-მარანი და ფეოდალური სასახლე რიყის ქვის კედლებით, აგურის დეკორატიული თაღებითა და წითელი კრამიტის სახურავით.',
    masterPromptEn:
      'High-resolution 2.5D isometric strategy game sprite in medieval Georgian Kakhetian (Kakheti) architectural style: herringbone river-cobble stone walls framed with warm red Kakhetian brickwork, wide semi-circular brick arches, crenellated tower parapet, and traditional red clay tile roof, warm sunlit Cossacks RTS miniature shading, isolated on a solid pure white (#FFFFFF) studio background.',
  },
};

export interface RegionalStyleDefinition {
  id: RegionalStyleId;
  nameKa: string;
  canon: PrincipalityArchitecturalCanon;
  buildings: Record<string, BuildingSpriteSpec>;
  buildingStates: Record<string, Record<BuildingSpriteState, BuildingSpriteSpec>>;
  units: Record<UnitSpriteElementId, UnitSpriteSpec>;
  unitStates: Record<UnitSpriteElementId, Record<UnitSpriteState, UnitSpriteSpec>>;
}

const BUILDING_DEFAULT_SPECS: Record<string, Omit<BuildingSpriteSpec, 'url'>> = {
  samamasakhliso: { flagAnchorX: 0.5, flagAnchorY: 0.08, groundAnchorY: 0.88 },
  house: { flagAnchorX: 0.52, flagAnchorY: 0.12, groundAnchorY: 0.88 },
  warehouse: { flagAnchorX: 0.48, flagAnchorY: 0.11, groundAnchorY: 0.87 },
  farm: {
    flagAnchorX: 0.65,
    flagAnchorY: 0.14,
    groundAnchorY: 0.84,
    keyInteriorWhite: true,
  },
  market: {
    flagAnchorX: 0.5,
    flagAnchorY: 0.09,
    groundAnchorY: 0.87,
    keyInteriorWhite: true,
  },
  coal_mine: { flagAnchorX: 0.56, flagAnchorY: 0.14, groundAnchorY: 0.86 },
  iron_mine: { flagAnchorX: 0.56, flagAnchorY: 0.14, groundAnchorY: 0.86 },
  gold_mine: { flagAnchorX: 0.56, flagAnchorY: 0.14, groundAnchorY: 0.86 },
  smithy: { flagAnchorX: 0.55, flagAnchorY: 0.13, groundAnchorY: 0.88 },
  infantry_barracks: {
    flagAnchorX: 0.48,
    flagAnchorY: 0.1,
    groundAnchorY: 0.86,
  },
  archer_barracks: {
    flagAnchorX: 0.48,
    flagAnchorY: 0.1,
    groundAnchorY: 0.86,
  },
  cavalry_barracks: {
    flagAnchorX: 0.52,
    flagAnchorY: 0.11,
    groundAnchorY: 0.86,
  },
  academy: { flagAnchorX: 0.5, flagAnchorY: 0.08, groundAnchorY: 0.88 },
  monastery: { flagAnchorX: 0.69, flagAnchorY: 0.11, groundAnchorY: 0.88 },
  artillery_foundry: {
    flagAnchorX: 0.56,
    flagAnchorY: 0.11,
    groundAnchorY: 0.87,
    keyInteriorWhite: true,
  },
  watchtower: {
    flagAnchorX: 0.5,
    flagAnchorY: 0.05,
    groundAnchorY: 0.9,
  },
  wood_gate: {
    flagAnchorX: 0.48,
    flagAnchorY: 0.08,
    groundAnchorY: 0.99,
    keyInteriorWhite: true,
  },
  gate: {
    flagAnchorX: 0.45,
    flagAnchorY: 0.07,
    groundAnchorY: 0.99,
    keyInteriorWhite: true,
  },
};

const UNIT_DEFAULT_SPECS: Record<
  UnitSpriteElementId,
  Omit<UnitSpriteSpec, 'url'>
> = {
  worker_male: {
    heightMultiplier: 1.05,
    groundAnchorY: 0.94,
    keyInteriorWhite: true,
  },
  worker_female: {
    heightMultiplier: 1.02,
    groundAnchorY: 0.94,
    keyInteriorWhite: true,
  },
  swordsman: {
    heightMultiplier: 1.12,
    groundAnchorY: 0.94,
    keyInteriorWhite: true,
  },
  spearman: {
    heightMultiplier: 1.32,
    groundAnchorY: 0.94,
    keyInteriorWhite: true,
  },
  archer: {
    heightMultiplier: 1.13,
    groundAnchorY: 0.94,
    keyInteriorWhite: true,
  },
  crossbowman: {
    heightMultiplier: 1.13,
    groundAnchorY: 0.94,
    keyInteriorWhite: true,
    tier2Overlay: 'crossbow',
  },
  cavalry: {
    heightMultiplier: 1.64,
    groundAnchorY: 0.93,
    keyInteriorWhite: true,
  },
  heavy_cavalry: {
    heightMultiplier: 1.73,
    groundAnchorY: 0.93,
    keyInteriorWhite: true,
    tier2Overlay: 'heavy_cavalry',
  },
  cannon: {
    heightMultiplier: 1.38,
    groundAnchorY: 0.9,
    keyInteriorWhite: false,
  },
  monaspa_infantry: {
    heightMultiplier: 1.2,
    groundAnchorY: 0.94,
    keyInteriorWhite: true,
    tier2Overlay: 'monaspa_infantry',
  },
  kipchak_horse_archer: {
    heightMultiplier: 1.62,
    groundAnchorY: 0.93,
    keyInteriorWhite: true,
    tier2Overlay: 'kipchak_horse_archer',
  },
  monaspa_cavalry: {
    heightMultiplier: 1.8,
    groundAnchorY: 0.93,
    keyInteriorWhite: true,
    tier2Overlay: 'monaspa_cavalry',
  },
  multi_barrel_organ: {
    heightMultiplier: 1.36,
    groundAnchorY: 0.9,
    keyInteriorWhite: false,
  },
  siege_bombard: {
    heightMultiplier: 1.52,
    groundAnchorY: 0.9,
    keyInteriorWhite: false,
  },
};

/**
 * Dynamically populates the RegionalStyleRegistry for all 12 principalities,
 * all 14 buildings (across all 7 building states), and all 8 units (across all 5 unit states)
 * using the single unified resolveElementSpritePath engine.
 */
export const RegionalStyleRegistry: Record<
  RegionalStyleId,
  RegionalStyleDefinition
> = {} as Record<RegionalStyleId, RegionalStyleDefinition>;

for (const pId of PRINCIPALITY_IDS) {
  const buildingsRecord: Record<string, BuildingSpriteSpec> = {};
  const buildingStatesRecord: Record<
    string,
    Record<BuildingSpriteState, BuildingSpriteSpec>
  > = {};

  for (const [bId, specDefaults] of Object.entries(BUILDING_DEFAULT_SPECS)) {
    const stateMap = {} as Record<BuildingSpriteState, BuildingSpriteSpec>;
    for (const st of BUILDING_SPRITE_STATES) {
      stateMap[st] = {
        ...specDefaults,
        url: resolveElementSpritePath({
          principality: pId,
          category: 'buildings',
          elementId: bId,
          state: st,
        }),
      };
    }
    buildingStatesRecord[bId] = stateMap;
    buildingsRecord[bId] = stateMap.active;
  }

  const unitsRecord = {} as Record<UnitSpriteElementId, UnitSpriteSpec>;
  const unitStatesRecord = {} as Record<
    UnitSpriteElementId,
    Record<UnitSpriteState, UnitSpriteSpec>
  >;

  for (const [uId, uDefaults] of Object.entries(UNIT_DEFAULT_SPECS) as Array<
    [UnitSpriteElementId, Omit<UnitSpriteSpec, 'url'>]
  >) {
    const stateMap = {} as Record<UnitSpriteState, UnitSpriteSpec>;
    for (const st of UNIT_SPRITE_STATES) {
      stateMap[st] = {
        ...uDefaults,
        url: resolveElementSpritePath({
          principality: pId,
          category: 'units',
          elementId: uId,
          state: st,
        }),
      };
    }
    unitStatesRecord[uId] = stateMap;
    unitsRecord[uId] = stateMap.idle;
  }

  RegionalStyleRegistry[pId] = {
    id: pId,
    nameKa: PRINCIPALITY_NAMES_KA[pId],
    canon: PRINCIPALITY_ARCHITECTURAL_CANONS[pId],
    buildings: buildingsRecord,
    buildingStates: buildingStatesRecord,
    units: unitsRecord,
    unitStates: unitStatesRecord,
  };
}

/**
 * Unified building sprite spec getter for any principality, building module, state, optional subState, and optional 8-direction.
 */
export function getBuildingSpriteSpec(
  styleId: RegionalStyleId | string | undefined,
  buildingModuleId: string,
  state: BuildingSpriteState = 'active',
  subState?: string | null,
  direction?: SpriteDirection8 | null,
): BuildingSpriteSpec | null {
  const p = normalizePrincipalityId(styleId);
  const style = RegionalStyleRegistry[p] ?? RegionalStyleRegistry.adjara;
  const baseDefaults = BUILDING_DEFAULT_SPECS[buildingModuleId];
  if (!baseDefaults) return null;
  if (!hasIndexedSpriteForElement('buildings', buildingModuleId)) {
    return null;
  }

  const withGateVersion = (spec: BuildingSpriteSpec | null): BuildingSpriteSpec | null => {
    if (!spec) return null;
    if ((buildingModuleId === 'gate' || buildingModuleId === 'wood_gate') && !spec.url.includes('?')) {
      return { ...spec, url: `${spec.url}?v=27` };
    }
    return spec;
  };

  if (subState || direction) {
    return withGateVersion({
      ...baseDefaults,
      url: resolveElementSpritePath({
        principality: p,
        category: 'buildings',
        elementId: buildingModuleId,
        state,
        subState,
        direction,
      }),
    });
  }

  const byState = style?.buildingStates[buildingModuleId];
  if (byState) {
    return withGateVersion(byState[state] ?? byState.active ?? null);
  }
  return withGateVersion(style?.buildings[buildingModuleId] ?? null);
}

/**
 * Unified unit sprite spec getter for any principality, unit module, gender, state, action subState, and 8-direction.
 */
export function getUnitSpriteSpec(
  unitModuleId: string,
  gender?: WorkerGender,
  styleId: RegionalStyleId | string | undefined = 'adjara',
  state: UnitSpriteState = 'idle',
  subState?: UnitActionSubState | string | null,
  direction?: SpriteDirection8 | null,
): UnitSpriteSpec | null {
  const p = normalizePrincipalityId(styleId);
  const style = RegionalStyleRegistry[p] ?? RegionalStyleRegistry.adjara;
  const elId = resolveUnitElementId(unitModuleId, gender);
  const uDefaults = UNIT_DEFAULT_SPECS[elId];
  if (
    (elId === 'cannon' || elId === 'multi_barrel_organ' || elId === 'siege_bombard') &&
    !hasIndexedSpriteForElement('units', elId)
  ) {
    return null;
  }

  if (uDefaults && (subState || direction)) {
    const url = resolveElementSpritePath({
      principality: p,
      category: 'units',
      elementId: elId,
      state,
      subState,
      direction,
    });
    const cleanDir = direction?.trim().toLowerCase();
    const isDirectional = Boolean(cleanDir && url.includes(`/${cleanDir}/`));
    const isStripPng =
      (url.includes('/walk/') || url.includes('/work/')) && url.endsWith('.png');
    return {
      ...uDefaults,
      url,
      isDirectional,
      frameCount: isStripPng ? 8 : 1,
    };
  }

  const byState = style?.unitStates[elId];
  if (byState) {
    return byState[state] ?? byState.idle ?? null;
  }
  return style?.units[elId] ?? null;
}

/**
 * Unified resource sprite URL getter for any principality, resource type, and reserve state.
 */
export function getResourceSpriteUrl(
  styleId: RegionalStyleId | string | undefined,
  resourceId: ResourceId,
  state: ResourceSpriteState = 'full',
): string {
  return resolveElementSpritePath({
    principality: styleId,
    category: 'resources',
    elementId: resourceId,
    state,
  });
}

export function getBuildingPortraitUrl(
  styleId: RegionalStyleId | string | undefined,
  buildingModuleId: string,
  state: BuildingSpriteState = 'active',
): string | null {
  return getBuildingSpriteSpec(styleId, buildingModuleId, state)?.url ?? null;
}

export function getUnitPortraitUrl(
  unitModuleId: string,
  gender?: WorkerGender,
  styleId: RegionalStyleId | string | undefined = 'adjara',
  state: UnitSpriteState = 'idle',
): string | null {
  return getUnitSpriteSpec(unitModuleId, gender, styleId, state)?.url ?? null;
}
