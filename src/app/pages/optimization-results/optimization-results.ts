import { Component, OnInit, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import {
  OptimizationStateService,
  OptimizationProjectData
} from '../../services/optimization-state';
import { ProjectService } from '../../services/project.service';

import {
  InventoryService,
  EdgeBandStock
} from '../../services/inventory.service';
import { CuttingOptimizerService, CutStep } from '../../services/cutting-optimizer';
import { CompanyAccessService } from '../../services/company-access.service';

type BandEdge = 'L1' | 'L2' | 'W1' | 'W2';

type MaterialSupplyOption = 'customer-both' | 'customer-board' | 'customer-edge-band' | 'workshop-both';

interface Placement {
  pieceId: number;
  length: number;
  width: number;
  x: number;
  y: number;
  rotated: boolean;
}

interface PlacementBandEdges {
  top: boolean;
  right: boolean;
  bottom: boolean;
  left: boolean;
}

@Component({
  selector: 'app-optimization-results',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './optimization-results.html',
  styleUrl: './optimization-results.css'
})
export class OptimizationResults implements OnInit {
  readonly access = inject(CompanyAccessService);

  private optimizationState = inject(OptimizationStateService);
  private inventoryService = inject(InventoryService);
  private optimizer = inject(CuttingOptimizerService);
  private router = inject(Router);

  private projectService = inject(ProjectService);

  projectData: OptimizationProjectData | null = null;

  selectedSheetIndex = 0;
  zoomLevel = 100;
  isLayoutEditing = false;
  layoutEditMessage = '';
  private draggedPlacementIndex: number | null = null;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private activeDragSnapshot: Placement[] | null = null;
  private originalSheetPlacements: Placement[] = [];
  private layoutUndoStack: Placement[][] = [];

  isSaved = false;
  saveMessage = '';

  // =========================================
  // PROJECT COMPLETION
  // =========================================

  projectReference = '';

  materialSupplyOption: MaterialSupplyOption = 'customer-both';

  customerSuppliedBoards = 0;
  customerSuppliedEdgeBandLength = 0;

  availableEdgeBands: EdgeBandStock[] = [];

  selectedEdgeBandStockId: number | null = null;

  isCompleted = false;
  completionMessage = '';
  completionError = '';

  constructor() {
    effect(() => {
      if (!this.inventoryService.dataRevision()) return;
      this.availableEdgeBands = this.inventoryService.getEdgeBands();
      if (this.projectReference) {
        this.isCompleted = this.inventoryService.isProjectCompleted(this.projectReference);
      }
    });
  }

  ngOnInit(): void {

    this.projectData = this.optimizationState.getResult();

    if (!this.projectData) {
      this.router.navigate(['/new-project']);
      return;
    }

    this.projectReference = this.optimizationState.getProjectReference();

    this.availableEdgeBands = this.inventoryService.getEdgeBands();

    this.customerSuppliedBoards = this.requiredBoardQuantity;
    this.customerSuppliedEdgeBandLength = this.requiredEdgeBandLength;

    this.isCompleted =
      this.inventoryService.isProjectCompleted(this.projectReference);

    try {
      const savedSettings = JSON.parse(localStorage.getItem('sketchcut_app_settings') ?? '{}');
      if (savedSettings.autoSaveProjects ?? true) this.saveProject();
    } catch {
      // Keep the results usable if saved preferences are malformed.
    }

  }

  // =========================================
  // MATERIAL SUPPLY SELECTION
  // =========================================

  get boardSuppliedByWorkshop(): boolean {
    return this.workshopBoardQuantity > 0;
  }

  get edgeBandSuppliedByWorkshop(): boolean {
    return this.hasEdgeBanding() && this.workshopEdgeBandLength > 0;
  }

  get requiredBoardQuantity(): number {

    return this.projectData?.optimizationResult.sheets.length ?? 0;

  }

  get currentSheet() {
    return this.projectData?.optimizationResult.sheets[this.selectedSheetIndex] ?? null;
  }

  getHorizontalPieceDimension(placement: Placement): number {
    const original = (this.projectData?.pieces as any[] | undefined)?.find(piece => piece.id === placement.pieceId);
    return placement.rotated ? Number(original?.width ?? placement.length) : Number(original?.length ?? placement.length);
  }

  getVerticalPieceDimension(placement: Placement): number {
    const original = (this.projectData?.pieces as any[] | undefined)?.find(piece => piece.id === placement.pieceId);
    return placement.rotated ? Number(original?.length ?? placement.width) : Number(original?.width ?? placement.width);
  }

  get currentSheetSequence(): CutStep[] {
    return this.currentSheet?.cutSequence ?? [];
  }
  get unplacedPieceCount(): number {
    return this.projectData?.optimizationResult.unplacedPieces.reduce((sum, piece) => sum + (Number(piece.quantity) || 0), 0) ?? 0;
  }
  get canUndoLayoutMove(): boolean { return this.layoutUndoStack.length > 0; }
  get overallUtilization(): number {
    const sheets = this.projectData?.optimizationResult.sheets ?? [];
    const usableArea = this.getUsableBoardArea() * sheets.length;
    if (usableArea <= 0) return 0;
    const usedArea = sheets.reduce((sum, sheet) => sum + this.getSheetPartArea(sheet), 0);
    return Math.min(100, usedArea / usableArea * 100);
  }

  get piecesSummary(): { length: number; width: number; quantity: number }[] {
    const pieces = this.projectData?.pieces ?? [];
    const grouped = new Map<string, { length: number; width: number; quantity: number }>();
    for (const piece of pieces) {
      const key = `${piece.length}x${piece.width}`;
      const item = grouped.get(key) ?? { length: piece.length, width: piece.width, quantity: 0 };
      item.quantity += Number(piece.quantity) || 0;
      grouped.set(key, item);
    }
    return [...grouped.values()].sort((a, b) => b.length * b.width - a.length * a.width);
  }

  get edgeAllowanceDisplay(): string {
    if (!this.projectData) return 'â€”';
    const edges = this.projectData.cuttingSettings;
    const values = [edges.edgeTop, edges.edgeRight, edges.edgeBottom, edges.edgeLeft];
    return values.every(value => value === values[0])
      ? `${values[0]} ${this.projectData.measurementUnit}`
      : values.map((value, index) => `${['T', 'R', 'B', 'L'][index]} ${value}`).join(' Â· ') + ` ${this.projectData.measurementUnit}`;
  }

  selectSheet(index: number): void {
    this.cancelLayoutEdit();
    const count = this.projectData?.optimizationResult.sheets.length ?? 0;
    this.selectedSheetIndex = Math.min(Math.max(index, 0), Math.max(count - 1, 0));
  }

  toggleLayoutEditing(): void {
    if (!this.currentSheet || !this.projectData) return;
    if (this.isLayoutEditing) {
      this.isLayoutEditing = false;
      this.draggedPlacementIndex = null;
      this.layoutEditMessage = 'Manual layout updated. Use Save Project to keep it in your projects.';
      this.optimizationState.setResult(this.projectData);
      this.isSaved = false;
      return;
    }
    this.originalSheetPlacements = this.clonePlacements(this.currentSheet.placements);
    this.layoutUndoStack = [];
    this.layoutEditMessage = 'Drag a part to reposition it. Moves must stay on the usable board and remain guillotine-cuttable.';
    this.isLayoutEditing = true;
  }

  undoLayoutMove(): void {
    if (!this.currentSheet || !this.layoutUndoStack.length) return;
    this.currentSheet.placements = this.layoutUndoStack.pop()!;
    this.refreshManualCutSequence(this.currentSheet);
    this.layoutEditMessage = 'Last move undone.';
  }

  resetLayout(): void {
    if (!this.currentSheet || !this.isLayoutEditing) return;
    this.currentSheet.placements = this.clonePlacements(this.originalSheetPlacements);
    this.layoutUndoStack = [];
    this.refreshManualCutSequence(this.currentSheet);
    this.layoutEditMessage = 'This sheet has been restored to its optimized layout.';
  }

  beginPieceDrag(event: PointerEvent, placementIndex: number): void {
    if (!this.isLayoutEditing || !this.projectData || !this.currentSheet) return;
    const board = (event.currentTarget as HTMLElement).parentElement;
    const placement = this.currentSheet.placements[placementIndex];
    if (!board || !placement) return;
    const rect = board.getBoundingClientRect();
    const data = this.projectData;
    this.dragOffsetX = (event.clientX - rect.left) / rect.width * data.boardLength - placement.x;
    this.dragOffsetY = (event.clientY - rect.top) / rect.height * data.boardWidth - placement.y;
    this.draggedPlacementIndex = placementIndex;
    this.activeDragSnapshot = this.clonePlacements(this.currentSheet.placements);
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  movePieceDrag(event: PointerEvent): void {
    if (this.draggedPlacementIndex === null || !this.projectData || !this.currentSheet) return;
    const board = (event.currentTarget as HTMLElement).parentElement;
    if (!board) return;
    const rect = board.getBoundingClientRect();
    const data = this.projectData;
    const index = this.draggedPlacementIndex;
    const piece = this.currentSheet.placements[index];
    if (!piece) return;
    const candidate = {
      ...piece,
      x: Math.round((event.clientX - rect.left) / rect.width * data.boardLength - this.dragOffsetX),
      y: Math.round((event.clientY - rect.top) / rect.height * data.boardWidth - this.dragOffsetY)
    };
    const candidatePlacements = this.currentSheet.placements.map((item, itemIndex) => itemIndex === index ? candidate : item);
    if (!this.isWithinUsableBoard(candidate)) {
      this.layoutEditMessage = 'That move crosses the board edge allowance.';
      return;
    }
    if (this.hasPieceOverlap(candidatePlacements)) {
      this.layoutEditMessage = 'Pieces cannot overlap or leave less than the blade kerf between them.';
      return;
    }
    if (candidate.x === piece.x && candidate.y === piece.y) return;
    // Keep the existing ngFor element alive while dragging so pointer capture stays stable.
    piece.x = candidate.x;
    piece.y = candidate.y;
    this.layoutEditMessage = 'Release the part to check the cut sequence.';
  }

  endPieceDrag(): void {
    if (this.draggedPlacementIndex === null || !this.currentSheet) return;
    const snapshot = this.activeDragSnapshot;
    this.draggedPlacementIndex = null;
    this.activeDragSnapshot = null;
    const sequence = this.createGuillotineSequence(this.currentSheet.placements);
    if (!sequence) {
      if (snapshot) this.currentSheet.placements = snapshot;
      this.layoutEditMessage = 'That position cannot be cut safely with the selected guillotine method. The part was returned.';
      return;
    }
    if (snapshot && this.currentSheet.placements.some((piece, index) => piece.x !== snapshot[index]?.x || piece.y !== snapshot[index]?.y)) {
      this.layoutUndoStack.push(snapshot);
      this.currentSheet.cutSequence = sequence;
      this.layoutEditMessage = 'Part moved. The cut sequence has been recalculated.';
    }
  }

  private cancelLayoutEdit(): void {
    if (this.isLayoutEditing && this.currentSheet) {
      this.currentSheet.placements = this.clonePlacements(this.originalSheetPlacements);
      this.refreshManualCutSequence(this.currentSheet);
    }
    this.isLayoutEditing = false;
    this.draggedPlacementIndex = null;
    this.activeDragSnapshot = null;
    this.layoutUndoStack = [];
  }

  private clonePlacements(placements: Placement[]): Placement[] { return placements.map(placement => ({ ...placement })); }

  private isWithinUsableBoard(piece: Placement): boolean {
    if (!this.projectData) return false;
    const settings = this.projectData.cuttingSettings;
    const epsilon = 0.001;
    return piece.x >= settings.edgeLeft - epsilon && piece.y >= settings.edgeTop - epsilon &&
      piece.x + piece.length <= this.projectData.boardLength - settings.edgeRight + epsilon &&
      piece.y + piece.width <= this.projectData.boardWidth - settings.edgeBottom + epsilon;
  }

  private hasPieceOverlap(placements: Placement[]): boolean {
    const kerf = this.projectData?.cuttingSettings.kerf ?? 0;
    for (let i = 0; i < placements.length; i++) {
      for (let j = i + 1; j < placements.length; j++) {
        const a = placements[i], b = placements[j];
        const separatedX = a.x + a.length + kerf <= b.x || b.x + b.length + kerf <= a.x;
        const separatedY = a.y + a.width + kerf <= b.y || b.y + b.width + kerf <= a.y;
        if (!separatedX && !separatedY) return true;
      }
    }
    return false;
  }

  private refreshManualCutSequence(sheet: { placements: Placement[]; cutSequence: CutStep[] }): void {
    sheet.cutSequence = this.createGuillotineSequence(sheet.placements) ?? [];
  }

  private createGuillotineSequence(placements: Placement[]): CutStep[] | null {
    if (!this.projectData) return null;
    const settings = this.projectData.cuttingSettings;
    const sequence: CutStep[] = [];
    const epsilon = 0.001;
    const split = (parts: Placement[], x: number, y: number, length: number, width: number, depth: number): boolean => {
      if (parts.length <= 1) return true;
      if (depth > placements.length * 2) return false;
      const candidates: { direction: 'vertical' | 'horizontal'; at: number; first: Placement[]; second: Placement[]; gap: number }[] = [];
      for (const direction of ['vertical', 'horizontal'] as const) {
        const start = direction === 'vertical' ? x : y;
        const span = direction === 'vertical' ? length : width;
        const starts = parts.map(p => direction === 'vertical' ? p.x : p.y);
        const ends = parts.map(p => direction === 'vertical' ? p.x + p.length : p.y + p.width);
        const coordinates = [...new Set([...starts, ...ends])].sort((a, b) => a - b);
        for (let i = 0; i < coordinates.length - 1; i++) {
          const gap = coordinates[i + 1] - coordinates[i];
          if (gap + epsilon < settings.kerf) continue;
          const at = (coordinates[i] + coordinates[i + 1]) / 2;
          if (at <= start + epsilon || at >= start + span - epsilon) continue;
          const halfKerf = settings.kerf / 2;
          const first = parts.filter(p => (direction === 'vertical' ? p.x + p.length : p.y + p.width) <= at - halfKerf + epsilon);
          const second = parts.filter(p => (direction === 'vertical' ? p.x : p.y) >= at + halfKerf - epsilon);
          if (first.length && second.length && first.length + second.length === parts.length) candidates.push({ direction, at, first, second, gap });
        }
      }
      candidates.sort((a, b) => Math.abs(a.first.length - a.second.length) - Math.abs(b.first.length - b.second.length) || b.gap - a.gap);
      for (const candidate of candidates) {
        const checkpoint = sequence.length;
        const vertical = candidate.direction === 'vertical';
        sequence.push({ number: 0, direction: candidate.direction, x1: vertical ? candidate.at : x, y1: vertical ? y : candidate.at, x2: vertical ? candidate.at : x + length, y2: vertical ? y + width : candidate.at, description: `${vertical ? 'Vertical' : 'Horizontal'} guillotine cut at ${candidate.at.toFixed(1)}` });
        const firstBounds = vertical ? { x, y, length: candidate.at - x, width } : { x, y, length, width: candidate.at - y };
        const secondBounds = vertical ? { x: candidate.at, y, length: x + length - candidate.at, width } : { x, y: candidate.at, length, width: y + width - candidate.at };
        if (split(candidate.first, firstBounds.x, firstBounds.y, firstBounds.length, firstBounds.width, depth + 1) && split(candidate.second, secondBounds.x, secondBounds.y, secondBounds.length, secondBounds.width, depth + 1)) return true;
        sequence.splice(checkpoint);
      }
      return false;
    };
    const x = settings.edgeLeft, y = settings.edgeTop;
    const length = this.projectData.boardLength - settings.edgeLeft - settings.edgeRight;
    const width = this.projectData.boardWidth - settings.edgeTop - settings.edgeBottom;
    if (!split(placements, x, y, length, width, 0)) return placements.length <= 1 ? [] : null;
    sequence.forEach((cut, index) => cut.number = index + 1);
    return sequence;
  }

  adjustZoom(amount: number): void {
    this.zoomLevel = Math.min(150, Math.max(60, this.zoomLevel + amount));
  }

  printPlan(): void { window.print(); }

  exportPdf(): void { window.print(); }

  exportExcel(): void {
    if (!this.projectData) return;
    const data = this.projectData;
    const unit = data.measurementUnit;
    const rows = [['Sheet', 'Piece', `Length (${unit})`, `Width (${unit})`, `X (${unit})`, `Y (${unit})`, 'Utilization (%)']];
    for (const sheet of data.optimizationResult.sheets) {
      for (const placement of sheet.placements) {
        rows.push([
          String(sheet.number), String(placement.pieceId), String(placement.length), String(placement.width),
          String(placement.x), String(placement.y), this.getSheetUtilization(sheet).toFixed(1)
        ]);
      }
    }
    const csv = rows.map(row => row.map(value => `"${value.replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${data.projectName.trim().replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-cutting-plan.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  backToNewProject(): void {
    if (this.isSaved) {
      this.optimizationState.clear();
      this.router.navigate(['/new-project']);
      return;
    }

    this.router.navigate(['/new-project'], { state: { restoreOptimizationInput: true } });
  }

  rerunOptimization(): void {
    if (!this.projectData) return;
    const data = this.projectData;
    const optimizationResult = this.optimizer.optimize(
      data.pieces.map(piece => ({
        id: piece.id,
        length: piece.length,
        width: piece.width,
        quantity: piece.quantity,
        allowRotation: piece.allowRotation ?? data.cuttingSettings.allowRotation
      })),
      {
        boardLength: data.boardLength,
        boardWidth: data.boardWidth,
        kerf: data.cuttingSettings.kerf,
        edgeTop: data.cuttingSettings.edgeTop,
        edgeBottom: data.cuttingSettings.edgeBottom,
        edgeLeft: data.cuttingSettings.edgeLeft,
        edgeRight: data.cuttingSettings.edgeRight,
        allowRotation: data.cuttingSettings.allowRotation,
        cuttingMethod: ['nesting', 'free-rectangle', 'free-rectangle-nesting', 'non-guillotine'].includes((data.cuttingSettings.cuttingMethod ?? '').toLowerCase())
          ? 'nesting'
          : 'guillotine'
      }
    );
    this.projectData = { ...data, optimizationResult };
    this.optimizationState.setResult(this.projectData);
    this.selectedSheetIndex = 0;
    this.zoomLevel = 100;
    this.isSaved = false;
    this.saveMessage = 'Optimization plan refreshed.';
  }

  get requiredEdgeBandLength(): number {

    return this.getTotalBandLengthMetres();

  }

  get workshopBoardQuantity(): number {
    return Math.max(0, this.requiredBoardQuantity - (Number(this.customerSuppliedBoards) || 0));
  }

  get workshopEdgeBandLength(): number {
    return Number(Math.max(0, this.requiredEdgeBandLength - (Number(this.customerSuppliedEdgeBandLength) || 0)).toFixed(2));
  }

  setSupplyPreset(option: MaterialSupplyOption): void {
    this.materialSupplyOption = option;
    if (option === 'customer-both') {
      this.customerSuppliedBoards = this.requiredBoardQuantity;
      this.customerSuppliedEdgeBandLength = this.requiredEdgeBandLength;
    } else if (option === 'customer-board') {
      this.customerSuppliedBoards = this.requiredBoardQuantity;
      this.customerSuppliedEdgeBandLength = 0;
    } else if (option === 'customer-edge-band') {
      this.customerSuppliedBoards = 0;
      this.customerSuppliedEdgeBandLength = this.requiredEdgeBandLength;
    } else {
      this.customerSuppliedBoards = 0;
      this.customerSuppliedEdgeBandLength = 0;
    }
    this.onMaterialSupplyChange();
  }

  get selectedEdgeBandStock(): EdgeBandStock | undefined {
    return this.availableEdgeBands.find(item => item.id === this.selectedEdgeBandStockId);
  }

  get matchingBoardStockQuantity(): number {

    if (!this.projectData) {
      return 0;
    }

    const data = this.projectData;
    const lengthMm = this.toMillimetres(data.boardLength, data.measurementUnit);
    const widthMm = this.toMillimetres(data.boardWidth, data.measurementUnit);
    const thicknessMm = this.toMillimetres(data.boardThickness, data.measurementUnit);

    return this.inventoryService.getBoards()
      .filter(board =>
        board.material.trim().toLowerCase() ===
          data.boardMaterial.trim().toLowerCase() &&
        Math.abs(board.thickness - thicknessMm) < 0.5 &&
        (
          (
            Math.abs(board.length - lengthMm) < 0.5 &&
            Math.abs(board.width - widthMm) < 0.5
          ) ||
          (
            Math.abs(board.length - widthMm) < 0.5 &&
            Math.abs(board.width - lengthMm) < 0.5
          )
        )
      )
      .reduce(
        (total, board) => total + board.quantity,
        0
      );

  }

  private toMillimetres(value: number, unit: string): number {
    const factors: Record<string, number> = { mm: 1, cm: 10, in: 25.4, inch: 25.4, inches: 25.4, ft: 304.8, feet: 304.8, m: 1000 };
    return value * (factors[unit.toLowerCase()] ?? 1);
  }

  onMaterialSupplyChange(): void {
    this.completionError = '';
    this.completionMessage = '';
  }

  // =========================================
  // COMPLETE PROJECT AND DEDUCT STOCK
  // =========================================

  async completeProject(): Promise<void> {

    if (!this.projectData || this.isCompleted) {
      return;
    }

    this.completionError = '';
    this.completionMessage = '';
    if (!this.projectReference) {
  this.completionError = 'Project reference is missing. Please prepare the project again.';
  return;
}

if (this.projectData.optimizationResult.unplacedPieces.length > 0) {
  this.completionError = 'Resolve all unplaced parts before completing this project.';
  return;
}

if (this.projectData.optimizationResult.sheets.length === 0) {
  this.completionError = 'There are no completed board layouts for this project.';
  return;
}

    const needsEdgeBand =
      this.edgeBandSuppliedByWorkshop &&
      this.hasEdgeBanding();

    const selectedEdgeBandId =
      this.selectedEdgeBandStockId;

    if (
      needsEdgeBand &&
      selectedEdgeBandId === null
    ) {
      this.completionError =
        'Please select the edge band stock item supplied to this project.';
      return;
    }

    const confirmed = window.confirm(
      `Complete this project? The workshop will deduct ${this.workshopBoardQuantity} board(s) and ${this.workshopEdgeBandLength.toFixed(2)} m of edge band from inventory.`
    );

    if (!confirmed) {
      return;
    }

    const result = await this.inventoryService.completeProject({

      projectReference: this.projectReference,

      boardSuppliedByWorkshop:
        this.boardSuppliedByWorkshop,

      edgeBandSuppliedByWorkshop:
        this.edgeBandSuppliedByWorkshop && this.hasEdgeBanding(),

      boardMaterial: this.projectData.boardMaterial,
      boardThickness: this.toMillimetres(this.projectData.boardThickness, this.projectData.measurementUnit),
      boardLength: this.toMillimetres(this.projectData.boardLength, this.projectData.measurementUnit),
      boardWidth: this.toMillimetres(this.projectData.boardWidth, this.projectData.measurementUnit),

      requiredBoardQuantity:
        this.requiredBoardQuantity,

      workshopBoardQuantity:
        this.workshopBoardQuantity,

      edgeBandStockId: selectedEdgeBandId,

      requiredEdgeBandLength:
        this.requiredEdgeBandLength,

      workshopEdgeBandLength:
        this.workshopEdgeBandLength

    });

    if (!result.success) {

      this.completionError = result.message;
      return;

    }

    this.isCompleted = true;
    this.completionMessage = result.message;

    // Refresh inventory information after deductions.
    this.availableEdgeBands = this.inventoryService.getEdgeBands();

  }

  // =========================================
  // SAVE PROJECT
  // =========================================

  saveProject(): void {

    if (!this.projectData || this.isSaved) {
      return;
    }

    try {

      this.projectService.saveProject({
        ...this.projectData,
        projectReference: this.projectReference
      });

      this.isSaved = true;
      this.saveMessage = 'Project saved successfully!';

    } catch (error) {

      console.error('Unable to save project:', error);

      this.saveMessage =
        'Unable to save project. Please try again.';

    }

  }

  backToProject(): void {
    this.router.navigate(['/new-project']);
  }

  startNewProject(): void {
    this.optimizationState.clear();
    this.router.navigate(['/new-project']);
  }

  // =========================================
  // BOARD AREA CALCULATIONS
  // =========================================

  getUsableBoardArea(): number {

    if (!this.projectData) {
      return 0;
    }

    const data = this.projectData;

    const usableLength =
      data.boardLength -
      data.cuttingSettings.edgeLeft -
      data.cuttingSettings.edgeRight;

    const usableWidth =
      data.boardWidth -
      data.cuttingSettings.edgeTop -
      data.cuttingSettings.edgeBottom;

    return Math.max(0, usableLength * usableWidth);

  }

  getSheetPartArea(
    sheet: { placements: { length: number; width: number }[] }
  ): number {

    return sheet.placements.reduce(
      (total, placement) =>
        total + placement.length * placement.width,
      0
    );

  }

  getSheetUtilization(
    sheet: { placements: { length: number; width: number }[] }
  ): number {

    const usableArea = this.getUsableBoardArea();

    if (usableArea <= 0) {
      return 0;
    }

    return (
      this.getSheetPartArea(sheet) /
      usableArea *
      100
    );

  }

  getSheetWasteArea(
    sheet: { placements: { length: number; width: number }[] }
  ): number {

    return Math.max(
      0,
      this.getUsableBoardArea() -
      this.getSheetPartArea(sheet)
    );

  }

  // =========================================
  // EDGE BAND CALCULATIONS
  // =========================================

  private getOriginalPiece(pieceId: number): any | undefined {

    if (!this.projectData) {
      return undefined;
    }

    return (this.projectData.pieces as any[]).find(
      piece => piece.id === pieceId
    );

  }

  getBandLength(edge: BandEdge): number {

    if (!this.projectData) {
      return 0;
    }

    const bandProperty = `band${edge}`;

    return (this.projectData.pieces as any[]).reduce(
      (total, piece) => {

        const quantity = Number(piece.quantity) || 0;

        if (!piece[bandProperty]) {
          return total;
        }

        const edgeLength =
          edge === 'L1' || edge === 'L2'
            ? Number(piece.length) || 0
            : Number(piece.width) || 0;

        return total + edgeLength * quantity;

      },
      0
    );

  }

  private convertToMetres(value: number): number {

    if (!this.projectData) {
      return 0;
    }

    const unit = String(
      this.projectData.measurementUnit
    ).toLowerCase();

    switch (unit) {
      case 'mm':
        return value / 1000;

      case 'cm':
        return value / 100;

      case 'm':
        return value;

      case 'in':
      case 'inch':
      case 'inches':
        return value / 39.3701;

      case 'ft':
      case 'feet':
        return value / 3.28084;

      default:
        return value / 1000;
    }

  }

  getBandLengthMetres(edge: BandEdge): number {

    return this.convertToMetres(
      this.getBandLength(edge)
    );

  }

  getTotalBandLengthMetres(): number {

    const total =
      this.getBandLength('L1') +
      this.getBandLength('L2') +
      this.getBandLength('W1') +
      this.getBandLength('W2');

    return this.convertToMetres(total);

  }

  hasEdgeBanding(): boolean {

    if (!this.projectData) {
      return false;
    }

    return (this.projectData.pieces as any[]).some(
      piece =>
        piece.bandL1 ||
        piece.bandL2 ||
        piece.bandW1 ||
        piece.bandW2
    );

  }

  // =========================================
  // BOARD DRAWING EDGE MARKERS
  // =========================================

  getPlacementBandEdges(
    placement: Placement
  ): PlacementBandEdges {

    const piece = this.getOriginalPiece(placement.pieceId);

    if (!piece) {
      return {
        top: false,
        right: false,
        bottom: false,
        left: false
      };
    }

    const L1 = !!piece.bandL1;
    const L2 = !!piece.bandL2;
    const W1 = !!piece.bandW1;
    const W2 = !!piece.bandW2;

    if (placement.rotated) {

      return {
        top: W1,
        right: L1,
        bottom: W2,
        left: L2
      };

    }

    return {
      top: L1,
      right: W2,
      bottom: L2,
      left: W1
    };

  }

}



