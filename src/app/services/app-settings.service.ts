import { Injectable, computed, inject, signal } from '@angular/core';
import { FirestoreUserDataService } from './firestore-user-data.service';

export interface AppPreferences extends Record<string, unknown> {
  theme: 'light' | 'dark';
  textSize?: 'small' | 'medium' | 'large';
  lowStockAlert?: boolean;
  outOfStockAlert?: boolean;
  emailNotifications?: boolean;
}

@Injectable({ providedIn: 'root' })
export class AppSettingsService {
  private readonly cloudData = inject(FirestoreUserDataService);
  readonly preferences = signal<AppPreferences>({ theme: 'light' });
  readonly theme = computed(() => this.preferences().theme);
  readonly textSize = computed(() => this.preferences().textSize ?? 'medium');

  constructor() {
    this.loadTheme();
  }

  loadTheme(): void {
    if (typeof localStorage === 'undefined') return;
    try {
      const saved = JSON.parse(localStorage.getItem('sketchcut_app_settings') ?? '{}');
      const textSize = this.normalizeTextSize(saved.textSize);
      this.preferences.set({ ...saved, theme: saved.theme === 'dark' ? 'dark' : 'light', textSize });
      this.applyTextSize(textSize);
    } catch {
      this.preferences.set({ theme: 'light', textSize: 'medium' });
      this.applyTextSize('medium');
    }
  }

  save(settings: Record<string, unknown>): void {
    const serialized = JSON.stringify(settings);
    localStorage.setItem('sketchcut_app_settings', serialized);
    this.cloudData.persistLocalValue('sketchcut_app_settings', serialized);
    const textSize = this.normalizeTextSize(settings['textSize']);
    this.preferences.set({ ...settings, theme: settings['theme'] === 'dark' ? 'dark' : 'light', textSize } as AppPreferences);
    this.applyTextSize(textSize);
  }

  private normalizeTextSize(size: unknown): 'small' | 'medium' | 'large' {
    return size === 'small' || size === 'large' ? size : 'medium';
  }

  private applyTextSize(size: 'small' | 'medium' | 'large'): void {
    if (typeof document === 'undefined') return;
    const scale = size === 'small' ? '0.9' : size === 'large' ? '1.1' : '1';
    document.documentElement.style.setProperty('--app-ui-scale', scale);
  }
}
