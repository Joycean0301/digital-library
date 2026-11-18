import { Component, EventEmitter, Output, inject, signal } from '@angular/core'
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { first } from 'rxjs'
import {
  BulkUserImportResult,
  UserService,
} from 'src/app/services/rest/user.service'
import { ToastService } from 'src/app/services/toast.service'
import { BULK_IMPORT_HELP } from '../../admin/users-groups/user-help'
import { HelpTipComponent } from '../help-tip/help-tip.component'

@Component({
  selector: 'pngx-bulk-user-import-dialog',
  templateUrl: './bulk-user-import-dialog.component.html',
  styleUrls: ['./bulk-user-import-dialog.component.scss'],
  imports: [NgxBootstrapIconsModule, HelpTipComponent],
})
export class BulkUserImportDialogComponent {
  readonly help = BULK_IMPORT_HELP

  activeModal = inject(NgbActiveModal)
  private userService = inject(UserService)
  private toastService = inject(ToastService)

  /** Emitted after at least one user was created, so the list can refresh. */
  @Output() succeeded = new EventEmitter<BulkUserImportResult>()

  readonly selectedFile = signal<File | null>(null)
  readonly loading = signal(false)
  readonly result = signal<BulkUserImportResult | null>(null)

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement
    this.selectedFile.set(input.files?.length ? input.files[0] : null)
    this.result.set(null)
  }

  submit(): void {
    const file = this.selectedFile()
    if (!file || this.loading()) {
      return
    }
    this.loading.set(true)
    this.userService
      .bulkCreate(file)
      .pipe(first())
      .subscribe({
        next: (result) => {
          this.loading.set(false)
          this.result.set(result)
          if (result.created > 0) {
            this.succeeded.emit(result)
          }
        },
        error: (error) => {
          this.loading.set(false)
          this.toastService.showError($localize`Error importing users`, error)
        },
      })
  }

  copyPassword(password: string): void {
    navigator.clipboard?.writeText(password).then(() => {
      this.toastService.showInfo($localize`Password copied to clipboard`)
    })
  }

  errorText(errors: { [field: string]: string[] } | undefined): string {
    if (!errors) {
      return ''
    }
    return Object.entries(errors)
      .map(([field, messages]) => `${field}: ${messages.join(' ')}`)
      .join('; ')
  }

  close(): void {
    this.activeModal.close()
  }
}
