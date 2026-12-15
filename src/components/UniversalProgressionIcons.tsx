import React, { useId } from 'react';
import type { TechnologyEffectKind } from '../core/types.ts';

interface TechIconProps {
  techId: string;
  effectKind?: TechnologyEffectKind;
  className?: string;
}

interface BuildingUpgradeIconProps {
  buildingId: string;
  targetLevel: number;
  className?: string;
}

interface MaxSealIconProps {
  className?: string;
}

/**
 * Shared medieval SVG emblem base plate (identical across ALL factions/principalities).
 * Subtle beveled dark bronze-slate backdrop so intricate steel, gold, timber, and fire
 * silhouettes read cleanly at 28px..52px in HUD tiles and Admin Editor cards.
 */
function IconFrame({
  uid,
  tone = 'bronze',
  children,
}: {
  uid: string;
  tone?: 'bronze' | 'gold' | 'steel' | 'emerald' | 'crimson';
  children: React.ReactNode;
}) {
  const bgMap = {
    bronze: ['#2A2016', '#16110B', '#A67C3D'],
    gold: ['#322613', '#181209', '#E0B44A'],
    steel: ['#1D252E', '#10151B', '#7C93AA'],
    emerald: ['#16261B', '#0C160F', '#4E9A62'],
    crimson: ['#2E1717', '#170B0B', '#B9534B'],
  }[tone];

  return (
    <>
      <defs>
        <radialGradient id={`${uid}-bg`} cx="50%" cy="35%" r="70%">
          <stop offset="0%" stopColor={bgMap[0]} />
          <stop offset="100%" stopColor={bgMap[1]} />
        </radialGradient>
        <linearGradient id={`${uid}-gold`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#FCE79C" />
          <stop offset="50%" stopColor="#D4A43C" />
          <stop offset="100%" stopColor="#8B631E" />
        </linearGradient>
        <linearGradient id={`${uid}-steel`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#F1F5F9" />
          <stop offset="55%" stopColor="#94A3B8" />
          <stop offset="100%" stopColor="#475569" />
        </linearGradient>
        <linearGradient id={`${uid}-wood`} x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#C4864B" />
          <stop offset="100%" stopColor="#6D411E" />
        </linearGradient>
        <linearGradient id={`${uid}-stone`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#CBD5E1" />
          <stop offset="55%" stopColor="#8592A3" />
          <stop offset="100%" stopColor="#475569" />
        </linearGradient>
        <linearGradient id={`${uid}-fire`} x1="0%" y1="100%" x2="0%" y2="0%">
          <stop offset="0%" stopColor="#DC2626" />
          <stop offset="55%" stopColor="#F59E0B" />
          <stop offset="100%" stopColor="#FEF08A" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="44"
        height="44"
        rx="5"
        fill={`url(#${uid}-bg)`}
        stroke={bgMap[2]}
        strokeOpacity="0.65"
        strokeWidth="1.4"
      />
      <rect
        x="4.5"
        y="4.5"
        width="39"
        height="39"
        rx="3.5"
        fill="none"
        stroke={bgMap[2]}
        strokeOpacity="0.22"
        strokeWidth="0.9"
      />
      {children}
    </>
  );
}

/** Subtle upward progression chevron badge inside upgrade icons (distinct II vs III accents) */
function LevelUpgradeChevron({
  uid,
  level,
}: {
  uid: string;
  level: number;
}) {
  const isTier3 = level >= 3;
  return (
    <g>
      <path
        d="M7 13.5 L11.5 8.5 L16 13.5"
        fill="none"
        stroke={`url(#${uid}-gold)`}
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {isTier3 && (
        <path
          d="M7 18 L11.5 13 L16 18"
          fill="none"
          stroke="#FCE79C"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </g>
  );
}

function resolveTechFallbackId(effectKind?: TechnologyEffectKind): string {
  switch (effectKind) {
    case 'carry_capacity_flat':
      return 'tech_wheelbarrows';
    case 'attack_percent':
      return 'tech_steel_forging';
    case 'defense_percent':
      return 'tech_chainmail_armor';
    case 'infantry_attack_percent':
      return 'tech_infantry_drill';
    case 'ranged_attack_percent':
    case 'ranged_reload_percent':
      return 'tech_fletching';
    case 'cavalry_speed_percent':
      return 'tech_stirrups';
    case 'gather_speed_percent':
      return 'tech_royal_tactics';
    case 'farm_gather_percent':
      return 'tech_iron_plow';
    case 'mine_output_percent':
      return 'tech_deep_shafts';
    case 'build_speed_percent':
    case 'building_hp_percent':
    case 'heal_rate_percent':
    case 'heal_radius_flat':
    case 'monastery_heal_allies':
      return 'tech_architecture';
    case 'stone_bridges':
      return 'tech_stone_bridges';
    default:
      return 'tech_royal_tactics';
  }
}

/**
 * Universal, faction-independent medieval SVG icon for all 12 technologies
 * (plus deterministic fallback by effectKind for any custom admin-added technology).
 */
export const UniversalTechIcon: React.FC<TechIconProps> = ({
  techId,
  effectKind,
  className = 'w-8 h-8',
}) => {
  const uid = useId().replace(/:/g, '');
  const knownIds = new Set([
    'tech_wheelbarrows',
    'tech_bronze_ordnance',
    'tech_steel_forging',
    'tech_royal_tactics',
    'tech_iron_plow',
    'tech_stirrups',
    'tech_infantry_drill',
    'tech_fletching',
    'tech_deep_shafts',
    'tech_architecture',
    'tech_chainmail_armor',
    'tech_stone_bridges',
  ]);
  const key = knownIds.has(techId) ? techId : resolveTechFallbackId(effectKind);

  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      aria-hidden="true"
    >
      {key === 'tech_wheelbarrows' && (
        <IconFrame uid={uid} tone="bronze">
          {/* Wooden handles & frame */}
          <path
            d="M8 25 L35 28 M12 31 L33 31"
            stroke={`url(#${uid}-wood)`}
            strokeWidth="2.6"
            strokeLinecap="round"
          />
          {/* Leg support */}
          <path
            d="M17 31 L15 39 L19 39"
            fill="none"
            stroke="#8B5A2B"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Timber / cargo heap */}
          <circle cx="21" cy="20" r="3.4" fill="#A66D38" stroke="#533015" strokeWidth="1" />
          <circle cx="26.5" cy="19.5" r="3.4" fill="#B87A42" stroke="#533015" strokeWidth="1" />
          <circle cx="23.5" cy="15.5" r="3.2" fill="#CE8E52" stroke="#533015" strokeWidth="1" />
          {/* Wooden barrow tray */}
          <path
            d="M15 21 L32 22 L29 31 L17 30 Z"
            fill={`url(#${uid}-wood)`}
            stroke="#3B210E"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Spoked iron-rimmed wheel */}
          <circle
            cx="35.5"
            cy="33"
            r="6.8"
            fill="#1D1610"
            stroke={`url(#${uid}-steel)`}
            strokeWidth="2.2"
          />
          <path
            d="M35.5 26.5 V39.5 M29 33 H42 M31 28.5 L40 37.5 M40 28.5 L31 37.5"
            stroke="#A87442"
            strokeWidth="1.2"
          />
          <circle cx="35.5" cy="33" r="1.9" fill={`url(#${uid}-gold)`} />
        </IconFrame>
      )}

      {key === 'tech_bronze_ordnance' && (
        <IconFrame uid={uid} tone="crimson">
          {/* Cannonballs */}
          <circle cx="13" cy="37" r="3.3" fill={`url(#${uid}-steel)`} />
          <circle cx="19" cy="37" r="3.3" fill={`url(#${uid}-steel)`} />
          <circle cx="16" cy="32.3" r="3.2" fill="#64748B" />
          {/* Cast bronze barrel */}
          <g transform="rotate(-14 25 22)">
            <rect
              x="12"
              y="17"
              width="25"
              height="8.5"
              rx="2.5"
              fill={`url(#${uid}-gold)`}
              stroke="#5A3C12"
              strokeWidth="1.2"
            />
            <rect x="35" y="15.8" width="4" height="10.8" rx="1.2" fill="#FDE68A" stroke="#785318" strokeWidth="1" />
            <circle cx="11" cy="21.2" r="2.2" fill="#D4A43C" />
            {/* Fuse spark */}
            <path
              d="M15 17 Q14 12 10 11"
              fill="none"
              stroke="#D6C9B4"
              strokeWidth="1.2"
            />
            <circle cx="9.5" cy="10.8" r="2.6" fill={`url(#${uid}-fire)`} />
          </g>
          {/* Oak gun carriage & spoked wheel */}
          <path
            d="M10 34 L27 27 L31 31 L14 37 Z"
            fill={`url(#${uid}-wood)`}
            stroke="#3A200E"
            strokeWidth="1.2"
          />
          <circle
            cx="29"
            cy="33"
            r="6.5"
            fill="#1D1610"
            stroke="#C4864B"
            strokeWidth="2.2"
          />
          <circle cx="29" cy="33" r="2" fill={`url(#${uid}-gold)`} />
        </IconFrame>
      )}

      {key === 'tech_steel_forging' && (
        <IconFrame uid={uid} tone="steel">
          {/* Glowing anvil */}
          <path
            d="M9 28 H37 L32 32 H28 L31 40 H15 L18 32 H12 Z"
            fill={`url(#${uid}-steel)`}
            stroke="#1E293B"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* White-hot tempered blade resting on anvil */}
          <path
            d="M12 24.5 L35 23 L39 24.8 L35 26.5 L12 26 Z"
            fill={`url(#${uid}-fire)`}
            stroke="#FEF9C3"
            strokeWidth="0.9"
          />
          {/* Forge hammer */}
          <g transform="rotate(-32 25 14)">
            <rect x="23" y="13" width="3.2" height="14" rx="1" fill={`url(#${uid}-wood)`} />
            <rect
              x="17"
              y="8"
              width="14"
              height="6.5"
              rx="1.2"
              fill={`url(#${uid}-steel)`}
              stroke="#1E293B"
              strokeWidth="1.1"
            />
          </g>
          {/* Sparks */}
          <circle cx="19" cy="20" r="1.4" fill="#FEF08A" />
          <circle cx="32" cy="18" r="1.6" fill="#F59E0B" />
          <circle cx="36" cy="21" r="1.1" fill="#FEF08A" />
          <circle cx="15" cy="18" r="1.1" fill="#F59E0B" />
        </IconFrame>
      )}

      {key === 'tech_royal_tactics' && (
        <IconFrame uid={uid} tone="gold">
          {/* Unfurled parchment scroll */}
          <path
            d="M12 11 C12 9 14 8 16 8 H35 C37 8 38 9.5 38 11.5 V34 C38 36 36.5 37.5 34.5 37.5 H14 C12 37.5 10.5 36 10.5 34 Z"
            fill="#F4E7C8"
            stroke="#8B631E"
            strokeWidth="1.4"
          />
          <rect x="9" y="8" width="5" height="6" rx="2.2" fill="#D4B47A" stroke="#785318" strokeWidth="1" />
          <rect x="33" y="34" width="6" height="5.5" rx="2.2" fill="#D4B47A" stroke="#785318" strokeWidth="1" />
          {/* Royal crown crest at top of map */}
          <path
            d="M18 17 L19.5 12.5 L22.5 15 L24.5 11.5 L26.5 15 L29.5 12.5 L31 17 Z"
            fill={`url(#${uid}-gold)`}
            stroke="#6B4812"
            strokeWidth="0.9"
          />
          {/* Tactical battle arrow & markers */}
          <path
            d="M16 28 Q22 21 31 23"
            fill="none"
            stroke="#9E2A2B"
            strokeWidth="2"
            strokeDasharray="2.5 2"
          />
          <path d="M29.5 20.5 L33.5 23 L29.5 25.5 Z" fill="#9E2A2B" />
          <circle cx="16" cy="28" r="2.1" fill="#2563EB" />
          {/* Crimson wax seal */}
          <circle cx="31" cy="31.5" r="4.2" fill="#B91C1C" stroke="#7F1D1D" strokeWidth="1" />
          <circle cx="31" cy="31.5" r="2.2" fill="#EF4444" />
        </IconFrame>
      )}

      {key === 'tech_iron_plow' && (
        <IconFrame uid={uid} tone="emerald">
          {/* Soil furrow waves */}
          <path
            d="M7 36 Q15 32 23 36 T41 36 V41 H7 Z"
            fill="#784E24"
            stroke="#4A2E11"
            strokeWidth="1"
          />
          {/* Wooden plow beam & twin handles */}
          <path
            d="M11 14 L17 24 L37 28"
            fill="none"
            stroke={`url(#${uid}-wood)`}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M9 18 L15 26"
            stroke="#8B5A2B"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          {/* Heavy forged iron plowshare & coulter */}
          <path
            d="M18 25 L31 27 L37 35 L20 35 Z"
            fill={`url(#${uid}-steel)`}
            stroke="#1E293B"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <path
            d="M27 21 L24 31"
            stroke="#E2E8F0"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {/* Front guide wheel */}
          <circle cx="37.5" cy="29.5" r="4.2" fill="#1E293B" stroke={`url(#${uid}-gold)`} strokeWidth="1.6" />
        </IconFrame>
      )}

      {key === 'tech_stirrups' && (
        <IconFrame uid={uid} tone="gold">
          {/* Leather suspension strap */}
          <rect
            x="21.5"
            y="7"
            width="5"
            height="10"
            rx="1.5"
            fill={`url(#${uid}-wood)`}
            stroke="#3B210E"
            strokeWidth="1"
          />
          {/* Brass buckle */}
          <rect x="20.5" y="10" width="7" height="4.5" rx="1" fill="none" stroke={`url(#${uid}-gold)`} strokeWidth="1.5" />
          {/* Forged iron arch stirrup */}
          <path
            d="M24 16 C16 17 13 26 14 35 H34 C35 26 32 17 24 16 Z"
            fill="none"
            stroke={`url(#${uid}-steel)`}
            strokeWidth="3.4"
            strokeLinejoin="round"
          />
          {/* Textured tread bar */}
          <rect
            x="12"
            y="34"
            width="24"
            height="5"
            rx="2"
            fill={`url(#${uid}-gold)`}
            stroke="#5A3C12"
            strokeWidth="1.1"
          />
          <path d="M16 34 V39 M20 34 V39 M24 34 V39 M28 34 V39 M32 34 V39" stroke="#5A3C12" strokeWidth="1" />
          {/* Speed spur gleam */}
          <circle cx="36" cy="14" r="2.2" fill="#FDE047" />
          <path d="M36 9.5 V18.5 M31.5 14 H40.5" stroke="#FEF08A" strokeWidth="1.2" />
        </IconFrame>
      )}

      {key === 'tech_infantry_drill' && (
        <IconFrame uid={uid} tone="crimson">
          {/* Crossed Georgian swords behind */}
          <path d="M11 37 L36 10" stroke={`url(#${uid}-steel)`} strokeWidth="3.2" strokeLinecap="round" />
          <path d="M37 37 L12 10" stroke={`url(#${uid}-steel)`} strokeWidth="3.2" strokeLinecap="round" />
          {/* Hilts */}
          <path d="M10 32 L16 38 M38 32 L32 38" stroke={`url(#${uid}-gold)`} strokeWidth="2.4" strokeLinecap="round" />
          {/* Central round Khevsur-style bossed shield */}
          <circle
            cx="24"
            cy="24.5"
            r="10.5"
            fill="#7C2D12"
            stroke={`url(#${uid}-gold)`}
            strokeWidth="2.2"
          />
          <circle cx="24" cy="24.5" r="6.8" fill="none" stroke="#FDE68A" strokeWidth="1" strokeDasharray="3 2" />
          <circle cx="24" cy="24.5" r="3.4" fill={`url(#${uid}-steel)`} stroke="#1E293B" strokeWidth="1" />
        </IconFrame>
      )}

      {key === 'tech_fletching' && (
        <IconFrame uid={uid} tone="bronze">
          {/* Curved bow arc on left */}
          <path
            d="M11 10 Q18 24 11 38"
            fill="none"
            stroke={`url(#${uid}-wood)`}
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <line x1="11" y1="10" x2="11" y2="38" stroke="#E2E8F0" strokeWidth="0.9" strokeOpacity="0.65" />
          {/* Three steel-tipped arrows fanned */}
          {[-14, 0, 14].map((deg, idx) => (
            <g key={idx} transform={`rotate(${deg} 24 24)`}>
              <line x1="14" y1="24" x2="36" y2="24" stroke="#E6C288" strokeWidth="1.8" />
              {/* Steel arrowhead */}
              <path d="M33 21 L40.5 24 L33 27 L34.8 24 Z" fill={`url(#${uid}-steel)`} />
              {/* Crimson & gold feather fletching */}
              <path d="M13 21.5 L18 21.5 L16 24 L18 26.5 L13 26.5 L15 24 Z" fill="#DC2626" />
            </g>
          ))}
        </IconFrame>
      )}

      {key === 'tech_deep_shafts' && (
        <IconFrame uid={uid} tone="steel">
          {/* Timber mine shaft support arch */}
          <path
            d="M10 39 V16 L17 10 H31 L38 16 V39"
            fill="none"
            stroke={`url(#${uid}-wood)`}
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <rect x="8" y="13" width="32" height="3.2" rx="1" fill="#A66D38" />
          {/* Dark shaft interior */}
          <rect x="13" y="16.5" width="22" height="22.5" fill="#0B0F14" />
          {/* Glowing ore veins */}
          <path d="M29 29 L33 24 L35 30 L31 34 Z" fill={`url(#${uid}-gold)`} />
          <path d="M15 33 L18 29 L20 35 Z" fill="#38BDF8" />
          {/* Heavy steel pickaxe */}
          <g transform="rotate(-30 23 26)">
            <rect x="22" y="16" width="2.8" height="20" rx="1" fill={`url(#${uid}-wood)`} />
            <path
              d="M13 18 Q23.5 13 34 18 L31 20.5 Q23.5 17 16 20.5 Z"
              fill={`url(#${uid}-steel)`}
              stroke="#1E293B"
              strokeWidth="0.9"
            />
          </g>
        </IconFrame>
      )}

      {key === 'tech_architecture' && (
        <IconFrame uid={uid} tone="gold">
          {/* Carved Georgian limestone archways */}
          <path
            d="M9 39 V22 C9 14 39 14 39 22 V39 H32 V24 C32 19 16 19 16 24 V39 Z"
            fill={`url(#${uid}-stone)`}
            stroke="#334155"
            strokeWidth="1.2"
          />
          {/* Keystone & dome cross crest */}
          <polygon points="21,15 27,15 26,20 22,20" fill={`url(#${uid}-gold)`} />
          {/* Mason's brass compass divider */}
          <path
            d="M24 10 L17.5 34 M24 10 L30.5 34"
            stroke="#FCE79C"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="24" cy="10" r="2.4" fill={`url(#${uid}-gold)`} stroke="#5A3C12" strokeWidth="0.9" />
          <path d="M19 26 Q24 28.5 29 26" fill="none" stroke="#FCE79C" strokeWidth="1.4" />
        </IconFrame>
      )}

      {key === 'tech_chainmail_armor' && (
        <IconFrame uid={uid} tone="steel">
          {/* Chainmail hauberk silhouette */}
          <path
            d="M14 11 L20 9 L24 13 L28 9 L34 11 L39 19 L34 23 L32 20 V38 H16 V20 L14 23 L9 19 Z"
            fill={`url(#${uid}-steel)`}
            stroke="#1E293B"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
          {/* Interlocking chainmail ring rows */}
          {[18, 23, 28, 33].map((y) => (
            <g key={y} stroke="#1E293B" strokeOpacity="0.65" strokeWidth="1.1" fill="none">
              <circle cx="20" cy={y} r="1.9" />
              <circle cx="24" cy={y} r="1.9" />
              <circle cx="28" cy={y} r="1.9" />
            </g>
          ))}
          {/* Brass collar trim */}
          <path d="M18 11 L24 16 L30 11" fill="none" stroke={`url(#${uid}-gold)`} strokeWidth="2.1" strokeLinecap="round" />
        </IconFrame>
      )}

      {key === 'tech_stone_bridges' && (
        <IconFrame uid={uid} tone="steel">
          {/* River water */}
          <rect x="6" y="31" width="36" height="10" rx="2" fill="#1D4ED8" fillOpacity="0.7" />
          <path
            d="M8 35 Q13 33 18 35 T28 35 T38 35"
            fill="none"
            stroke="#93C5FD"
            strokeWidth="1.4"
          />
          {/* Twin-arch medieval Georgian stone bridge */}
          <path
            d="M7 22 H41 V34 H36 C36 27.5 27 27.5 27 34 H21 C21 27.5 12 27.5 12 34 H7 Z"
            fill={`url(#${uid}-stone)`}
            stroke="#1E293B"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          {/* Parapet battlements */}
          <path
            d="M8 19 H13 V22 H17 V19 H22 V22 H26 V19 H31 V22 H35 V19 H40 V22 H8 Z"
            fill="#E2E8F0"
            stroke="#334155"
            strokeWidth="1"
          />
          {/* Stone masonry keystones */}
          <rect x="15" y="25" width="3" height="3" fill={`url(#${uid}-gold)`} />
          <rect x="30" y="25" width="3" height="3" fill={`url(#${uid}-gold)`} />
        </IconFrame>
      )}
    </svg>
  );
};

/**
 * Universal, faction-independent medieval SVG icon for every building's upgrade level (II, III+).
 * Every building + level has a unique silhouette and architectural enrichment.
 */
export const UniversalBuildingUpgradeIcon: React.FC<BuildingUpgradeIconProps> = ({
  buildingId,
  targetLevel,
  className = 'w-8 h-8',
}) => {
  const uid = useId().replace(/:/g, '');
  const isLv3 = targetLevel >= 3;
  const frameTone = isLv3 ? 'gold' : 'bronze';

  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <IconFrame uid={uid} tone={frameTone}>
        <LevelUpgradeChevron uid={uid} level={targetLevel} />

        {/* 1. DARBAZI (samamasakhliso) */}
        {buildingId === 'samamasakhliso' && (
          <g>
            {/* Main stone hall */}
            <rect x="10" y="24" width="28" height="16" fill={`url(#${uid}-stone)`} stroke="#334155" strokeWidth="1.2" />
            {/* Stepped darbazis dome roof */}
            <polygon points="8,24 24,14 40,24" fill={`url(#${uid}-wood)`} stroke="#45270E" strokeWidth="1.2" />
            {isLv3 ? (
              <>
                {/* Twin flanking towers + golden royal crown dome */}
                <rect x="7" y="17" width="6" height="23" fill={`url(#${uid}-stone)`} stroke="#1E293B" strokeWidth="1" />
                <rect x="35" y="17" width="6" height="23" fill={`url(#${uid}-stone)`} stroke="#1E293B" strokeWidth="1" />
                <path d="M18 14 L20 9 L24 12 L28 9 L30 14 Z" fill={`url(#${uid}-gold)`} />
                <path d="M20 40 V30 C20 27 28 27 28 30 V40 Z" fill={`url(#${uid}-gold)`} stroke="#5A3C12" strokeWidth="1" />
              </>
            ) : (
              <>
                {/* Fortified timber gate & stone tower wing */}
                <rect x="32" y="18" width="7" height="22" fill={`url(#${uid}-stone)`} stroke="#334155" strokeWidth="1" />
                <path d="M20 40 V31 C20 28.5 28 28.5 28 31 V40 Z" fill="#4B2B12" stroke={`url(#${uid}-gold)`} strokeWidth="1" />
              </>
            )}
          </g>
        )}

        {/* 2. HOUSE */}
        {buildingId === 'house' && (
          <g>
            <rect x="12" y="23" width="24" height="17" fill={isLv3 ? `url(#${uid}-stone)` : '#D6C4A6'} stroke="#45270E" strokeWidth="1.2" />
            <polygon points="9,23 24,12 39,23" fill={isLv3 ? '#B45309' : `url(#${uid}-wood)`} stroke="#45270E" strokeWidth="1.2" />
            {/* Carved balcony */}
            <rect x="11" y="27" width="26" height="3.5" fill={`url(#${uid}-wood)`} />
            <rect x="20" y="31" width="8" height="9" fill="#5A3416" />
            {isLv3 && (
              <>
                <rect x="30" y="10" width="4" height="8" fill={`url(#${uid}-stone)`} />
                <circle cx="32" cy="8" r="1.8" fill="#E2E8F0" fillOpacity="0.6" />
                <circle cx="24" cy="18" r="2.2" fill={`url(#${uid}-gold)`} />
              </>
            )}
          </g>
        )}

        {/* 3. WAREHOUSE */}
        {buildingId === 'warehouse' && (
          <g>
            <rect x="10" y="20" width="28" height="20" fill={isLv3 ? `url(#${uid}-stone)` : `url(#${uid}-wood)`} stroke="#3B210E" strokeWidth="1.2" />
            <polygon points="8,20 24,11 40,20" fill={isLv3 ? `url(#${uid}-gold)` : '#8B5A2B'} stroke="#3B210E" strokeWidth="1.2" />
            {/* Double reinforced doors */}
            <rect x="17" y="27" width="14" height="13" fill="#472911" stroke={`url(#${uid}-steel)`} strokeWidth="1.2" />
            <line x1="24" y1="27" x2="24" y2="40" stroke="#94A3B8" strokeWidth="1.2" />
            {/* Barrels / Gold crates */}
            <circle cx="13" cy="36" r="3" fill={isLv3 ? `url(#${uid}-gold)` : '#B87A42'} stroke="#3B210E" strokeWidth="1" />
            <circle cx="35" cy="36" r="3" fill={isLv3 ? `url(#${uid}-gold)` : '#B87A42'} stroke="#3B210E" strokeWidth="1" />
          </g>
        )}

        {/* 4. FARM */}
        {buildingId === 'farm' && (
          <g>
            {/* Golden wheat field rows */}
            <rect x="8" y="31" width="32" height="9" rx="2" fill="#854D0E" />
            {[12, 16, 20, 24, 28, 32, 36].map((x) => (
              <path key={x} d={`M${x} 38 V28`} stroke="#FACC15" strokeWidth="2.1" strokeLinecap="round" />
            ))}
            {isLv3 ? (
              <>
                {/* Fertile estate barn + double golden sheaves + sun */}
                <rect x="16" y="17" width="16" height="13" fill={`url(#${uid}-stone)`} stroke="#334155" strokeWidth="1" />
                <polygon points="14,17 24,10 34,17" fill={`url(#${uid}-gold)`} />
                <circle cx="37" cy="12" r="3.5" fill="#FDE047" />
              </>
            ) : (
              <>
                {/* Windmill / threshing sails */}
                <rect x="21" y="19" width="6" height="12" fill={`url(#${uid}-wood)`} />
                <path d="M16 13 L32 27 M32 13 L16 27" stroke="#F4E7C8" strokeWidth="2.2" strokeLinecap="round" />
                <circle cx="24" cy="20" r="2.2" fill={`url(#${uid}-gold)`} />
              </>
            )}
          </g>
        )}

        {/* 5. COAL MINE */}
        {buildingId === 'coal_mine' && (
          <g>
            <path d="M9 39 L14 21 H34 L39 39 Z" fill="#334155" stroke="#1E293B" strokeWidth="1.2" />
            <path d="M16 39 V25 C16 20 32 20 32 25 V39 Z" fill="#090D12" stroke={`url(#${uid}-wood)`} strokeWidth="2.4" />
            {/* Coal chunks */}
            <polygon points="18,38 22,32 27,34 25,39" fill="#1E293B" stroke="#64748B" strokeWidth="1" />
            <polygon points="25,38 29,31 33,35 30,39" fill="#0F172A" stroke="#64748B" strokeWidth="1" />
            {isLv3 && (
              <>
                <path d="M17 21 L24 10 L31 21" fill="none" stroke={`url(#${uid}-steel)`} strokeWidth="2.2" />
                <circle cx="24" cy="14" r="3" fill={`url(#${uid}-gold)`} />
              </>
            )}
          </g>
        )}

        {/* 6. IRON MINE */}
        {buildingId === 'iron_mine' && (
          <g>
            <path d="M9 39 L14 20 H34 L39 39 Z" fill="#475569" stroke="#1E293B" strokeWidth="1.2" />
            <rect x="17" y="23" width="14" height="16" fill="#0F172A" stroke={`url(#${uid}-steel)`} strokeWidth="2" />
            {/* Iron ingots */}
            <polygon points="18,37 22,33 27,33 25,37" fill={`url(#${uid}-steel)`} />
            <polygon points="24,37 28,33 32,33 30,37" fill="#CBD5E1" />
            {isLv3 ? (
              <>
                <rect x="19" y="11" width="10" height="8" rx="1.5" fill={`url(#${uid}-fire)`} stroke={`url(#${uid}-steel)`} strokeWidth="1.4" />
              </>
            ) : (
              <path d="M19 16 L29 12" stroke={`url(#${uid}-steel)`} strokeWidth="2.5" strokeLinecap="round" />
            )}
          </g>
        )}

        {/* 7. GOLD MINE */}
        {buildingId === 'gold_mine' && (
          <g>
            <path d="M9 39 L14 20 H34 L39 39 Z" fill="#574325" stroke="#3B210E" strokeWidth="1.2" />
            <path d="M16 39 V25 C16 20 32 20 32 25 V39 Z" fill="#120E09" stroke={`url(#${uid}-gold)`} strokeWidth="2.2" />
            {/* Gold ingots */}
            <polygon points="17,37 20,33 25,33 23,37" fill={`url(#${uid}-gold)`} />
            <polygon points="24,37 27,33 32,33 30,37" fill="#FDE047" />
            {isLv3 ? (
              <path d="M19 16 L21 11 L24 14 L27 11 L29 16 Z" fill={`url(#${uid}-gold)`} />
            ) : (
              <circle cx="24" cy="24" r="2.6" fill="#FDE047" />
            )}
          </g>
        )}

        {/* 8. SMITHY */}
        {buildingId === 'smithy' && (
          <g>
            {/* Forge hearth */}
            <path d="M10 39 V22 H30 V39 Z" fill={`url(#${uid}-stone)`} stroke="#1E293B" strokeWidth="1.2" />
            <path d="M15 39 V28 C15 24 25 24 25 28 V39 Z" fill={`url(#${uid}-fire)`} />
            {/* Chimney */}
            <rect x="13" y="12" width="7" height="10" fill="#475569" />
            {/* Anvil & glowing sword */}
            <path d="M27 33 H40 L37 36 H34 L35 40 H28 L30 36 H27 Z" fill={`url(#${uid}-steel)`} />
            {isLv3 && (
              <path d="M33 14 L33 30" stroke={`url(#${uid}-gold)`} strokeWidth="2.6" strokeLinecap="round" />
            )}
          </g>
        )}

        {/* 9. INFANTRY BARRACKS */}
        {buildingId === 'infantry_barracks' && (
          <g>
            <rect x="11" y="21" width="26" height="19" fill={`url(#${uid}-stone)`} stroke="#1E293B" strokeWidth="1.2" />
            <path d="M10 17 H15 V21 H19 V17 H24 V21 H28 V17 H33 V21 H38 V17 V21 H10 Z" fill="#CBD5E1" />
            {/* Spear & shield */}
            <line x1="24" y1="8" x2="24" y2="39" stroke={`url(#${uid}-steel)`} strokeWidth="2.4" />
            <polygon points="24,6 21.5,12 26.5,12" fill="#F8FAFC" />
            <circle cx="24" cy="29" r="6.5" fill="#991B1B" stroke={`url(#${uid}-gold)`} strokeWidth="2" />
            {isLv3 && <circle cx="24" cy="29" r="2.3" fill={`url(#${uid}-gold)`} />}
          </g>
        )}

        {/* 10. ARCHER BARRACKS */}
        {buildingId === 'archer_barracks' && (
          <g>
            <rect x="13" y="19" width="22" height="21" fill={`url(#${uid}-wood)`} stroke="#3B210E" strokeWidth="1.2" />
            <polygon points="10,19 24,10 38,19" fill="#92400E" />
            {/* Crossbow & bolt */}
            <path d="M13 26 Q24 19 35 26" fill="none" stroke={`url(#${uid}-steel)`} strokeWidth="2.6" />
            <line x1="24" y1="18" x2="24" y2="36" stroke={`url(#${uid}-gold)`} strokeWidth="2.4" />
            <polygon points="24,15 21.5,20 26.5,20" fill="#F8FAFC" />
            {isLv3 && (
              <>
                <rect x="18" y="29" width="3" height="6" fill="#0F172A" />
                <rect x="27" y="29" width="3" height="6" fill="#0F172A" />
              </>
            )}
          </g>
        )}

        {/* 11. CAVALRY BARRACKS */}
        {buildingId === 'cavalry_barracks' && (
          <g>
            <rect x="10" y="22" width="28" height="18" fill={`url(#${uid}-wood)`} stroke="#3B210E" strokeWidth="1.2" />
            <polygon points="8,22 24,13 40,22" fill={isLv3 ? `url(#${uid}-gold)` : '#78350F'} />
            {/* Armored horsehead crest / horseshoe */}
            <path
              d="M17 34 C17 24 31 24 31 34"
              fill="none"
              stroke={`url(#${uid}-gold)`}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <circle cx="24" cy="24" r="3" fill={`url(#${uid}-steel)`} />
            {isLv3 && (
              <path d="M21 15 L24 9 L27 15 Z" fill="#DC2626" stroke="#FCE79C" strokeWidth="0.9" />
            )}
          </g>
        )}

        {/* 12. ACADEMY */}
        {buildingId === 'academy' && (
          <g>
            <rect x="11" y="23" width="26" height="17" fill={`url(#${uid}-stone)`} stroke="#334155" strokeWidth="1.2" />
            {/* Cupola dome */}
            <path d="M14 23 C14 12 34 12 34 23 Z" fill={isLv3 ? `url(#${uid}-gold)` : '#64748B'} />
            {/* Illuminated open tome */}
            <path d="M15 29 Q19.5 27 24 30 Q28.5 27 33 29 V37 Q28.5 35 24 38 Q19.5 35 15 37 Z" fill="#F4E7C8" stroke="#785318" strokeWidth="1" />
            {isLv3 && (
              <>
                <circle cx="24" cy="11" r="2.2" fill="#FEF08A" />
                <path d="M24 7 V15 M20 11 H28" stroke="#FEF08A" strokeWidth="1.1" />
              </>
            )}
          </g>
        )}

        {/* 12b. MONASTERY */}
        {buildingId === 'monastery' && (
          <g>
            {/* Cross-domed Georgian limestone sanctuary */}
            <rect x="11" y="24" width="26" height="16" fill={`url(#${uid}-stone)`} stroke="#334155" strokeWidth="1.2" />
            {/* Central drum & conical dome */}
            <rect x="19" y="16" width="10" height="9" fill={`url(#${uid}-stone)`} stroke="#334155" strokeWidth="1" />
            <polygon points="17.5,16.5 24,9.5 30.5,16.5" fill={isLv3 ? `url(#${uid}-gold)` : '#9A4B31'} stroke="#3A1D12" strokeWidth="1" />
            {/* Cross finial */}
            <path d="M24 5.5 V9.5 M22 7.2 H26" stroke={`url(#${uid}-gold)`} strokeWidth="1.5" strokeLinecap="round" />
            {/* Arched doorway */}
            <path d="M21 40 V31 C21 28.5 27 28.5 27 31 V40 Z" fill="#472911" stroke="#334155" strokeWidth="0.9" />
            {/* Subtle emerald healing cross badge */}
            <circle cx="35.5" cy="14" r="4.5" fill="#14532D" stroke="#4ADE80" strokeWidth="1" />
            <path d="M35.5 11.7 V16.3 M33.2 14 H37.8" stroke="#86EFAC" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        )}

        {/* 13. ARTILLERY FOUNDRY */}
        {buildingId === 'artillery_foundry' && (
          <g>
            <rect x="10" y="20" width="28" height="20" fill="#334155" stroke="#1E293B" strokeWidth="1.2" />
            {/* Smelting vat & cannon barrel */}
            <rect x="15" y="11" width="9" height="9" fill={`url(#${uid}-fire)`} stroke="#7C2D12" strokeWidth="1" />
            <rect x="14" y="27" width="22" height="6.5" rx="2" fill={`url(#${uid}-gold)`} stroke="#5A3C12" strokeWidth="1" />
            <circle cx="35" cy="36" r="3" fill={`url(#${uid}-steel)`} />
            {isLv3 && <circle cx="29" cy="36" r="3" fill={`url(#${uid}-steel)`} />}
          </g>
        )}

        {/* 14. PALISADE */}
        {buildingId === 'palisade' && (
          <g>
            {[11, 17, 23, 29, 35].map((x) => (
              <g key={x}>
                <polygon
                  points={`${x - 2.4},20 ${x},13 ${x + 2.4},20 ${x + 2.4},39 ${x - 2.4},39`}
                  fill={`url(#${uid}-wood)`}
                  stroke="#3B210E"
                  strokeWidth="1"
                />
              </g>
            ))}
            <rect x="8" y="25" width="32" height="3.5" fill="#A66D38" stroke="#3B210E" strokeWidth="0.9" />
            <rect x="8" y="33" width="32" height="3.5" fill="#A66D38" stroke="#3B210E" strokeWidth="0.9" />
          </g>
        )}

        {/* 15. STONE WALL */}
        {buildingId === 'stone_wall' && (
          <g>
            <rect x="9" y="21" width="30" height="19" fill={`url(#${uid}-stone)`} stroke="#1E293B" strokeWidth="1.2" />
            <path d="M9 16 H15 V21 H20 V16 H28 V21 H33 V16 H39 V21 H9 Z" fill="#CBD5E1" stroke="#334155" strokeWidth="1" />
            <path d="M9 28 H39 M9 34 H39 M18 21 V28 M29 21 V28 M24 28 V34 M14 34 V40 M33 34 V40" stroke="#334155" strokeWidth="0.9" />
          </g>
        )}

        {/* 15b. WOODEN GATE */}
        {buildingId === 'wood_gate' && (
          <g>
            <rect x="8" y="18" width="8" height="22" fill={`url(#${uid}-wood)`} stroke="#3B210E" strokeWidth="1.1" />
            <rect x="32" y="18" width="8" height="22" fill={`url(#${uid}-wood)`} stroke="#3B210E" strokeWidth="1.1" />
            <polygon points="6,19 24,10 42,19" fill={`url(#${uid}-wood)`} stroke="#3B210E" strokeWidth="1.2" />
            <path d="M16 19 H32 V27 C32 21.5 16 21.5 16 27 Z" fill="#8C5A2B" stroke="#3B210E" strokeWidth="1" />
            <path d="M17 40 V28 C17 22.5 31 22.5 31 28 V40 Z" fill="#6E411C" stroke="#2D1708" strokeWidth="1.2" />
            <line x1="24" y1="24" x2="24" y2="40" stroke="#2D1708" strokeWidth="1.2" />
            <path d="M18 30 H30 M18 35 H30" stroke="#A67C52" strokeWidth="1.2" />
          </g>
        )}

        {/* 16. STONE GATE */}
        {buildingId === 'gate' && (
          <g>
            <rect x="8" y="17" width="8" height="23" fill={`url(#${uid}-stone)`} stroke="#1E293B" strokeWidth="1.1" />
            <rect x="32" y="17" width="8" height="23" fill={`url(#${uid}-stone)`} stroke="#1E293B" strokeWidth="1.1" />
            <path d="M16 20 H32 V27 C32 21 16 21 16 27 Z" fill={`url(#${uid}-stone)`} stroke="#1E293B" strokeWidth="1" />
            <path d="M17 40 V28 C17 22 31 22 31 28 V40 Z" fill={`url(#${uid}-wood)`} stroke="#3B210E" strokeWidth="1.2" />
            <line x1="24" y1="23.5" x2="24" y2="40" stroke="#3B210E" strokeWidth="1.2" />
            <path d="M18 30 H30 M18 35 H30" stroke={`url(#${uid}-steel)`} strokeWidth="1.4" />
          </g>
        )}

        {/* 17. WATCHTOWER */}
        {buildingId === 'watchtower' && (
          <g>
            <polygon points="15,40 17,18 31,18 33,40" fill={`url(#${uid}-stone)`} stroke="#1E293B" strokeWidth="1.2" />
            <path d="M13 18 L24 9 L35 18 Z" fill={`url(#${uid}-wood)`} stroke="#3B210E" strokeWidth="1.2" />
            <rect x="22" y="22" width="4" height="7" rx="1" fill="#0F172A" />
            <rect x="22" y="32" width="4" height="4" rx="1" fill="#0F172A" />
            {isLv3 && <circle cx="24" cy="14" r="2.2" fill={`url(#${uid}-gold)`} />}
          </g>
        )}

        {/* FALLBACK FOR ANY OTHER UPGRADABLE BUILDING */}
        {![
          'samamasakhliso',
          'house',
          'warehouse',
          'farm',
          'coal_mine',
          'iron_mine',
          'gold_mine',
          'smithy',
          'infantry_barracks',
          'archer_barracks',
          'cavalry_barracks',
          'academy',
          'monastery',
          'artillery_foundry',
          'palisade',
          'wood_gate',
          'stone_wall',
          'gate',
          'watchtower',
        ].includes(buildingId) && (
          <g>
            <rect x="14" y="20" width="20" height="20" fill={`url(#${uid}-stone)`} stroke="#334155" strokeWidth="1.2" />
            <polygon points="11,20 24,11 37,20" fill={`url(#${uid}-gold)`} />
            <path d="M20 40 V30 H28 V40 Z" fill="#472911" />
          </g>
        )}
      </IconFrame>
    </svg>
  );
};

/** Universal ornate golden seal when a building has reached maximum level (replaces generic arrow). */
export const UniversalMaxLevelSealIcon: React.FC<MaxSealIconProps> = ({
  className = 'w-8 h-8',
}) => {
  const uid = useId().replace(/:/g, '');
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <IconFrame uid={uid} tone="emerald">
        {/* Laurel / shield seal */}
        <path
          d="M24 8 L36 13 V24 C36 32 30 37.5 24 40 C18 37.5 12 32 12 24 V13 Z"
          fill="#14532D"
          stroke={`url(#${uid}-gold)`}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {/* Crown above checkmark */}
        <path
          d="M18 18 L20 13.5 L24 16 L28 13.5 L30 18 Z"
          fill={`url(#${uid}-gold)`}
        />
        <path
          d="M17.5 25 L22 29.5 L31 20.5"
          fill="none"
          stroke="#4ADE80"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </IconFrame>
    </svg>
  );
};

/** Medieval icon badge for modules without raster portrait sprites (fortifications, cannon). */
export const UniversalModuleEmblemIcon: React.FC<{
  moduleId: string;
  className?: string;
}> = ({ moduleId, className = 'w-8 h-8' }) => {
  const uid = useId().replace(/:/g, '');

  if (moduleId === 'cannon') {
    return (
      <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
        <IconFrame uid={uid} tone="crimson">
          <circle cx="13" cy="36" r="3" fill={`url(#${uid}-steel)`} />
          <circle cx="18.5" cy="36" r="3" fill="#64748B" />
          <g transform="rotate(-14 25 22)">
            <rect
              x="12"
              y="17"
              width="25"
              height="8.5"
              rx="2.5"
              fill={`url(#${uid}-gold)`}
              stroke="#5A3C12"
              strokeWidth="1.2"
            />
            <rect x="35" y="15.8" width="4" height="10.8" rx="1.2" fill="#FDE68A" stroke="#785318" strokeWidth="1" />
          </g>
          <path
            d="M10 34 L27 27 L31 31 L14 37 Z"
            fill={`url(#${uid}-wood)`}
            stroke="#3A200E"
            strokeWidth="1.2"
          />
          <circle cx="29" cy="33" r="6.5" fill="#1D1610" stroke="#C4864B" strokeWidth="2.2" />
          <circle cx="29" cy="33" r="2" fill={`url(#${uid}-gold)`} />
        </IconFrame>
      </svg>
    );
  }

  if (moduleId === 'multi_barrel_organ') {
    return (
      <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
        <IconFrame uid={uid} tone="crimson">
          <g transform="rotate(-10 24 22)">
            {[13, 16.5, 20, 23.5].map((yy) => (
              <rect
                key={yy}
                x="11"
                y={yy}
                width="24"
                height="2.6"
                rx="1"
                fill={`url(#${uid}-gold)`}
                stroke="#5A3C12"
                strokeWidth="0.7"
              />
            ))}
            <rect x="20" y="12" width="4" height="15" rx="1" fill={`url(#${uid}-wood)`} stroke="#3A200E" strokeWidth="1" />
          </g>
          <path d="M11 33 L28 28 L31 32 L14 37 Z" fill={`url(#${uid}-wood)`} stroke="#3A200E" strokeWidth="1.2" />
          <circle cx="29" cy="34" r="6" fill="#1D1610" stroke="#C4864B" strokeWidth="2.1" />
          <circle cx="29" cy="34" r="1.8" fill={`url(#${uid}-gold)`} />
        </IconFrame>
      </svg>
    );
  }

  if (moduleId === 'siege_bombard') {
    return (
      <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
        <IconFrame uid={uid} tone="crimson">
          <g transform="rotate(-18 24 22)">
            <rect
              x="9"
              y="14"
              width="28"
              height="12.5"
              rx="3.2"
              fill={`url(#${uid}-steel)`}
              stroke="#1E293B"
              strokeWidth="1.4"
            />
            <rect x="15" y="13.5" width="3" height="13.5" fill="#94A3B8" />
            <rect x="24" y="13.5" width="3" height="13.5" fill="#94A3B8" />
            <rect x="34.5" y="12.5" width="4.5" height="15.5" rx="1.4" fill="#CBD5E1" stroke="#334155" strokeWidth="1.1" />
          </g>
          <rect x="10" y="31" width="28" height="6.5" rx="2" fill={`url(#${uid}-wood)`} stroke="#3A200E" strokeWidth="1.3" />
          <circle cx="17" cy="37.5" r="4" fill="#1D1610" stroke="#94A3B8" strokeWidth="1.8" />
          <circle cx="31" cy="37.5" r="4" fill="#1D1610" stroke="#94A3B8" strokeWidth="1.8" />
        </IconFrame>
      </svg>
    );
  }

  return (
    <UniversalBuildingUpgradeIcon
      buildingId={moduleId}
      targetLevel={1}
      className={className}
    />
  );
};

