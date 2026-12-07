import { Injectable, signal } from '@angular/core';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  User,
} from 'firebase/auth';
import { firebaseAuth } from '../firebase/firebase';

@Injectable({ providedIn: 'root' })
export class FirebaseAuthService {
  readonly user = signal<User | null>(null);
  readonly loading = signal(true);
  readonly ready: Promise<User | null>;

  constructor() {
    this.ready = new Promise(resolve => {
      onAuthStateChanged(
        firebaseAuth,
        user => {
          this.user.set(user);
          this.loading.set(false);
          resolve(user);
        },
        () => {
          this.user.set(null);
          this.loading.set(false);
          resolve(null);
        },
      );
    });
  }

  async waitForUser(): Promise<User | null> {
    if (this.loading()) await this.ready;
    return this.user();
  }

  async signIn(email: string, password: string): Promise<void> {
    await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
  }

  async createAccount(email: string, password: string): Promise<void> {
    await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
  }

  async signOut(): Promise<void> {
    await signOut(firebaseAuth);
  }
}

