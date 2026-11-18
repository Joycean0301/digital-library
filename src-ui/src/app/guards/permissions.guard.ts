import { inject, Injectable } from '@angular/core'
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router'
import { TourService } from 'ngx-ui-tour-ng-bootstrap'
import {
  PermissionAction,
  PermissionsService,
  PermissionType,
} from '../services/permissions.service'
import { ToastService } from '../services/toast.service'

@Injectable()
export class PermissionsGuard {
  private permissionsService = inject(PermissionsService)
  private router = inject(Router)
  private toastService = inject(ToastService)
  private tourService = inject(TourService)

  canActivate(
    route: ActivatedRouteSnapshot,
    state: RouterStateSnapshot
  ): boolean | UrlTree {
    const requiredPermissionAny: { action: any; type: any }[] =
      route.data.requiredPermissionAny

    if (
      (route.data.requireAdmin && !this.permissionsService.isAdmin()) ||
      (route.data.requiredPermission &&
        !this.permissionsService.currentUserCan(
          route.data.requiredPermission.action,
          route.data.requiredPermission.type
        )) ||
      (Array.isArray(requiredPermissionAny) &&
        requiredPermissionAny.length > 0 &&
        !requiredPermissionAny.some((p) =>
          this.permissionsService.currentUserCan(p.action, p.type)
        ))
    ) {
      // Check if tour is running 1 = TourState.ON
      if (this.tourService.getStatus() !== 1) {
        this.toastService.showError(
          $localize`You don't have permissions to do that`
        )
      }
      // Documents is the home page; fall back to 404 if even that is refused,
      // otherwise we would redirect in a loop.
      return this.permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.Document
      ) && (state?.url ?? '').split('?')[0] !== '/documents'
        ? this.router.parseUrl('/documents')
        : this.router.parseUrl('/404')
    } else {
      return true
    }
  }
}
