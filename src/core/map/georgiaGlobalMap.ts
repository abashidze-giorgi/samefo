import type {
  GlobalRegionDef,
  GlobalRegionId,
  GlobalSectorDef,
} from '../types.ts';

/**
 * Stylized cartographic map of Georgia (1000x520 SVG coordinate space)
 * divided into 12 historical Georgian regions, each containing multiple
 * playable local 128x128 estate sections.
 */
export const GEORGIA_REGIONS: GlobalRegionDef[] = [
  {
    id: 'abkhazia',
    name: 'აფხაზეთი',
    subtitle: 'ზღვისპირა ტყეები და კავკასიონის უღელტეხილები',
    path: 'M 78 96 L 146 66 L 236 74 L 298 112 L 320 156 L 280 202 L 222 198 L 160 156 L 104 128 Z',
    labelX: 196,
    labelY: 122,
    fill: '#334636',
    biomeBias: { forestBias: 1.25, quarryBias: 0.9, hillBias: 1.15, oreBias: 0.95 },
  },
  {
    id: 'svaneti',
    name: 'სვანეთი',
    subtitle: 'მაღალმთიანი კოშკები და მადნეული ხეობები',
    path: 'M 298 112 L 378 92 L 454 114 L 444 176 L 374 188 L 320 156 Z',
    labelX: 378,
    labelY: 140,
    fill: '#3E3A33',
    biomeBias: { forestBias: 0.95, quarryBias: 1.25, hillBias: 1.4, oreBias: 1.35 },
  },
  {
    id: 'samegrelo',
    name: 'სამეგრელო',
    subtitle: 'კოლხეთის დაბლობი და მდინარე ენგურის ველები',
    path: 'M 222 198 L 280 202 L 320 156 L 374 188 L 372 254 L 318 286 L 246 276 L 214 238 Z',
    labelX: 294,
    labelY: 234,
    fill: '#2E4734',
    biomeBias: { forestBias: 1.2, quarryBias: 0.85, hillBias: 0.75, oreBias: 0.9 },
  },
  {
    id: 'racha_lechkhumi',
    name: 'რაჭა-ლეჩხუმი',
    subtitle: 'მთიანი ხეობები, კლდეები და რკინის ძარღვები',
    path: 'M 454 114 L 542 126 L 552 192 L 480 218 L 444 176 Z',
    labelX: 496,
    labelY: 164,
    fill: '#3F3B31',
    biomeBias: { forestBias: 1.05, quarryBias: 1.25, hillBias: 1.35, oreBias: 1.25 },
  },
  {
    id: 'guria',
    name: 'გურია',
    subtitle: 'მწვანე გორაკები და ნაყოფიერი ტყიანი ველები',
    path: 'M 246 276 L 318 286 L 348 318 L 324 358 L 254 352 L 236 312 Z',
    labelX: 290,
    labelY: 320,
    fill: '#314C34',
    biomeBias: { forestBias: 1.25, quarryBias: 0.9, hillBias: 1.05, oreBias: 0.9 },
  },
  {
    id: 'adjara',
    name: 'აჭარა',
    subtitle: 'ხულოს ხეობა, ტყეები და შავი ზღვის ციხეები',
    path: 'M 236 352 L 324 358 L 366 392 L 352 444 L 252 436 L 222 396 Z',
    labelX: 292,
    labelY: 398,
    fill: '#2D4937',
    biomeBias: { forestBias: 1.3, quarryBias: 1.0, hillBias: 1.15, oreBias: 1.0 },
  },
  {
    id: 'imereti',
    name: 'იმერეთი',
    subtitle: 'დასავლეთ საქართველოს გული და კირქვის კარიერები',
    path: 'M 374 188 L 444 176 L 480 218 L 516 266 L 474 334 L 348 318 L 318 286 L 372 254 Z',
    labelX: 422,
    labelY: 266,
    fill: '#394B33',
    biomeBias: { forestBias: 1.05, quarryBias: 1.2, hillBias: 0.95, oreBias: 1.1 },
  },
  {
    id: 'samtskhe_javakheti',
    name: 'სამცხე-ჯავახეთი',
    subtitle: 'ზეგანი, ქვის ციხესიმაგრეები და სტრატეგიული უღელტეხილები',
    path: 'M 366 392 L 348 318 L 474 334 L 548 362 L 566 446 L 456 462 L 352 444 Z',
    labelX: 454,
    labelY: 400,
    fill: '#463D2F',
    biomeBias: { forestBias: 0.85, quarryBias: 1.35, hillBias: 1.25, oreBias: 1.15 },
  },
  {
    id: 'shida_kartli',
    name: 'შიდა ქართლი',
    subtitle: 'მტკვრის ნაყოფიერი ველები და სამეფო გზაჯვარედინი',
    path: 'M 542 126 L 622 146 L 642 238 L 622 308 L 516 266 L 480 218 L 552 192 Z',
    labelX: 574,
    labelY: 224,
    fill: '#454330',
    biomeBias: { forestBias: 0.9, quarryBias: 1.0, hillBias: 0.9, oreBias: 1.0 },
  },
  {
    id: 'mtskheta_mtianeti',
    name: 'მცხეთა-მთიანეთი',
    subtitle: 'დარიალის კარი, არაგვის ხეობა და ძველი სატახტო',
    path: 'M 622 146 L 734 156 L 758 242 L 716 306 L 622 308 L 642 238 Z',
    labelX: 690,
    labelY: 224,
    fill: '#3F3C33',
    biomeBias: { forestBias: 0.95, quarryBias: 1.15, hillBias: 1.3, oreBias: 1.1 },
  },
  {
    id: 'kvemo_kartli',
    name: 'ქვემო ქართლი',
    subtitle: 'ოქროსა და რკინის საბადოები, ფართო ველები',
    path: 'M 474 334 L 516 266 L 622 308 L 716 306 L 732 396 L 664 452 L 566 446 L 548 362 Z',
    labelX: 622,
    labelY: 378,
    fill: '#4B412E',
    biomeBias: { forestBias: 0.8, quarryBias: 1.1, hillBias: 0.95, oreBias: 1.35 },
  },
  {
    id: 'kakheti',
    name: 'კახეთი',
    subtitle: 'ალაზნის ველი, ნაყოფიერი მიწები და აღმოსავლეთის საზღვარი',
    path: 'M 734 156 L 844 206 L 914 294 L 928 386 L 836 426 L 732 396 L 716 306 L 758 242 Z',
    labelX: 826,
    labelY: 312,
    fill: '#3E482E',
    biomeBias: { forestBias: 0.9, quarryBias: 0.9, hillBias: 0.85, oreBias: 0.95 },
  },
];

export const GEORGIA_SECTORS: GlobalSectorDef[] = [
  // აჭარა (3)
  { id: 'adjara_kobuleti', regionId: 'adjara', name: 'ქობულეთი', x: 256, y: 372, defaultSeed: 1011 },
  { id: 'adjara_gonio', regionId: 'adjara', name: 'ბათუმი-გონიო', x: 264, y: 416, defaultSeed: 1012 },
  { id: 'adjara_khulo', regionId: 'adjara', name: 'ხულო', x: 326, y: 410, defaultSeed: 1013 },

  // გურია (3)
  { id: 'guria_lanchkhuti', regionId: 'guria', name: 'ლანჩხუთი', x: 266, y: 298, defaultSeed: 1021 },
  { id: 'guria_ozurgeti', regionId: 'guria', name: 'ოზურგეთი', x: 280, y: 334, defaultSeed: 1022 },
  { id: 'guria_chokhatauri', regionId: 'guria', name: 'ჩოხატაური', x: 320, y: 326, defaultSeed: 1023 },

  // სამეგრელო (3)
  { id: 'samegrelo_zugdidi', regionId: 'samegrelo', name: 'ზუგდიდი', x: 286, y: 204, defaultSeed: 1031 },
  { id: 'samegrelo_poti', regionId: 'samegrelo', name: 'ფოთი', x: 250, y: 252, defaultSeed: 1032 },
  { id: 'samegrelo_martvili', regionId: 'samegrelo', name: 'მარტვილი', x: 338, y: 244, defaultSeed: 1033 },

  // აფხაზეთი (3)
  { id: 'abkhazia_gagra', regionId: 'abkhazia', name: 'გაგრა', x: 132, y: 104, defaultSeed: 1041 },
  { id: 'abkhazia_sokhumi', regionId: 'abkhazia', name: 'სოხუმი', x: 206, y: 146, defaultSeed: 1042 },
  { id: 'abkhazia_ochamchire', regionId: 'abkhazia', name: 'ოჩამჩირე', x: 266, y: 168, defaultSeed: 1043 },

  // სვანეთი (3)
  { id: 'svaneti_mestia', regionId: 'svaneti', name: 'მესტია', x: 356, y: 128, defaultSeed: 1051 },
  { id: 'svaneti_ushguli', regionId: 'svaneti', name: 'უშგული', x: 416, y: 126, defaultSeed: 1052 },
  { id: 'svaneti_lentekhi', regionId: 'svaneti', name: 'ლენტეხი', x: 396, y: 166, defaultSeed: 1053 },

  // რაჭა-ლეჩხუმი (3)
  { id: 'racha_tsageri', regionId: 'racha_lechkhumi', name: 'ცაგერი', x: 468, y: 168, defaultSeed: 1061 },
  { id: 'racha_ambrolauri', regionId: 'racha_lechkhumi', name: 'ამბროლაური', x: 500, y: 186, defaultSeed: 1062 },
  { id: 'racha_oni', regionId: 'racha_lechkhumi', name: 'ონი', x: 526, y: 152, defaultSeed: 1063 },

  // იმერეთი (4)
  { id: 'imereti_kutaisi', regionId: 'imereti', name: 'ქუთაისი', x: 396, y: 240, defaultSeed: 1071 },
  { id: 'imereti_vani', regionId: 'imereti', name: 'ვანი', x: 374, y: 294, defaultSeed: 1072 },
  { id: 'imereti_zestaponi', regionId: 'imereti', name: 'ზესტაფონი', x: 448, y: 288, defaultSeed: 1073 },
  { id: 'imereti_sachkhere', regionId: 'imereti', name: 'საჩხერე', x: 472, y: 242, defaultSeed: 1074 },

  // სამცხე-ჯავახეთი (3)
  { id: 'samtskhe_akhaltsikhe', regionId: 'samtskhe_javakheti', name: 'ახალციხე', x: 410, y: 382, defaultSeed: 1081 },
  { id: 'samtskhe_borjomi', regionId: 'samtskhe_javakheti', name: 'ბორჯომი', x: 466, y: 356, defaultSeed: 1082 },
  { id: 'samtskhe_akhalkalaki', regionId: 'samtskhe_javakheti', name: 'ახალქალაქი', x: 496, y: 428, defaultSeed: 1083 },

  // შიდა ქართლი (3)
  { id: 'shida_khashuri', regionId: 'shida_kartli', name: 'ხაშური', x: 534, y: 260, defaultSeed: 1091 },
  { id: 'shida_gori', regionId: 'shida_kartli', name: 'გორი', x: 586, y: 256, defaultSeed: 1092 },
  { id: 'shida_kaspi', regionId: 'shida_kartli', name: 'კასპი', x: 604, y: 288, defaultSeed: 1093 },

  // მცხეთა-მთიანეთი (3)
  { id: 'mtskheta_kazbegi', regionId: 'mtskheta_mtianeti', name: 'სტეფანწმინდა', x: 676, y: 174, defaultSeed: 1101 },
  { id: 'mtskheta_dusheti', regionId: 'mtskheta_mtianeti', name: 'დუშეთი', x: 696, y: 242, defaultSeed: 1102 },
  { id: 'mtskheta_city', regionId: 'mtskheta_mtianeti', name: 'მცხეთა', x: 666, y: 288, defaultSeed: 1103 },

  // ქვემო ქართლი (4)
  { id: 'kvemo_dmanisi', regionId: 'kvemo_kartli', name: 'დმანისი', x: 572, y: 410, defaultSeed: 1111 },
  { id: 'kvemo_bolnisi', regionId: 'kvemo_kartli', name: 'ბოლნისი', x: 616, y: 396, defaultSeed: 1112 },
  { id: 'kvemo_marneuli', regionId: 'kvemo_kartli', name: 'მარნეული', x: 656, y: 368, defaultSeed: 1113 },
  { id: 'kvemo_rustavi', regionId: 'kvemo_kartli', name: 'რუსთავი', x: 694, y: 344, defaultSeed: 1114 },

  // კახეთი (4)
  { id: 'kakheti_telavi', regionId: 'kakheti', name: 'თელავი', x: 780, y: 268, defaultSeed: 1121 },
  { id: 'kakheti_kvareli', regionId: 'kakheti', name: 'ყვარელი', x: 834, y: 256, defaultSeed: 1122 },
  { id: 'kakheti_gurjaani', regionId: 'kakheti', name: 'გურჯაანი', x: 816, y: 326, defaultSeed: 1123 },
  { id: 'kakheti_sighnaghi', regionId: 'kakheti', name: 'სიღნაღი', x: 868, y: 364, defaultSeed: 1124 },
];

export const DEFAULT_SECTOR_ID = 'adjara_kobuleti';
export const DEFAULT_REGION_ID: GlobalRegionId = 'adjara';

export function getRegionById(regionId: string | undefined): GlobalRegionDef {
  return (
    GEORGIA_REGIONS.find((r) => r.id === regionId) ?? GEORGIA_REGIONS[5] // adjara
  );
}

export function getSectorById(sectorId: string | undefined): GlobalSectorDef {
  return (
    GEORGIA_SECTORS.find((s) => s.id === sectorId) ?? GEORGIA_SECTORS[0]
  );
}

export function getSectorsForRegion(regionId: GlobalRegionId): GlobalSectorDef[] {
  return GEORGIA_SECTORS.filter((s) => s.regionId === regionId);
}
