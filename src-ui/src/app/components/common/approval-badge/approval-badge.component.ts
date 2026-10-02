import { Component, Input } from '@angular/core'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { DocumentApprovalStatus } from 'src/app/data/document'

/**
 * Small status pill shown next to a document's title in list/card views so
 * uploaders can tell at a glance which of their documents are still awaiting
 * approval (or were rejected). Renders nothing for approved documents.
 */
@Component({
  selector: 'pngx-approval-badge',
  imports: [NgxBootstrapIconsModule],
  template: `
    @if (status === DocumentApprovalStatus.Pending) {
      <span
        class="badge bg-warning text-dark align-middle"
        title="Tài liệu đang chờ phê duyệt"
        i18n-title
      >
        <i-bs name="clock-history"></i-bs>
        <ng-container i18n>Chờ duyệt</ng-container>
      </span>
    } @else if (status === DocumentApprovalStatus.Rejected) {
      <span
        class="badge bg-danger align-middle"
        title="Tài liệu đã bị từ chối"
        i18n-title
      >
        <i-bs name="x-circle"></i-bs>
        <ng-container i18n>Bị từ chối</ng-container>
      </span>
    }
  `,
})
export class ApprovalBadgeComponent {
  @Input() status: DocumentApprovalStatus | string
  readonly DocumentApprovalStatus = DocumentApprovalStatus
}
