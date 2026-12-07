import { Injector, inject, runInInjectionContext } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

export const roleGuard: CanActivateFn = async (route) => {
  const injector = inject(Injector);
  const router = inject(Router);
  const allowedRoles = route.data['roles'] as string[] | undefined;
  const { CompanyAccessService } = await import('./services/company-access.service');
  const access = runInInjectionContext(injector, () => inject(CompanyAccessService));
  return allowedRoles?.includes(access.role() ?? '') ? true : router.createUrlTree(['/dashboard']);
};
