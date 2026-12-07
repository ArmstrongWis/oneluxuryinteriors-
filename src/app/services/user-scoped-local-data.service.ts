import { Injectable } from '@angular/core';

const activeUserKey = 'one_luxury_active_user_uid';
const dataKeys = [
  'sketchcut_app_settings',
  'sketchcut_board_inventory',
  'sketchcut_edge_band_inventory',
  'sketchcut_stock_transactions',
  'sketchcut_completed_projects',
  'sketchcut_saved_projects',
  'sketchcut_current_optimization',
];

@Injectable({ providedIn: 'root' })
export class UserScopedLocalDataService {
  activateForUser(userId: string): void {
    if (typeof window === 'undefined') return;

    const storage = window.localStorage;
    const activeUserId = storage.getItem(activeUserKey);
    if (activeUserId === userId) return;

    const targetKey = this.snapshotKey(userId);
    const existingTarget = storage.getItem(targetKey);

    if (activeUserId) {
      this.saveSnapshot(activeUserId, storage);
    } else if (existingTarget === null) {
      // Preserve the existing browser data as the first account's starting data.
      storage.setItem(activeUserKey, userId);
      return;
    }

    let targetData: Record<string, string | null> = {};
    if (existingTarget) {
      const parsed: unknown = JSON.parse(existingTarget);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Saved local account data is invalid.');
      }
      targetData = parsed as Record<string, string | null>;
    }

    for (const key of dataKeys) {
      const value = targetData[key];
      if (typeof value === 'string') storage.setItem(key, value);
      else storage.removeItem(key);
    }
    storage.setItem(activeUserKey, userId);
  }

  private saveSnapshot(userId: string, storage: Storage): void {
    const snapshot: Record<string, string | null> = {};
    for (const key of dataKeys) snapshot[key] = storage.getItem(key);
    storage.setItem(this.snapshotKey(userId), JSON.stringify(snapshot));
  }

  private snapshotKey(userId: string): string {
    return `one_luxury_user_data_${userId}`;
  }
}
