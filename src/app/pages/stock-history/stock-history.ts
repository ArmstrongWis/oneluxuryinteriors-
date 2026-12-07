import { Component, OnInit, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InventoryService, StockTransaction } from '../../services/inventory.service';
import { AppDatePipe } from '../../shared/app-date.pipe';
import { CompanyAccessService } from '../../services/company-access.service';

@Component({
  selector: 'app-stock-history',
  standalone: true,
  imports: [CommonModule, FormsModule, AppDatePipe],
  templateUrl: './stock-history.html',
  styleUrl: './stock-history.css',
})
export class StockHistory implements OnInit {
  readonly access = inject(CompanyAccessService);
  transactions: StockTransaction[] = [];
  searchText = '';
  selectedItemType = 'all';
  selectedMaterial = 'all';
  selectedAction = 'all';
  selectedDateRange = '30';
  currentPage = 1;
  readonly pageSize = 8;
  selectedTransaction: StockTransaction | null = null;

  constructor(private inventoryService: InventoryService) {
    effect(() => {
      if (this.inventoryService.dataRevision()) this.loadTransactions();
    });
  }

  ngOnInit(): void { this.loadTransactions(); }

  loadTransactions(): void { this.transactions = this.inventoryService.getTransactions(); }

  get dateFilteredTransactions(): StockTransaction[] {
    const cutoff = this.selectedDateRange === 'all'
      ? null
      : Date.now() - Number(this.selectedDateRange) * 24 * 60 * 60 * 1000;
    return this.transactions.filter(transaction => cutoff === null || new Date(transaction.date).getTime() >= cutoff);
  }

  get filteredTransactions(): StockTransaction[] {
    const query = this.searchText.trim().toLowerCase();

    return this.dateFilteredTransactions.filter(transaction => {
      const matchesSearch = !query || `${transaction.reference} ${transaction.material} ${transaction.notes}`.toLowerCase().includes(query);
      const matchesType = this.selectedItemType === 'all' || this.getItemTypeKey(transaction) === this.selectedItemType;
      const matchesMaterial = this.selectedMaterial === 'all' || transaction.material === this.selectedMaterial;
      const action = this.getActionKind(transaction);
      const matchesAction = this.selectedAction === 'all' || action === this.selectedAction;
      return matchesSearch && matchesType && matchesMaterial && matchesAction;
    });
  }

  get visibleTransactions(): StockTransaction[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.filteredTransactions.slice(start, start + this.pageSize);
  }

  get totalPages(): number { return Math.max(1, Math.ceil(this.filteredTransactions.length / this.pageSize)); }
  get visibleEnd(): number { return Math.min(this.currentPage * this.pageSize, this.filteredTransactions.length); }
  get totalTransactions(): number { return this.dateFilteredTransactions.length; }
  get stockInCount(): number { return this.dateFilteredTransactions.filter(item => this.getActionKind(item) === 'in').length; }
  get stockOutCount(): number { return this.dateFilteredTransactions.filter(item => this.getActionKind(item) === 'out').length; }
  get netActivity(): number { return this.stockInCount - this.stockOutCount; }

  get currentStockValue(): number {
    const boards = this.inventoryService.getBoards().reduce((sum, item) => sum + item.quantity * (item.unitCost ?? 0), 0);
    const edgeBands = this.inventoryService.getEdgeBands().reduce((sum, item) => sum + item.length * (item.unitCost ?? 0), 0);
    return boards + edgeBands;
  }

  getTransactionLabel(type: string): string {
    switch (type) {
      case 'addition': return 'Stock In';
      case 'sale': return 'Stock Out';
      case 'project': return 'Stock Out';
      case 'adjustment': return 'Adjustment';
      default: return type;
    }
  }

  getActionKind(transaction: StockTransaction): 'in' | 'out' | 'adjustment' {
    if (transaction.transactionType === 'adjustment') return 'adjustment';
    if (transaction.quantity < 0 || transaction.transactionType === 'sale' || transaction.transactionType === 'project') return 'out';
    return 'in';
  }

  getItemType(transaction: StockTransaction): string { return transaction.unit === 'boards' ? 'Board' : 'Edge Band'; }
  getItemTypeKey(transaction: StockTransaction): string { return transaction.unit === 'boards' ? 'board' : 'edge-band'; }
  getItemName(transaction: StockTransaction): string { return transaction.unit === 'boards' ? 'Board Sheet' : 'Edge Band'; }
  getQuantityLabel(transaction: StockTransaction): string {
    const value = `${transaction.quantity > 0 ? '+' : ''}${transaction.quantity.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
    return `${value} ${transaction.unit === 'boards' ? (Math.abs(transaction.quantity) === 1 ? 'sheet' : 'sheets') : 'm'}`;
  }

  get materials(): string[] { return [...new Set(this.transactions.map(item => item.material))].sort((a, b) => a.localeCompare(b)); }

  changePage(page: number): void { this.currentPage = Math.min(Math.max(1, page), this.totalPages); }
  applyFilters(): void { this.currentPage = 1; }
  viewTransaction(transaction: StockTransaction): void { this.selectedTransaction = transaction; }
  closeDetails(): void { this.selectedTransaction = null; }

  deleteTransaction(transaction: StockTransaction): void {
    const confirmed = window.confirm('Remove this entry from history? This will not change the current inventory balance.');
    if (!confirmed) return;
    this.inventoryService.deleteTransaction(transaction.id);
    this.selectedTransaction = null;
    this.loadTransactions();
    this.currentPage = Math.min(this.currentPage, this.totalPages);
  }

  exportTransactions(): void {
    const headers = ['Date', 'Item Type', 'Item Name', 'Material / Colour', 'Quantity', 'Action', 'Reference', 'Remarks'];
    const rows = this.filteredTransactions.map(item => [
      item.date, this.getItemType(item), this.getItemName(item), item.material, this.getQuantityLabel(item),
      this.getTransactionLabel(item.transactionType), item.reference, item.notes
    ]);
    const csv = [headers, ...rows].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'sketchcut-inventory-history.csv';
    link.click();
    URL.revokeObjectURL(url);
  }
}
