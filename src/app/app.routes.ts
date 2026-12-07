import { Routes } from '@angular/router';
import { authGuard } from './auth.guard';
import { MainLayoutComponent } from './layout/main-layout.component';
import { roleGuard } from './role.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login.component').then(m => m.LoginComponent),
  },
  {
    path: 'access-pending',
    loadComponent: () => import('./pages/access-pending/access-pending.component').then(m => m.AccessPendingComponent),
  },
  {
    path: '',
    component: MainLayoutComponent,
    canActivate: [authGuard],
    children: [
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      { path: 'dashboard', loadComponent: () => import('./pages/dashboard/dashboard.component').then(m => m.DashboardComponent) },
      { path: 'new-project', loadComponent: () => import('./pages/new-project/new-project.component').then(m => m.NewProjectComponent) },
      { path: 'optimization-results', loadComponent: () => import('./pages/optimization-results/optimization-results').then(m => m.OptimizationResults) },
      { path: 'projects', loadComponent: () => import('./pages/projects/projects.component').then(m => m.ProjectsComponent) },
      { path: 'stock-overview', loadComponent: () => import('./pages/stock-overview/stock-overview').then(m => m.StockOverview) },
      { path: 'board-inventory', loadComponent: () => import('./pages/board-inventory/board-inventory').then(m => m.BoardInventory) },
      { path: 'edge-band-inventory', loadComponent: () => import('./pages/edge-band-inventory/edge-band-inventory').then(m => m.EdgeBandInventory) },
      { path: 'stock-history', loadComponent: () => import('./pages/stock-history/stock-history').then(m => m.StockHistory) },
      { path: 'sales', loadComponent: () => import('./pages/sales/sales.component').then(m => m.SalesComponent) },
      { path: 'reports', canActivate: [roleGuard], data: { roles: ['admin', 'superAdmin'] }, loadComponent: () => import('./pages/reports/reports.component').then(m => m.ReportsComponent) },
      { path: 'settings', canActivate: [roleGuard], data: { roles: ['admin', 'superAdmin'] }, loadComponent: () => import('./pages/settings/settings.component').then(m => m.SettingsComponent) },
      { path: 'team', canActivate: [roleGuard], data: { roles: ['superAdmin'] }, loadComponent: () => import('./pages/team/team.component').then(m => m.TeamComponent) },
      { path: '**', redirectTo: 'dashboard' },
    ],
  },
];
