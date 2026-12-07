import { Component, OnInit, effect, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ProjectService, SavedProject } from '../../services/project.service';
import { ProjectAnalyticsService } from '../../services/project-analytics.service';
import { InventoryService, StockTransaction } from '../../services/inventory.service';
import { AppDatePipe } from '../../shared/app-date.pipe';

interface TrendPoint { label: string; stockIn: number; stockOut: number; x: number; yIn: number; yOut: number; }
interface MaterialSlice { name: string; quantity: number; percent: number; color: string; }
interface RecentReport { id: string; date: Date; type: string; summary: string; }

@Component({
  selector: 'app-reports',
  standalone: true,
  imports: [CommonModule, FormsModule, AppDatePipe],
  templateUrl: './reports.component.html',
  styleUrl: './reports.component.css',
})
export class ReportsComponent implements OnInit {
  private projectService = inject(ProjectService);
  private projectAnalytics = inject(ProjectAnalyticsService);
  private inventoryService = inject(InventoryService);

  today = new Date();
  selectedDateRange = '30';
  projects: SavedProject[] = [];
  transactions: StockTransaction[] = [];
  selectedReport: RecentReport | null = null;

  constructor() {
    effect(() => {
      const projectsRevision = this.projectService.dataRevision();
      const inventoryRevision = this.inventoryService.dataRevision();
      if (projectsRevision || inventoryRevision) this.loadReports();
    });
  }

  ngOnInit(): void { this.loadReports(); }

  loadReports(): void {
    this.today = new Date();
    this.projects = this.projectService.getProjects();
    this.transactions = this.inventoryService.getTransactions();
  }

  get rangeStart(): Date {
    if (this.selectedDateRange === 'all') {
      const dates = [...this.projects.map(project => new Date(project.savedAt)), ...this.transactions.map(item => new Date(item.date))]
        .filter(date => Number.isFinite(date.getTime()));
      return dates.length ? new Date(Math.min(...dates.map(date => date.getTime()))) : new Date(this.today.getTime() - 29 * 86400000);
    }
    const start = new Date(this.today);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (Number(this.selectedDateRange) - 1));
    return start;
  }

  private inSelectedRange(dateValue: string): boolean {
    const date = new Date(dateValue);
    return Number.isFinite(date.getTime()) && date >= this.rangeStart && date <= this.today;
  }

  get rangeProjects(): SavedProject[] { return this.projects.filter(project => this.inSelectedRange(project.savedAt)); }
  get rangeTransactions(): StockTransaction[] { return this.transactions.filter(item => this.inSelectedRange(item.date)); }

  get totalProjects(): number { return this.rangeProjects.length; }
  get totalStockInEvents(): number { return this.rangeTransactions.filter(item => this.getAction(item) === 'in').length; }
  get totalStockOutEvents(): number { return this.rangeTransactions.filter(item => this.getAction(item) === 'out').length; }
  get totalStockValue(): number {
    const boardValue = this.inventoryService.getBoards().reduce((sum, board) => sum + board.quantity * (board.unitCost ?? 0), 0);
    const edgeValue = this.inventoryService.getEdgeBands().reduce((sum, item) => sum + item.length * (item.unitCost ?? 0), 0);
    return boardValue + edgeValue;
  }
  get averageUtilization(): number { return this.projectAnalytics.getPortfolioMetrics(this.rangeProjects).averageUtilization; }
  get totalParts(): number { return this.projectAnalytics.getPortfolioMetrics(this.rangeProjects).totalParts; }
  get totalSheets(): number { return this.projectAnalytics.getPortfolioMetrics(this.rangeProjects).totalSheets; }
  get totalMaterialArea(): number { return this.projectAnalytics.getPortfolioMetrics(this.rangeProjects).totalMaterialArea; }

  get stockByMaterial(): MaterialSlice[] {
    const totals = new Map<string, number>();
    for (const board of this.inventoryService.getBoards()) totals.set(board.material, (totals.get(board.material) ?? 0) + board.quantity);
    const colors = ['#0968e9', '#13a653', '#873de0', '#f2a21b', '#20a1c5'];
    const allStock = [...totals.values()].reduce((sum, quantity) => sum + quantity, 0);
    const items = [...totals.entries()].map(([name, quantity], index) => ({ name, quantity, percent: 0, color: colors[index % colors.length] })).sort((a, b) => b.quantity - a.quantity).slice(0, 4);
    return items.map(item => ({ ...item, percent: allStock ? Math.round(item.quantity / allStock * 100) : 0 }));
  }

  get materialDonut(): string {
    if (!this.stockByMaterial.length) return 'conic-gradient(#e8eef6 0 100%)';
    let cursor = 0;
    const stops = this.stockByMaterial.map(item => { const start = cursor; cursor += item.percent; return `${item.color} ${start}% ${cursor}%`; });
    return `conic-gradient(${stops.join(', ')})`;
  }

  get dominantMaterial(): string { return this.stockByMaterial[0]?.name ?? 'No stock'; }
  get dominantMaterialPercent(): number { return this.stockByMaterial[0]?.percent ?? 0; }

  get trendPoints(): TrendPoint[] {
    const start = this.rangeStart.getTime();
    const end = new Date(this.today).setHours(23, 59, 59, 999);
    const span = Math.max(86400000, end - start);
    const counts = Array.from({ length: 7 }, () => ({ stockIn: 0, stockOut: 0 }));
    for (const transaction of this.rangeTransactions) {
      const index = Math.min(6, Math.max(0, Math.floor((new Date(transaction.date).getTime() - start) / span * 7)));
      const action = this.getAction(transaction);
      if (action === 'in') counts[index].stockIn++;
      if (action === 'out') counts[index].stockOut++;
    }
    const max = Math.max(1, ...counts.flatMap(item => [item.stockIn, item.stockOut]));
    return counts.map((count, index) => {
      const date = new Date(start + span * index / 6);
      return { label: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), stockIn: count.stockIn, stockOut: count.stockOut, x: 48 + index * 95, yIn: 151 - count.stockIn / max * 116, yOut: 151 - count.stockOut / max * 116 };
    });
  }

  get stockInPath(): string { return this.trendPoints.map(point => `${point.x},${point.yIn}`).join(' '); }
  get stockOutPath(): string { return this.trendPoints.map(point => `${point.x},${point.yOut}`).join(' '); }
  get stockInArea(): string { return `${this.trendPoints[0]?.x},151 ${this.stockInPath} ${this.trendPoints.at(-1)?.x},151`; }
  get stockOutArea(): string { return `${this.trendPoints[0]?.x},151 ${this.stockOutPath} ${this.trendPoints.at(-1)?.x},151`; }
  get trendScale(): number { return Math.max(1, ...this.trendPoints.flatMap(point => [point.stockIn, point.stockOut])); }

  get recentReports(): RecentReport[] {
    const reports: RecentReport[] = this.rangeTransactions.map(transaction => ({
      id: `transaction-${transaction.id}`,
      date: new Date(transaction.date),
      type: transaction.transactionType === 'project' || transaction.transactionType === 'sale' ? 'Usage Report' : 'Stock Report',
      summary: `${this.getQuantityLabel(transaction)} · ${transaction.material}`
    }));
    for (const project of this.rangeProjects) reports.push({
      id: `project-${project.id}`,
      date: new Date(project.savedAt),
      type: 'Project Report',
      summary: `${project.projectName} · ${this.projectAnalytics.getPartCount(project)} parts · ${this.projectAnalytics.getSheetCount(project)} sheets`
    });
    if (this.totalStockValue > 0) reports.push({
      id: 'financial-current',
      date: this.today,
      type: 'Financial Report',
      summary: `Current stock value: GHS ${this.totalStockValue.toLocaleString('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    });
    return reports.sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 4);
  }

  getAction(transaction: StockTransaction): 'in' | 'out' | 'adjustment' {
    if (transaction.transactionType === 'adjustment') return 'adjustment';
    if (transaction.quantity < 0 || transaction.transactionType === 'sale' || transaction.transactionType === 'project') return 'out';
    return 'in';
  }

  getQuantityLabel(transaction: StockTransaction): string {
    const absoluteQuantity = Math.abs(transaction.quantity);
    const quantity = absoluteQuantity.toLocaleString(undefined, { maximumFractionDigits: 2 });
    return transaction.unit === 'boards' ? `${quantity} ${absoluteQuantity === 1 ? 'sheet' : 'sheets'}` : `${quantity} m`;
  }

  getMaterialAreaDisplay(): string {
    return this.totalMaterialArea.toLocaleString('en-US', { maximumFractionDigits: 0 });
  }

  openReport(report: RecentReport): void { this.selectedReport = report; }
  closeReport(): void { this.selectedReport = null; }
  refreshReports(): void { this.loadReports(); }
  printReport(): void { window.print(); }
  viewAnalytics(): void { document.getElementById('stock-movement-trend')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }

  exportToExcel(): void {
    const headers = ['Date', 'Report Type', 'Summary'];
    const rows: string[][] = [
      ...this.rangeTransactions.map(item => [new Date(item.date).toISOString(), item.transactionType === 'project' || item.transactionType === 'sale' ? 'Usage Report' : 'Stock Report', `${this.getQuantityLabel(item)} · ${item.material}`]),
      ...this.rangeProjects.map(project => [new Date(project.savedAt).toISOString(), 'Project Report', `${project.projectName} · ${this.projectAnalytics.getPartCount(project)} parts · ${this.projectAnalytics.getSheetCount(project)} sheets`])
    ];
    if (this.totalStockValue > 0) rows.push([this.today.toISOString(), 'Financial Report', `Current stock value: GHS ${this.totalStockValue.toFixed(2)}`]);
    const csv = [headers, ...rows].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'sketchcut-reports.csv'; link.click(); URL.revokeObjectURL(url);
  }
}
