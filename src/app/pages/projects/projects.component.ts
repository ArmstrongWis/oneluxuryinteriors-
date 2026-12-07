import { Component, OnInit, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { OptimizationStateService } from '../../services/optimization-state';
import { ProjectService, SavedProject } from '../../services/project.service';
import { InventoryService } from '../../services/inventory.service';
import { CompanyAccessService } from '../../services/company-access.service';

@Component({
  selector: 'app-projects',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './projects.component.html',
  styleUrls: ['./projects.component.css'],
})
export class ProjectsComponent implements OnInit {
  readonly access = inject(CompanyAccessService);

  private router = inject(Router);
  private optimizationState = inject(OptimizationStateService);
  private projectService = inject(ProjectService);
  private inventoryService = inject(InventoryService);

  projects: SavedProject[] = [];
  selectedProject: SavedProject | null = null;
  searchText = '';
  currentPage = 1;
  readonly pageSize = 5;

  constructor() {
    effect(() => {
      if (this.projectService.dataRevision()) this.loadProjects();
    });
  }

  totalSheets = 0;
  totalParts = 0;

  ngOnInit(): void {
    this.loadProjects();
  }

  loadProjects(): void {
    this.projects = this.projectService.getProjects().sort((a, b) =>
      new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime()
    );
    this.selectedProject = this.projects[0] ?? null;
    this.calculateSummary();
  }

  get filteredProjects(): SavedProject[] {
    const query = this.searchText.trim().toLowerCase();
    if (!query) return this.projects;
    return this.projects.filter(project =>
      project.projectName.toLowerCase().includes(query) ||
      project.boardMaterial.toLowerCase().includes(query) ||
      this.formatDate(project.savedAt).toLowerCase().includes(query)
    );
  }

  get pagedProjects(): SavedProject[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredProjects.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredProjects.length / this.pageSize));
  }

  get pageNumbers(): number[] {
    return Array.from({ length: this.totalPages }, (_, index) => index + 1);
  }

  get visibleStart(): number {
    return this.filteredProjects.length === 0 ? 0 : (this.currentPage - 1) * this.pageSize + 1;
  }

  get visibleEnd(): number {
    return Math.min(this.currentPage * this.pageSize, this.filteredProjects.length);
  }

  get completedCount(): number {
    return this.projects.filter(project => this.inventoryService.isProjectCompleted(project.projectReference)).length;
  }

  get inProgressCount(): number {
    return this.projects.length - this.completedCount - this.archivedCount;
  }

  get archivedCount(): number {
    return 0;
  }

  projectStatus(project: SavedProject): string {
    return this.inventoryService.isProjectCompleted(project.projectReference) ? 'Completed' : 'In Progress';
  }

  statusClass(project: SavedProject): string {
    return this.inventoryService.isProjectCompleted(project.projectReference) ? 'status-completed' : 'status-progress';
  }

  selectProject(project: SavedProject): void {
    this.selectedProject = project;
  }

  changePage(page: number): void {
    this.currentPage = Math.min(this.totalPages, Math.max(1, page));
  }

  calculateSummary(): void {
    this.totalSheets = this.projects.reduce(
      (total, project) => total + this.getTotalSheets(project),
      0
    );

    this.totalParts = this.projects.reduce(
      (total, project) => total + this.getTotalParts(project),
      0
    );
  }

  getTotalParts(project: SavedProject): number {
    return project.pieces.reduce(
      (total, piece) => total + piece.quantity,
      0
    );
  }

  getTotalSheets(project: SavedProject): number {
    return project.optimizationResult?.sheets?.length || 0;
  }

  openProject(project: SavedProject): void {
    this.optimizationState.setResult(project);

    this.router.navigate(['/optimization-results']);
  }

  deleteProject(projectId: number): void {
    const confirmed = window.confirm(
      'Are you sure you want to delete this project?'
    );

    if (!confirmed) {
      return;
    }

    this.projectService.deleteProject(projectId);
    this.projects = this.projects.filter(project => project.id !== projectId);
    if (this.selectedProject?.id === projectId) {
      this.selectedProject = this.projects[0] ?? null;
    }

    this.calculateSummary();
  }

  formatDate(date: string): string {
    if (!date) {
      return '';
    }

    return new Date(date).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }

  createNewProject(): void {
    this.router.navigate(['/new-project']);
  }
}
