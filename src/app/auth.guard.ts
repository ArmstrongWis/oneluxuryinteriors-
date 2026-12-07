import { Injector, inject, runInInjectionContext } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { UserScopedLocalDataService } from './services/user-scoped-local-data.service';

export const authGuard: CanActivateFn = async (_route, state) => {
  const injector = inject(Injector);
  const router = inject(Router);
  const localData = inject(UserScopedLocalDataService);
  const { FirebaseAuthService } = await import('./services/firebase-auth.service');
  const auth = runInInjectionContext(injector, () => inject(FirebaseAuthService));
  const user = await auth.waitForUser();

  if (!user) return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });

  try {
    localData.activateForUser(user.uid);
  } catch {
    return router.createUrlTree(['/login'], {
      queryParams: { returnUrl: state.url, storageError: '1' },
    });
  }

  const { CompanyAccessService } = await import('./services/company-access.service');
  const companyAccess = runInInjectionContext(injector, () => inject(CompanyAccessService));
  try {
    const isMember = await companyAccess.loadMembership(user.uid);
    if (!isMember) return router.createUrlTree(['/access-pending']);
  } catch {
    return router.createUrlTree(['/access-pending'], { queryParams: { setup: 'rules' } });
  }

  const { FirestoreUserDataService } = await import('./services/firestore-user-data.service');
  const cloudData = runInInjectionContext(injector, () => inject(FirestoreUserDataService));
  await cloudData.initializeForUser(user.uid);
  return true;
};


