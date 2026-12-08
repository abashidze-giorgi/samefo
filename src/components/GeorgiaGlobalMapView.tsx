import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Castle,
  Compass,
  Crown,
  Mountain,
  RefreshCw,
  ShieldAlert,
  Swords,
  Trees,
  Users,
} from 'lucide-react';
import type {
  GlobalRegionId,
  GlobalSectorDef,
  GlobalSectorRecord,
} from '../core/types.ts';
import {
  GEORGIA_REGIONS,
  GEORGIA_SECTORS,
  getRegionById,
  getSectorById,
} from '../core/map/georgiaGlobalMap.ts';

interface GeorgiaGlobalMapViewProps {
  currentUid: string;
  mySectorId: string | null;
  activeSectorId: string;
  globalSectors: Record<string, GlobalSectorRecord>;
  raidAlert: { sectorId: string; attackerName: string } | null;
  busy: boolean;
  onRefreshSectors: () => void;
  onClaimSector: (sector: GlobalSectorDef) => void;
  onEnterMySector: (sector: GlobalSectorDef) => void;
  onLaunchRaid: (
    sector: GlobalSectorDef,
    raidForce: { moduleId: string; count: number }[],
  ) => void;
  onReturnToActiveEstate: () => void;
}

type SectorFilter = 'all' | 'mine' | 'occupied' | 'free';

export const GeorgiaGlobalMapView: React.FC<GeorgiaGlobalMapViewProps> = ({
  currentUid,
  mySectorId,
  activeSectorId,
  globalSectors,
  raidAlert,
  busy,
  onRefreshSectors,
  onClaimSector,
  onEnterMySector,
  onLaunchRaid,
  onReturnToActiveEstate,
}) => {
  const initialSector =
    getSectorById(mySectorId || activeSectorId) ?? GEORGIA_SECTORS[0];
  const [selectedRegionId, setSelectedRegionId] = useState<GlobalRegionId>(
    initialSector.regionId,
  );
  const [selectedSectorId, setSelectedSectorId] = useState<string>(
    initialSector.id,
  );
  const [filter, setFilter] = useState<SectorFilter>('all');

  const selectedRegion = getRegionById(selectedRegionId) ?? GEORGIA_REGIONS[0];
  const selectedSector =
    getSectorById(selectedSectorId) ?? GEORGIA_SECTORS[0];
  const selectedRecord = globalSectors[selectedSector.id];

  const isSelectedMine =
    selectedSector.id === mySectorId ||
    selectedRecord?.ownerUid === currentUid;
  const isSelectedOccupiedByOther =
    Boolean(selectedRecord?.ownerUid) &&
    selectedRecord?.ownerUid !== currentUid;

  const stats = useMemo(() => {
    let occupied = 0;
    let underRaid = 0;
    for (const s of GEORGIA_SECTORS) {
      const rec = globalSectors[s.id];
      if (rec?.ownerUid) occupied++;
      if (rec?.underRaid) underRaid++;
    }
    return {
      total: GEORGIA_SECTORS.length,
      occupied,
      free: GEORGIA_SECTORS.length - occupied,
      underRaid,
    };
  }, [globalSectors]);

  const filteredSectors = useMemo(() => {
    return GEORGIA_SECTORS.filter((s) => {
      const rec = globalSectors[s.id];
      const mine = s.id === mySectorId || rec?.ownerUid === currentUid;
      const occupied = Boolean(rec?.ownerUid);
      if (filter === 'mine') return mine;
      if (filter === 'occupied') return occupied && !mine;
      if (filter === 'free') return !occupied;
      return s.regionId === selectedRegionId;
    });
  }, [filter, selectedRegionId, globalSectors, mySectorId, currentUid]);

  const handleSelectRegion = (regionId: GlobalRegionId) => {
    setSelectedRegionId(regionId);
    setFilter('all');
    const firstInRegion = GEORGIA_SECTORS.find((s) => s.regionId === regionId);
    if (firstInRegion) {
      setSelectedSectorId(firstInRegion.id);
    }
  };

  const handleSelectSector = (sector: GlobalSectorDef) => {
    setSelectedRegionId(sector.regionId);
    setSelectedSectorId(sector.id);
  };

  return (
    <div className="h-dvh w-screen flex flex-col bg-[#161310] text-[#F2E9D8] overflow-hidden">
      {/* Top Atlas Bar */}
      <header className="w-full bg-[#24201B] border-b border-[#DAC8A8]/20 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onReturnToActiveEstate}
            className="px-2.5 py-1.5 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#DAC8A8]/20 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#C89B3C]" />
            <span>ლოკალურ რუკაზე</span>
          </button>

          <div>
            <h1 className="font-display text-base sm:text-lg font-bold text-[#F2E9D8] leading-tight">
              საქართველოს გლობალური რუკა
            </h1>
            <p className="text-[11px] text-[#B8AA92] hidden sm:block">
              12 ისტორიული კუთხე · {stats.total} საფეოდალო სექცია (128×128 თითოეული)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 text-xs">
          <div className="hidden md:flex items-center gap-3 text-[#B8AA92] bg-[#1B1814] border border-[#DAC8A8]/15 rounded px-3 py-1">
            <span>
              დაკავებული:{' '}
              <strong className="font-numeric tabular-nums text-[#F2E9D8]">
                {stats.occupied}
              </strong>
            </span>
            <span className="text-[#DAC8A8]/25">|</span>
            <span>
              თავისუფალი:{' '}
              <strong className="font-numeric tabular-nums text-[#86EFAC]">
                {stats.free}
              </strong>
            </span>
            {stats.underRaid > 0 && (
              <>
                <span className="text-[#DAC8A8]/25">|</span>
                <span className="text-[#FCA5A5] font-semibold">
                  ლაშქრობა: <strong className="font-numeric tabular-nums">{stats.underRaid}</strong>
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={onRefreshSectors}
            title="სექტორების განახლება"
            className="px-2.5 py-1.5 rounded bg-[#1B1814] hover:bg-[#2E2923] border border-[#DAC8A8]/20 text-xs text-[#E5D3A6] flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">განახლება</span>
          </button>
        </div>
      </header>

      {/* Incoming Raid Banner */}
      {raidAlert && (
        <div className="bg-[#5C1A1B] border-b border-[#EF4444]/60 px-4 py-2 flex items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-2 font-semibold text-[#FEE2E2]">
            <ShieldAlert className="w-4 h-4 text-[#FCA5A5] shrink-0" />
            <span>
              თქვენს სამფლობელოზე თავდასხმაა! თავდამსხმელი: {raidAlert.attackerName}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const s = getSectorById(raidAlert.sectorId);
              if (s) onEnterMySector(s);
            }}
            className="px-3 py-1 rounded bg-[#EF4444] hover:bg-[#DC2626] text-white font-semibold whitespace-nowrap cursor-pointer"
          >
            დაცვაზე გადასვლა
          </button>
        </div>
      )}

      {/* Main Split: Cartographic SVG Atlas + Sector Inspector Sidebar */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        {/* Left: Interactive Georgia Historical Map */}
        <div className="flex-1 relative min-h-[300px] bg-[#171A1C] flex flex-col items-center justify-center p-2 sm:p-4 overflow-hidden">
          <div className="w-full h-full max-w-[1080px] flex items-center justify-center relative">
            <svg
              viewBox="0 0 1000 520"
              className="w-full h-full max-h-[76vh] drop-shadow-2xl select-none"
              role="img"
              aria-label="საქართველოს ისტორიული კუთხეების რუკა"
            >
              <defs>
                <radialGradient id="atlasBg" cx="50%" cy="48%" r="65%">
                  <stop offset="0%" stopColor="#26231D" />
                  <stop offset="100%" stopColor="#141310" />
                </radialGradient>
                <linearGradient id="blackSea" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#152A36" stopOpacity="0.95" />
                  <stop offset="70%" stopColor="#1B3544" stopOpacity="0.72" />
                  <stop offset="100%" stopColor="#1B3544" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Parchment Slate Frame */}
              <rect
                x="10"
                y="10"
                width="980"
                height="500"
                rx="14"
                fill="url(#atlasBg)"
                stroke="#C89B3C"
                strokeOpacity="0.28"
                strokeWidth="1.5"
              />

              {/* Black Sea Basin (West) */}
              <path
                d="M 12 100 Q 110 140 168 188 Q 220 250 225 320 Q 225 400 200 450 L 12 450 Z"
                fill="url(#blackSea)"
              />
              <text
                x="78"
                y="310"
                fill="#6EA2BE"
                fillOpacity="0.58"
                fontSize="14"
                fontWeight="600"
                letterSpacing="1.5"
              >
                შავი ზღვა
              </text>

              {/* Subtle Greater Caucasus Ridge Line (North) */}
              <path
                d="M 110 56 Q 310 62 490 96 Q 690 120 885 186"
                fill="none"
                stroke="#DAC8A8"
                strokeOpacity="0.18"
                strokeWidth="2"
                strokeDasharray="6 6"
              />
              <text
                x="490"
                y="72"
                textAnchor="middle"
                fill="#B8AA92"
                fillOpacity="0.5"
                fontSize="12"
                fontWeight="600"
                letterSpacing="2"
              >
                კავკასიონის ქედი
              </text>

              {/* 12 Historical Regions */}
              {GEORGIA_REGIONS.map((region) => {
                const isSelected = region.id === selectedRegionId;
                const regionHasMySector = GEORGIA_SECTORS.some(
                  (s) =>
                    s.regionId === region.id &&
                    (s.id === mySectorId ||
                      globalSectors[s.id]?.ownerUid === currentUid),
                );
                return (
                  <g
                    key={region.id}
                    onClick={() => handleSelectRegion(region.id)}
                    className="cursor-pointer transition-opacity"
                  >
                    <path
                      d={region.path}
                      fill={region.fill}
                      fillOpacity={isSelected ? 0.96 : 0.78}
                      stroke={
                        isSelected
                          ? '#F0C952'
                          : regionHasMySector
                            ? '#38BDF8'
                            : '#DAC8A8'
                      }
                      strokeOpacity={isSelected ? 1 : regionHasMySector ? 0.85 : 0.35}
                      strokeWidth={isSelected ? 2.6 : 1.25}
                    />
                    <text
                      x={region.labelX}
                      y={region.labelY}
                      textAnchor="middle"
                      fill={isSelected ? '#F7E7B8' : '#E2D6BE'}
                      fontSize={isSelected ? '13' : '11.5'}
                      fontWeight={isSelected ? '700' : '600'}
                      className="pointer-events-none"
                      style={{
                        paintOrder: 'stroke',
                        stroke: '#14110E',
                        strokeWidth: 3,
                        strokeLinejoin: 'round',
                      }}
                    >
                      {region.name}
                    </text>
                  </g>
                );
              })}

              {/* 39 Estate Sector Pins */}
              {GEORGIA_SECTORS.map((sector) => {
                const rec = globalSectors[sector.id];
                const isMine =
                  sector.id === mySectorId || rec?.ownerUid === currentUid;
                const isOccupied = Boolean(rec?.ownerUid);
                const isUnderRaid = Boolean(rec?.underRaid);
                const isSelected = sector.id === selectedSectorId;

                let fillCol = '#7E8E68'; // Free
                let strokeCol = '#E6DEC8';
                if (isUnderRaid) {
                  fillCol = '#EF4444';
                  strokeCol = '#FEF08A';
                } else if (isMine) {
                  fillCol = '#38BDF8';
                  strokeCol = '#F5D36C';
                } else if (isOccupied) {
                  fillCol = '#B45309';
                  strokeCol = '#FDE68A';
                }

                return (
                  <g
                    key={sector.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectSector(sector);
                    }}
                    className="cursor-pointer"
                  >
                    {isSelected && (
                      <circle
                        cx={sector.x}
                        cy={sector.y}
                        r={12}
                        fill="none"
                        stroke="#F5D36C"
                        strokeWidth={2}
                      />
                    )}
                    <circle
                      cx={sector.x}
                      cy={sector.y}
                      r={isSelected ? 7.5 : isMine ? 6.5 : 5.2}
                      fill={fillCol}
                      stroke={strokeCol}
                      strokeWidth={isSelected || isMine ? 2 : 1.2}
                    />
                    <title>
                      {sector.name} —{' '}
                      {isMine
                        ? 'ჩემი სამფლობელო'
                        : isOccupied
                          ? `მფლობელი: ${rec?.ownerName ?? 'ფეოდალი'}`
                          : 'თავისუფალი სექცია'}
                    </title>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Cartographic Legend */}
          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-[#CFC3AB] bg-[#24201B]/90 border border-[#DAC8A8]/18 rounded px-3.5 py-1.5">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#38BDF8] border border-[#F5D36C]" />
              ჩემი სამფლობელო
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#7E8E68] border border-[#E6DEC8]" />
              თავისუფალი
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#B45309] border border-[#FDE68A]" />
              სხვა ფეოდალი
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] border border-[#FEF08A]" />
              თავდასხმა მიმდინარეობს
            </span>
          </div>
        </div>

        {/* Right: Region & Sector Detail + Actions Panel */}
        <aside className="w-full lg:w-[370px] xl:w-[400px] bg-[#211D18] border-t lg:border-t-0 lg:border-l border-[#DAC8A8]/20 flex flex-col min-h-0 shrink-0">
          {/* Selected Region Header */}
          <div className="p-3.5 border-b border-[#DAC8A8]/15 bg-[#27221C]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-[#C89B3C] shrink-0" />
                <h2 className="font-display text-base font-bold text-[#F2E9D8]">
                  {selectedRegion.name}
                </h2>
              </div>
              <span className="text-[11px] text-[#C89B3C] font-semibold">
                128×128 ლოკალური
              </span>
            </div>
            <p className="text-xs text-[#B8AA92] mt-1 leading-relaxed">
              {selectedRegion.subtitle}
            </p>
            <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px] text-[#D7CCB6]">
              <div className="bg-[#1B1814] border border-[#DAC8A8]/12 rounded px-2 py-1 flex items-center gap-1">
                <Trees className="w-3 h-3 text-[#65A30D] shrink-0" />
                <span>ტყე ×{selectedRegion.biomeBias.forestBias.toFixed(1)}</span>
              </div>
              <div className="bg-[#1B1814] border border-[#DAC8A8]/12 rounded px-2 py-1 flex items-center gap-1">
                <Mountain className="w-3 h-3 text-[#A8A29E] shrink-0" />
                <span>ქვა ×{selectedRegion.biomeBias.quarryBias.toFixed(1)}</span>
              </div>
              <div className="bg-[#1B1814] border border-[#DAC8A8]/12 rounded px-2 py-1 flex items-center gap-1">
                <Crown className="w-3 h-3 text-[#EAB308] shrink-0" />
                <span>მადანი ×{selectedRegion.biomeBias.oreBias.toFixed(1)}</span>
              </div>
            </div>
          </div>

          {/* Selected Sector Card & Primary Actions */}
          <div className="p-3.5 border-b border-[#DAC8A8]/15 bg-[#1B1814]">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] text-[#B8AA92]">არჩეული სექცია</div>
                <div className="text-sm font-bold text-[#F7E7B8] flex items-center gap-1.5">
                  <Castle className="w-4 h-4 text-[#C89B3C] shrink-0" />
                  <span>{selectedSector.name}</span>
                </div>
              </div>
              <span
                className={`text-[11px] font-semibold px-2 py-0.5 rounded border whitespace-nowrap ${
                  selectedRecord?.underRaid
                    ? 'bg-[#5C1A1B] border-[#EF4444]/60 text-[#FECACA]'
                    : isSelectedMine
                      ? 'bg-[#0C3547] border-[#38BDF8]/50 text-[#BAE6FD]'
                      : isSelectedOccupiedByOther
                        ? 'bg-[#45270C] border-[#F59E0B]/50 text-[#FDE68A]'
                        : 'bg-[#21331E] border-[#65A30D]/50 text-[#D9F99D]'
                }`}
              >
                {selectedRecord?.underRaid
                  ? 'ბრძოლაა'
                  : isSelectedMine
                    ? 'ჩემი სამფლობელო'
                    : isSelectedOccupiedByOther
                      ? 'დაკავებული'
                      : 'თავისუფალი'}
              </span>
            </div>

            <div className="mt-2.5 flex items-center justify-between text-xs text-[#CFC3AB]">
              <span>
                მფლობელი:{' '}
                <strong className="text-[#F2E9D8]">
                  {isSelectedMine
                    ? 'თქვენ'
                    : selectedRecord?.ownerName || 'არ ჰყავს (თავისუფალი)'}
                </strong>
              </span>
              {selectedRecord && selectedRecord.ownerUid && (
                <span className="font-numeric tabular-nums text-[11px] text-[#B8AA92]">
                  შენობა: {selectedRecord.buildingsCount} · მეომარი/გლეხი:{' '}
                  {selectedRecord.unitsCount}
                </span>
              )}
            </div>

            {/* Action Buttons */}
            <div className="mt-3 flex flex-col gap-2">
              {isSelectedMine ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onEnterMySector(selectedSector)}
                  className="w-full py-2 px-3 rounded bg-[#C89B3C] hover:bg-[#D9AC4A] text-[#1A1612] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Castle className="w-4 h-4" />
                  <span>ჩემს სამფლობელოში შესვლა</span>
                </button>
              ) : !isSelectedOccupiedByOther ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onClaimSector(selectedSector)}
                  className="w-full py-2 px-3 rounded bg-[#4D7C0F] hover:bg-[#5E9415] text-[#F7FEE7] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Crown className="w-4 h-4" />
                  <span>
                    {mySectorId
                      ? 'ამ სექციაში გადასახლება'
                      : 'სამფლობელოს დაკავება და შესვლა'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onLaunchRaid(selectedSector, [
                      { moduleId: 'swordsman', count: 6 },
                      { moduleId: 'archer', count: 4 },
                      { moduleId: 'cavalry', count: 3 },
                    ])
                  }
                  className="w-full py-2 px-3 rounded bg-[#9E2A2B] hover:bg-[#B83234] text-[#F2E9D8] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Swords className="w-4 h-4" />
                  <span>ლაშქრობა / თავდასხმა (13 მეომარი)</span>
                </button>
              )}

              {!isSelectedMine && !isSelectedOccupiedByOther && mySectorId && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    onLaunchRaid(selectedSector, [
                      { moduleId: 'swordsman', count: 5 },
                      { moduleId: 'archer', count: 3 },
                      { moduleId: 'cavalry', count: 2 },
                    ])
                  }
                  className="w-full py-1.5 px-3 rounded bg-[#2E2923] hover:bg-[#3A342C] border border-[#DAC8A8]/20 text-[#E5D3A6] font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Swords className="w-3.5 h-3.5 text-[#EF4444]" />
                  <span>სასწავლო ლაშქრობა ამ სექციაზე</span>
                </button>
              )}
            </div>
          </div>

          {/* Filter Tabs + Sector List */}
          <div className="px-3 pt-2.5 pb-1.5 flex items-center gap-1 border-b border-[#DAC8A8]/12">
            {(
              [
                ['all', 'კუთხე'],
                ['mine', 'ჩემი'],
                ['occupied', 'დაკავებული'],
                ['free', 'თავისუფალი'],
              ] as [SectorFilter, string][]
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`flex-1 py-1 px-1.5 rounded text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  filter === key
                    ? 'bg-[#C89B3C] text-[#1A1612]'
                    : 'bg-[#1B1814] text-[#B8AA92] hover:text-[#F2E9D8]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
            {filteredSectors.length === 0 ? (
              <div className="text-center py-6 text-xs text-[#9C8F78]">
                ამ ფილტრით სექცია არ მოიძებნა.
              </div>
            ) : (
              filteredSectors.map((sector) => {
                const rec = globalSectors[sector.id];
                const mine =
                  sector.id === mySectorId || rec?.ownerUid === currentUid;
                const occupied = Boolean(rec?.ownerUid);
                const reg = getRegionById(sector.regionId);
                const isSel = sector.id === selectedSectorId;
                return (
                  <button
                    key={sector.id}
                    type="button"
                    onClick={() => handleSelectSector(sector)}
                    className={`w-full text-left px-3 py-2 rounded border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      isSel
                        ? 'bg-[#2E2820] border-[#C89B3C]'
                        : 'bg-[#1B1814] border-[#DAC8A8]/12 hover:border-[#DAC8A8]/30'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F2E9D8] truncate">
                        {sector.name}
                      </div>
                      <div className="text-[10px] text-[#9C8F78] truncate">
                        {reg?.name} ·{' '}
                        {mine
                          ? 'თქვენი სამფლობელო'
                          : occupied
                            ? rec?.ownerName || 'ფეოდალი'
                            : 'თავისუფალი მიწა'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {rec?.underRaid && (
                        <Swords className="w-3.5 h-3.5 text-[#EF4444]" />
                      )}
                      {mine ? (
                        <Crown className="w-3.5 h-3.5 text-[#38BDF8]" />
                      ) : occupied ? (
                        <Users className="w-3.5 h-3.5 text-[#F59E0B]" />
                      ) : (
                        <span className="text-[10px] text-[#86EFAC] font-semibold">
                          თავისუფალი
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
