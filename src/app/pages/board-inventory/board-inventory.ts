import { Component, OnInit, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InventoryService, BoardStock } from '../../services/inventory.service';
import { AppDatePipe } from '../../shared/app-date.pipe';
import { CompanyAccessService } from '../../services/company-access.service';

@Component({
  selector: 'app-board-inventory',
  standalone: true,
  imports: [CommonModule, FormsModule, AppDatePipe],
  templateUrl: './board-inventory.html',
  styleUrl: './board-inventory.css'
})
export class BoardInventory implements OnInit {
  readonly access = inject(CompanyAccessService);

  boards: BoardStock[] = [];

  showAddForm = false;
  editingBoardId: number | null = null;
  searchText = '';
  selectedMaterial = 'All Materials';
  selectedThickness: string | number = 'All Thickness';
  currentPage = 1;
  readonly pageSize = 6;

  newBoard = {
    boardCode: '',
    matchingEdgeBandCode: '',
    material: 'MDF',
    thickness: 18,
    length: 2790,
    width: 2090,
    quantity: 1,
    unitCost: 0
  };

  constructor(private inventoryService: InventoryService) {
    effect(() => {
      if (this.inventoryService.dataRevision()) this.loadBoards();
    });
  }

  ngOnInit(): void {
    this.loadBoards();
  }

  loadBoards(): void {
    this.boards = this.inventoryService.getBoards().sort((a, b) =>
      new Date(b.dateAdded).getTime() - new Date(a.dateAdded).getTime() || b.id - a.id
    );
  }

  saveBoard(): void {
    if (
      !this.newBoard.boardCode.trim() ||
      !this.newBoard.material ||
      this.newBoard.thickness <= 0 ||
      this.newBoard.length <= 0 ||
      this.newBoard.width <= 0 ||
      this.newBoard.quantity < 0 ||
      (this.newBoard.unitCost ?? 0) < 0
    ) {
      return;
    }

    if (this.editingBoardId !== null) {
      this.inventoryService.updateBoard(this.editingBoardId, { ...this.newBoard });
    } else {
      this.inventoryService.addBoard({ ...this.newBoard });
    }

    this.loadBoards();

    this.newBoard = {
      boardCode: '',
      matchingEdgeBandCode: '',
      material: 'MDF',
      thickness: 18,
      length: 2790,
      width: 2090,
      quantity: 1,
      unitCost: 0
    };

    this.showAddForm = false;
    this.editingBoardId = null;
    this.currentPage = 1;
  }

  toggleAddForm(): void {
    if (this.showAddForm) {
      this.cancelForm();
      return;
    }
    this.editingBoardId = null;
    this.resetBoardForm();
    this.showAddForm = true;
  }

  editBoard(board: BoardStock): void {
    this.editingBoardId = board.id;
    this.newBoard = {
      boardCode: board.boardCode ?? '',
      matchingEdgeBandCode: board.matchingEdgeBandCode ?? '',
      material: board.material,
      thickness: board.thickness,
      length: board.length,
      width: board.width,
      quantity: board.quantity,
      unitCost: board.unitCost ?? 0
    };
    this.showAddForm = true;
  }

  cancelForm(): void {
    this.showAddForm = false;
    this.editingBoardId = null;
    this.resetBoardForm();
  }

  private resetBoardForm(): void {
    this.newBoard = { boardCode: '', matchingEdgeBandCode: '', material: 'MDF', thickness: 18, length: 2790, width: 2090, quantity: 1, unitCost: 0 };
  }

  deleteBoard(id: number): void {
    this.inventoryService.deleteBoard(id);
    this.loadBoards();
  }

  get materials(): string[] {
    return [...new Set(this.boards.map(board => board.material))].sort((a, b) => a.localeCompare(b));
  }

  get thicknesses(): number[] {
    return [...new Set(this.boards.map(board => board.thickness))].sort((a, b) => a - b);
  }

  get filteredBoards(): BoardStock[] {
    const query = this.searchText.trim().toLowerCase();
    return this.boards.filter(board =>
      (!query || `${board.boardCode ?? ''} ${board.matchingEdgeBandCode ?? ''} ${board.material}`.toLowerCase().includes(query)) &&
      (this.selectedMaterial === 'All Materials' || board.material === this.selectedMaterial) &&
      (this.selectedThickness === 'All Thickness' || board.thickness === Number(this.selectedThickness))
    );
  }

  get visibleBoards(): BoardStock[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredBoards.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredBoards.length / this.pageSize));
  }

  get visibleEnd(): number {
    return Math.min(this.currentPage * this.pageSize, this.filteredBoards.length);
  }

  get materialSummary(): { name: string; quantity: number; percent: number; colorIndex: number }[] {
    return this.materials.map((name, colorIndex) => {
      const quantity = this.boards.filter(board => board.material === name).reduce((sum, board) => sum + board.quantity, 0);
      return { name, quantity, percent: this.totalBoards ? Math.round(quantity / this.totalBoards * 100) : 0, colorIndex: colorIndex % 4 };
    });
  }

  get inStockSheets(): number {
    return this.boards.filter(board => board.quantity > 5).reduce((sum, board) => sum + board.quantity, 0);
  }

  get stockValue(): number {
    return this.boards.reduce((sum, board) => sum + board.quantity * (board.unitCost ?? 0), 0);
  }

  changePage(page: number): void {
    this.currentPage = Math.min(Math.max(1, page), this.totalPages);
  }

  applyFilters(): void {
    this.currentPage = 1;
  }

  exportBoards(): void {
    const headers = ['Board Code', 'Matching Edge Band Code', 'Material', 'Thickness (mm)', 'Length (mm)', 'Width (mm)', 'Quantity', 'Unit Cost (GHS)', 'Status', 'Date Added'];
    const rows = this.filteredBoards.map(board => [
      board.boardCode ?? '', board.matchingEdgeBandCode ?? '', board.material, board.thickness, board.length, board.width, board.quantity, board.unitCost ?? 0,
      board.quantity === 0 ? 'Out of Stock' : board.quantity <= 5 ? 'Low Stock' : 'In Stock',
      new Date(board.dateAdded).toLocaleDateString()
    ]);
    const csv = [headers, ...rows].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sketchcut-board-stock.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  get totalBoards(): number {
    return this.boards.reduce((total, board) => total + board.quantity, 0);
  }

  get boardTypes(): number {
    return new Set(this.boards.map(board => board.material)).size;
  }

  get lowStock(): number {
    return this.boards.filter(
      board => board.quantity > 0 && board.quantity <= 5
    ).length;
  }

  get outOfStock(): number {
    return this.boards.filter(board => board.quantity === 0).length;
  }

}
