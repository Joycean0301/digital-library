import { Component, EventEmitter, Input, Output, inject } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap'

@Component({
  selector: 'pngx-reject-document-dialog',
  templateUrl: './reject-document-dialog.component.html',
  styleUrls: ['./reject-document-dialog.component.scss'],
  imports: [FormsModule],
})
export class RejectDocumentDialogComponent {
  activeModal = inject(NgbActiveModal)

  @Input() count = 1

  @Output() confirmed = new EventEmitter<string>()

  reason = ''

  confirm(): void {
    const reason = this.reason.trim()
    if (!reason) return
    this.confirmed.emit(reason)
  }
}
