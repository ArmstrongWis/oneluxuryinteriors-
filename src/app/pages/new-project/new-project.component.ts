import { Component, OnInit, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import {
  CuttingOptimizerService,
  OptimizationResult
} from '../../services/cutting-optimizer';

import {
  OptimizationStateService
} from '../../services/optimization-state';

import { InventoryService, BoardStock } from '../../services/inventory.service';

interface CuttingPiece {
  id: number;
  length: number;
  width: number;
  quantity: number;
  allowRotation: boolean;

  bandL1: boolean;
  bandL2: boolean;
  bandW1: boolean;
  bandW2: boolean;
}

@Component({
  selector: 'app-new-project',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './new-project.component.html',
  styleUrl: './new-project.component.css'
})
export class NewProjectComponent implements OnInit {

  private optimizer = inject(CuttingOptimizerService);
  private router = inject(Router);
  private optimizationState = inject(OptimizationStateService);
  private inventoryService = inject(InventoryService);
  boardStocks: BoardStock[] = [];
  selectedBoardStockId: number | null = null;

  constructor() {
    effect(() => {
      this.inventoryService.dataRevision();
      this.boardStocks = this.inventoryService.getBoards().sort((a, b) =>
        new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime() || b.id - a.id
      );
      if (this.selectedBoardStockId !== null && !this.boardStocks.some(board => board.id === this.selectedBoardStockId)) {
        this.selectedBoardStockId = null;
      }
    });
  }

  projectName = '';
  projectNamePrefix = 'SC-';

  measurementUnit = 'mm';

  boardMaterial = 'MDF';
  boardThickness = 18;
  boardLength = 2790;
  boardWidth = 2090;

  cuttingSettings: any = {
    kerf: 4,
    edgeTop: 10,
    edgeBottom: 10,
    edgeLeft: 10,
    edgeRight: 10,
    allowRotation: true,
    cuttingMethod: 'guillotine'
  };

  editBoard = false;

  pieces: CuttingPiece[] = [];

  message = '';

  optimizationResult: OptimizationResult | null = null;

  private nextId = 1;

  ngOnInit(): void {
    this.loadSettings();
    const navigationState = this.router.getCurrentNavigation()?.extras.state;
    const historyState = typeof history !== 'undefined' ? history.state : null;
    const shouldRestoreOptimizationInput =
      navigationState?.['restoreOptimizationInput'] === true ||
      historyState?.['restoreOptimizationInput'] === true;

    if (shouldRestoreOptimizationInput && this.restoreOptimizationInput()) return;
    this.addPiece();
  }

  private restoreOptimizationInput(): boolean {
    const data = this.optimizationState.getResult();
    if (!data) return false;

    this.projectName = data.projectName;
    this.measurementUnit = data.measurementUnit;
    this.boardMaterial = data.boardMaterial;
    this.selectedBoardStockId = data.selectedBoardStockId ?? null;
    this.boardThickness = data.boardThickness;
    this.boardLength = data.boardLength;
    this.boardWidth = data.boardWidth;
    this.cuttingSettings = {
      ...this.cuttingSettings,
      ...data.cuttingSettings,
      cuttingMethod: this.normalizeCuttingMethod(data.cuttingSettings.cuttingMethod)
    };
    this.pieces = data.pieces.map(piece => ({
      ...piece,
      allowRotation: piece.allowRotation ?? this.cuttingSettings.allowRotation
    }));
    this.nextId = Math.max(0, ...this.pieces.map(piece => piece.id)) + 1;
    this.optimizationResult = null;
    this.message = '';

    const referencePrefix = data.projectReference.replace(/\d+$/, '');
    if (referencePrefix) this.projectNamePrefix = referencePrefix;

    return true;
  }

  loadSettings(): void {

    const saved = localStorage.getItem('sketchcut_app_settings');

    if (!saved) return;

    try {

      const settings = JSON.parse(saved);

      this.measurementUnit = settings.measurementUnit ?? 'mm';
      this.projectNamePrefix = settings.projectNamePrefix ?? 'SC-';

      this.boardMaterial = settings.boardMaterial ?? 'MDF';
      this.boardThickness = settings.boardThickness ?? 18;
      this.boardLength = settings.boardLength ?? 2790;
      this.boardWidth = settings.boardWidth ?? 2090;

      this.cuttingSettings = {
        ...this.cuttingSettings,
        ...settings
      };
      this.cuttingSettings.cuttingMethod = this.normalizeCuttingMethod(this.cuttingSettings.cuttingMethod);

    } catch {

      this.message = 'Could not load your cutting preferences.';

    }
  }

  get selectedBoard(): BoardStock | null {
    return this.boardStocks.find(board => board.id === this.selectedBoardStockId) ?? null;
  }

  get selectedBoardLabel(): string {
    const board = this.selectedBoard;
    return board?.boardCode ? `${board.boardCode} - ${board.material}` : this.boardMaterial;
  }

  selectInventoryBoard(boardId: number | null): void {
    this.selectedBoardStockId = boardId;
    const board = this.boardStocks.find(item => item.id === boardId);
    if (!board) return;

    this.boardMaterial = board.material;
    this.boardThickness = this.fromMillimetres(board.thickness);
    this.boardLength = this.fromMillimetres(board.length);
    this.boardWidth = this.fromMillimetres(board.width);
  }

  private fromMillimetres(value: number): number {
    const millimetresPerUnit: Record<string, number> = { mm: 1, cm: 10, in: 25.4, ft: 304.8, m: 1000 };
    return Number((value / (millimetresPerUnit[this.measurementUnit] ?? 1)).toFixed(3));
  }

  toggleBoardEdit(): void {

    this.editBoard = !this.editBoard;

  }

  get edgeAllowance(): number {
    const margins = [
      this.cuttingSettings.edgeTop,
      this.cuttingSettings.edgeBottom,
      this.cuttingSettings.edgeLeft,
      this.cuttingSettings.edgeRight
    ];
    return margins.every(value => value === margins[0]) ? margins[0] : Math.max(...margins);
  }

  set edgeAllowance(value: number) {
    this.cuttingSettings.edgeTop = value;
    this.cuttingSettings.edgeBottom = value;
    this.cuttingSettings.edgeLeft = value;
    this.cuttingSettings.edgeRight = value;
  }

  get usableBoardLength(): number {
    return Math.max(0, this.boardLength - this.cuttingSettings.edgeLeft - this.cuttingSettings.edgeRight);
  }

  get usableBoardWidth(): number {
    return Math.max(0, this.boardWidth - this.cuttingSettings.edgeTop - this.cuttingSettings.edgeBottom);
  }

  edgePercent(edge: 'left' | 'right' | 'top' | 'bottom'): number {
    const boardSize = edge === 'left' || edge === 'right' ? this.boardLength : this.boardWidth;
    const margin = edge === 'left' ? this.cuttingSettings.edgeLeft
      : edge === 'right' ? this.cuttingSettings.edgeRight
      : edge === 'top' ? this.cuttingSettings.edgeTop
      : this.cuttingSettings.edgeBottom;
    if (boardSize <= 0) return 0;
    return Math.min(49, Math.max(0, margin / boardSize * 100));
  }

  navigateToDashboard(): void {
    this.router.navigate(['/dashboard']);
  }

  addPiece(): void {

    this.pieces.push({
      id: this.nextId++,
      length: 0,
      width: 0,
      quantity: 1,
      allowRotation: this.cuttingSettings.allowRotation,

      bandL1: false,
      bandL2: false,
      bandW1: false,
      bandW2: false
    });

    this.optimizationResult = null;

  }

  removePiece(id: number): void {

    this.pieces = this.pieces.filter(
      piece => piece.id !== id
    );

    this.optimizationResult = null;

  }

  setGlobalRotation(allowed: boolean): void {
    this.cuttingSettings.allowRotation = allowed;
    for (const piece of this.pieces) piece.allowRotation = allowed;
    this.optimizationResult = null;
  }

  prepareProject(): void {

    this.message = '';
    this.optimizationResult = null;

    if (!this.projectName.trim()) {

      this.message = 'Please enter a project name.';
      return;

    }

    if (
      this.boardLength <= 0 ||
      this.boardWidth <= 0 ||
      this.boardThickness <= 0
    ) {

      this.message = 'Please enter valid board information.';
      return;

    }

    if (
      this.cuttingSettings.kerf < 0 ||
      this.cuttingSettings.edgeTop < 0 ||
      this.cuttingSettings.edgeBottom < 0 ||
      this.cuttingSettings.edgeLeft < 0 ||
      this.cuttingSettings.edgeRight < 0
    ) {

      this.message = 'Please enter valid cutting settings.';
      return;

    }

    if (this.pieces.length === 0) {

      this.message = 'Please add at least one cutting piece.';
      return;

    }

    const invalidPiece = this.pieces.some(piece =>
      !Number.isFinite(piece.length) ||
      !Number.isFinite(piece.width) ||
      !Number.isFinite(piece.quantity) ||
      piece.length <= 0 ||
      piece.width <= 0 ||
      piece.quantity <= 0 ||
      !Number.isInteger(piece.quantity)
    );

    if (invalidPiece) {

      this.message =
        'Please enter valid dimensions and whole-number quantities for every part.';

      return;

    }

    this.optimizationResult = this.optimizer.optimize(
      this.pieces,
      {
        boardLength: this.boardLength,
        boardWidth: this.boardWidth,

        kerf: this.cuttingSettings.kerf,

        edgeTop: this.cuttingSettings.edgeTop,
        edgeBottom: this.cuttingSettings.edgeBottom,
        edgeLeft: this.cuttingSettings.edgeLeft,
        edgeRight: this.cuttingSettings.edgeRight,

        allowRotation: this.cuttingSettings.allowRotation,
        cuttingMethod: this.normalizeCuttingMethod(this.cuttingSettings.cuttingMethod)
      }
    );

    this.optimizationState.setResult({
      projectReference: `${this.projectNamePrefix}${Date.now()}`,
      projectName: this.projectName.trim(),

      measurementUnit: this.measurementUnit,

      boardMaterial: this.boardMaterial,
      selectedBoardStockId: this.selectedBoardStockId,
      boardThickness: this.boardThickness,
      boardLength: this.boardLength,
      boardWidth: this.boardWidth,

      cuttingSettings: {
        kerf: this.cuttingSettings.kerf,
        edgeTop: this.cuttingSettings.edgeTop,
        edgeBottom: this.cuttingSettings.edgeBottom,
        edgeLeft: this.cuttingSettings.edgeLeft,
        edgeRight: this.cuttingSettings.edgeRight,
        allowRotation: this.cuttingSettings.allowRotation,
        cuttingMethod: this.cuttingSettings.cuttingMethod
      },

      pieces: this.pieces.map(piece => ({ ...piece })),

      optimizationResult: this.optimizationResult
    });

    this.router.navigate(['/optimization-results']);

  }

  private normalizeCuttingMethod(method: string | undefined): 'guillotine' | 'nesting' {
    return ['nesting', 'free-rectangle', 'free-rectangle-nesting', 'non-guillotine'].includes((method ?? '').toLowerCase())
      ? 'nesting'
      : 'guillotine';
  }

}


