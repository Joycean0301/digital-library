import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing'
import { TestBed } from '@angular/core/testing'
import { provideRouter, Router } from '@angular/router'
import { Subject } from 'rxjs'
import { AppNotification, NotificationKind } from 'src/app/data/notification'
import { environment } from 'src/environments/environment'
import { ToastService } from '../toast.service'
import { WebsocketStatusService } from '../websocket-status.service'
import {
  notificationLink,
  NotificationService,
  notificationText,
} from './notification.service'

const base = `${environment.apiBaseUrl}notifications/`

function notification(
  id: number,
  kind: NotificationKind,
  extra: Partial<AppNotification> = {}
): AppNotification {
  return {
    id,
    kind,
    document_id: 10 + id,
    document_title: `Tài liệu ${id}`,
    document_in_trash: false,
    actor_name: 'An',
    reason: '',
    created: '2026-11-20T10:00:00Z',
    read_at: null,
    ...extra,
  }
}

describe('NotificationService', () => {
  let service: NotificationService
  let http: HttpTestingController
  let pushed: Subject<AppNotification>

  beforeEach(() => {
    pushed = new Subject()
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        {
          provide: WebsocketStatusService,
          useValue: { onNotification: () => pushed.asObservable() },
        },
      ],
    })
    service = TestBed.inject(NotificationService)
    http = TestBed.inject(HttpTestingController)
  })

  afterEach(() => http.verify())

  it('builds texts and links per kind', () => {
    const request = notification(1, NotificationKind.ApprovalRequested)
    expect(notificationText(request)).toContain('An')
    expect(notificationText(request)).toContain('Tài liệu 1')
    expect(notificationLink(request)).toBe('/approvals')

    const approved = notification(2, NotificationKind.DocumentApproved)
    expect(notificationText(approved)).toContain('approved')
    expect(notificationLink(approved)).toBe('/documents/12/details')
    expect(notificationLink({ ...approved, document_in_trash: true })).toBe(
      '/documents'
    )

    const rejected = notification(3, NotificationKind.DocumentRejected, {
      reason: 'Thiếu chữ ký',
    })
    expect(notificationText(rejected)).toContain('Thiếu chữ ký')
    expect(notificationText(rejected)).toContain('trash')
    expect(
      notificationText({ ...rejected, reason: '', actor_name: null })
    ).toContain('Someone')
    expect(notificationLink(rejected)).toBe('/trash')
  })

  it('reloads the list and the unread count', () => {
    service.reload()
    http
      .expectOne(`${base}?page=1&page_size=20`)
      .flush({
        count: 1,
        results: [notification(1, NotificationKind.DocumentApproved)],
      })
    http.expectOne(`${base}unread_count/`).flush({ count: 1 })
    expect(service.notifications()).toHaveLength(1)
    expect(service.unreadCount()).toBe(1)
  })

  it('falls back to empty on errors', () => {
    service.notifications.set([
      notification(1, NotificationKind.DocumentApproved),
    ])
    service.unreadCount.set(3)
    service.reload()
    http
      .expectOne(`${base}?page=1&page_size=20`)
      .flush('x', { status: 500, statusText: 'x' })
    http
      .expectOne(`${base}unread_count/`)
      .flush('x', { status: 500, statusText: 'x' })
    expect(service.notifications()).toEqual([])
    expect(service.unreadCount()).toBe(0)
  })

  it('marks one and all as read', () => {
    const first = notification(1, NotificationKind.DocumentApproved)
    const second = notification(2, NotificationKind.DocumentApproved)
    service.notifications.set([first, second])
    service.unreadCount.set(2)

    service.markRead(first).subscribe()
    http
      .expectOne(`${base}1/read/`)
      .flush({ ...first, read_at: '2026-11-20T11:00:00Z' })
    expect(service.unreadCount()).toBe(1)
    expect(service.notifications()[0].read_at).toBeTruthy()

    service.markAllRead().subscribe()
    http.expectOne(`${base}read_all/`).flush({ updated: 1 })
    expect(service.unreadCount()).toBe(0)
    expect(service.notifications().every((n) => n.read_at)).toBe(true)
  })

  it('adds pushed notifications and shows a toast that opens them', () => {
    const toastSpy = jest.spyOn(TestBed.inject(ToastService), 'show')
    const navigate = jest
      .spyOn(TestBed.inject(Router), 'navigateByUrl')
      .mockResolvedValue(true)
    service.notifications.set([
      notification(1, NotificationKind.DocumentApproved),
    ])
    const subscription = service.received.subscribe()

    pushed.next(notification(2, NotificationKind.ApprovalRequested))
    expect(service.notifications().map((n) => n.id)).toEqual([2, 1])
    expect(service.unreadCount()).toBe(1)
    const toast = toastSpy.mock.calls[0][0]
    expect(toast.content).toContain('Tài liệu 2')
    toast.action()
    expect(navigate).toHaveBeenCalledWith('/approvals')

    // an already read one does not change the count
    pushed.next(
      notification(3, NotificationKind.DocumentApproved, { read_at: 'x' })
    )
    expect(service.unreadCount()).toBe(1)
    subscription.unsubscribe()
  })
})
