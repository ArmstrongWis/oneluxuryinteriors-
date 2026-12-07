import { Component, OnInit, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { InventoryService, BoardStock, EdgeBandStock, StockTransaction } from '../../services/inventory.service';
import { AppSettingsService } from '../../services/app-settings.service';
import { AppDatePipe } from '../../shared/app-date.pipe';

type StockSeries = 'board' | 'edge';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, AppDatePipe],
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent implements OnInit {
  boards: BoardStock[] = [];
  edgeBands: EdgeBandStock[] = [];
  allTransactions: StockTransaction[] = [];
  transactions: StockTransaction[] = [];
  recentTransactions: StockTransaction[] = [];
  selectedDate = this.toDateInput(new Date());
  selectedRange = 30;
  readonly ranges = [{ label: '7 Days', days: 7 }, { label: '30 Days', days: 30 }, { label: '90 Days', days: 90 }];

  constructor(private inventoryService: InventoryService, private appSettings: AppSettingsService) {
    effect(() => {
      if (this.inventoryService.dataRevision()) this.refreshDashboard();
    });
  }

  ngOnInit(): void { this.refreshDashboard(); }

  refreshDashboard(): void {
    this.boards = this.inventoryService.getBoards();
    this.edgeBands = this.inventoryService.getEdgeBands();
    const end = new Date(`${this.selectedDate}T23:59:59`);
    const start = new Date(end);
    start.setDate(start.getDate() - this.selectedRange + 1);
    this.allTransactions = this.inventoryService.getTransactions();
    this.transactions = this.allTransactions
      .filter(item => {
        const date = new Date(item.date);
        return !Number.isNaN(date.getTime()) && date <= end && date >= start;
      })
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    this.recentTransactions = this.inventoryService.getTransactions()
      .filter(item => new Date(item.date) <= end)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 4);
  }

  setRange(days: number): void {
    this.selectedRange = days;
    this.refreshDashboard();
  }

  get totalBoards(): number { return this.boards.reduce((sum, item) => sum + item.quantity, 0); }
  get totalEdgeBand(): number { return this.edgeBands.reduce((sum, item) => sum + item.length, 0); }
  get lowStockCount(): number {
    return this.boards.filter(item => item.quantity > 0 && item.quantity <= 5).length +
      this.edgeBands.filter(item => item.length > 0 && item.length <= 10).length;
  }
  get outOfStockCount(): number {
    return this.boards.filter(item => item.quantity <= 0).length + this.edgeBands.filter(item => item.length <= 0).length;
  }
  get totalTrackedItems(): number { return this.boards.length + this.edgeBands.length; }
  get stockAlerts(): { label: string; count: number; route: string; tone: 'low' | 'out' }[] {
    const preferences = this.appSettings.preferences();
    const alerts: { label: string; count: number; route: string; tone: 'low' | 'out' }[] = [];
    if (preferences.outOfStockAlert !== false && this.outOfStockCount > 0) {
      alerts.push({ label: 'Out of stock', count: this.outOfStockCount, route: '/stock-overview', tone: 'out' });
    }
    if (preferences.lowStockAlert !== false && this.lowStockCount > 0) {
      alerts.push({ label: 'Low stock', count: this.lowStockCount, route: '/stock-overview', tone: 'low' });
    }
    return alerts;
  }

  private get stockCounts(): { inStock: number; low: number; out: number; total: number } {
    const inStock = this.boards.filter(item => item.quantity > 5).length + this.edgeBands.filter(item => item.length > 10).length;
    const low = this.lowStockCount;
    const out = this.outOfStockCount;
    return { inStock, low, out, total: inStock + low + out };
  }
  get inStockPercent(): number { const s = this.stockCounts; return s.total ? Math.round(s.inStock / s.total * 100) : 0; }
  get lowStockPercent(): number { const s = this.stockCounts; return s.total ? Math.round(s.low / s.total * 100) : 0; }
  get outOfStockPercent(): number { const s = this.stockCounts; return s.total ? Math.max(0, 100 - this.inStockPercent - this.lowStockPercent) : 0; }

  get chartLabels(): string[] {
    const end = new Date(`${this.selectedDate}T12:00:00`);
    return [0, .25, .5, .75, 1].map(fraction => {
      const day = new Date(end);
      day.setDate(end.getDate() - Math.round((this.selectedRange - 1) * (1 - fraction)));
      return day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    });
  }

  get chartAxisMax(): number {
    const maxStock = Math.max(...this.getSeriesValues('board'), ...this.getSeriesValues('edge'), 0);
    return Math.max(200, Math.ceil(maxStock / 200) * 200);
  }

  get chartYAxisLabels(): number[] {
    return Array.from({ length: 5 }, (_, index) => this.chartAxisMax - index * (this.chartAxisMax / 4));
  }

  get hasStockData(): boolean { return this.totalTrackedItems > 0 || this.transactions.length > 0; }

  chartPoints(series: StockSeries): string {
    const values = this.getSeriesValues(series);
    return values.map((value, index) => {
      const x = index * (600 / (values.length - 1));
      const y = 220 - (Math.min(this.chartAxisMax, Math.max(0, value)) / this.chartAxisMax) * 210;
      return `${x},${y}`;
    }).join(' ');
  }

  chartLinePath(series: StockSeries): string {
    const values = this.getSeriesValues(series);
    const points = values.map((value, index) => ({
      x: index * (600 / (values.length - 1)),
      y: 220 - (Math.min(this.chartAxisMax, Math.max(0, value)) / this.chartAxisMax) * 210
    }));
    if (points.length < 2) return '';
    let path = `M ${points[0].x} ${points[0].y}`;
    for (let index = 0; index < points.length - 1; index++) {
      const previous = points[Math.max(0, index - 1)];
      const start = points[index];
      const end = points[index + 1];
      const next = points[Math.min(points.length - 1, index + 2)];
      const controlOneX = start.x + (end.x - previous.x) / 6;
      const controlOneY = start.y + (end.y - previous.y) / 6;
      const controlTwoX = end.x - (next.x - start.x) / 6;
      const controlTwoY = end.y - (next.y - start.y) / 6;
      path += ` C ${controlOneX} ${controlOneY}, ${controlTwoX} ${controlTwoY}, ${end.x} ${end.y}`;
    }
    return path;
  }

  chartAreaPoints(series: StockSeries): string { return `0,220 ${this.chartPoints(series)} 600,220`; }

  chartDots(series: StockSeries): { x: number; y: number }[] {
    return this.getSeriesValues(series).map((value, index, values) => {
      return { x: index * (600 / (values.length - 1)), y: 220 - (Math.min(this.chartAxisMax, Math.max(0, value)) / this.chartAxisMax) * 210 };
    });
  }

  getAction(transaction: StockTransaction): string {
    if (transaction.transactionType === 'addition') return 'Stock In';
    if (transaction.transactionType === 'sale' || transaction.transactionType === 'project') return 'Used';
    return transaction.quantity < 0 ? 'Used' : 'Stock In';
  }

  private getSeriesValues(series: StockSeries): number[] {
    const changes = Array(8).fill(0) as number[];
    const start = new Date(`${this.selectedDate}T00:00:00`);
    start.setDate(start.getDate() - this.selectedRange + 1);
    const end = new Date(`${this.selectedDate}T23:59:59`);
    const isSeriesTransaction = (transaction: StockTransaction): boolean =>
      (series === 'board') === (transaction.unit === 'boards');
    const changesAfterSelectedDate = this.allTransactions
      .filter(transaction => isSeriesTransaction(transaction) && new Date(transaction.date) > end)
      .reduce((sum, transaction) => sum + transaction.quantity, 0);
    const changesDuringRange = this.transactions
      .filter(isSeriesTransaction)
      .reduce((sum, transaction) => sum + transaction.quantity, 0);
    const currentBalance = series === 'board' ? this.totalBoards : this.totalEdgeBand;
    const initialBalance = Math.max(0, currentBalance - changesAfterSelectedDate - changesDuringRange);
    for (const transaction of this.transactions) {
      const offset = Math.floor((new Date(transaction.date).getTime() - start.getTime()) / 86400000);
      const bucket = Math.min(7, Math.max(0, Math.floor(offset / this.selectedRange * 8)));
      if (isSeriesTransaction(transaction)) changes[bucket] += transaction.quantity;
    }
    let balance = initialBalance;
    return changes.map(change => balance = Math.max(0, balance + change));
  }

  private toDateInput(date: Date): string {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }
}
