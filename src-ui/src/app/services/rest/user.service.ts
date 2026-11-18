import { Injectable, inject } from '@angular/core'
import { Observable, switchMap } from 'rxjs'
import { User } from 'src/app/data/user'
import { PermissionsService } from '../permissions.service'
import { AbstractNameFilterService } from './abstract-name-filter-service'

const endpoint = 'users'

export interface BulkUserImportRowResult {
  row: number
  username: string
  status: 'created' | 'error'
  user_id?: number
  generated_password?: string | null
  errors?: { [field: string]: string[] }
}

export interface BulkUserCheckRow {
  row: number
  username: string
  email: string
  first_name: string
  last_name: string
  groups: string[]
  is_staff: boolean
  is_superuser: boolean
  password: 'provided' | 'generated'
  status: 'ok' | 'error'
  errors: { [field: string]: string[] }
}

export interface BulkUserCheckResult {
  valid: number
  invalid: number
  rows: BulkUserCheckRow[]
}

export interface BulkUserImportResult {
  created: number
  failed: number
  results: BulkUserImportRowResult[]
}
@Injectable({
  providedIn: 'root',
})
export class UserService extends AbstractNameFilterService<User> {
  private permissionService = inject(PermissionsService)

  constructor() {
    super()
    this.resourceName = endpoint
  }

  update(o: User): Observable<User> {
    return this.getCached(o.id).pipe(
      switchMap((initialUser) => {
        initialUser.user_permissions?.forEach((perm) => {
          const { typeKey, actionKey } =
            this.permissionService.getPermissionKeys(perm)
          if (!typeKey || !actionKey) {
            // dont lose permissions the UI doesn't use
            o.user_permissions.push(perm)
          }
        })
        return super.update(o)
      })
    )
  }

  deactivateTotp(u: User): Observable<boolean> {
    return this.http.post<boolean>(
      `${this.getResourceUrl(u.id, 'deactivate_totp')}`,
      null
    )
  }

  downloadBulkTemplate(): Observable<Blob> {
    return this.http.get(this.getResourceUrl(null, 'bulk_template'), {
      responseType: 'blob',
    })
  }

  bulkCheck(file: File): Observable<BulkUserCheckResult> {
    const formData = new FormData()
    formData.append('file', file, file.name)
    return this.http.post<BulkUserCheckResult>(
      this.getResourceUrl(null, 'bulk_check'),
      formData
    )
  }

  bulkCreate(file: File): Observable<BulkUserImportResult> {
    const formData = new FormData()
    formData.append('file', file, file.name)
    return this.http.post<BulkUserImportResult>(
      this.getResourceUrl(null, 'bulk_create'),
      formData
    )
  }
}
