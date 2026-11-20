import { DatePipe } from '@angular/common'
import { Component, DestroyRef, inject, OnInit } from '@angular/core'
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop'
import { Router } from '@angular/router'
import {
  NgbDropdown,
  NgbDropdownModule,
  NgbProgressbarModule,
} from '@ng-bootstrap/ng-bootstrap'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { first, map } from 'rxjs'
import { AppNotification, NotificationKind } from 'src/app/data/notification'
import { DocumentService } from 'src/app/services/rest/document.service'
import {
  notificationLink,
  NotificationService,
  notificationText,
} from 'src/app/services/rest/notification.service'
import { Toast, ToastService } from 'src/app/services/toast.service'
import { ToastComponent } from '../../common/toast/toast.component'

@Component({
  selector: 'pngx-toasts-dropdown',
  templateUrl: './toasts-dropdown.component.html',
  styleUrls: ['./toasts-dropdown.component.scss'],
  imports: [
    ToastComponent,
    DatePipe,
    NgbDropdownModule,
    NgbProgressbarModule,
    NgxBootstrapIconsModule,
  ],
})
export class ToastsDropdownComponent implements OnInit {
  toastService = inject(ToastService)
  notificationService = inject(NotificationService)
  private documentService = inject(DocumentService)
  private router = inject(Router)
  private destroyRef = inject(DestroyRef)

  readonly NotificationKind = NotificationKind

  readonly toasts = toSignal(
    this.toastService.getToasts().pipe(map((toasts) => [...toasts])),
    { initialValue: [] as Toast[] }
  )

  ngOnInit(): void {
    this.notificationService.reload()
    this.notificationService.received
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((notification) => {
        // a new upload waits in the approval queue
        if (notification.kind === NotificationKind.ApprovalRequested) {
          this.documentService.refreshApprovalQueueCount()
        }
      })
  }

  onOpenChange(open: boolean): void {
    this.toastService.suppressPopupToasts = open
  }

  text(notification: AppNotification): string {
    return notificationText(notification)
  }

  open(notification: AppNotification, dropdown?: NgbDropdown): void {
    dropdown?.close()
    if (!notification.read_at) {
      this.notificationService.markRead(notification).pipe(first()).subscribe()
    }
    this.router.navigateByUrl(notificationLink(notification))
  }

  markAllRead(): void {
    this.notificationService.markAllRead().pipe(first()).subscribe()
  }
}
