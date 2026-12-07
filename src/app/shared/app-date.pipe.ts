import { Pipe, PipeTransform, inject } from '@angular/core';
import { AppSettingsService } from '../services/app-settings.service';

@Pipe({ name: 'appDate', standalone: true, pure: false })
export class AppDatePipe implements PipeTransform {
  private readonly settings = inject(AppSettingsService);

  transform(value: string | number | Date | null | undefined, withTime = false): string {
    if (value === null || value === undefined || value === '') return '';
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const timeZone = String(this.settings.preferences()['timeZone'] ?? 'Africa/Accra');
    const options: Intl.DateTimeFormatOptions = withTime
      ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true, timeZone }
      : { month: 'short', day: 'numeric', year: 'numeric', timeZone };
    try {
      return new Intl.DateTimeFormat('en-US', options).format(date);
    } catch {
      return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'Africa/Accra' }).format(date);
    }
  }
}
