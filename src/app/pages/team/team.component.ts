import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CompanyAccessService, CompanyMember, CompanyRole } from '../../services/company-access.service';

@Component({
  selector: 'app-team',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './team.component.html',
  styleUrl: './team.component.css',
})
export class TeamComponent implements OnInit {
  readonly access = inject(CompanyAccessService);
  members: CompanyMember[] = [];
  uid = '';
  email = '';
  displayName = '';
  role: CompanyRole = 'staff';
  busy = false;
  message = '';

  async ngOnInit(): Promise<void> { await this.reload(); }

  async saveMember(): Promise<void> {
    this.message = '';
    if (!this.uid.trim() || !this.email.trim()) {
      this.message = 'Enter the team member’s Firebase Auth UID and email.';
      return;
    }
    this.busy = true;
    try {
      await this.access.setMemberRole({ uid: this.uid.trim(), email: this.email.trim(), displayName: this.displayName.trim() }, this.role);
      this.message = 'Team role saved. The member should refresh or sign in again.';
      this.uid = this.email = this.displayName = '';
      this.role = 'staff';
      await this.reload();
    } catch (error) {
      this.message = error instanceof Error ? error.message : 'Could not save the team role.';
    } finally { this.busy = false; }
  }

  async changeRole(member: CompanyMember, role: CompanyRole): Promise<void> {
    try {
      await this.access.setMemberRole(member, role);
      await this.reload();
      this.message = `Role updated for ${member.email || member.uid}.`;
    } catch (error) { this.message = error instanceof Error ? error.message : 'Could not update the role.'; }
  }

  async deactivate(member: CompanyMember): Promise<void> {
    if (!window.confirm(`Deactivate access for ${member.email || member.uid}?`)) return;
    try {
      await this.access.deactivateMember(member.uid);
      await this.reload();
      this.message = `Access deactivated for ${member.email || member.uid}.`;
    } catch (error) { this.message = error instanceof Error ? error.message : 'Could not deactivate this member.'; }
  }

  private async reload(): Promise<void> {
    try { this.members = await this.access.listMembers(); }
    catch (error) { this.message = error instanceof Error ? error.message : 'Could not load team members.'; }
  }
}
