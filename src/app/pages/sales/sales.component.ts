import { CommonModule } from '@angular/common';
import { Component, effect, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AppDatePipe } from '../../shared/app-date.pipe';
import { CompanyAccessService } from '../../services/company-access.service';
import { BoardStock, EdgeBandStock, InventoryService, StockTransaction } from '../../services/inventory.service';

type SaleItemType = 'board' | 'edgeBand';

@Component({
  selector: 'app-sales',
  standalone: true,
  imports: [CommonModule, FormsModule, AppDatePipe],
  templateUrl: './sales.component.html',
  styleUrl: './sales.component.css',
})
export class SalesComponent {
  readonly access = inject(CompanyAccessService);
  private readonly inventory = inject(InventoryService);

  itemType: SaleItemType = 'board';
  selectedItemId: number | null = null;
  quantity = 1;
  unitPrice: number | null = null;
  customerName = '';
  isSaving = false;
  message = '';
  messageType: 'success' | 'error' | '' = '';
  boards: BoardStock[] = [];
  edgeBands: EdgeBandStock[] = [];
  transactions: StockTransaction[] = [];

  constructor() {
    effect(() => {
      this.inventory.dataRevision();
      this.refreshData();
    });
  }

  ngOnInit(): void {
    this.refreshData();
    this.selectFirstAvailable();
  }

  private refreshData(): void {
    this.boards = this.inventory.getBoards();
    this.edgeBands = this.inventory.getEdgeBands();
    this.transactions = this.inventory.getTransactions()
      .filter(item => item.transactionType === 'sale')
      .sort((a, b) => b.date.localeCompare(a.date));
    if (this.selectedItemId !== null && !this.availableItems.some(item => item.id === this.selectedItemId)) {
      this.selectFirstAvailable();
    }
  }

  get availableItems(): Array<BoardStock | EdgeBandStock> {
    return this.itemType === 'board'
      ? this.boards.filter(item => item.quantity > 0)
      : this.edgeBands.filter(item => item.length > 0);
  }

  get selectedBoard(): BoardStock | null {
    return this.itemType === 'board'
      ? this.boards.find(item => item.id === this.selectedItemId) ?? null
      : null;
  }

  get selectedEdgeBand(): EdgeBandStock | null {
    return this.itemType === 'edgeBand'
      ? this.edgeBands.find(item => item.id === this.selectedItemId) ?? null
      : null;
  }

  get maxQuantity(): number {
    return this.selectedBoard?.quantity ?? this.selectedEdgeBand?.length ?? 0;
  }

  get totalAmount(): number {
    return Math.round(this.quantity * (this.unitPrice ?? 0) * 100) / 100;
  }

  get totalRevenue(): number {
    return this.transactions.reduce((total, item) => total + (item.saleAmount ?? 0), 0);
  }

  get boardSaleTransactions(): number {
    return this.transactions.filter(item => item.unit === 'boards').length;
  }

  get edgeBandSaleTransactions(): number {
    return this.transactions.filter(item => item.unit === 'm').length;
  }

  get totalBoardsSold(): number {
    return this.transactions.filter(item => item.unit === 'boards').reduce((total, item) => total + Math.abs(item.quantity), 0);
  }

  get totalEdgeBandSold(): number {
    return this.transactions.filter(item => item.unit === 'm').reduce((total, item) => total + Math.abs(item.quantity), 0);
  }

  get displaySales(): StockTransaction[] {
    return this.transactions.slice(0, 8);
  }

  changeType(type: SaleItemType): void {
    this.itemType = type;
    this.quantity = 1;
    this.unitPrice = null;
    this.message = '';
    this.selectFirstAvailable();
  }

  selectItem(id: number | null): void {
    this.selectedItemId = id;
    this.quantity = 1;
    this.message = '';
  }

  private selectFirstAvailable(): void {
    const first = this.availableItems[0];
    this.selectedItemId = first?.id ?? null;
    this.quantity = 1;
  }

  async recordSale(): Promise<void> {
    if (this.selectedItemId === null || !Number.isFinite(this.unitPrice) || (this.unitPrice ?? 0) <= 0) {
      this.setMessage('Choose an available item and enter its sale price.', 'error');
      return;
    }
    if (!Number.isFinite(this.quantity) || this.quantity <= 0 || this.quantity > this.maxQuantity) {
      this.setMessage('Enter a quantity within the available stock.', 'error');
      return;
    }

    this.isSaving = true;
    this.message = '';
    try {
      const result = this.itemType === 'board'
        ? await this.inventory.sellBoardStock(this.selectedItemId, this.quantity, this.unitPrice!, this.customerName)
        : await this.inventory.sellEdgeBandStock(this.selectedItemId, this.quantity, this.unitPrice!, this.customerName);
      this.setMessage(result.message, result.success ? 'success' : 'error');
      if (result.success) {
        this.quantity = 1;
        this.unitPrice = null;
        this.customerName = '';
        this.refreshData();
        this.selectFirstAvailable();
      }
    } finally {
      this.isSaving = false;
    }
  }

  getMaterialLabel(transaction: StockTransaction): string {
    return transaction.material;
  }

  getSaleAmount(transaction: StockTransaction): number {
    return transaction.saleAmount ?? 0;
  }

  getCustomerName(transaction: StockTransaction): string {
    if (transaction.saleSource === 'project') return transaction.customerName || 'Project materials';
    return transaction.customerName || 'Walk-in customer';
  }

  private setMessage(message: string, type: 'success' | 'error'): void {
    this.message = message;
    this.messageType = type;
  }
}
