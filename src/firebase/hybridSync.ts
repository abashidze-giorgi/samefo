import { getDesktopBridge } from '../desktop/desktopBridge.ts';

/**
 * Hybrid Database & Sync Manager
 * Local hard-disk / IndexedDB persistence during peaceful gameplay + automatic Firestore sync on raids,
 * global map actions, and session exit.
 */

export interface LocalEstateSave {
  sectorId: string;
  payloadJson: string;
  savedAtMs: number;
  isDirty: boolean;
}

const LOCAL_STORAGE_KEY_PREFIX = 'feodalebi_local_estate_';

export const HybridSyncManager = {
  saveLocal(sectorId: string, stateData: any): void {
    const desktop = getDesktopBridge();
    if (desktop) {
      void desktop.writeEstateSave(sectorId, stateData).catch(() => {});
    }
    try {
      const record: LocalEstateSave = {
        sectorId,
        payloadJson: JSON.stringify(stateData),
        savedAtMs: Date.now(),
        isDirty: true,
      };
      localStorage.setItem(`${LOCAL_STORAGE_KEY_PREFIX}${sectorId}`, JSON.stringify(record));
    } catch (e) {
      if (!desktop) {
        console.error('Failed to save local estate state:', e);
      }
    }
  },

  loadLocal(sectorId: string): any | null {
    try {
      const raw = localStorage.getItem(`${LOCAL_STORAGE_KEY_PREFIX}${sectorId}`);
      if (!raw) return null;
      const record: LocalEstateSave = JSON.parse(raw);
      return JSON.parse(record.payloadJson);
    } catch (e) {
      console.error('Failed to load local estate state:', e);
      return null;
    }
  },

  isDirty(sectorId: string): boolean {
    try {
      const raw = localStorage.getItem(`${LOCAL_STORAGE_KEY_PREFIX}${sectorId}`);
      if (!raw) return false;
      const record: LocalEstateSave = JSON.parse(raw);
      return record.isDirty;
    } catch (e) {
      return false;
    }
  },

  markClean(sectorId: string): void {
    try {
      const raw = localStorage.getItem(`${LOCAL_STORAGE_KEY_PREFIX}${sectorId}`);
      if (!raw) return;
      const record: LocalEstateSave = JSON.parse(raw);
      record.isDirty = false;
      localStorage.setItem(`${LOCAL_STORAGE_KEY_PREFIX}${sectorId}`, JSON.stringify(record));
    } catch (e) {}
  },
};
