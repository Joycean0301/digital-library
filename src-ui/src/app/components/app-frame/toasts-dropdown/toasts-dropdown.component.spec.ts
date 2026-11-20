import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import { provideHttpClientTesting } from '@angular/common/http/testing'
import { ComponentFixture, TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter, Router } from '@angular/router'
import { allIcons, NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { of, Subject } from 'rxjs'
import { AppNotification, NotificationKind } from 'src/app/data/notification'
import { DocumentService } from 'src/app/services/rest/document.service'
import { NotificationService } from 'src/app/services/rest/notification.service'
import { Toast, ToastService } from 'src/app/services/toast.service'
import { ToastsDropdownComponent } from './toasts-dropdown.component'

const toasts = [
  {
    id: 'abc-123',
    content: 'foo bar',
    delay: 5000,
  },
  {
    id: 'def-123',
    content: 'Error 1 content',
    delay: 5000,
    error: 'Error 1 string',
  },
  {
    id: 'ghi-123',
    content: 'Error 2 content',
    delay: 5000,
    error: {
      url: 'https://example.com',
      status: 500,
      statusText: 'Internal Server Error',
      message: 'Internal server error 500 message',
      error: { detail: 'Error 2 message details' },
    },
  },
]

describe('ToastsDropdownComponent', () => {
  let component: ToastsDropdownComponent
  let fixture: ComponentFixture<ToastsDropdownComponent>
  let toastService: ToastService
  let toastsSubject: Subject<Toast[]>
  let getToastsSpy: jest.SpyInstance

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [
        ToastsDropdownComponent,
        NgxBootstrapIconsModule.pick(allIcons),
      ],
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    }).compileComponents()

    toastService = TestBed.inject(ToastService)
    toastsSubject = new Subject()
    getToastsSpy = jest
      .spyOn(toastService, 'getToasts')
      .mockReturnValue(toastsSubject)

    fixture = TestBed.createComponent(ToastsDropdownComponent)
    component = fixture.componentInstance

    fixture.detectChanges()
  })

  it('should call getToasts and return toasts', () => {
    toastsSubject.next(toasts)
    fixture.detectChanges()

    expect(getToastsSpy).toHaveBeenCalled()
    expect(component.toasts()).toContainEqual({
      id: 'abc-123',
      content: 'foo bar',
      delay: 5000,
    })
  })

  it('should show a toast', () => {
    toastsSubject.next(toasts)
    fixture.detectChanges()

    expect(fixture.nativeElement.textContent).toContain('foo bar')
  })

  it('should toggle suppressPopupToasts', () => {
    fixture.detectChanges()
    toastsSubject.next(toasts)

    const spy = jest.spyOn(toastService, 'suppressPopupToasts', 'set')
    component.onOpenChange(true)
    expect(spy).toHaveBeenCalledWith(true)
  })

  describe('notifications', () => {
    const items: AppNotification[] = [
      {
        id: 1,
        kind: NotificationKind.ApprovalRequested,
        document_id: 5,
        document_title: 'Hợp đồng',
        document_in_trash: false,
        actor_name: 'An',
        reason: '',
        created: '2026-11-20T10:00:00Z',
        read_at: null,
      },
      {
        id: 2,
        kind: NotificationKind.DocumentRejected,
        document_id: 6,
        document_title: 'Báo cáo',
        document_in_trash: true,
        actor_name: 'Bình',
        reason: 'Thiếu chữ ký',
        created: '2026-11-19T10:00:00Z',
        read_at: '2026-11-19T11:00:00Z',
      },
    ]
    let notificationService: NotificationService

    beforeEach(() => {
      notificationService = TestBed.inject(NotificationService)
      notificationService.notifications.set(items)
      notificationService.unreadCount.set(1)
      fixture.detectChanges()
    })

    it('shows the unread badge and the list', () => {
      expect(
        fixture.debugElement.query(By.css('.unread-badge')).nativeElement
          .textContent
      ).toContain('1')
      const rows = fixture.debugElement.queryAll(By.css('.notification-item'))
      expect(rows).toHaveLength(2)
      expect(rows[0].nativeElement.classList).toContain('unread')
      expect(rows[0].nativeElement.textContent).toContain('Hợp đồng')
      expect(rows[1].nativeElement.textContent).toContain('Thiếu chữ ký')
    })

    it('opens a notification and marks it as read', () => {
      const markRead = jest
        .spyOn(notificationService, 'markRead')
        .mockReturnValue(of(items[0]))
      const navigate = jest
        .spyOn(TestBed.inject(Router), 'navigateByUrl')
        .mockResolvedValue(true)
      fixture.debugElement
        .queryAll(By.css('.notification-item'))[0]
        .nativeElement.click()
      expect(markRead).toHaveBeenCalledWith(items[0])
      expect(navigate).toHaveBeenCalledWith('/approvals')

      // already read: only navigates
      markRead.mockClear()
      component.open(items[1])
      expect(markRead).not.toHaveBeenCalled()
      expect(navigate).toHaveBeenLastCalledWith('/trash')
    })

    it('marks all as read', () => {
      const spy = jest
        .spyOn(notificationService, 'markAllRead')
        .mockReturnValue(of({ updated: 1 }))
      fixture.debugElement.query(By.css('.mark-all-read')).nativeElement.click()
      expect(spy).toHaveBeenCalled()
    })

    it('shows an empty state', () => {
      notificationService.notifications.set([])
      notificationService.unreadCount.set(0)
      fixture.detectChanges()
      expect(
        fixture.debugElement.query(By.css('.no-notifications'))
      ).not.toBeNull()
      expect(fixture.debugElement.query(By.css('.unread-badge'))).toBeNull()
    })

    it('refreshes the approval queue badge on a new request', () => {
      const pushed = new Subject<AppNotification>()
      Object.defineProperty(notificationService, 'received', {
        value: pushed.asObservable(),
      })
      jest.spyOn(notificationService, 'reload').mockImplementation(() => {})
      const refresh = jest
        .spyOn(TestBed.inject(DocumentService), 'refreshApprovalQueueCount')
        .mockImplementation(() => {})
      fixture.destroy()
      fixture = TestBed.createComponent(ToastsDropdownComponent)
      fixture.detectChanges()
      pushed.next(items[1])
      expect(refresh).not.toHaveBeenCalled()
      pushed.next(items[0])
      expect(refresh).toHaveBeenCalledTimes(1)
    })
  })
})
