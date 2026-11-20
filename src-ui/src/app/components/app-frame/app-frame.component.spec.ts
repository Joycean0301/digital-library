import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop'
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing'
import { ComponentFixture, TestBed } from '@angular/core/testing'
import { FormsModule, ReactiveFormsModule } from '@angular/forms'
import { BrowserModule, By } from '@angular/platform-browser'
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router'
import { RouterTestingModule } from '@angular/router/testing'
import { NgbModal, NgbModalModule, NgbModule } from '@ng-bootstrap/ng-bootstrap'
import { NgxBootstrapIconsModule, allIcons } from 'ngx-bootstrap-icons'
import { provideUiTour } from 'ngx-ui-tour-ng-bootstrap'
import { Subject, of, throwError } from 'rxjs'
import { routes } from 'src/app/app-routing.module'
import { DocumentType } from 'src/app/data/document-type'
import { FILTER_HAS_DOCUMENT_TYPE_ANY } from 'src/app/data/filter-rule-type'
import { SavedView } from 'src/app/data/saved-view'
import { SETTINGS_KEYS } from 'src/app/data/ui-settings'
import { IfPermissionsDirective } from 'src/app/directives/if-permissions.directive'
import { PermissionsGuard } from 'src/app/guards/permissions.guard'
import {
  DjangoMessageLevel,
  DjangoMessagesService,
} from 'src/app/services/django-messages.service'
import { DocumentListViewService } from 'src/app/services/document-list-view.service'
import { OpenDocumentsService } from 'src/app/services/open-documents.service'
import {
  PermissionAction,
  PermissionType,
  PermissionsService,
} from 'src/app/services/permissions.service'
import { DocumentDuplicateService } from 'src/app/services/rest/document-duplicate.service'
import { DocumentTypeService } from 'src/app/services/rest/document-type.service'
import { DocumentService } from 'src/app/services/rest/document.service'
import { RemoteVersionService } from 'src/app/services/rest/remote-version.service'
import { SavedViewService } from 'src/app/services/rest/saved-view.service'
import { SearchService } from 'src/app/services/rest/search.service'
import { SettingsService } from 'src/app/services/settings.service'
import { TasksService } from 'src/app/services/tasks.service'
import { ToastService } from 'src/app/services/toast.service'
import {
  FileStatus,
  WebsocketStatusService,
} from 'src/app/services/websocket-status.service'
import { environment } from 'src/environments/environment'
import { ProfileEditDialogComponent } from '../common/profile-edit-dialog/profile-edit-dialog.component'
import { DocumentDetailComponent } from '../document-detail/document-detail.component'
import { AppFrameComponent } from './app-frame.component'
import { GlobalSearchComponent } from './global-search/global-search.component'

const saved_views = [
  {
    name: 'Saved View 0',
    id: 0,
    show_on_dashboard: true,
    show_in_sidebar: true,
    sort_field: 'name',
    sort_reverse: true,
    filter_rules: [],
  },
  {
    name: 'Saved View 1',
    id: 1,
    show_on_dashboard: false,
    show_in_sidebar: false,
    sort_field: 'name',
    sort_reverse: true,
    filter_rules: [],
  },
  {
    name: 'Saved View 2',
    id: 2,
    show_on_dashboard: true,
    show_in_sidebar: true,
    sort_field: 'name',
    sort_reverse: true,
    filter_rules: [],
  },
  {
    name: 'Saved View 3',
    id: 3,
    show_on_dashboard: true,
    show_in_sidebar: true,
    sort_field: 'name',
    sort_reverse: true,
    filter_rules: [],
  },
]
const document = { id: 2, title: 'Hello world' }

describe('AppFrameComponent', () => {
  let component: AppFrameComponent
  let fixture: ComponentFixture<AppFrameComponent>
  let httpTestingController: HttpTestingController
  let settingsService: SettingsService
  let permissionsService: PermissionsService
  let remoteVersionService: RemoteVersionService
  let toastService: ToastService
  let messagesService: DjangoMessagesService
  let openDocumentsService: OpenDocumentsService
  let router: Router
  let savedViewSpy
  let modalService: NgbModal
  let maybeRefreshSpy
  let tasksService: TasksService

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [
        BrowserModule,
        RouterTestingModule.withRoutes(routes),
        NgbModule,
        FormsModule,
        ReactiveFormsModule,
        DragDropModule,
        NgbModalModule,
        NgxBootstrapIconsModule.pick(allIcons),
        AppFrameComponent,
        IfPermissionsDirective,
        GlobalSearchComponent,
      ],
      providers: [
        SettingsService,
        {
          provide: SavedViewService,
          useValue: {
            reload: (fn: any) => {
              if (fn) {
                fn()
              }
            },
            listAll: () =>
              of({
                all: [saved_views.map((v) => v.id)],
                count: saved_views.length,
                results: saved_views,
              }),
            sidebarViews: saved_views.filter((v) => v.show_in_sidebar),
            getDocumentCount: (view: SavedView) => 5,
            maybeRefreshDocumentCounts: () => {},
          },
        },
        PermissionsService,
        RemoteVersionService,
        IfPermissionsDirective,
        ToastService,
        DjangoMessagesService,
        OpenDocumentsService,
        SearchService,
        NgbModal,
        {
          provide: ActivatedRoute,
          useValue: {
            firstChild: {
              component: DocumentDetailComponent,
            },
            snapshot: {
              firstChild: {
                component: DocumentDetailComponent,
                params: {
                  id: document.id,
                },
              },
            },
          },
        },
        PermissionsGuard,
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        provideUiTour(),
      ],
    }).compileComponents()

    settingsService = TestBed.inject(SettingsService)
    const savedViewService = TestBed.inject(SavedViewService)
    permissionsService = TestBed.inject(PermissionsService)
    remoteVersionService = TestBed.inject(RemoteVersionService)
    toastService = TestBed.inject(ToastService)
    messagesService = TestBed.inject(DjangoMessagesService)
    openDocumentsService = TestBed.inject(OpenDocumentsService)
    modalService = TestBed.inject(NgbModal)
    router = TestBed.inject(Router)
    tasksService = TestBed.inject(TasksService)

    jest
      .spyOn(settingsService, 'displayName', 'get')
      .mockReturnValue('Hello World')
    jest.spyOn(permissionsService, 'currentUserCan').mockReturnValue(true)

    savedViewSpy = jest.spyOn(savedViewService, 'reload')
    maybeRefreshSpy = jest.spyOn(savedViewService, 'maybeRefreshDocumentCounts')

    fixture = TestBed.createComponent(AppFrameComponent)
    component = fixture.componentInstance

    httpTestingController = TestBed.inject(HttpTestingController)

    fixture.detectChanges()
  })

  it('should show the duplicates badge and refresh it after consumption', () => {
    const duplicateService = TestBed.inject(DocumentDuplicateService)
    const websocketStatusService = TestBed.inject(WebsocketStatusService)
    const refreshSpy = jest
      .spyOn(duplicateService, 'refreshCount')
      .mockImplementation(() => {})

    duplicateService.count.set(0)
    fixture.detectChanges()
    expect(
      fixture.debugElement.query(By.css('.duplicates-link'))
    ).not.toBeNull()
    expect(fixture.debugElement.query(By.css('.duplicates-badge'))).toBeNull()

    duplicateService.count.set(3)
    fixture.detectChanges()
    expect(
      fixture.debugElement.query(By.css('.duplicates-badge')).nativeElement
        .textContent
    ).toContain('3')

    // a new component subscribes to consumption events and refreshes the count
    const finished = new Subject<FileStatus>()
    jest
      .spyOn(websocketStatusService, 'onDocumentConsumptionFinished')
      .mockReturnValue(finished)
    fixture.destroy()
    fixture = TestBed.createComponent(AppFrameComponent)
    fixture.detectChanges()
    expect(refreshSpy).toHaveBeenCalledTimes(1)
    finished.next(new FileStatus())
    expect(refreshSpy).toHaveBeenCalledTimes(2)
  })

  it('should show the approval queue badge and refresh it after consumption', () => {
    const documentService = TestBed.inject(DocumentService)
    const websocketStatusService = TestBed.inject(WebsocketStatusService)
    const refreshSpy = jest
      .spyOn(documentService, 'refreshApprovalQueueCount')
      .mockImplementation(() => {})

    documentService.approvalQueueCount.set(0)
    fixture.detectChanges()
    expect(fixture.debugElement.query(By.css('.approvals-badge'))).toBeNull()
    documentService.approvalQueueCount.set(4)
    fixture.detectChanges()
    expect(
      fixture.debugElement.query(By.css('.approvals-badge')).nativeElement
        .textContent
    ).toContain('4')

    const finished = new Subject<FileStatus>()
    jest
      .spyOn(websocketStatusService, 'onDocumentConsumptionFinished')
      .mockReturnValue(finished)
    fixture.destroy()
    fixture = TestBed.createComponent(AppFrameComponent)
    fixture.detectChanges()
    expect(refreshSpy).toHaveBeenCalledTimes(1)
    finished.next(new FileStatus())
    expect(refreshSpy).toHaveBeenCalledTimes(2)
  })

  it('should not load the approval count without approve permission', () => {
    const documentService = TestBed.inject(DocumentService)
    const refreshSpy = jest
      .spyOn(documentService, 'refreshApprovalQueueCount')
      .mockImplementation(() => {})
    jest
      .spyOn(permissionsService, 'currentUserCan')
      .mockImplementation((action) => action !== PermissionAction.Approve)
    fixture.destroy()
    fixture = TestBed.createComponent(AppFrameComponent)
    fixture.detectChanges()
    expect(refreshSpy).not.toHaveBeenCalled()
  })

  it('should initialize the saved view service', () => {
    expect(savedViewSpy).toHaveBeenCalled()
  })

  it('should check for update if enabled', () => {
    const updateCheckSpy = jest.spyOn(remoteVersionService, 'checkForUpdates')
    updateCheckSpy.mockImplementation(() => {
      return of({
        version: 'v100.0',
        update_available: true,
      })
    })
    settingsService.set(SETTINGS_KEYS.UPDATE_CHECKING_ENABLED, true)
    component.ngOnInit()
    expect(updateCheckSpy).toHaveBeenCalled()
    fixture.detectChanges()
    expect(component.appRemoteVersion()?.update_available).toBeTruthy()
  })

  it('should check not for update if disabled', () => {
    const updateCheckSpy = jest.spyOn(remoteVersionService, 'checkForUpdates')
    settingsService.set(SETTINGS_KEYS.UPDATE_CHECKING_ENABLED, false)
    component.ngOnInit()
    fixture.detectChanges()
    expect(updateCheckSpy).not.toHaveBeenCalled()
    expect(fixture.nativeElement.textContent).not.toContain('Update available')
  })

  it('should check for update if was disabled and then enabled', () => {
    const updateCheckSpy = jest.spyOn(remoteVersionService, 'checkForUpdates')
    settingsService.set(SETTINGS_KEYS.UPDATE_CHECKING_ENABLED, false)
    component.setUpdateChecking(true)
    fixture.detectChanges()
    expect(updateCheckSpy).toHaveBeenCalled()
  })

  it('should show error on toggle update checking if store settings fails', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    const toastSpy = jest.spyOn(toastService, 'showError')
    settingsService.set(SETTINGS_KEYS.UPDATE_CHECKING_ENABLED, false)
    component.setUpdateChecking(true)
    httpTestingController
      .expectOne(`${environment.apiBaseUrl}ui_settings/`)
      .flush('error', {
        status: 500,
        statusText: 'error',
      })
    expect(toastSpy).toHaveBeenCalled()
  })

  it('should support toggling slim sidebar and saving', () => {
    jest.useFakeTimers()
    const saveSettingSpy = jest.spyOn(settingsService, 'set')
    settingsService.set(SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED, [])
    expect(component.slimSidebarEnabled).toBeFalsy()
    expect(component.slimSidebarAnimating()).toBeFalsy()
    component.toggleSlimSidebar()
    const requests = httpTestingController.match(
      `${environment.apiBaseUrl}ui_settings/`
    )
    expect(requests).toHaveLength(1)
    expect(requests[0].request.body.settings.slim_sidebar).toBe(true)
    expect(
      requests[0].request.body.settings.attributes_sections_collapsed
    ).toEqual(['attributes'])
    requests[0].flush({ success: true })
    expect(component.slimSidebarAnimating()).toBeTruthy()
    jest.advanceTimersByTime(200)
    expect(component.slimSidebarAnimating()).toBeFalsy()
    expect(component.slimSidebarEnabled).toBeTruthy()
    expect(saveSettingSpy).toHaveBeenCalledWith(
      SETTINGS_KEYS.SLIM_SIDEBAR,
      true
    )
    expect(saveSettingSpy).toHaveBeenCalledWith(
      SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED,
      ['attributes']
    )
    jest.useRealTimers()
  })

  it('should show error on toggle slim sidebar if store settings fails', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    const toastSpy = jest.spyOn(toastService, 'showError')
    component.toggleSlimSidebar()
    httpTestingController
      .match(`${environment.apiBaseUrl}ui_settings/`)[0]
      .flush('error', {
        status: 500,
        statusText: 'error',
      })
    expect(toastSpy).toHaveBeenCalled()
  })

  it('should support collapsible menu', () => {
    const button: HTMLButtonElement = (
      fixture.nativeElement as HTMLDivElement
    ).querySelector('button[data-toggle=collapse]')
    button.dispatchEvent(new MouseEvent('click'))
    expect(component.isMenuCollapsed()).toBeFalsy()
    component.closeMenu()
    expect(component.isMenuCollapsed()).toBeTruthy()
  })

  it('should hide mobile search when scrolling down and show it when scrolling up', () => {
    Object.defineProperty(globalThis, 'innerWidth', {
      value: 767,
    })

    component.ngOnInit()

    Object.defineProperty(globalThis, 'scrollY', {
      configurable: true,
      value: 40,
    })
    component.onWindowScroll()
    expect(component.mobileSearchHidden()).toBe(true)

    Object.defineProperty(globalThis, 'scrollY', {
      configurable: true,
      value: 0,
    })
    component.onWindowScroll()
    expect(component.mobileSearchHidden()).toBe(false)
  })

  it('should keep mobile search visible on desktop scroll or resize', () => {
    Object.defineProperty(globalThis, 'innerWidth', {
      value: 1024,
    })
    component.ngOnInit()
    component.mobileSearchHidden.set(true)

    component.onWindowScroll()

    expect(component.mobileSearchHidden()).toBe(false)

    component.mobileSearchHidden.set(true)
    component.onWindowResize()
  })

  it('should keep mobile search visible while the mobile menu is expanded', () => {
    Object.defineProperty(globalThis, 'innerWidth', {
      value: 767,
    })
    component.ngOnInit()
    component.isMenuCollapsed.set(false)

    Object.defineProperty(globalThis, 'scrollY', {
      configurable: true,
      value: 40,
    })
    component.onWindowScroll()

    expect(component.mobileSearchHidden()).toBe(false)
  })

  it('should support close document & navigate on close current doc', () => {
    const closeSpy = jest.spyOn(openDocumentsService, 'closeDocument')
    closeSpy.mockReturnValue(of(true))
    const routerSpy = jest.spyOn(router, 'navigate')
    component.closeDocument(document)
    expect(closeSpy).toHaveBeenCalledWith(document)
    expect(routerSpy).toHaveBeenCalled()
  })

  it('should support close all documents & navigate on close current doc', () => {
    const closeAllSpy = jest.spyOn(openDocumentsService, 'closeAll')
    closeAllSpy.mockReturnValue(of(true))
    const routerSpy = jest.spyOn(router, 'navigate')
    component.closeAll()
    expect(closeAllSpy).toHaveBeenCalled()
    expect(routerSpy).toHaveBeenCalled()
  })

  it('should close all documents on logout', () => {
    const closeAllSpy = jest.spyOn(openDocumentsService, 'closeAll')
    component.onLogout()
    expect(closeAllSpy).toHaveBeenCalled()
  })

  it('should warn before close if dirty documents', () => {
    jest.spyOn(openDocumentsService, 'hasDirty').mockReturnValue(true)
    expect(component.canDeactivate()).toBeFalsy()
  })

  it('should disable global dropzone on start drag + drop, re-enable after', () => {
    expect(settingsService.globalDropzoneEnabled()).toBeTruthy()
    component.onDragStart(null)
    expect(settingsService.globalDropzoneEnabled()).toBeFalsy()
    component.onDragEnd(null)
    expect(settingsService.globalDropzoneEnabled()).toBeTruthy()
  })

  it('should update saved view sorting on drag + drop, show info', () => {
    const settingsSpy = jest.spyOn(settingsService, 'updateSidebarViewsSort')
    const toastSpy = jest.spyOn(toastService, 'showInfo')
    jest.spyOn(settingsService, 'storeSettings').mockReturnValue(of(true))
    component.onDrop({ previousIndex: 0, currentIndex: 1 } as CdkDragDrop<
      SavedView[]
    >)
    expect(settingsSpy).toHaveBeenCalledWith([
      saved_views[2],
      saved_views[0],
      saved_views[3],
    ])
    expect(toastSpy).toHaveBeenCalled()
  })

  it('should update saved view sorting on drag + drop, show error', () => {
    jest.spyOn(settingsService, 'get').mockImplementation((key) => {
      if (key === SETTINGS_KEYS.SIDEBAR_VIEWS_SORT_ORDER) return []
    })
    fixture.destroy()
    fixture = TestBed.createComponent(AppFrameComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
    const toastSpy = jest.spyOn(toastService, 'showError')
    jest
      .spyOn(settingsService, 'storeSettings')
      .mockReturnValue(throwError(() => new Error('unable to save')))
    component.onDrop({ previousIndex: 0, currentIndex: 2 } as CdkDragDrop<
      SavedView[]
    >)
    expect(toastSpy).toHaveBeenCalled()
  })

  it('should support edit profile', () => {
    const modalSpy = jest.spyOn(modalService, 'open')
    component.editProfile()
    expect(modalSpy).toHaveBeenCalledWith(ProfileEditDialogComponent, {
      backdrop: 'static',
      size: 'xl',
    })
  })

  it('should show toasts for django messages', () => {
    const toastErrorSpy = jest.spyOn(toastService, 'showError')
    const toastInfoSpy = jest.spyOn(toastService, 'showInfo')
    jest.spyOn(messagesService, 'get').mockReturnValue([
      { level: DjangoMessageLevel.WARNING, message: 'Test warning' },
      { level: DjangoMessageLevel.ERROR, message: 'Test error' },
      { level: DjangoMessageLevel.SUCCESS, message: 'Test success' },
      { level: DjangoMessageLevel.INFO, message: 'Test info' },
      { level: DjangoMessageLevel.DEBUG, message: 'Test debug' },
    ])
    component.ngOnInit()
    expect(toastErrorSpy).toHaveBeenCalledTimes(2)
    expect(toastInfoSpy).toHaveBeenCalledTimes(3)
  })

  it('should call maybeRefreshDocumentCounts after saved views reload', () => {
    expect(maybeRefreshSpy).toHaveBeenCalled()
  })

  it('should show analytics in the sidebar with document permission', () => {
    const analyticsLink = Array.from(
      fixture.nativeElement.querySelectorAll(
        'a'
      ) as NodeListOf<HTMLAnchorElement>
    ).find((link) => link.textContent.trim() === 'Analytics')

    expect(analyticsLink).not.toBeNull()
    expect(analyticsLink.textContent).toContain('Analytics')
  })

  it('should hide analytics without document permission', () => {
    jest
      .spyOn(permissionsService, 'currentUserCan')
      .mockImplementation((action, type) => type !== PermissionType.Document)
    fixture.destroy()
    fixture = TestBed.createComponent(AppFrameComponent)
    fixture.detectChanges()

    const analyticsLink = Array.from(
      fixture.nativeElement.querySelectorAll(
        'a'
      ) as NodeListOf<HTMLAnchorElement>
    ).find((link) => link.textContent.trim() === 'Analytics')
    expect(analyticsLink).toBeUndefined()
  })

  it('should show tasks badge for needs-attention tasks', () => {
    jest
      .spyOn(tasksService, 'needsAttentionTasks', 'get')
      .mockReturnValue([{} as any, {} as any])

    fixture.detectChanges()

    expect(fixture.nativeElement.textContent).toContain('Tasks2')
  })

  it('should indicate attributes management availability when any permission is granted', () => {
    jest
      .spyOn(permissionsService, 'currentUserCan')
      .mockImplementation((action, type) => {
        return type === PermissionType.Tag
      })

    expect(component.canManageAttributes).toBe(true)
  })

  it('should indicate attributes management availability for other permission types', () => {
    const canSpy = jest
      .spyOn(permissionsService, 'currentUserCan')
      .mockImplementation((action, type) => {
        return type === PermissionType.Correspondent
      })
    expect(component.canManageAttributes).toBe(true)

    canSpy.mockImplementation((action, type) => {
      return type === PermissionType.DocumentType
    })
    expect(component.canManageAttributes).toBe(true)

    canSpy.mockImplementation((action, type) => {
      return type === PermissionType.StoragePath
    })
    expect(component.canManageAttributes).toBe(false)

    canSpy.mockImplementation((action, type) => {
      return type === PermissionType.CustomField
    })
    expect(component.canManageAttributes).toBe(true)
  })

  it('should toggle attributes sections and stop event bubbling', () => {
    const preventDefault = jest.fn()
    const stopPropagation = jest.fn()
    const setSpy = jest.spyOn(settingsService, 'set')
    jest.spyOn(settingsService, 'storeSettings').mockReturnValue(of(true))

    component.toggleAttributesSections({
      preventDefault,
      stopPropagation,
    } as any)

    expect(preventDefault).toHaveBeenCalled()
    expect(stopPropagation).toHaveBeenCalled()
    expect(setSpy).toHaveBeenCalledWith(
      SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED,
      ['attributes']
    )
  })

  it('should show error when saving slim sidebar setting fails', () => {
    const toastSpy = jest.spyOn(toastService, 'showError')
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest
      .spyOn(settingsService, 'storeSettings')
      .mockReturnValue(throwError(() => new Error('boom')))

    component.slimSidebarEnabled = true

    expect(toastSpy).toHaveBeenCalled()
  })

  it('should show error when saving attributes collapsed setting fails', () => {
    const toastSpy = jest.spyOn(toastService, 'showError')
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest
      .spyOn(settingsService, 'storeSettings')
      .mockReturnValue(throwError(() => new Error('boom')))

    component.attributesSectionsCollapsed = true

    expect(toastSpy).toHaveBeenCalled()
  })

  it('should persist attributes section collapse state', () => {
    const setSpy = jest.spyOn(settingsService, 'set')
    jest.spyOn(settingsService, 'storeSettings').mockReturnValue(of(true))

    component.attributesSectionsCollapsed = true

    expect(setSpy).toHaveBeenCalledWith(
      SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED,
      ['attributes']
    )
  })

  it('should collapse attributes sections when enabling slim sidebar', () => {
    jest.spyOn(settingsService, 'storeSettings').mockReturnValue(of(true))
    settingsService.set(SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED, [])
    settingsService.set(SETTINGS_KEYS.SLIM_SIDEBAR, false)

    component.toggleSlimSidebar()

    expect(component.attributesSectionsCollapsed).toBe(true)
  })

  describe('document categories', () => {
    const types: DocumentType[] = [
      { id: 1, name: 'Hợp đồng', document_count: 12 },
      { id: 2, name: 'Báo cáo', document_count: 0 },
    ]
    let documentTypeService: DocumentTypeService
    let listAllSpy: jest.SpyInstance

    function recreate() {
      fixture.destroy()
      fixture = TestBed.createComponent(AppFrameComponent)
      component = fixture.componentInstance
      fixture.detectChanges()
    }

    beforeEach(() => {
      documentTypeService = TestBed.inject(DocumentTypeService)
      listAllSpy = jest
        .spyOn(documentTypeService, 'listAll')
        .mockReturnValue(
          of({ count: types.length, all: [1, 2], results: types })
        )
      settingsService.set(SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED, [])
      settingsService.set(SETTINGS_KEYS.SLIM_SIDEBAR, false)
    })

    it('lists every document type with its count and a filtered link', () => {
      recreate()
      const links = fixture.debugElement.queryAll(By.css('.document-type-link'))
      expect(links).toHaveLength(2)
      expect(links[0].nativeElement.textContent).toContain('Hợp đồng')
      expect(
        links[0].query(By.css('.document-type-count')).nativeElement.textContent
      ).toContain('12')
      expect(links[0].nativeElement.getAttribute('href')).toContain(
        'document_type__id__in=1'
      )
      expect(links[1].nativeElement.getAttribute('href')).toContain(
        'document_type__id__in=2'
      )
    })

    it('shows a note when there is no document type', () => {
      listAllSpy.mockReturnValue(of({ count: 0, all: [], results: [] }))
      recreate()
      expect(
        fixture.debugElement.query(By.css('.no-document-types'))
      ).not.toBeNull()
    })

    it('is hidden without the document type permission', () => {
      jest
        .spyOn(permissionsService, 'currentUserCan')
        .mockImplementation(
          (action, type) => type !== PermissionType.DocumentType
        )
      recreate()
      expect(
        fixture.debugElement.query(By.css('.document-types-group'))
      ).toBeNull()
      expect(listAllSpy).not.toHaveBeenCalled()
    })

    it('is hidden in the slim sidebar', () => {
      settingsService.set(SETTINGS_KEYS.SLIM_SIDEBAR, true)
      recreate()
      expect(
        fixture.debugElement.query(By.css('.document-types-group'))
      ).toBeNull()
    })

    it('collapses without touching the attributes section', () => {
      jest.spyOn(settingsService, 'storeSettings').mockReturnValue(of(true))
      settingsService.set(SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED, [
        'attributes',
      ])
      recreate()
      const preventDefault = jest.fn()
      component.toggleDocumentTypes({
        preventDefault,
        stopPropagation: jest.fn(),
      } as any)
      expect(preventDefault).toHaveBeenCalled()
      expect(
        settingsService.get(SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED)
      ).toEqual(['attributes', 'document_types'])
      expect(component.documentTypesCollapsed).toBe(true)
      expect(component.attributesSectionsCollapsed).toBe(true)

      // and the other way round
      component.attributesSectionsCollapsed = false
      expect(
        settingsService.get(SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED)
      ).toEqual(['document_types'])

      // the expand button toggles too
      fixture.detectChanges()
      fixture.debugElement
        .query(By.css('.document-types-expand-btn'))
        .nativeElement.click()
      expect(component.documentTypesCollapsed).toBe(false)
    })

    it('shows an error when saving the collapsed state fails', () => {
      const toastSpy = jest.spyOn(toastService, 'showError')
      jest.spyOn(console, 'warn').mockImplementation(() => {})
      jest
        .spyOn(settingsService, 'storeSettings')
        .mockReturnValue(throwError(() => new Error('boom')))
      component.documentTypesCollapsed = true
      expect(toastSpy).toHaveBeenCalled()
    })

    it('marks the type whose filter is active', () => {
      recreate()
      const listViewService = TestBed.inject(DocumentListViewService)
      jest
        .spyOn(router, 'url', 'get')
        .mockReturnValue('/documents?document_type__id__in=1')
      const rulesSpy = jest
        .spyOn(listViewService, 'filterRules', 'get')
        .mockReturnValue([
          { rule_type: FILTER_HAS_DOCUMENT_TYPE_ANY, value: '1' },
        ])
      expect(component.isDocumentTypeActive(types[0])).toBe(true)
      expect(component.isDocumentTypeActive(types[1])).toBe(false)

      // another filter as well: not only this type
      rulesSpy.mockReturnValue([
        { rule_type: FILTER_HAS_DOCUMENT_TYPE_ANY, value: '1' },
        { rule_type: FILTER_HAS_DOCUMENT_TYPE_ANY, value: '2' },
      ])
      expect(component.isDocumentTypeActive(types[0])).toBe(false)

      // another page
      jest.spyOn(router, 'url', 'get').mockReturnValue('/analytics')
      rulesSpy.mockReturnValue([
        { rule_type: FILTER_HAS_DOCUMENT_TYPE_ANY, value: '1' },
      ])
      expect(component.isDocumentTypeActive(types[0])).toBe(false)
    })

    it('reloads after navigation and after an upload', () => {
      const websocketStatusService = TestBed.inject(WebsocketStatusService)
      const finished = new Subject<FileStatus>()
      jest
        .spyOn(websocketStatusService, 'onDocumentConsumptionFinished')
        .mockReturnValue(finished)
      const clearSpy = jest.spyOn(documentTypeService, 'clearCache')
      recreate()
      const calls = listAllSpy.mock.calls.length
      finished.next(new FileStatus())
      expect(clearSpy).toHaveBeenCalled()
      expect(listAllSpy.mock.calls.length).toBe(calls + 1)

      listAllSpy.mockReturnValue(
        of({
          count: 1,
          all: [3],
          results: [{ id: 3, name: 'Mới', document_count: 1 }],
        })
      )
      ;(router.events as Subject<any>).next(new NavigationEnd(1, '/a', '/a'))
      fixture.detectChanges()
      expect(component.documentTypes().map((t) => t.name)).toEqual(['Mới'])
    })

    it('logs a failed load', () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      listAllSpy.mockReturnValue(throwError(() => new Error('x')))
      component.loadDocumentTypes()
      expect(warn).toHaveBeenCalled()
    })
  })

  it('links to the AI assistant demo', () => {
    const link = fixture.debugElement.query(By.css('.assistant-link'))
    expect(link.attributes['routerLink']).toBe('assistant')
    expect(link.nativeElement.textContent).toContain('Demo')
  })

  it('links the user menu to the user guide', () => {
    const link = fixture.nativeElement.querySelector(
      'a.guide-menu-link'
    ) as HTMLAnchorElement
    expect(link.getAttribute('href')).toBe('huong-dan/')
  })
})
