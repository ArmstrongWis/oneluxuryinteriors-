import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { FirebaseAuthService } from '../../services/firebase-auth.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.css',
})
export class LoginComponent {
  private readonly auth = inject(FirebaseAuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  email = '';
  password = '';
  creatingAccount = false;
  submitting = false;
  errorMessage = this.route.snapshot.queryParamMap.get('storageError') === '1'
    ? 'Could not isolate this account’s local data. Check browser storage and try again.'
    : '';

  async submit(): Promise<void> {
    this.errorMessage = '';
    this.submitting = true;
    try {
      if (this.creatingAccount) {
        await this.auth.createAccount(this.email, this.password);
      } else {
        await this.auth.signIn(this.email, this.password);
      }
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      const destination = returnUrl?.startsWith('/') && !returnUrl.startsWith('//')
        ? returnUrl
        : '/dashboard';
      await this.router.navigateByUrl(destination);
    } catch (error) {
      this.errorMessage = this.getErrorMessage(error);
    } finally {
      this.submitting = false;
    }
  }

  toggleMode(): void {
    this.creatingAccount = !this.creatingAccount;
    this.errorMessage = '';
  }

  private getErrorMessage(error: unknown): string {
    const code = typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
    const messages: Record<string, string> = {
      'auth/invalid-credential': 'Email or password is incorrect.',
      'auth/email-already-in-use': 'An account already exists for this email.',
      'auth/invalid-email': 'Enter a valid email address.',
      'auth/weak-password': 'Use a password with at least 6 characters.',
      'auth/too-many-requests': 'Too many attempts. Wait a moment and try again.',
      'auth/operation-not-allowed': 'Email and password sign-in is not enabled in Firebase yet.',
      'auth/network-request-failed': 'Could not reach Firebase. Check your internet connection.',
    };
    return messages[code] ?? 'Sign-in could not be completed. Check your details and try again.';
  }
}


