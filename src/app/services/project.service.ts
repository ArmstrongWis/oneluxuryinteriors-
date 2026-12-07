import { Injectable, PLATFORM_ID, effect, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { OptimizationProjectData } from './optimization-state';
import { FirestoreUserDataService } from './firestore-user-data.service';
import { CompanyAccessService } from './company-access.service';

export interface SavedProject extends OptimizationProjectData {
  id: number;
  savedAt: string;
}

@Injectable({ providedIn: 'root' })
export class ProjectService {
  private readonly storageKey = 'sketchcut_saved_projects';
  private readonly platformId = inject(PLATFORM_ID);
  private readonly cloudData = inject(FirestoreUserDataService);
  private readonly companyAccess = inject(CompanyAccessService);
  readonly dataRevision = signal(0);

  constructor() {
    effect(() => {
      if (!this.cloudData.dataRevision()) return;
      this.dataRevision.update(revision => revision + 1);
    });
  }

  getProjects(): SavedProject[] {
    if (!isPlatformBrowser(this.platformId)) return [];

    try {
      const saved = localStorage.getItem(this.storageKey);
      if (!saved) return [];

      const projects: unknown = JSON.parse(saved);
      if (!Array.isArray(projects)) return [];

      return projects.filter((project): project is SavedProject =>
        !!project &&
        typeof project === 'object' &&
        typeof project.id === 'number' &&
        typeof project.projectName === 'string' &&
        typeof project.savedAt === 'string' &&
        !!project.optimizationResult &&
        Array.isArray(project.pieces)
      ).map(project => {
        if (!project.projectReference) {
          project.projectReference = `SK-${project.id}`;
        }
        return project;
      });
    } catch (error) {
      console.error('Unable to load saved projects:', error);
      return [];
    }
  }

  saveProject(data: OptimizationProjectData): SavedProject {
    const projects = this.getProjects();
    const existing = projects.find(item => item.projectReference === data.projectReference);
    if (existing) {
      const updated: SavedProject = {
        ...existing,
        ...data,
        id: existing.id,
        savedAt: existing.savedAt
      };
      this.writeProjects(projects.map(item => item.id === existing.id ? updated : item));
      this.cloudData.persistListItem(this.storageKey, updated);
      return updated;
    }
    const project: SavedProject = {
      ...data,
      id: Date.now(),
      savedAt: new Date().toISOString()
    };
    this.writeProjects([...projects, project]);
    this.cloudData.persistListItem(this.storageKey, project);
    return project;
  }

  updateProject(project: SavedProject): void {
    const projects = this.getProjects();
    this.writeProjects(projects.map(item => item.id === project.id ? project : item));
    this.cloudData.persistListItem(this.storageKey, project);
  }

  deleteProject(projectId: number): void {
    if (!this.companyAccess.canManageInventory()) return;
    this.writeProjects(this.getProjects().filter(project => project.id !== projectId));
    this.cloudData.deleteListItem(this.storageKey, projectId);
  }

  private writeProjects(projects: SavedProject[]): void {
    if (!isPlatformBrowser(this.platformId)) return;
    const serialized = JSON.stringify(projects);
    localStorage.setItem(this.storageKey, serialized);
  }
}
