import { HttpClient } from '@angular/common/http'
import { inject, Injectable, signal } from '@angular/core'
import { Router } from '@angular/router'
import { Observable, tap } from 'rxjs'
import { AppNotification, NotificationKind } from 'src/app/data/notification'
import { Results } from 'src/app/data/results'
import { environment } from 'src/environments/environment'
import { ToastService } from '../toast.service'
import { WebsocketStatusService } from '../websocket-status.service'

/** How many notifications the bell keeps. */
export const NOTIFICATION_PAGE_SIZE = 20

/** The text of a notification, built from its kind. */
export function notificationText(n: AppNotification): string {
  const title = n.document_title
  const actor = n.actor_name ?? $localize`Someone`
  switch (n.kind) {
    case NotificationKind.ApprovalRequested:
      return $localize`${actor}:actor: uploaded "${title}:title:", which needs approval`
    case NotificationKind.DocumentApproved:
      return $localize`Your document "${title}:title:" was approved by ${actor}:actor:`
    case NotificationKind.DocumentRejected:
      return n.reason
        ? $localize`Your document "${title}:title:" was rejected by ${actor}:actor:: ${n.reason}:reason:. It was moved to the trash.`
        : $localize`Your document "${title}:title:" was rejected by ${actor}:actor:. It was moved to the trash.`
    default:
      return title
  }
}

/** Where clicking a notification leads. */
export function notificationLink(n: AppNotification): string {
  switch (n.kind) {
    case NotificationKind.ApprovalRequested:
      return '/approvals'
    case NotificationKind.DocumentRejected:
      return '/trash'
    default:
      return n.document_id && !n.document_in_trash
        ? `/documents/${n.document_id}/details`
        : '/documents'
  }
}

@Injectable({
  providedIn: 'root',
})
export class NotificationService {
  private readonly http = inject(HttpClient)
  private readonly router = inject(Router)
  private readonly toastService = inject(ToastService)
  private readonly websocketStatusService = inject(WebsocketStatusService)
  private readonly baseUrl = `${environment.apiBaseUrl}notifications/`

  readonly notifications = signal<AppNotification[]>([])
  readonly unreadCount = signal(0)

  /** Live notifications pushed through the websocket. */
  readonly received = this.websocketStatusService.onNotification().pipe(
    tap((notification) => {
      this.notifications.update((list) =>
        [notification, ...list.filter((n) => n.id !== notification.id)].slice(
          0,
          NOTIFICATION_PAGE_SIZE
        )
      )
      if (!notification.read_at) {
        this.unreadCount.update((count) => count + 1)
      }
      this.toastService.show({
        content: notificationText(notification),
        delay: 8000,
        actionName: $localize`Open`,
        action: () => this.router.navigateByUrl(notificationLink(notification)),
      })
    })
  )

  reload(): void {
    this.http
      .get<Results<AppNotification>>(this.baseUrl, {
        params: { page: 1, page_size: NOTIFICATION_PAGE_SIZE },
      })
      .subscribe({
        next: (result) => this.notifications.set(result.results),
        error: () => this.notifications.set([]),
      })
    this.refreshUnreadCount()
  }

  refreshUnreadCount(): void {
    this.http.get<{ count: number }>(`${this.baseUrl}unread_count/`).subscribe({
      next: (result) => this.unreadCount.set(result.count),
      error: () => this.unreadCount.set(0),
    })
  }

  markRead(notification: AppNotification): Observable<AppNotification> {
    return this.http
      .post<AppNotification>(`${this.baseUrl}${notification.id}/read/`, {})
      .pipe(
        tap((updated) => {
          if (!notification.read_at) {
            this.unreadCount.update((count) => Math.max(0, count - 1))
          }
          this.notifications.update((list) =>
            list.map((n) => (n.id === updated.id ? updated : n))
          )
        })
      )
  }

  markAllRead(): Observable<{ updated: number }> {
    return this.http
      .post<{ updated: number }>(`${this.baseUrl}read_all/`, {})
      .pipe(
        tap(() => {
          const now = new Date().toISOString()
          this.unreadCount.set(0)
          this.notifications.update((list) =>
            list.map((n) => (n.read_at ? n : { ...n, read_at: now }))
          )
        })
      )
  }
}
