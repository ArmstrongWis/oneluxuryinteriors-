import { Injectable } from '@angular/core';
import { SavedProject } from './project.service';

export interface ProjectPortfolioMetrics {
  totalProjects: number;
  totalSheets: number;
  totalParts: number;
  totalMaterialArea: number;
  averageUtilization: number;
}

@Injectable({ providedIn: 'root' })
export class ProjectAnalyticsService {
  getPartCount(project: SavedProject): number {
    return project.pieces.reduce((total, piece) => total + piece.quantity, 0);
  }

  getSheetCount(project: SavedProject): number {
    return project.optimizationResult.sheets.length;
  }

  getProjectUtilization(project: SavedProject): number {
    const sheets = project.optimizationResult.sheets;
    const usableArea = this.getUsableBoardArea(project);
    if (usableArea <= 0 || sheets.length === 0) return 0;

    const utilization = sheets.reduce((total, sheet) => {
      const usedArea = sheet.placements.reduce(
        (area, placement) => area + placement.length * placement.width,
        0
      );
      return total + usedArea / usableArea * 100;
    }, 0);

    return utilization / sheets.length;
  }

  getPortfolioMetrics(projects: SavedProject[]): ProjectPortfolioMetrics {
    let totalSheets = 0;
    let totalParts = 0;
    let totalMaterialArea = 0;
    let utilizationTotal = 0;
    let sheetsWithUtilization = 0;

    for (const project of projects) {
      totalParts += this.getPartCount(project);
      const usableArea = this.getUsableBoardArea(project);

      for (const sheet of project.optimizationResult.sheets) {
        totalSheets++;
        const usedArea = sheet.placements.reduce(
          (area, placement) => area + placement.length * placement.width,
          0
        );
        totalMaterialArea += usedArea;

        if (usableArea > 0) {
          utilizationTotal += usedArea / usableArea * 100;
          sheetsWithUtilization++;
        }
      }
    }

    return {
      totalProjects: projects.length,
      totalSheets,
      totalParts,
      totalMaterialArea,
      averageUtilization: sheetsWithUtilization > 0
        ? utilizationTotal / sheetsWithUtilization
        : 0
    };
  }

  private getUsableBoardArea(project: SavedProject): number {
    const usableLength = project.boardLength -
      project.cuttingSettings.edgeLeft - project.cuttingSettings.edgeRight;
    const usableWidth = project.boardWidth -
      project.cuttingSettings.edgeTop - project.cuttingSettings.edgeBottom;
    return Math.max(0, usableLength * usableWidth);
  }
}
