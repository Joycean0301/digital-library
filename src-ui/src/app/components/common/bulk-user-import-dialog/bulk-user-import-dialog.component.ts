import { Component, EventEmitter, Output, inject, signal } from '@angular/core'
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap'
import { saveAs } from 'file-saver'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { first } from 'rxjs'
import {
  BulkUserCheckResult,
  BulkUserImportResult,
  UserService,
} from 'src/app/services/rest/user.service'
import { ToastService } from 'src/app/services/toast.service'
import { BULK_IMPORT_HELP } from '../../admin/users-groups/user-help'
import { HelpTipComponent } from '../help-tip/help-tip.component'

export const BULK_USER_TEMPLATE_FILENAME = 'template_nguoi_dung.xlsx'

@Component({
  selector: 'pngx-bulk-user-import-dialog',
  templateUrl: './bulk-user-import-dialog.component.html',
  styleUrls: ['./bulk-user-import-dialog.component.scss'],
  imports: [NgxBootstrapIconsModule, HelpTipComponent],
})
export class BulkUserImportDialogComponent {
  readonly help = BULK_IMPORT_HELP
  readonly templateFilename = BULK_USER_TEMPLATE_FILENAME

  activeModal = inject(NgbActiveModal)
  private userService = inject(UserService)
  private toastService = inject(ToastService)

  /** Emitted after at least one user was created, so the list can refresh. */
  @Output() succeeded = new EventEmitter<BulkUserImportResult>()

  readonly downloadingTemplate = signal(false)
  readonly selectedFile = signal<File | null>(null)
  readonly checking = signal(false)
  /** Result of the "Check" step; creating is only possible after it. */
  readonly checkResult = signal<BulkUserCheckResult | null>(null)
  readonly loading = signal(false)
  readonly result = signal<BulkUserImportResult | null>(null)

  private readonly fieldLabels: { [field: string]: string } = {
    username: $localize`Username`,
    email: $localize`Email`,
    first_name: $localize`First name`,
    last_name: $localize`Last name`,
    groups: $localize`Groups`,
    password: $localize`Password`,
    permissions: $localize`Permissions`,
  }

  downloadTemplate(): void {
    this.downloadingTemplate.set(true)
    this.userService
      .downloadBulkTemplate()
      .pipe(first())
      .subscribe({
        next: (blob) => {
          saveAs(blob, this.templateFilename)
          this.downloadingTemplate.set(false)
        },
        error: (error) => {
          this.downloadingTemplate.set(false)
          this.toastService.showError(
            $localize`Error downloading the template.`,
            error
          )
        },
      })
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement
    this.selectedFile.set(input.files?.length ? input.files[0] : null)
    this.checkResult.set(null)
    this.result.set(null)
  }

  check(): void {
    const file = this.selectedFile()
    if (!file || this.checking()) {
      return
    }
    this.checking.set(true)
    this.checkResult.set(null)
    this.userService
      .bulkCheck(file)
      .pipe(first())
      .subscribe({
        next: (result) => {
          this.checking.set(false)
          this.checkResult.set(result)
        },
        error: (error) => {
          this.checking.set(false)
          this.toastService.showError($localize`Error checking the file`, error)
        },
      })
  }

  /** Create the valid rows of the checked file. */
  submit(): void {
    const file = this.selectedFile()
    if (!file || this.loading() || !this.checkResult()?.valid) {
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

  fieldLabel(field: string): string {
    return this.fieldLabels[field] ?? field
  }

  errorMessages(errors: { [field: string]: string[] } | undefined): string[] {
    if (!errors) {
      return []
    }
    return Object.entries(errors).flatMap(([field, messages]) =>
      messages.map((message) => `${this.fieldLabel(field)}: ${message}`)
    )
  }

  errorText(errors: { [field: string]: string[] } | undefined): string {
    return this.errorMessages(errors).join('; ')
  }

  close(): void {
    this.activeModal.close()
  }
}
