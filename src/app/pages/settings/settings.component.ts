import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AppSettingsService } from '../../services/app-settings.service';
import { FirestoreUserDataService } from '../../services/firestore-user-data.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './settings.component.html',
  styleUrl: './settings.component.css',
})
export class SettingsComponent implements OnInit {
  private readonly cloudData = inject(FirestoreUserDataService);

  measurementUnit = 'mm';
  projectNamePrefix = 'SC-';
  autoSaveProjects = true;
  language = 'en';
  timeZone = 'Africa/Accra';

  boardMaterial = 'MDF';
  boardThickness = 18;

  boardLength = 2790;
  boardWidth = 2090;

  kerf = 4;

  edgeTop = 10;
  edgeBottom = 10;
  edgeLeft = 10;
  edgeRight = 10;

  allowRotation = true;
  cuttingMethod = 'guillotine';
  theme = 'light';
  textSize: 'small' | 'medium' | 'large' = 'medium';
  primaryColour = '#1269e8';
  readonly colours = ['#1269e8', '#14a34a', '#f28a16', '#7b35d5', '#12a2a5'];
  lowStockAlert = true;
  outOfStockAlert = true;
  emailNotifications = false;
  activeSection = 'general-settings';
  showingSelectedSection = false;

  private appSettings = inject(AppSettingsService);
  private readonly backupStorageKeys = [
    'sketchcut_app_settings',
    'sketchcut_board_inventory',
    'sketchcut_edge_band_inventory',
    'sketchcut_stock_transactions',
    'sketchcut_completed_projects',
    'sketchcut_saved_projects',
    'sketchcut_current_optimization'
  ];

  message = '';

  ngOnInit(): void {
    this.loadSettings();
  }

  loadSettings(): void {
    const saved = localStorage.getItem('sketchcut_app_settings');

    if (!saved) return;

    try {
      const settings = JSON.parse(saved);

      this.applySettings(settings);

    } catch {
      this.message = 'Could not load saved settings.';
    }
  }

  saveSettings(): void {

    if (
      this.boardLength <= 0 ||
      this.boardWidth <= 0 ||
      this.boardThickness <= 0 ||
      this.kerf < 0 ||
      this.edgeTop < 0 ||
      this.edgeBottom < 0 ||
      this.edgeLeft < 0 ||
      this.edgeRight < 0
    ) {
      this.message = 'Please enter valid settings.';
      return;
    }

    const settings = {
      measurementUnit: this.measurementUnit,
      projectNamePrefix: this.projectNamePrefix.trim() || 'SC-',
      autoSaveProjects: this.autoSaveProjects,
      language: this.language,
      timeZone: this.timeZone,

      boardMaterial: this.boardMaterial,
      boardThickness: this.boardThickness,

      boardLength: this.boardLength,
      boardWidth: this.boardWidth,

      kerf: this.kerf,

      edgeTop: this.edgeTop,
      edgeBottom: this.edgeBottom,
      edgeLeft: this.edgeLeft,
      edgeRight: this.edgeRight,

      allowRotation: this.allowRotation,
      cuttingMethod: this.cuttingMethod,
      theme: this.theme,
      textSize: this.textSize,
      primaryColour: this.primaryColour,
      lowStockAlert: this.lowStockAlert,
      outOfStockAlert: this.outOfStockAlert,
      emailNotifications: this.emailNotifications
    };

    this.appSettings.save(settings);

    this.message = 'Your settings are saved automatically.';
  }

  resetDefaults(): void {
    this.applySettings({});
    this.saveSettings();
    this.message = 'Settings have been reset to defaults.';
  }

  selectSection(id: string): void {
    this.activeSection = id;
    this.showingSelectedSection = true;
  }

  returnToSettingsOverview(): void {
    this.showingSelectedSection = false;
  }

  setAllEdgeAllowance(value: number): void {
    const allowance = Math.max(0, Number(value) || 0);
    this.edgeTop = allowance;
    this.edgeBottom = allowance;
    this.edgeLeft = allowance;
    this.edgeRight = allowance;
  }

  setMeasurementUnit(unit: 'mm' | 'in' | 'cm' | 'ft' | 'm'): void {
    if (unit === this.measurementUnit) return;
    const toMillimetres: Record<string, number> = { mm: 1, cm: 10, in: 25.4, ft: 304.8, m: 1000 };
    const conversion = toMillimetres[this.measurementUnit] / toMillimetres[unit];
    const convert = (value: number): number => Number((value * conversion).toFixed(3));
    this.boardThickness = convert(this.boardThickness);
    this.boardLength = convert(this.boardLength);
    this.boardWidth = convert(this.boardWidth);
    this.kerf = convert(this.kerf);
    this.setAllEdgeAllowance(convert(this.edgeTop));
    this.measurementUnit = unit;
  }

  downloadBackup(): void {
    try {
      const data = Object.fromEntries(this.backupStorageKeys.map(key => {
        const value = localStorage.getItem(key);
        return [key, value === null ? null : JSON.parse(value)];
      }));
      const backup = { format: 'sketchcut-backup', version: 1, createdAt: new Date().toISOString(), data };
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `sketchcut-backup-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      URL.revokeObjectURL(url);
      this.message = 'Full ONE LUXURY INTERIOR backup downloaded.';
    } catch {
      this.message = 'Backup could not be created. Check browser storage and try again.';
    }
  }

  restoreBackup(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || typeof parsed !== 'object') throw new Error('Invalid backup');

        // Continue to accept older settings-only backup files.
        if (parsed.format !== 'sketchcut-backup') {
          if (typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid settings backup');
          this.applySettings(parsed);
          this.saveSettings();
          this.message = 'Settings backup restored.';
          return;
        }

        if (parsed.version !== 1 || !parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
          throw new Error('Unsupported backup file');
        }
        const data = parsed.data as Record<string, unknown>;
        for (const key of this.backupStorageKeys) {
          if (!(key in data)) throw new Error('Backup is missing application data');
          const value = data[key];
          if (value === null) continue;
          const parsedValue = JSON.stringify(value);
          if (!parsedValue) throw new Error('Invalid application data');
          JSON.parse(parsedValue);
          if (key === 'sketchcut_app_settings' && (typeof value !== 'object' || Array.isArray(value))) throw new Error('Invalid settings');
          if (key !== 'sketchcut_app_settings' && key !== 'sketchcut_current_optimization' && !Array.isArray(value)) throw new Error('Invalid application data');
          if (key === 'sketchcut_current_optimization' && typeof value !== 'object') throw new Error('Invalid optimization data');
          const isRecord = (item: unknown): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item);
          if (key === 'sketchcut_board_inventory' && !(value as unknown[]).every(item => isRecord(item) && typeof item['id'] === 'number' && typeof item['material'] === 'string' && typeof item['quantity'] === 'number')) throw new Error('Invalid board inventory');
          if (key === 'sketchcut_edge_band_inventory' && !(value as unknown[]).every(item => isRecord(item) && typeof item['id'] === 'number' && typeof item['type'] === 'string' && typeof item['length'] === 'number')) throw new Error('Invalid edge band inventory');
          if (key === 'sketchcut_stock_transactions' && !(value as unknown[]).every(item => isRecord(item) && typeof item['id'] === 'number' && typeof item['date'] === 'string' && typeof item['quantity'] === 'number')) throw new Error('Invalid stock history');
          if (key === 'sketchcut_completed_projects' && !(value as unknown[]).every(item => typeof item === 'string')) throw new Error('Invalid completed project list');
          if (key === 'sketchcut_saved_projects' && !(value as unknown[]).every(item => isRecord(item) && typeof item['projectName'] === 'string' && Array.isArray(item['pieces']) && !!item['optimizationResult'])) throw new Error('Invalid saved projects');
          if (key === 'sketchcut_current_optimization' && !isRecord(value)) throw new Error('Invalid optimization data');
        }

        if (!window.confirm('Restoring this backup replaces the current ONE LUXURY INTERIOR projects and inventory on this browser. Continue?')) return;
        const previous = this.backupStorageKeys.map(key => [key, localStorage.getItem(key)] as const);
        try {
          for (const key of this.backupStorageKeys) {
            const value = data[key];
            if (value === null) localStorage.removeItem(key);
            else localStorage.setItem(key, JSON.stringify(value));
          }
        } catch (error) {
          for (const [key, value] of previous) {
            try {
              if (value === null) localStorage.removeItem(key);
              else localStorage.setItem(key, value);
            } catch { /* Continue restoring the remaining keys. */ }
          }
          throw error;
        }
        this.message = 'Full backup restored. Reloading ONE LUXURY INTERIOR…';
        for (const key of this.backupStorageKeys) {
          this.cloudData.persistLocalValue(key, localStorage.getItem(key));
        }
        window.location.reload();
      } catch {
        this.message = 'This backup could not be read. Current application data was left unchanged.';
      } finally {
        input.value = '';
      }
    };
    reader.readAsText(file);
  }

  private applySettings(settings: any): void {
    this.measurementUnit = settings.measurementUnit ?? 'mm';
    this.projectNamePrefix = settings.projectNamePrefix ?? 'SC-';
    this.autoSaveProjects = settings.autoSaveProjects ?? true;
    this.language = settings.language ?? 'en';
    this.timeZone = settings.timeZone ?? 'Africa/Accra';
    this.boardMaterial = settings.boardMaterial ?? 'MDF';
    this.boardThickness = settings.boardThickness ?? 18;
    this.boardLength = settings.boardLength ?? 2790;
    this.boardWidth = settings.boardWidth ?? 2090;
    this.kerf = settings.kerf ?? 4;
    this.edgeTop = settings.edgeTop ?? settings.edgeAllowance ?? 10;
    this.edgeBottom = settings.edgeBottom ?? settings.edgeAllowance ?? 10;
    this.edgeLeft = settings.edgeLeft ?? settings.edgeAllowance ?? 10;
    this.edgeRight = settings.edgeRight ?? settings.edgeAllowance ?? 10;
    this.allowRotation = settings.allowRotation ?? true;
    this.cuttingMethod = this.normalizeCuttingMethod(settings.cuttingMethod);
    this.theme = settings.theme ?? 'light';
    this.textSize = ['small', 'large'].includes(settings.textSize) ? settings.textSize : 'medium';
    this.primaryColour = settings.primaryColour ?? '#1269e8';
    this.lowStockAlert = settings.lowStockAlert ?? true;
    this.outOfStockAlert = settings.outOfStockAlert ?? true;
    this.emailNotifications = settings.emailNotifications ?? false;
  }

  private normalizeCuttingMethod(method: string | undefined): 'guillotine' | 'nesting' {
    return ['nesting', 'free-rectangle', 'free-rectangle-nesting', 'non-guillotine'].includes((method ?? '').toLowerCase())
      ? 'nesting'
      : 'guillotine';
  }
}
