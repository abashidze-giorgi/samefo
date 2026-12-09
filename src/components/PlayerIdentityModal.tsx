import React, { useEffect, useState } from 'react';
import { Crown, Lock, Shield, Users, X, Check } from 'lucide-react';
import type { AllianceRecord, UserProfileDoc } from '../core/types.ts';

interface PlayerIdentityModalProps {
  open: boolean;
  isAdmin: boolean;
  profile: UserProfileDoc | null;
  alliances: AllianceRecord[];
  busy: boolean;
  errorMsg: string | null;
  onClose: () => void;
  onSaveIdentity: (newDisplayName: string, newKingdomName: string) => void;
  onCreateAlliance: (name: string, kingdomName: string, color: string) => void;
  onJoinAlliance: (alliance: AllianceRecord) => void;
  onLeaveAlliance: (allianceId: string) => void;
  onUpdateAlliance: (
    alliance: AllianceRecord,
    name: string,
    kingdomName: string,
    color: string,
  ) => void;
}

const ALLIANCE_COLORS = [
  '#C89B3C',
  '#9E2A2B',
  '#2563EB',
  '#15803D',
  '#7E22CE',
  '#B45309',
];

export const PlayerIdentityModal: React.FC<PlayerIdentityModalProps> = ({
  open,
  isAdmin,
  profile,
  alliances,
  busy,
  errorMsg,
  onClose,
  onSaveIdentity,
  onCreateAlliance,
  onJoinAlliance,
  onLeaveAlliance,
  onUpdateAlliance,
}) => {
  const [tab, setTab] = useState<'identity' | 'alliance'>('identity');
  const [displayName, setDisplayName] = useState('');
  const [kingdomName, setKingdomName] = useState('');

  const [newAllianceName, setNewAllianceName] = useState('');
  const [newAllianceKingdom, setNewAllianceKingdom] = useState('');
  const [newAllianceColor, setNewAllianceColor] = useState('#C89B3C');

  const currentAlliance = profile?.allianceId
    ? alliances.find((a) => a.id === profile.allianceId) ?? null
    : null;
  const isAllianceLeader = Boolean(
    currentAlliance && profile && currentAlliance.leaderUid === profile.uid,
  );

  const [editAllianceName, setEditAllianceName] = useState('');
  const [editAllianceKingdom, setEditAllianceKingdom] = useState('');
  const [editAllianceColor, setEditAllianceColor] = useState('#C89B3C');

  useEffect(() => {
    if (!open || !profile) return;
    setDisplayName(profile.displayName);
    setKingdomName(profile.kingdomName);
  }, [open, profile]);

  useEffect(() => {
    if (currentAlliance) {
      setEditAllianceName(currentAlliance.name);
      setEditAllianceKingdom(currentAlliance.kingdomName);
      setEditAllianceColor(currentAlliance.color);
    }
  }, [currentAlliance]);

  if (!open || !profile) return null;

  const nameLocked = profile.playerNameChanged && !isAdmin;
  const kingdomLocked = profile.kingdomNameChanged && !isAdmin;

  const canSubmitIdentity =
    (!nameLocked && displayName.trim() !== '' && displayName.trim() !== profile.displayName) ||
    (!kingdomLocked && kingdomName.trim() !== '' && kingdomName.trim() !== profile.kingdomName);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label="ფეოდალის პროფილი, სამეფო და ალიანსი"
    >
      <div className="w-full max-w-lg bg-[#211D18] border border-[#C89B3C]/45 rounded-lg shadow-2xl text-[#F2E9D8] overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 bg-[#1B1814] border-b border-[#DAC8A8]/18 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Crown className="w-4 h-4 text-[#C89B3C] shrink-0" />
            <h2 className="font-display text-base font-bold truncate">
              ფეოდალის პროფილი · სამეფო და ალიანსი
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="დახურვა"
            className="min-w-[44px] min-h-[44px] -my-2 -mr-2 flex items-center justify-center text-[#B8AA92] hover:text-[#F2E9D8] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="grid grid-cols-2 border-b border-[#DAC8A8]/15 bg-[#191612]">
          <button
            type="button"
            onClick={() => setTab('identity')}
            className={`min-h-[44px] text-xs font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
              tab === 'identity'
                ? 'border-[#C89B3C] text-[#F7E7B8] bg-[#24201B]'
                : 'border-transparent text-[#B8AA92] hover:text-[#F2E9D8]'
            }`}
          >
            <Crown className="w-3.5 h-3.5" />
            <span>სახელი და სამეფო</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('alliance')}
            className={`min-h-[44px] text-xs font-bold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
              tab === 'alliance'
                ? 'border-[#C89B3C] text-[#F7E7B8] bg-[#24201B]'
                : 'border-transparent text-[#B8AA92] hover:text-[#F2E9D8]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>
              ალიანსი {currentAlliance ? `· ${currentAlliance.name}` : ''}
            </span>
          </button>
        </div>

        <div className="p-4 max-h-[75vh] overflow-y-auto space-y-4">
          {errorMsg && (
            <div className="px-3 py-2 rounded bg-[#5C1A1B] border border-[#EF4444]/60 text-xs text-[#FEE2E2]">
              {errorMsg}
            </div>
          )}

          {tab === 'identity' ? (
            <div className="space-y-4">
              <div className="p-3 rounded bg-[#1B1814] border border-[#DAC8A8]/15 text-xs text-[#CFC3AB] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9C8F78]">ფეოდალის სახლი:</span>
                  <span className="flex items-center gap-1.5 font-semibold text-[#F2E9D8]">
                    <span
                      className="w-3 h-3 rounded-xs border border-white/25 inline-block"
                      style={{ backgroundColor: profile.houseColor }}
                    />
                    {profile.displayName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#9C8F78]">სამეფოს სათაური რუკაზე:</span>
                  <strong className="text-[#F7E7B8]">
                    {profile.allianceKingdomName || profile.kingdomName}
                  </strong>
                </div>
              </div>

              {/* One-Time Player Name Field */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="player-display-name"
                    className="text-xs font-semibold text-[#E5D3A6]"
                  >
                    მოთამაშის სახელი (როგორც გამოჩნდება რუკაზე)
                  </label>
                  {nameLocked ? (
                    <span className="text-[11px] text-[#FCA5A5] flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      ჩაკეტილია
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#86EFAC]">1 უფასო შეცვლა</span>
                  )}
                </div>
                <input
                  id="player-display-name"
                  type="text"
                  maxLength={80}
                  disabled={nameLocked || busy}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded bg-[#161310] border border-[#DAC8A8]/25 text-sm text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C] disabled:opacity-60"
                  placeholder="მაგ. ბაგრატ დიდი"
                />
                <p className="text-[11px] text-[#9C8F78]">
                  {nameLocked
                    ? 'უფასო შეცვლა გამოყენებულია (მომავალში ფასიანი)'
                    : 'უფასო შეცვლა შესაძლებელია მხოლოდ ერთხელ — შენახვის შემდეგ ჩაიწერება როგორც გამოყენებული.'}
                </p>
              </div>

              {/* One-Time Own Kingdom Rename Field */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="player-kingdom-name"
                    className="text-xs font-semibold text-[#E5D3A6]"
                  >
                    საკუთარი სამეფოს სახელი
                  </label>
                  {kingdomLocked ? (
                    <span className="text-[11px] text-[#FCA5A5] flex items-center gap-1">
                      <Lock className="w-3 h-3" />
                      ჩაკეტილია
                    </span>
                  ) : (
                    <span className="text-[11px] text-[#86EFAC]">1 უფასო შეცვლა</span>
                  )}
                </div>
                <input
                  id="player-kingdom-name"
                  type="text"
                  maxLength={80}
                  disabled={kingdomLocked || busy}
                  value={kingdomName}
                  onChange={(e) => setKingdomName(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded bg-[#161310] border border-[#DAC8A8]/25 text-sm text-[#F2E9D8] focus:outline-none focus:border-[#C89B3C] disabled:opacity-60"
                  placeholder="მაგ. ტაო-კლარჯეთის სამეფო"
                />
                <p className="text-[11px] text-[#9C8F78]">
                  {kingdomLocked
                    ? 'უფასო შეცვლა გამოყენებულია (მომავალში ფასიანი)'
                    : 'ეს არის თქვენი საკუთარი სამეფოს სახელი (არა რაიონის/სამთავროს). როცა დაიკავებთ სოფელს, თემს ან კუთხეს, სტანდარტული სახელის ნაცვლად თქვენი სამეფოს სახელი გამოჩნდება.'}
                </p>
              </div>

              <button
                type="button"
                disabled={!canSubmitIdentity || busy}
                onClick={() => onSaveIdentity(displayName.trim(), kingdomName.trim())}
                className="w-full min-h-[44px] px-4 py-2 rounded bg-[#C89B3C] hover:bg-[#D9AC4A] text-[#1A1612] font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Check className="w-4 h-4" />
                <span>{busy ? 'ინახება...' : 'ცვლილებების შენახვა'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {currentAlliance ? (
                <div className="p-3.5 rounded bg-[#1B1814] border border-[#C89B3C]/40 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-[11px] text-[#B8AA92]">
                        აქტიური ალიანსი · {isAllianceLeader ? 'ლიდერი' : 'წევრი'}
                      </div>
                      <div className="text-sm font-bold text-[#F7E7B8] flex items-center gap-2 mt-0.5">
                        <span
                          className="w-3 h-3 rounded-xs inline-block shrink-0"
                          style={{ backgroundColor: currentAlliance.color }}
                        />
                        <span>{currentAlliance.name}</span>
                      </div>
                      <div className="text-xs text-[#CFC3AB] mt-0.5">
                        ალიანსის სამეფო რუკაზე:{' '}
                        <strong className="text-[#F2E9D8]">
                          {currentAlliance.kingdomName}
                        </strong>{' '}
                        · წევრი: {currentAlliance.memberCount}
                      </div>
                    </div>
                  </div>

                  {isAllianceLeader && (
                    <div className="pt-2 border-t border-[#DAC8A8]/15 space-y-2">
                      <div className="text-[11px] font-semibold text-[#E5D3A6]">
                        ალიანსისა და სამეფოს მართვა
                      </div>
                      <input
                        type="text"
                        maxLength={80}
                        value={editAllianceName}
                        onChange={(e) => setEditAllianceName(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 rounded bg-[#161310] border border-[#DAC8A8]/25 text-xs text-[#F2E9D8]"
                        placeholder="ალიანსის სახელი"
                      />
                      <input
                        type="text"
                        maxLength={80}
                        value={editAllianceKingdom}
                        onChange={(e) => setEditAllianceKingdom(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-1.5 rounded bg-[#161310] border border-[#DAC8A8]/25 text-xs text-[#F2E9D8]"
                        placeholder="ალიანსის სამეფოს სახელი რუკაზე"
                      />
                      <div className="flex items-center gap-2">
                        {ALLIANCE_COLORS.map((col) => (
                          <button
                            key={col}
                            type="button"
                            onClick={() => setEditAllianceColor(col)}
                            aria-label={`ფერი ${col}`}
                            className={`w-7 h-7 rounded border-2 cursor-pointer ${
                              editAllianceColor === col
                                ? 'border-white scale-110'
                                : 'border-transparent'
                            }`}
                            style={{ backgroundColor: col }}
                          />
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={busy || editAllianceName.trim().length < 2 || editAllianceKingdom.trim().length < 2}
                        onClick={() =>
                          onUpdateAlliance(
                            currentAlliance,
                            editAllianceName.trim(),
                            editAllianceKingdom.trim(),
                            editAllianceColor,
                          )
                        }
                        className="w-full min-h-[44px] px-3 py-2 rounded bg-[#C89B3C] hover:bg-[#D9AC4A] text-[#1A1612] font-bold text-xs cursor-pointer disabled:opacity-50"
                      >
                        ალიანსის განახლება
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onLeaveAlliance(currentAlliance.id)}
                    className="w-full min-h-[44px] px-3 py-2 rounded bg-[#5C1A1B] hover:bg-[#7A2224] border border-[#EF4444]/40 text-xs font-bold text-[#FEE2E2] cursor-pointer disabled:opacity-50"
                  >
                    ალიანსიდან გასვლა
                  </button>
                </div>
              ) : (
                <>
                  {/* Create Alliance Form */}
                  <div className="p-3.5 rounded bg-[#1B1814] border border-[#DAC8A8]/20 space-y-2.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#E5D3A6]">
                      <Shield className="w-4 h-4 text-[#C89B3C]" />
                      <span>ახალი ალიანსის შექმნა</span>
                    </div>
                    <input
                      type="text"
                      maxLength={80}
                      value={newAllianceName}
                      onChange={(e) => setNewAllianceName(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded bg-[#161310] border border-[#DAC8A8]/25 text-xs text-[#F2E9D8]"
                      placeholder="ალიანსის სახელი (მაგ. ოქროს ჯვარი)"
                    />
                    <input
                      type="text"
                      maxLength={80}
                      value={newAllianceKingdom}
                      onChange={(e) => setNewAllianceKingdom(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded bg-[#161310] border border-[#DAC8A8]/25 text-xs text-[#F2E9D8]"
                      placeholder="ალიანსის სამეფო რუკაზე (მაგ. გაერთიანებული საქართველო)"
                    />
                    <div className="flex items-center gap-2 pt-1">
                      <span className="text-[11px] text-[#9C8F78]">დროშის ფერი:</span>
                      {ALLIANCE_COLORS.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => setNewAllianceColor(col)}
                          aria-label={`ალიანსის ფერი ${col}`}
                          className={`w-7 h-7 rounded border-2 cursor-pointer ${
                            newAllianceColor === col
                              ? 'border-white scale-110'
                              : 'border-transparent'
                          }`}
                          style={{ backgroundColor: col }}
                        />
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={
                        busy ||
                        newAllianceName.trim().length < 2 ||
                        newAllianceKingdom.trim().length < 2
                      }
                      onClick={() => {
                        onCreateAlliance(
                          newAllianceName.trim(),
                          newAllianceKingdom.trim(),
                          newAllianceColor,
                        );
                        setNewAllianceName('');
                        setNewAllianceKingdom('');
                      }}
                      className="w-full min-h-[44px] px-3 py-2 rounded bg-[#4D7C0F] hover:bg-[#5E9415] text-[#F7FEE7] font-bold text-xs cursor-pointer disabled:opacity-45"
                    >
                      ალიანსის შექმნა
                    </button>
                  </div>

                  {/* Available Alliances List */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-[#B8AA92]">
                      არსებული ალიანსები ({alliances.length})
                    </div>
                    {alliances.length === 0 ? (
                      <div className="p-3 rounded bg-[#1B1814] border border-[#DAC8A8]/12 text-xs text-[#9C8F78] text-center">
                        ჯერ ალიანსი არ შექმნილა. შექმენით პირველი!
                      </div>
                    ) : (
                      alliances.map((al) => (
                        <div
                          key={al.id}
                          className="p-2.5 rounded bg-[#1B1814] border border-[#DAC8A8]/15 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#F2E9D8] flex items-center gap-1.5 truncate">
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: al.color }}
                              />
                              <span className="truncate">{al.name}</span>
                            </div>
                            <div className="text-[11px] text-[#9C8F78] truncate">
                              სამეფო: {al.kingdomName} · ლიდერი: {al.leaderName} ·{' '}
                              <span className="font-numeric tabular-nums">{al.memberCount}</span> წევრი
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onJoinAlliance(al)}
                            className="min-h-[44px] px-3 rounded bg-[#2E2923] hover:bg-[#3B352D] border border-[#C89B3C]/40 text-xs font-bold text-[#E5D3A6] shrink-0 cursor-pointer disabled:opacity-50"
                          >
                            გაწევრიანება
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
