import { Component, OnInit, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AppDatePipe } from '../../shared/app-date.pipe';
import { CompanyAccessService } from '../../services/company-access.service';

import {
  InventoryService,
  EdgeBandStock,
  StockTransaction
} from '../../services/inventory.service';

@Component({
  selector: 'app-edge-band-inventory',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, AppDatePipe],
  templateUrl: './edge-band-inventory.html',
  styleUrl: './edge-band-inventory.css',
})
export class EdgeBandInventory implements OnInit {
  readonly access = inject(CompanyAccessService);

  edgeBands: EdgeBandStock[] = [];
  transactions: StockTransaction[] = [];

  showAddForm = false;
  editingEdgeBandId: number | null = null;
  searchText = '';
  selectedColour = 'All Colours';
  selectedThickness: string | number = 'All Thicknesses';
  currentPage = 1;
  readonly pageSize = 6;

  newEdgeBand = {
    edgeBandCode: '',
    matchingBoardCode: '',
    type: '',
    colour: '',
    colourCode: '',
    thickness: 1,
    length: 0,
    unitCost: 0
  };

  constructor(
    private inventoryService: InventoryService
  ) {
    effect(() => {
      if (this.inventoryService.dataRevision()) this.loadEdgeBands();
    });
  }

  ngOnInit(): void {
    this.loadEdgeBands();
  }

  loadEdgeBands(): void {
    this.edgeBands = this.inventoryService.getEdgeBands();
    this.transactions = this.inventoryService.getTransactions();
  }

  saveEdgeBand(): void {
    if (
      !this.newEdgeBand.edgeBandCode.trim() ||
      !this.newEdgeBand.type.trim() ||
      !this.newEdgeBand.colour.trim() ||
      this.newEdgeBand.thickness <= 0 ||
      this.newEdgeBand.length < 0 ||
      (this.newEdgeBand.unitCost ?? 0) < 0
    ) {
      return;
    }

    const edgeBandDetails = {
      edgeBandCode: this.newEdgeBand.edgeBandCode.trim(),
      matchingBoardCode: this.newEdgeBand.matchingBoardCode.trim(),
      type: this.newEdgeBand.type.trim(),
      colour: this.newEdgeBand.colour.trim(),
      colourCode: this.newEdgeBand.colourCode.trim(),
      thickness: this.newEdgeBand.thickness,
      length: this.newEdgeBand.length,
      unitCost: this.newEdgeBand.unitCost ?? 0
    };

    if (this.editingEdgeBandId !== null) {
      this.inventoryService.updateEdgeBand(this.editingEdgeBandId, edgeBandDetails);
    } else {
      this.inventoryService.addEdgeBand(edgeBandDetails);
    }

    this.resetForm();
    this.showAddForm = false;
    this.editingEdgeBandId = null;
    this.currentPage = 1;
    this.loadEdgeBands();
  }

  toggleAddForm(): void {
    if (this.showAddForm) {
      this.cancelForm();
      return;
    }
    this.editingEdgeBandId = null;
    this.resetForm();
    this.showAddForm = true;
  }

  editEdgeBand(edgeBand: EdgeBandStock): void {
    this.editingEdgeBandId = edgeBand.id;
    this.newEdgeBand = {
      edgeBandCode: edgeBand.edgeBandCode ?? '',
      matchingBoardCode: edgeBand.matchingBoardCode ?? '',
      type: edgeBand.type,
      colour: edgeBand.colour,
      colourCode: edgeBand.colourCode ?? '',
      thickness: edgeBand.thickness,
      length: edgeBand.length,
      unitCost: edgeBand.unitCost ?? 0
    };
    this.showAddForm = true;
  }

  cancelForm(): void {
    this.showAddForm = false;
    this.editingEdgeBandId = null;
    this.resetForm();
  }

  private resetForm(): void {
    this.newEdgeBand = { edgeBandCode: '', matchingBoardCode: '', type: '', colour: '', colourCode: '', thickness: 1, length: 0, unitCost: 0 };
  }

  deleteEdgeBand(id: number): void {

    const confirmed = window.confirm(
      'Are you sure you want to delete this edge band stock?'
    );

    if (confirmed) {
      this.inventoryService.deleteEdgeBand(id);
      this.loadEdgeBands();
    }
  }

  get edgeBandTypes(): number {
    return this.edgeBands.length;
  }

  get colours(): string[] {
    return [...new Set(this.edgeBands.map(item => item.colour))].sort((a, b) => a.localeCompare(b));
  }

  get thicknesses(): number[] {
    return [...new Set(this.edgeBands.map(item => item.thickness))].sort((a, b) => a - b);
  }

  get filteredEdgeBands(): EdgeBandStock[] {
    const query = this.searchText.trim().toLowerCase();
    return this.edgeBands.filter(item =>
      (!query || [item.edgeBandCode, item.matchingBoardCode, item.type, item.colour, item.colourCode].join(' ').toLowerCase().includes(query)) &&
      (this.selectedColour === 'All Colours' || item.colour === this.selectedColour) &&
      (this.selectedThickness === 'All Thicknesses' || item.thickness === Number(this.selectedThickness))
    );
  }

  get visibleEdgeBands(): EdgeBandStock[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredEdgeBands.slice(start, start + this.pageSize);
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.filteredEdgeBands.length / this.pageSize));
  }

  get visibleEnd(): number {
    return Math.min(this.currentPage * this.pageSize, this.filteredEdgeBands.length);
  }

  get recentEdgeTransactions(): StockTransaction[] {
    return this.transactions.filter(transaction => transaction.unit === 'm').slice(0, 4);
  }

  get typeSummary(): { type: string; length: number; percent: number }[] {
    const totals = new Map<string, number>();
    for (const item of this.edgeBands) totals.set(item.type, (totals.get(item.type) ?? 0) + item.length);
    return [...totals.entries()].map(([type, length]) => ({
      type,
      length,
      percent: this.totalLength ? Math.round(length / this.totalLength * 100) : 0
    })).sort((a, b) => b.length - a.length).slice(0, 2);
  }

  get inStockLength(): number {
    return this.edgeBands.filter(item => item.length > 10).reduce((sum, item) => sum + item.length, 0);
  }

  get totalStockValue(): number {
    return this.edgeBands.reduce((sum, item) => sum + item.length * (item.unitCost ?? 0), 0);
  }

  changePage(page: number): void {
    this.currentPage = Math.min(Math.max(1, page), this.totalPages);
  }

  applyFilters(): void {
    this.currentPage = 1;
  }

  colourSwatch(colour: string): string {
    const normalized = colour.trim().toLowerCase();
    const known: Record<string, string> = { white: '#fff', black: '#15171b', grey: '#9da3aa', gray: '#9da3aa', maple: '#f0d29c', oak: '#a66b38', walnut: '#60391f', blue: '#3778d2', red: '#d64242', green: '#37a66a' };
    return known[normalized] ?? '#c4d1df';
  }

  exportEdgeBands(): void {
    const headers = ['Edge Band Code', 'Matching Board Code', 'Type', 'Colour', 'Colour Code', 'Thickness (mm)', 'Length (m)', 'Cost per metre (GHS)', 'Status', 'Date Added'];
    const rows = this.filteredEdgeBands.map(item => [
      item.edgeBandCode ?? '', item.matchingBoardCode ?? '', item.type, item.colour, item.colourCode ?? '', item.thickness, item.length, item.unitCost ?? 0,
      item.length <= 0 ? 'Out of Stock' : item.length <= 10 ? 'Low Stock' : 'In Stock',
      new Date(item.dateAdded).toLocaleDateString()
    ]);
    const csv = [headers, ...rows].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sketchcut-edge-band-stock.csv';
    link.click();
    URL.revokeObjectURL(url);
  }

  get totalLength(): number {
    return this.edgeBands.reduce(
      (total, item) => total + item.length,
      0
    );
  }

  get lowStock(): number {
    return this.edgeBands.filter(
      item => item.length > 0 && item.length <= 10
    ).length;
  }

  get outOfStock(): number {
    return this.edgeBands.filter(
      item => item.length <= 0
    ).length;
  }

}
