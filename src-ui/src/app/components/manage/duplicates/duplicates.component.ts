import { DatePipe } from '@angular/common'
import { Component, DestroyRef, inject, signal } from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import { ActivatedRoute, Router, RouterModule } from '@angular/router'
import {
  NgbDropdownModule,
  NgbModal,
  NgbPaginationModule,
} from '@ng-bootstrap/ng-bootstrap'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { first } from 'rxjs'
import {
  DocumentDuplicate,
  DuplicateDocumentInfo,
} from 'src/app/data/document-duplicate'
import {
  PermissionAction,
  PermissionsService,
  PermissionType,
} from 'src/app/services/permissions.service'
import { DocumentDuplicateService } from 'src/app/services/rest/document-duplicate.service'
import { ToastService } from 'src/app/services/toast.service'
import { ConfirmDialogComponent } from '../../common/confirm-dialog/confirm-dialog.component'
import { PageHeaderComponent } from '../../common/page-header/page-header.component'

@Component({
  selector: 'pngx-duplicates',
  templateUrl: './duplicates.component.html',
  imports: [
    PageHeaderComponent,
    RouterModule,
    DatePipe,
    NgbDropdownModule,
    NgbPaginationModule,
    NgxBootstrapIconsModule,
  ],
})
export class DuplicatesComponent {
  private readonly duplicateService = inject(DocumentDuplicateService)
  private readonly permissionsService = inject(PermissionsService)
  private readonly toastService = inject(ToastService)
  private readonly modalService = inject(NgbModal)
  private readonly route = inject(ActivatedRoute)
  private readonly router = inject(Router)
  private readonly destroyRef = inject(DestroyRef)

  readonly pageSize = 25
  readonly pairs = signal<DocumentDuplicate[]>([])
  readonly total = signal(0)
  readonly page = signal(1)
  readonly loading = signal(false)
  readonly busyId = signal<number>(null)
  /** set when the page was opened for a single case (?case=<id>) */
  readonly caseId = signal<number>(null)

  constructor() {
    this.route.queryParamMap
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const value = Number(params.get('case'))
        this.caseId.set(Number.isInteger(value) && value > 0 ? value : null)
        this.page.set(1)
        this.reload()
      })
  }

  showAll() {
    this.router.navigate([], { relativeTo: this.route, queryParams: {} })
  }

  reload() {
    this.loading.set(true)
    const caseId = this.caseId()
    this.duplicateService
      .list(this.page(), this.pageSize, caseId ? { id: caseId } : {})
      .pipe(first())
      .subscribe({
        next: (result) => {
          this.pairs.set(result.results)
          this.total.set(result.count)
          this.loading.set(false)
          if (caseId) {
            // the badge counts every case, not only the one shown here
            this.duplicateService.refreshCount()
          } else {
            // keep the sidebar badge in sync with what is shown here
            this.duplicateService.count.set(result.count)
          }
          if (!result.results.length && this.page() > 1) {
            this.page.set(this.page() - 1)
            this.reload()
          }
        },
        error: (error) => {
          this.loading.set(false)
          this.toastService.showError(
            $localize`Error loading duplicate documents.`,
            error
          )
        },
      })
  }

  onPageChange(page: number) {
    this.page.set(page)
    this.reload()
  }

  /** Badge color: near-identical pairs stand out more. */
  similarityClass(similarity: number): string {
    return similarity >= 95 ? 'text-bg-danger' : 'text-bg-warning'
  }

  canDelete(document: DuplicateDocumentInfo): boolean {
    return (
      this.permissionsService.currentUserCan(
        PermissionAction.Delete,
        PermissionType.Document
      ) && this.permissionsService.currentUserOwnsObject(document as any)
    )
  }

  ignore(pair: DocumentDuplicate) {
    this.busyId.set(pair.id)
    this.duplicateService
      .ignore(pair.id)
      .pipe(first())
      .subscribe({
        next: () => {
          this.busyId.set(null)
          this.toastService.showInfo($localize`Duplicate ignored.`)
          this.reload()
        },
        error: (error) => {
          this.busyId.set(null)
          this.toastService.showError(
            $localize`Error ignoring duplicate.`,
            error
          )
        },
      })
  }

  delete(pair: DocumentDuplicate, document: DuplicateDocumentInfo) {
    const modal = this.modalService.open(ConfirmDialogComponent, {
      backdrop: 'static',
    })
    const dialog = modal.componentInstance as ConfirmDialogComponent
    dialog.title = $localize`Delete duplicate document`
    dialog.messageBold = $localize`Move "${document.title}" (#${document.id}) to the trash?`
    dialog.message = $localize`The other document is kept. Documents in the trash can be restored.`
    dialog.btnClass = 'btn-danger'
    dialog.btnCaption = $localize`Move to trash`
    dialog.confirmClicked.pipe(first()).subscribe(() => {
      dialog.buttonsEnabled = false
      this.busyId.set(pair.id)
      this.duplicateService
        .deleteDocument(pair.id, document.id)
        .pipe(first())
        .subscribe({
          next: () => {
            modal.close()
            this.busyId.set(null)
            this.toastService.showInfo(
              $localize`Moved "${document.title}" to the trash.`
            )
            this.reload()
          },
          error: (error) => {
            dialog.buttonsEnabled = true
            this.busyId.set(null)
            this.toastService.showError(
              $localize`Error deleting document.`,
              error
            )
          },
        })
    })
  }
}
