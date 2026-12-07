import { Component, OnInit, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AppDatePipe } from '../../shared/app-date.pipe';
import { RouterLink } from '@angular/router';

import {
  InventoryService,
  BoardStock,
  EdgeBandStock,
  StockTransaction
} from '../../services/inventory.service';

@Component({
  selector: 'app-stock-overview',
  standalone: true,
  imports: [CommonModule, RouterLink, AppDatePipe],
  templateUrl: './stock-overview.html',
  styleUrl: './stock-overview.css',
})
export class StockOverview implements OnInit {

  readonly today = new Date();

  boards: BoardStock[] = [];
  edgeBands: EdgeBandStock[] = [];
  recentTransactions: StockTransaction[] = [];

  constructor(private inventoryService: InventoryService) {
    effect(() => {
      if (this.inventoryService.dataRevision()) this.loadInventory();
    });
  }

  ngOnInit(): void {
    this.loadInventory();
  }

  loadInventory(): void {
    this.boards = this.inventoryService.getBoards();
    this.edgeBands = this.inventoryService.getEdgeBands();

    this.recentTransactions =
      this.inventoryService.getTransactions().slice(0, 4);
  }

  get boardBreakdown(): { name: string; quantity: number; percent: number; color: string }[] {
    const totals = new Map<string, number>();
    for (const board of this.boards) {
      totals.set(board.material, (totals.get(board.material) ?? 0) + board.quantity);
    }
    const colors = ['#0968e9', '#5ea4f7', '#9ac4fa', '#214fc5', '#75bbd4'];
    return [...totals.entries()]
      .map(([name, quantity], index) => ({
        name,
        quantity,
        percent: this.totalBoards ? quantity / this.totalBoards * 100 : 0,
        color: colors[index % colors.length]
      }))
      .sort((a, b) => b.quantity - a.quantity);
  }

  get edgeBandBreakdown(): { name: string; quantity: number; percent: number; color: string }[] {
    const totals = new Map<string, number>();
    for (const edgeBand of this.edgeBands) {
      totals.set(edgeBand.colour, (totals.get(edgeBand.colour) ?? 0) + edgeBand.length);
    }
    const colors = ['#079849', '#39c979', '#9bdc5f', '#18ae95', '#65cda7'];
    return [...totals.entries()]
      .map(([name, quantity], index) => ({
        name,
        quantity,
        percent: this.totalEdgeBandLength ? quantity / this.totalEdgeBandLength * 100 : 0,
        color: colors[index % colors.length]
      }))
      .sort((a, b) => b.quantity - a.quantity);
  }

  get boardDonut(): string {
    return this.getDonut(this.boardBreakdown);
  }

  get edgeBandDonut(): string {
    return this.getDonut(this.edgeBandBreakdown);
  }

  private getDonut(items: { percent: number; color: string }[]): string {
    if (items.length === 0) return 'conic-gradient(#e8eef6 0 100%)';
    let cursor = 0;
    const stops = items.map(item => {
      const start = cursor;
      cursor += item.percent;
      return `${item.color} ${start}% ${cursor}%`;
    });
    return `conic-gradient(${stops.join(', ')})`;
  }

  get boardInStock(): number {
    return this.boards.filter(board => board.quantity > 5).length;
  }

  get edgeBandsInStock(): number {
    return this.edgeBands.filter(item => item.length > 10).length;
  }

  getTransactionItemType(transaction: StockTransaction): string {
    return transaction.unit === 'boards' ? 'Board' : 'Edge Band';
  }

  getTransactionAction(transaction: StockTransaction): string {
    if (transaction.transactionType === 'addition') return 'Stock In';
    if (transaction.transactionType === 'sale' || transaction.transactionType === 'project') return 'Stock Out';
    return transaction.quantity < 0 ? 'Stock Out' : 'Stock In';
  }

  getTransactionActionClass(transaction: StockTransaction): string {
    return this.getTransactionAction(transaction) === 'Stock In' ? 'stock-in' : 'stock-out';
  }

  // =========================================
  // BOARD INVENTORY
  // =========================================

  get totalBoards(): number {
    return this.boards.reduce(
      (total, board) => total + board.quantity, 0
    );
  }

  get boardTypes(): number {
    return new Set(
      this.boards.map(board => board.material)
    ).size;
  }

  get lowStock(): number {
    return this.boards.filter(
      board => board.quantity > 0 && board.quantity <= 5
    ).length;
  }

  get outOfStock(): number {
    return this.boards.filter(
      board => board.quantity === 0
    ).length;
  }

  // =========================================
  // EDGE BAND INVENTORY
  // =========================================

  get totalEdgeBandLength(): number {
    return this.edgeBands.reduce(
      (total, edgeBand) => total + edgeBand.length, 0
    );
  }

  get edgeBandTypes(): number {
    return this.edgeBands.length;
  }

  get lowEdgeBandStock(): number {
    return this.edgeBands.filter(
      edgeBand => edgeBand.length > 0 && edgeBand.length <= 10
    ).length;
  }

  get outOfEdgeBandStock(): number {
    return this.edgeBands.filter(
      edgeBand => edgeBand.length <= 0
    ).length;
  }

  // =========================================
  // RECENT STOCK ACTIVITY
  // =========================================

  getTransactionLabel(type: StockTransaction['transactionType']): string {
    switch (type) {
      case 'addition':
        return 'Stock Added';

      case 'sale':
        return 'Stock Sold';

      case 'project':
        return 'Project Used';

      case 'adjustment':
        return 'Stock Adjusted';

      default:
        return 'Stock Activity';
    }
  }

}
