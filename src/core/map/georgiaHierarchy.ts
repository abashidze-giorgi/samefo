import { RAW_GEORGIA_HIERARCHY as rawHierarchy } from '../../data/georgiaHierarchyData.ts';
import type {
  GeorgiaHierarchyAdminUnit,
  GeorgiaHierarchyMunicipality,
  GeorgiaHierarchyRegion,
  GeorgiaHierarchyVillage,
  GeorgiaRiverDef,
  GlobalRegionId,
  GlobalRoadEdge,
  RegionalStyleId,
  RoadTier,
  SovereigntyLabelResult,
  VillageRegistryDoc,
} from '../types.ts';

interface RawHierarchyUnit {
  name: string;
  type: string;
  settlements: string[];
}

interface RawHierarchyMunicipality {
  id: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
  administrative_units?: RawHierarchyUnit[];
}

interface RawHierarchyRegion {
  id: string;
  name: string;
  type: string;
  lat: number;
  lon: number;
  municipalities: RawHierarchyMunicipality[];
}

interface RawHierarchyFile {
  country: string;
  regions: RawHierarchyRegion[];
}

export const VILLAGE_SLOT_CAPACITY = 100;
export const VILLAGE_GRID_SIZE = 10;

const REGION_SHORT_CODES: Record<string, string> = {
  tbilisi: 'tb',
  adjara: 'aj',
  guria: 'gu',
  samegrelo_zemo_svaneti: 'sz',
  imereti: 'im',
  racha_lechkhumi_kvemo_svaneti: 'rl',
  samtskhe_javakheti: 'sj',
  shida_kartli: 'sk',
  kvemo_kartli: 'kk',
  mtskheta_mtianeti: 'mm',
  kakheti: 'ka',
  abkhazia: 'ab',
};

interface RegionMetaTemplate {
  styleId: RegionalStyleId;
  subtitle: string;
  path: string;
  labelX: number;
  labelY: number;
  fill: string;
  biomeBias: {
    forestBias: number;
    quarryBias: number;
    hillBias: number;
    oreBias: number;
  };
}

const REGION_TEMPLATES: Record<string, RegionMetaTemplate> = {
  abkhazia: {
    styleId: 'abkhazia',
    subtitle: 'ზღვისპირა ტყეები და კავკასიონის უღელტეხილები',
    path: 'M 72 86 L 146 58 L 246 72 L 304 114 L 316 172 L 268 214 L 210 206 L 154 156 L 96 124 Z',
    labelX: 192,
    labelY: 128,
    fill: '#334636',
    biomeBias: { forestBias: 1.25, quarryBias: 0.9, hillBias: 1.15, oreBias: 0.95 },
  },
  samegrelo_zemo_svaneti: {
    styleId: 'samegrelo',
    subtitle: 'კოლხეთის დაბლობი, ენგურის ხეობა და ზემო სვანეთი',
    path: 'M 210 206 L 268 214 L 304 114 L 382 88 L 462 114 L 448 184 L 388 212 L 378 272 L 318 294 L 246 280 L 208 242 Z',
    labelX: 332,
    labelY: 196,
    fill: '#304935',
    biomeBias: { forestBias: 1.15, quarryBias: 1.05, hillBias: 1.1, oreBias: 1.1 },
  },
  racha_lechkhumi_kvemo_svaneti: {
    styleId: 'racha_lechkhumi',
    subtitle: 'მაღალმთიანი ხეობები, რკინის ძარღვები და დუროიანი კოშკები',
    path: 'M 388 184 L 448 184 L 462 114 L 552 124 L 558 198 L 484 224 L 420 218 Z',
    labelX: 492,
    labelY: 168,
    fill: '#3F3B31',
    biomeBias: { forestBias: 1.05, quarryBias: 1.25, hillBias: 1.35, oreBias: 1.25 },
  },
  guria: {
    styleId: 'guria',
    subtitle: 'მწვანე გორაკები და ნაყოფიერი სუბტროპიკული ველები',
    path: 'M 246 280 L 318 294 L 354 324 L 328 362 L 252 356 L 234 316 Z',
    labelX: 294,
    labelY: 326,
    fill: '#314C34',
    biomeBias: { forestBias: 1.25, quarryBias: 0.9, hillBias: 1.05, oreBias: 0.9 },
  },
  adjara: {
    styleId: 'adjara',
    subtitle: 'ხულოს ხეობა, ტყეები და შავი ზღვის ციხეები',
    path: 'M 234 356 L 328 362 L 372 396 L 356 446 L 252 440 L 218 398 Z',
    labelX: 292,
    labelY: 402,
    fill: '#2D4937',
    biomeBias: { forestBias: 1.3, quarryBias: 1.0, hillBias: 1.15, oreBias: 1.0 },
  },
  imereti: {
    styleId: 'imereti',
    subtitle: 'დასავლეთ საქართველოს გული, რიონის ველი და კირქვის კარიერები',
    path: 'M 378 212 L 420 218 L 484 224 L 528 272 L 484 342 L 354 324 L 318 294 L 378 272 Z',
    labelX: 432,
    labelY: 278,
    fill: '#394B33',
    biomeBias: { forestBias: 1.05, quarryBias: 1.2, hillBias: 0.95, oreBias: 1.1 },
  },
  samtskhe_javakheti: {
    styleId: 'samtskhe_javakheti',
    subtitle: 'ზეგანი, ქვის ციხესიმაგრეები და მტკვრის ზემო ხეობა',
    path: 'M 372 396 L 354 324 L 484 342 L 558 370 L 574 452 L 458 466 L 356 446 Z',
    labelX: 462,
    labelY: 406,
    fill: '#463D2F',
    biomeBias: { forestBias: 0.85, quarryBias: 1.35, hillBias: 1.25, oreBias: 1.15 },
  },
  shida_kartli: {
    styleId: 'shida_kartli',
    subtitle: 'მტკვრისა და ლიახვის ნაყოფიერი ველები, სამეფო გზაჯვარედინი',
    path: 'M 552 124 L 636 146 L 656 246 L 642 324 L 528 272 L 484 224 L 558 198 Z',
    labelX: 590,
    labelY: 238,
    fill: '#454330',
    biomeBias: { forestBias: 0.9, quarryBias: 1.0, hillBias: 0.9, oreBias: 1.0 },
  },
  mtskheta_mtianeti: {
    styleId: 'mtskheta_mtianeti',
    subtitle: 'დარიალის კარი, არაგვის ხეობა და ძველი სატახტო მცხეთა',
    path: 'M 636 146 L 748 158 L 768 256 L 716 322 L 642 324 L 656 246 Z',
    labelX: 706,
    labelY: 236,
    fill: '#3F3C33',
    biomeBias: { forestBias: 0.95, quarryBias: 1.15, hillBias: 1.3, oreBias: 1.1 },
  },
  tbilisi: {
    styleId: 'shida_kartli',
    subtitle: 'დედაქალაქი, მტკვრის სტრატეგიული ხიდები და ნარიყალას ციტადელი',
    path: 'M 664 334 L 718 334 L 728 384 L 664 386 Z',
    labelX: 691,
    labelY: 360,
    fill: '#5D4425',
    biomeBias: { forestBias: 0.85, quarryBias: 1.15, hillBias: 1.0, oreBias: 1.0 },
  },
  kvemo_kartli: {
    styleId: 'kvemo_kartli',
    subtitle: 'ოქროსა და რკინის საბადოები, ფართო სტეპები და ციხეები',
    path: 'M 484 342 L 528 272 L 642 324 L 664 334 L 664 386 L 728 384 L 746 418 L 664 460 L 574 452 L 558 370 Z',
    labelX: 616,
    labelY: 406,
    fill: '#4B412E',
    biomeBias: { forestBias: 0.8, quarryBias: 1.1, hillBias: 0.95, oreBias: 1.35 },
  },
  kakheti: {
    styleId: 'kakheti',
    subtitle: 'ალაზნისა და იორის ველები, ვაზი და აღმოსავლეთის საზღვარი',
    path: 'M 748 158 L 856 210 L 924 298 L 936 392 L 844 434 L 746 418 L 728 384 L 716 322 L 768 256 Z',
    labelX: 834,
    labelY: 320,
    fill: '#3E482E',
    biomeBias: { forestBias: 0.9, quarryBias: 0.9, hillBias: 0.85, oreBias: 0.95 },
  },
};

export function latLonToSvg(lat: number, lon: number): { x: number; y: number } {
  const minLon = 40.0;
  const maxLon = 46.7;
  const minLat = 41.05;
  const maxLat = 43.58;
  const x = Math.round(68 + ((lon - minLon) / (maxLon - minLon)) * 864);
  const y = Math.round(468 - ((lat - minLat) / (maxLat - minLat)) * 408);
  return { x, y };
}

/**
 * 13 Major Georgian Rivers across the 1000x520 SVG map + strategic bridges.
 */
export const GEORGIA_RIVERS: GeorgiaRiverDef[] = [
  {
    id: 'mtkvari',
    name: 'მტკვარი',
    points: [
      latLonToSvg(41.39, 43.25),
      latLonToSvg(41.64, 42.98),
      latLonToSvg(41.84, 43.39),
      latLonToSvg(42.02, 43.68),
      latLonToSvg(41.98, 44.11),
      latLonToSvg(41.92, 44.42),
      latLonToSvg(41.84, 44.71),
      latLonToSvg(41.715, 44.827),
      latLonToSvg(41.54, 45.0),
      latLonToSvg(41.36, 45.22),
    ],
    bridges: [
      { ...latLonToSvg(41.64, 42.98), name: 'ახალციხის ხიდი' },
      { ...latLonToSvg(41.98, 44.11), name: 'გორის ხიდი' },
      { ...latLonToSvg(41.84, 44.71), name: 'მცხეთის ხიდი' },
      { ...latLonToSvg(41.715, 44.827), name: 'მეტეხის ხიდი' },
      { ...latLonToSvg(41.54, 45.0), name: 'რუსთავის ხიდი' },
    ],
  },
  {
    id: 'rioni',
    name: 'რიონი',
    points: [
      latLonToSvg(42.72, 43.45),
      latLonToSvg(42.52, 43.15),
      latLonToSvg(42.26, 42.7),
      latLonToSvg(42.16, 42.34),
      latLonToSvg(42.14, 41.67),
    ],
    bridges: [
      { ...latLonToSvg(42.52, 43.15), name: 'ამბროლაურის ხიდი' },
      { ...latLonToSvg(42.26, 42.7), name: 'ქუთაისის თეთრი ხიდი' },
      { ...latLonToSvg(42.16, 42.34), name: 'სამტრედიის ხიდი' },
    ],
  },
  {
    id: 'enguri',
    name: 'ენგური',
    points: [
      latLonToSvg(43.05, 42.72),
      latLonToSvg(42.85, 42.12),
      latLonToSvg(42.65, 41.82),
      latLonToSvg(42.42, 41.56),
    ],
    bridges: [
      { ...latLonToSvg(42.65, 41.82), name: 'ენგურის ხიდი' },
    ],
  },
  {
    id: 'alazani',
    name: 'ალაზანი',
    points: [
      latLonToSvg(42.16, 45.18),
      latLonToSvg(42.02, 45.46),
      latLonToSvg(41.94, 45.8),
      latLonToSvg(41.76, 46.15),
      latLonToSvg(41.48, 46.42),
    ],
    bridges: [
      { ...latLonToSvg(42.02, 45.46), name: 'თელავ-ყვარლის ხიდი' },
      { ...latLonToSvg(41.76, 46.15), name: 'ალაზნის ხიდი' },
    ],
  },
  {
    id: 'iori',
    name: 'იორი',
    points: [
      latLonToSvg(42.11, 44.96),
      latLonToSvg(41.85, 45.14),
      latLonToSvg(41.68, 45.32),
      latLonToSvg(41.45, 45.88),
      latLonToSvg(41.28, 46.22),
    ],
    bridges: [
      { ...latLonToSvg(41.68, 45.32), name: 'საგარეჯოს ხიდი' },
    ],
  },
  {
    id: 'chorokhi',
    name: 'ჭოროხი',
    points: [
      latLonToSvg(41.46, 41.82),
      latLonToSvg(41.54, 41.71),
      latLonToSvg(41.6, 41.58),
    ],
    bridges: [
      { ...latLonToSvg(41.54, 41.71), name: 'ხელვაჩაურის ხიდი' },
    ],
  },
  {
    id: 'aragvi',
    name: 'არაგვი',
    points: [
      latLonToSvg(42.45, 44.48),
      latLonToSvg(42.14, 44.72),
      latLonToSvg(41.84, 44.71),
    ],
    bridges: [
      { ...latLonToSvg(42.14, 44.72), name: 'დუშეთის ხიდი' },
    ],
  },
  {
    id: 'kvirila',
    name: 'ყვირილა',
    points: [
      latLonToSvg(42.34, 43.39),
      latLonToSvg(42.28, 43.28),
      latLonToSvg(42.11, 43.04),
      latLonToSvg(42.17, 42.78),
    ],
    bridges: [
      { ...latLonToSvg(42.11, 43.04), name: 'ზესტაფონის ხიდი' },
    ],
  },
  {
    id: 'tskhenistskali',
    name: 'ცხენისწყალი',
    points: [
      latLonToSvg(42.78, 42.72),
      latLonToSvg(42.65, 42.77),
      latLonToSvg(42.42, 42.44),
      latLonToSvg(42.2, 42.26),
    ],
    bridges: [
      { ...latLonToSvg(42.42, 42.44), name: 'მარტვილ-ხონის ხიდი' },
    ],
  },
  {
    id: 'liakhvi',
    name: 'დიდი ლიახვი',
    points: [
      latLonToSvg(42.39, 43.9),
      latLonToSvg(42.22, 43.96),
      latLonToSvg(41.98, 44.11),
    ],
    bridges: [],
  },
  {
    id: 'khrami',
    name: 'ხრამი',
    points: [
      latLonToSvg(41.6, 44.06),
      latLonToSvg(41.44, 44.54),
      latLonToSvg(41.39, 44.81),
      latLonToSvg(41.36, 45.08),
    ],
    bridges: [
      { ...latLonToSvg(41.44, 44.54), name: 'ბოლნისის წითელი ხიდი' },
    ],
  },
  {
    id: 'kodori',
    name: 'კოდორი',
    points: [
      latLonToSvg(43.1, 41.65),
      latLonToSvg(42.94, 41.18),
      latLonToSvg(42.84, 41.09),
    ],
    bridges: [],
  },
  {
    id: 'bzipi',
    name: 'ბზიფი',
    points: [
      latLonToSvg(43.36, 40.58),
      latLonToSvg(43.22, 40.38),
      latLonToSvg(43.18, 40.28),
    ],
    bridges: [],
  },
  {
    id: 'supsa',
    name: 'სუფსა',
    points: [
      latLonToSvg(41.94, 42.34),
      latLonToSvg(41.98, 42.06),
      latLonToSvg(42.01, 41.76),
    ],
    bridges: [],
  },
];

export const MUNICIPALITY_RIVERS: Record<string, string[]> = {
  tbilisi_city: ['მტკვარი'],
  batumi: ['ჭოროხი'],
  khelvachauri: ['ჭოროხი'],
  keda: ['ჭოროხი'],
  ozurgeti: ['სუფსა'],
  lanchkhuti: ['რიონი'],
  zugdidi: ['ენგური'],
  poti: ['რიონი'],
  abasha: ['რიონი', 'ცხენისწყალი'],
  senaki: ['ცხენისწყალი'],
  martvili: ['ცხენისწყალი'],
  khobi: ['რიონი'],
  tsalenjikha: ['ენგური'],
  mestia: ['ენგური'],
  kutaisi: ['რიონი'],
  tsqaltubo: ['რიონი', 'ცხენისწყალი'],
  samtredia: ['რიონი', 'ცხენისწყალი'],
  khoni: ['ცხენისწყალი'],
  vani: ['რიონი'],
  zestaponi: ['ყვირილა'],
  chiatura: ['ყვირილა'],
  sachkhere: ['ყვირილა'],
  ambrolauri: ['რიონი'],
  oni: ['რიონი'],
  tsageri: ['ცხენისწყალი'],
  lentekhi: ['ცხენისწყალი'],
  akhaltsikhe: ['მტკვარი'],
  aspindza: ['მტკვარი'],
  borjomi: ['მტკვარი'],
  gori: ['მტკვარი', 'დიდი ლიახვი'],
  kaspi: ['მტკვარი'],
  kareli: ['მტკვარი'],
  khashuri: ['მტკვარი'],
  java_occupied: ['დიდი ლიახვი'],
  rustavi: ['მტკვარი'],
  gardabani: ['მტკვარი'],
  marneuli: ['ხრამი'],
  bolnisi: ['ხრამი'],
  tsalka: ['ხრამი'],
  mtskheta: ['მტკვარი', 'არაგვი'],
  dusheti: ['არაგვი'],
  tianeti: ['იორი'],
  telavi: ['ალაზანი'],
  akhmeta: ['ალაზანი'],
  gurjaani: ['ალაზანი'],
  kvareli: ['ალაზანი'],
  lagodekhi: ['ალაზანი'],
  sagarejo: ['იორი'],
  sighnaghi: ['ალაზანი', 'იორი'],
  dedoplistsqaro: ['ალაზანი', 'იორი'],
  gagra: ['ბზიფი'],
  gudauta: ['ბზიფი'],
  gulripshi: ['კოდორი'],
  gali: ['ენგური'],
};

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

function resolveStyleId(regionId: string, muniId: string): RegionalStyleId {
  if (muniId === 'mestia' || muniId === 'lentekhi') return 'svaneti';
  if (regionId === 'samegrelo_zemo_svaneti') return 'samegrelo';
  if (regionId === 'racha_lechkhumi_kvemo_svaneti') return 'racha_lechkhumi';
  if (regionId === 'tbilisi') return 'shida_kartli';
  return regionId as RegionalStyleId;
}

const rawData = rawHierarchy as RawHierarchyFile;

export const HIERARCHY_REGIONS: GeorgiaHierarchyRegion[] = [];
export const HIERARCHY_MUNICIPALITIES: GeorgiaHierarchyMunicipality[] = [];
export const HIERARCHY_ADMIN_UNITS: GeorgiaHierarchyAdminUnit[] = [];
export const HIERARCHY_VILLAGES: GeorgiaHierarchyVillage[] = [];

export const REGION_MAP = new Map<string, GeorgiaHierarchyRegion>();
export const MUNICIPALITY_MAP = new Map<string, GeorgiaHierarchyMunicipality>();
export const ADMIN_UNIT_MAP = new Map<string, GeorgiaHierarchyAdminUnit>();
export const VILLAGE_MAP = new Map<string, GeorgiaHierarchyVillage>();

for (const rawRegion of rawData.regions) {
  const regId = rawRegion.id as GlobalRegionId;
  const rCode = REGION_SHORT_CODES[rawRegion.id] ?? rawRegion.id.slice(0, 2);
  const template = REGION_TEMPLATES[rawRegion.id] ?? REGION_TEMPLATES.adjara;
  const regMuniIds: string[] = [];
  const regVillageIds: string[] = [];

  for (const rawMuni of rawRegion.municipalities) {
    const muniPt = latLonToSvg(rawMuni.lat, rawMuni.lon);
    const muniStyle = resolveStyleId(rawRegion.id, rawMuni.id);
    const rivers = MUNICIPALITY_RIVERS[rawMuni.id] ?? [];
    const hasRiver = rivers.length > 0;
    const unitIds: string[] = [];
    const muniVillageIds: string[] = [];

    const units = rawMuni.administrative_units ?? [];
    const totalUnits = Math.max(1, units.length);

    units.forEach((rawUnit, uIdx) => {
      const unitId = `u_${rCode}_${rawMuni.id.slice(0, 14)}_${uIdx}`;
      const uAngle = ((uIdx / totalUnits) * Math.PI * 2) + 0.35;
      const uRadius = totalUnits <= 1 ? 0 : 12 + (uIdx % 3) * 8;
      const unitX = Math.round(muniPt.x + Math.cos(uAngle) * uRadius);
      const unitY = Math.round(muniPt.y + Math.sin(uAngle) * uRadius);
      const uVillageIds: string[] = [];

      const settlements = rawUnit.settlements ?? [];
      settlements.forEach((settlementName, sIdx) => {
        const villageId = `v_${rCode}_${rawMuni.id.slice(0, 14)}_${uIdx}_${sIdx}`;
        const vAngle = ((sIdx / Math.max(1, settlements.length)) * Math.PI * 2) + uIdx * 0.6;
        const vRadius = settlements.length <= 1 ? 0 : 8 + (sIdx % 3) * 5;
        const vX = Math.round(unitX + Math.cos(vAngle) * vRadius);
        const vY = Math.round(unitY + Math.sin(vAngle) * vRadius);

        const village: GeorgiaHierarchyVillage = {
          id: villageId,
          name: settlementName,
          unitId,
          unitName: rawUnit.name,
          unitType: rawUnit.type,
          municipalityId: rawMuni.id,
          municipalityName: rawMuni.name,
          regionId: regId,
          regionName: rawRegion.name,
          styleId: muniStyle,
          x: vX,
          y: vY,
          defaultSeed: 1000 + (deterministicHash(villageId) % 89000),
          hasMajorRiver: hasRiver,
          riverNames: rivers,
        };

        HIERARCHY_VILLAGES.push(village);
        VILLAGE_MAP.set(villageId, village);
        uVillageIds.push(villageId);
        muniVillageIds.push(villageId);
        regVillageIds.push(villageId);
      });

      const unitObj: GeorgiaHierarchyAdminUnit = {
        id: unitId,
        name: rawUnit.name,
        type: rawUnit.type,
        municipalityId: rawMuni.id,
        municipalityName: rawMuni.name,
        regionId: regId,
        x: unitX,
        y: unitY,
        villageIds: uVillageIds,
      };
      HIERARCHY_ADMIN_UNITS.push(unitObj);
      ADMIN_UNIT_MAP.set(unitId, unitObj);
      unitIds.push(unitId);
    });

    const muniObj: GeorgiaHierarchyMunicipality = {
      id: rawMuni.id,
      name: rawMuni.name,
      type: rawMuni.type,
      lat: rawMuni.lat,
      lon: rawMuni.lon,
      regionId: regId,
      styleId: muniStyle,
      x: muniPt.x,
      y: muniPt.y,
      hasMajorRiver: hasRiver,
      riverNames: rivers,
      adminUnitIds: unitIds,
      villageIds: muniVillageIds,
    };

    HIERARCHY_MUNICIPALITIES.push(muniObj);
    MUNICIPALITY_MAP.set(rawMuni.id, muniObj);
    regMuniIds.push(rawMuni.id);
  }

  const regionObj: GeorgiaHierarchyRegion = {
    id: regId,
    name: rawRegion.name,
    type: rawRegion.type,
    lat: rawRegion.lat,
    lon: rawRegion.lon,
    styleId: template.styleId,
    path: template.path,
    labelX: template.labelX,
    labelY: template.labelY,
    fill: template.fill,
    subtitle: template.subtitle,
    biomeBias: template.biomeBias,
    municipalityIds: regMuniIds,
    villageIds: regVillageIds,
  };

  HIERARCHY_REGIONS.push(regionObj);
  REGION_MAP.set(rawRegion.id, regionObj);
}

/**
 * Normalize legacy region IDs ('samegrelo', 'svaneti', 'racha_lechkhumi')
 * into canonical JSON GlobalRegionId.
 */
export function normalizeGlobalRegionId(raw: string | undefined | null): GlobalRegionId {
  if (!raw) return 'adjara';
  const clean = raw.trim().toLowerCase();
  if (REGION_MAP.has(clean)) return clean as GlobalRegionId;
  if (clean === 'samegrelo' || clean === 'svaneti') return 'samegrelo_zemo_svaneti';
  if (clean === 'racha_lechkhumi' || clean === 'racha' || clean === 'lechkhumi') {
    return 'racha_lechkhumi_kvemo_svaneti';
  }
  return 'adjara';
}

export function makeVillagePlotId(villageId: string, slotIndex: number): string {
  const safeSlot = Math.max(0, Math.min(VILLAGE_SLOT_CAPACITY - 1, Math.floor(slotIndex)));
  return `${villageId}__s${safeSlot}`;
}

export function parseVillagePlotId(
  sectorOrPlotId: string | undefined | null,
): { villageId: string; slotIndex: number } | null {
  if (!sectorOrPlotId) return null;
  const idx = sectorOrPlotId.lastIndexOf('__s');
  if (idx > 0) {
    const vId = sectorOrPlotId.slice(0, idx);
    const slot = Number(sectorOrPlotId.slice(idx + 3));
    if (VILLAGE_MAP.has(vId) && Number.isInteger(slot) && slot >= 0 && slot < VILLAGE_SLOT_CAPACITY) {
      return { villageId: vId, slotIndex: slot };
    }
  }
  const legacyVillageId = LEGACY_SECTOR_TO_VILLAGE[sectorOrPlotId];
  if (legacyVillageId && VILLAGE_MAP.has(legacyVillageId)) {
    return { villageId: legacyVillageId, slotIndex: 0 };
  }
  return null;
}

const LEGACY_SECTOR_TO_VILLAGE: Record<string, string> = {};
function bindLegacySector(legacyId: string, municipalityId: string): void {
  const muni = MUNICIPALITY_MAP.get(municipalityId);
  if (muni && muni.villageIds.length > 0) {
    LEGACY_SECTOR_TO_VILLAGE[legacyId] = muni.villageIds[0];
  }
}

bindLegacySector('adjara_kobuleti', 'kobuleti');
bindLegacySector('adjara_gonio', 'batumi');
bindLegacySector('adjara_khulo', 'khulo');
bindLegacySector('guria_lanchkhuti', 'lanchkhuti');
bindLegacySector('guria_ozurgeti', 'ozurgeti');
bindLegacySector('guria_chokhatauri', 'chokhatauri');
bindLegacySector('samegrelo_zugdidi', 'zugdidi');
bindLegacySector('samegrelo_poti', 'poti');
bindLegacySector('samegrelo_martvili', 'martvili');
bindLegacySector('abkhazia_gagra', 'gagra');
bindLegacySector('abkhazia_sokhumi', 'sokhumi');
bindLegacySector('abkhazia_ochamchire', 'ochamchire');
bindLegacySector('svaneti_mestia', 'mestia');
bindLegacySector('svaneti_ushguli', 'mestia');
bindLegacySector('svaneti_lentekhi', 'lentekhi');
bindLegacySector('racha_tsageri', 'tsageri');
bindLegacySector('racha_ambrolauri', 'ambrolauri');
bindLegacySector('racha_oni', 'oni');
bindLegacySector('imereti_kutaisi', 'kutaisi');
bindLegacySector('imereti_vani', 'vani');
bindLegacySector('imereti_zestaponi', 'zestaponi');
bindLegacySector('imereti_sachkhere', 'sachkhere');
bindLegacySector('samtskhe_akhaltsikhe', 'akhaltsikhe');
bindLegacySector('samtskhe_borjomi', 'borjomi');
bindLegacySector('samtskhe_akhalkalaki', 'akhalkalaki');
bindLegacySector('shida_khashuri', 'khashuri');
bindLegacySector('shida_gori', 'gori');
bindLegacySector('shida_kaspi', 'kaspi');
bindLegacySector('mtskheta_kazbegi', 'kazbegi');
bindLegacySector('mtskheta_dusheti', 'dusheti');
bindLegacySector('mtskheta_city', 'mtskheta');
bindLegacySector('kvemo_dmanisi', 'dmanisi');
bindLegacySector('kvemo_bolnisi', 'bolnisi');
bindLegacySector('kvemo_marneuli', 'marneuli');
bindLegacySector('kvemo_rustavi', 'rustavi');
bindLegacySector('kakheti_telavi', 'telavi');
bindLegacySector('kakheti_kvareli', 'kvareli');
bindLegacySector('kakheti_gurjaani', 'gurjaani');
bindLegacySector('kakheti_sighnaghi', 'sighnaghi');

export function resolveHierarchyContextForSector(sectorId: string | undefined | null): {
  village: GeorgiaHierarchyVillage;
  slotIndex: number;
  region: GeorgiaHierarchyRegion;
  municipality: GeorgiaHierarchyMunicipality;
  adminUnit: GeorgiaHierarchyAdminUnit;
} {
  const parsed = parseVillagePlotId(sectorId);
  const village =
    (parsed ? VILLAGE_MAP.get(parsed.villageId) : undefined) ??
    VILLAGE_MAP.get(LEGACY_SECTOR_TO_VILLAGE.adjara_kobuleti) ??
    HIERARCHY_VILLAGES[0];
  const slotIndex = parsed?.slotIndex ?? 0;
  const region = REGION_MAP.get(village.regionId) ?? HIERARCHY_REGIONS[0];
  const municipality = MUNICIPALITY_MAP.get(village.municipalityId) ?? HIERARCHY_MUNICIPALITIES[0];
  const adminUnit = ADMIN_UNIT_MAP.get(village.unitId) ?? HIERARCHY_ADMIN_UNITS[0];
  return { village, slotIndex, region, municipality, adminUnit };
}

/**
 * Generates pre-built road edges connecting nearby municipalities across Georgia
 * (initially all tier 1 = dirt narrow road).
 */
export function buildGlobalMunicipalityRoads(
  tierOverrides: Record<string, RoadTier> = {},
): GlobalRoadEdge[] {
  const edges: GlobalRoadEdge[] = [];
  const seen = new Set<string>();
  for (const m of HIERARCHY_MUNICIPALITIES) {
    const nearest = HIERARCHY_MUNICIPALITIES
      .filter((other) => other.id !== m.id)
      .map((other) => ({
        other,
        dist: Math.hypot(other.x - m.x, other.y - m.y),
      }))
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 2);

    for (const { other } of nearest) {
      const id = m.id < other.id ? `${m.id}__${other.id}` : `${other.id}__${m.id}`;
      if (seen.has(id)) continue;
      seen.add(id);
      edges.push({
        id,
        fromId: m.id,
        toId: other.id,
        fromX: m.x,
        fromY: m.y,
        toX: other.x,
        toY: other.y,
        tier: tierOverrides[id] ?? 1,
      });
    }
  }
  return edges;
}

/**
 * Cascade Sovereignty Label Masking:
 * If all occupied slots in a village (or all child units in a higher tier)
 * belong exclusively to a single Alliance (highest precedence) or a single Player,
 * display their kingdomName in place of the standard geographic name—WITHOUT ever
 * mutating or deleting the underlying original geographic name!
 */
export function resolveCascadeSovereignty(
  originalName: string,
  childVillageIds: string[],
  registriesByVillage: Record<string, VillageRegistryDoc>,
  requiresAllChildrenClaimed: boolean,
): SovereigntyLabelResult {
  const fallback: SovereigntyLabelResult = {
    originalName,
    displayName: originalName,
    isMasked: false,
    sovereigntyKind: 'none',
    ownerUid: null,
    ownerName: null,
    allianceId: null,
    color: null,
  };
  if (childVillageIds.length === 0) return fallback;

  const allianceIds = new Set<string>();
  const ownerUids = new Set<string>();
  let sampleAllianceName: string | null = null;
  let sampleKingdomName: string | null = null;
  let sampleOwnerName: string | null = null;
  let sampleColor: string | null = null;
  let sampleAllianceId: string | null = null;
  let sampleOwnerUid: string | null = null;
  let occupiedVillages = 0;

  for (const vId of childVillageIds) {
    const reg = registriesByVillage[vId];
    if (!reg || reg.occupiedCount <= 0) {
      if (requiresAllChildrenClaimed) return fallback;
      continue;
    }
    const entries = Object.values(reg.slots ?? {});
    if (entries.length === 0) {
      if (requiresAllChildrenClaimed) return fallback;
      continue;
    }
    occupiedVillages++;
    for (const slot of entries) {
      ownerUids.add(slot.ownerUid);
      sampleOwnerUid = slot.ownerUid;
      sampleOwnerName = slot.ownerName;
      sampleKingdomName = slot.kingdomName || slot.ownerName;
      sampleColor = slot.houseColor;
      if (slot.allianceId && slot.allianceKingdomName) {
        allianceIds.add(slot.allianceId);
        sampleAllianceId = slot.allianceId;
        sampleAllianceName = slot.allianceKingdomName;
      } else {
        allianceIds.add('__NONE__');
      }
    }
  }

  if (occupiedVillages === 0) return fallback;

  if (allianceIds.size === 1 && !allianceIds.has('__NONE__') && sampleAllianceName) {
    return {
      originalName,
      displayName: sampleAllianceName,
      isMasked: true,
      sovereigntyKind: 'alliance',
      ownerUid: null,
      ownerName: sampleOwnerName,
      allianceId: sampleAllianceId,
      color: sampleColor,
    };
  }

  if (ownerUids.size === 1 && sampleKingdomName) {
    return {
      originalName,
      displayName: sampleKingdomName,
      isMasked: true,
      sovereigntyKind: 'player',
      ownerUid: sampleOwnerUid,
      ownerName: sampleOwnerName,
      allianceId: null,
      color: sampleColor,
    };
  }

  return fallback;
}
