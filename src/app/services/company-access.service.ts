import { Injectable, signal } from '@angular/core';
import type { DocumentData } from 'firebase/firestore';

export const companyId = 'one-luxury-interior';
export type CompanyRole = 'superAdmin' | 'admin' | 'staff';

export interface CompanyMember {
  uid: string;
  email: string;
  displayName: string;
  role: CompanyRole;
  active: boolean;
}

@Injectable({ providedIn: 'root' })
export class CompanyAccessService {
  readonly member = signal<CompanyMember | null>(null);

  readonly role = signal<CompanyRole | null>(null);
  readonly canManageInventory = signal(false);
  readonly canManageSettings = signal(false);
  readonly canManageUsers = signal(false);
  readonly canViewReports = signal(false);

  async loadMembership(uid: string): Promise<boolean> {
    const { firestore } = await import('../firebase/firebase');
    const { doc, getDoc } = await import('firebase/firestore');
    const snapshot = await getDoc(doc(firestore, 'companies', companyId, 'members', uid));
    if (!snapshot.exists()) {
      this.setMember(null);
      return false;
    }

    const data = snapshot.data() as Partial<CompanyMember>;
    if (!data.active || !this.isCompanyRole(data.role)) {
      this.setMember(null);
      return false;
    }

    this.setMember({
      uid,
      email: typeof data.email === 'string' ? data.email : '',
      displayName: typeof data.displayName === 'string' ? data.displayName : '',
      role: data.role,
      active: true,
    });
    return true;
  }

  async listMembers(): Promise<CompanyMember[]> {
    if (this.role() !== 'superAdmin') throw new Error('Only a Super Admin can manage team roles.');
    const { firestore } = await import('../firebase/firebase');
    const { collection, getDocs } = await import('firebase/firestore');
    const snapshot = await getDocs(collection(firestore, 'companies', companyId, 'members'));
    return snapshot.docs.map(member => ({ uid: member.id, ...(member.data() as DocumentData) } as CompanyMember));
  }

  async setMemberRole(member: Pick<CompanyMember, 'uid' | 'email' | 'displayName'>, role: CompanyRole): Promise<void> {
    if (this.role() !== 'superAdmin') throw new Error('Only a Super Admin can assign roles.');
    const { firestore } = await import('../firebase/firebase');
    const { doc, setDoc } = await import('firebase/firestore');
    await setDoc(doc(firestore, 'companies', companyId, 'members', member.uid), {
      email: member.email.trim(),
      displayName: member.displayName.trim(),
      role,
      active: true,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
  }

  async deactivateMember(uid: string): Promise<void> {
    if (this.role() !== 'superAdmin') throw new Error('Only a Super Admin can deactivate team members.');
    if (uid === this.member()?.uid) throw new Error('You cannot deactivate your own Super Admin account.');
    const { firestore } = await import('../firebase/firebase');
    const { doc, updateDoc } = await import('firebase/firestore');
    await updateDoc(doc(firestore, 'companies', companyId, 'members', uid), {
      active: false,
      updatedAt: new Date().toISOString(),
    });
  }

  private setMember(member: CompanyMember | null): void {
    const role = member?.role ?? null;
    this.member.set(member);
    this.role.set(role);
    this.canManageInventory.set(role === 'admin' || role === 'superAdmin');
    this.canManageSettings.set(role === 'admin' || role === 'superAdmin');
    this.canManageUsers.set(role === 'superAdmin');
    this.canViewReports.set(role === 'admin' || role === 'superAdmin');
  }

  private isCompanyRole(value: unknown): value is CompanyRole {
    return value === 'superAdmin' || value === 'admin' || value === 'staff';
  }
}
