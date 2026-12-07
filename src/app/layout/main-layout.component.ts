import { Component, HostListener, inject, Injector, runInInjectionContext } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AppSettingsService } from '../services/app-settings.service';
import { Router } from '@angular/router';
import { FirestoreUserDataService } from '../services/firestore-user-data.service';
import { CompanyAccessService } from '../services/company-access.service';

@Component({
  selector: 'app-main-layout',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  templateUrl: './main-layout.component.html',
  styleUrl: './main-layout.component.css',
})
export class MainLayoutComponent {
  readonly appSettings = inject(AppSettingsService);
  readonly cloudData = inject(FirestoreUserDataService);
  readonly access = inject(CompanyAccessService);
  showHelp = false;
  private readonly injector = inject(Injector);
  private readonly router = inject(Router);

  openHelp(): void {
    this.showHelp = true;
  }

  closeHelp(): void {
    this.showHelp = false;
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    this.closeHelp();
  }
  async signOut(): Promise<void> {
    const { FirebaseAuthService } = await import('../services/firebase-auth.service');
    const auth = runInInjectionContext(this.injector, () => inject(FirebaseAuthService));
    await auth.signOut();
    await this.router.navigateByUrl('/login');
  }
}


