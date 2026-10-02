import { DatePipe } from '@angular/common'
import { Component, OnInit, inject, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { NgbModal, NgbPaginationModule } from '@ng-bootstrap/ng-bootstrap'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { first } from 'rxjs'
import { Document } from 'src/app/data/document'
import { DocumentService } from 'src/app/services/rest/document.service'
import { UserService } from 'src/app/services/rest/user.service'
import { ToastService } from 'src/app/services/toast.service'
import { PageHeaderComponent } from '../../common/page-header/page-header.component'
import { PreviewPopupComponent } from '../../common/preview-popup/preview-popup.component'
import { RejectDocumentDialogComponent } from '../../common/reject-document-dialog/reject-document-dialog.component'

@Component({
  selector: 'pngx-approval-queue',
  templateUrl: './approval-queue.component.html',
  styleUrls: ['./approval-queue.component.scss'],
  imports: [
    PageHeaderComponent,
    PreviewPopupComponent,
    FormsModule,
    NgbPaginationModule,
    NgxBootstrapIconsModule,
    DatePipe,
  ],
})
export class ApprovalQueueComponent implements OnInit {
  private documentsService = inject(DocumentService)
  private userService = inject(UserService)
  private toastService = inject(ToastService)
  private modalService = inject(NgbModal)

  readonly documents = signal<Document[]>([])
  readonly selected = signal<Set<number>>(new Set())
  readonly page = signal(1)
  readonly total = signal<number>(0)
  readonly loading = signal(false)
  private ownerNames = new Map<number, string>()

  ngOnInit(): void {
    this.userService.listAll().subscribe((r) => {
      r.results.forEach((u) => this.ownerNames.set(u.id, u.username))
    })
    this.reload()
  }

  reload(): void {
    this.loading.set(true)
    this.documentsService
      .getApprovalQueue(this.page())
      .pipe(first())
      .subscribe({
        next: (r) => {
          this.documents.set(r.results)
          this.total.set(r.count)
          this.selected.set(new Set())
          this.loading.set(false)
        },
        error: (e) => {
          this.loading.set(false)
          this.toastService.showError(
            $localize`Error loading the approval queue`,
            e
          )
        },
      })
  }

  ownerName(document: Document): string {
    return document.owner
      ? (this.ownerNames.get(document.owner) ?? `#${document.owner}`)
      : $localize`(no owner)`
  }

  isSelected(document: Document): boolean {
    return this.selected().has(document.id)
  }

  toggle(document: Document): void {
    const set = new Set(this.selected())
    if (set.has(document.id)) {
      set.delete(document.id)
    } else {
      set.add(document.id)
    }
    this.selected.set(set)
  }

  toggleAll(checked: boolean): void {
    this.selected.set(
      checked ? new Set(this.documents().map((d) => d.id)) : new Set()
    )
  }

  approve(documentIds: number[]): void {
    if (!documentIds.length) return
    this.documentsService
      .bulkApprove(documentIds)
      .pipe(first())
      .subscribe({
        next: () => {
          this.toastService.showInfo(
            $localize`Approved ${documentIds.length} document(s)`
          )
          this.reload()
        },
        error: (e) =>
          this.toastService.showError($localize`Error approving documents`, e),
      })
  }

  reject(documentIds: number[]): void {
    if (!documentIds.length) return
    const modal = this.modalService.open(RejectDocumentDialogComponent, {
      backdrop: 'static',
    })
    modal.componentInstance.count = documentIds.length
    modal.componentInstance.confirmed.pipe(first()).subscribe((reason) => {
      this.documentsService
        .bulkReject(documentIds, reason)
        .pipe(first())
        .subscribe({
          next: () => {
            modal.close()
            this.toastService.showInfo(
              $localize`Rejected ${documentIds.length} document(s)`
            )
            this.reload()
          },
          error: (e) =>
            this.toastService.showError(
              $localize`Error rejecting documents`,
              e
            ),
        })
    })
  }

  get selectedIds(): number[] {
    return Array.from(this.selected())
  }
}
