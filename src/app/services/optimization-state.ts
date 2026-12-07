import { Injectable, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { OptimizationResult } from './cutting-optimizer';
import { FirestoreUserDataService } from './firestore-user-data.service';

export interface OptimizationProjectData {
  projectReference: string;
  projectName: string;
  measurementUnit: string;
  boardMaterial: string;
  selectedBoardStockId?: number | null;
  boardThickness: number;
  boardLength: number;
  boardWidth: number;
  cuttingSettings: {
    kerf: number;
    edgeTop: number;
    edgeBottom: number;
    edgeLeft: number;
    edgeRight: number;
    allowRotation: boolean;
    cuttingMethod: string;
  };
  pieces: {
    id: number;
    length: number;
    width: number;
    quantity: number;
    allowRotation?: boolean;
    bandL1: boolean;
    bandL2: boolean;
    bandW1: boolean;
    bandW2: boolean;
  }[];
  optimizationResult: OptimizationResult;
}

@Injectable({
  providedIn: 'root'
})
export class OptimizationStateService {
  private readonly storageKey = 'sketchcut_current_optimization';
  private readonly platformId = inject(PLATFORM_ID);
  private readonly cloudData = inject(FirestoreUserDataService);

  private projectData: OptimizationProjectData | null = null;

  setResult(data: OptimizationProjectData): void {
    this.projectData = data;

    if (!isPlatformBrowser(this.platformId)) return;

    try {
      const serialized = JSON.stringify(data);
      localStorage.setItem(this.storageKey, serialized);
      this.cloudData.persistLocalValue(this.storageKey, serialized);
    } catch (error) {
      console.error('Could not persist the current optimization:', error);
    }
  }

  getResult(): OptimizationProjectData | null {
    if (this.projectData || !isPlatformBrowser(this.platformId)) {
      return this.projectData;
    }

    try {
      const saved = localStorage.getItem(this.storageKey);
      if (!saved) return null;

      const parsed: unknown = JSON.parse(saved);
      if (!this.isOptimizationProjectData(parsed)) return null;

      this.projectData = parsed;
    } catch (error) {
      console.error('Could not restore the current optimization:', error);
      return null;
    }

    return this.projectData;
  }

  getProjectReference(): string {
    return this.projectData?.projectReference ?? '';
  }

  clear(): void {
    this.projectData = null;

    if (isPlatformBrowser(this.platformId)) {
      try {
        localStorage.removeItem(this.storageKey);
        this.cloudData.persistLocalValue(this.storageKey, null);
      } catch (error) {
        console.error('Could not clear the current optimization:', error);
      }
    }
  }

  private isOptimizationProjectData(
    value: unknown
  ): value is OptimizationProjectData {
    if (!value || typeof value !== 'object') return false;

    const project = value as Partial<OptimizationProjectData>;

    return typeof project.projectReference === 'string' &&
      typeof project.projectName === 'string' &&
      Array.isArray(project.pieces) &&
      !!project.cuttingSettings &&
      !!project.optimizationResult &&
      Array.isArray(project.optimizationResult.sheets);
  }
}
