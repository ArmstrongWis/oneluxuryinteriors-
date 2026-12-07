import { Component, inject, signal } from '@angular/core';
import { FirebaseAuthService } from '../../services/firebase-auth.service';
import { companyId } from '../../services/company-access.service';

@Component({
  selector: 'app-access-pending',
  standalone: true,
  templateUrl: './access-pending.component.html',
  styleUrl: './access-pending.component.css',
})
export class AccessPendingComponent {
  readonly auth = inject(FirebaseAuthService);
  readonly copied = signal(false);
  readonly companyId = companyId;

  async copyUid(): Promise<void> {
    const uid = this.auth.user()?.uid;
    if (!uid) return;
    await navigator.clipboard.writeText(uid);
    this.copied.set(true);
  }

  async signOut(): Promise<void> {
    await this.auth.signOut();
  }
}
