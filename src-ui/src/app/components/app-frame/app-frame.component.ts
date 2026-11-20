import {
  CdkDragDrop,
  CdkDragEnd,
  CdkDragStart,
  DragDropModule,
  moveItemInArray,
} from '@angular/cdk/drag-drop'
import { NgClass } from '@angular/common'
import {
  Component,
  DestroyRef,
  HostListener,
  inject,
  OnInit,
  signal,
} from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import {
  ActivatedRoute,
  NavigationEnd,
  Router,
  RouterModule,
  UrlTree,
} from '@angular/router'
import {
  NgbCollapseModule,
  NgbDropdownModule,
  NgbModal,
  NgbNavModule,
  NgbPopoverModule,
} from '@ng-bootstrap/ng-bootstrap'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { TourNgBootstrap } from 'ngx-ui-tour-ng-bootstrap'
import { Observable } from 'rxjs'
import { filter, first } from 'rxjs/operators'
import { Document } from 'src/app/data/document'
import { DocumentType } from 'src/app/data/document-type'
import { FILTER_HAS_DOCUMENT_TYPE_ANY } from 'src/app/data/filter-rule-type'
import { SavedView } from 'src/app/data/saved-view'
import { CollapsibleSection, SETTINGS_KEYS } from 'src/app/data/ui-settings'
import { IfPermissionsDirective } from 'src/app/directives/if-permissions.directive'
import { ComponentCanDeactivate } from 'src/app/guards/dirty-doc.guard'
import { DocumentTitlePipe } from 'src/app/pipes/document-title.pipe'
import {
  DjangoMessageLevel,
  DjangoMessagesService,
} from 'src/app/services/django-messages.service'
import { DocumentListViewService } from 'src/app/services/document-list-view.service'
import { OpenDocumentsService } from 'src/app/services/open-documents.service'
import {
  PermissionAction,
  PermissionsService,
  PermissionType,
} from 'src/app/services/permissions.service'
import { DocumentDuplicateService } from 'src/app/services/rest/document-duplicate.service'
import { DocumentTypeService } from 'src/app/services/rest/document-type.service'
import { DocumentService } from 'src/app/services/rest/document.service'
import {
  AppRemoteVersion,
  RemoteVersionService,
} from 'src/app/services/rest/remote-version.service'
import { SavedViewService } from 'src/app/services/rest/saved-view.service'
import { SettingsService } from 'src/app/services/settings.service'
import { TasksService } from 'src/app/services/tasks.service'
import { ToastService } from 'src/app/services/toast.service'
import { WebsocketStatusService } from 'src/app/services/websocket-status.service'
import { GUIDE_URL } from 'src/app/utils/guide'
import { environment } from 'src/environments/environment'
import { ChatComponent } from '../chat/chat/chat.component'
import { ProfileEditDialogComponent } from '../common/profile-edit-dialog/profile-edit-dialog.component'
import { DocumentDetailComponent } from '../document-detail/document-detail.component'
import { ComponentWithPermissions } from '../with-permissions/with-permissions.component'
import { GlobalSearchComponent } from './global-search/global-search.component'
import { ToastsDropdownComponent } from './toasts-dropdown/toasts-dropdown.component'

const SCROLL_THRESHOLD = 16

@Component({
  selector: 'pngx-app-frame',
  templateUrl: './app-frame.component.html',
  styleUrls: ['./app-frame.component.scss'],
  imports: [
    GlobalSearchComponent,
    DocumentTitlePipe,
    IfPermissionsDirective,
    ToastsDropdownComponent,
    ChatComponent,
    RouterModule,
    NgClass,
    NgbDropdownModule,
    NgbPopoverModule,
    NgbCollapseModule,
    NgbNavModule,
    NgxBootstrapIconsModule,
    DragDropModule,
    TourNgBootstrap,
  ],
})
export class AppFrameComponent
  extends ComponentWithPermissions
  implements OnInit, ComponentCanDeactivate
{
  router = inject(Router)
  private activatedRoute = inject(ActivatedRoute)
  private openDocumentsService = inject(OpenDocumentsService)
  savedViewService = inject(SavedViewService)
  private remoteVersionService = inject(RemoteVersionService)
  settingsService = inject(SettingsService)
  tasksService = inject(TasksService)
  private readonly toastService = inject(ToastService)
  private modalService = inject(NgbModal)
  permissionsService = inject(PermissionsService)
  private djangoMessagesService = inject(DjangoMessagesService)
  duplicateService = inject(DocumentDuplicateService)
  documentService = inject(DocumentService)
  private documentTypeService = inject(DocumentTypeService)
  private documentListViewService = inject(DocumentListViewService)
  private websocketStatusService = inject(WebsocketStatusService)
  private destroyRef = inject(DestroyRef)

  readonly appRemoteVersion = signal<AppRemoteVersion>(null)
  readonly isMenuCollapsed = signal(true)
  readonly slimSidebarAnimating = signal(false)
  readonly mobileSearchHidden = signal(false)
  readonly guideUrl = GUIDE_URL
  /** Sub-items of the "Danh mục tài liệu" group, one per document type. */
  readonly documentTypes = signal<DocumentType[]>([])
  private documentTypeUrls = new Map<number, UrlTree>()
  readonly expandDocumentTypesLabel = $localize`Expand document categories`
  readonly collapseDocumentTypesLabel = $localize`Collapse document categories`
  private lastScrollY: number = 0

  constructor() {
    super()
    const permissionsService = this.permissionsService

    if (
      permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.SavedView
      )
    ) {
      this.savedViewService.reload(() => {
        this.savedViewService.maybeRefreshDocumentCounts()
      })
    }
  }

  ngOnInit(): void {
    this.lastScrollY = window.scrollY

    if (this.settingsService.get(SETTINGS_KEYS.UPDATE_CHECKING_ENABLED)) {
      this.checkForUpdates()
    }
    if (
      this.permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.PaperlessTask
      )
    ) {
      this.tasksService.reload()
    }

    if (
      this.permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.Document
      )
    ) {
      // badge of the "Trùng lặp" item; the duplicate check runs before the
      // consumption is reported as finished, so refresh right after it
      this.duplicateService.refreshCount()
      this.websocketStatusService
        .onDocumentConsumptionFinished()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.duplicateService.refreshCount())
    }

    if (
      this.permissionsService.currentUserCan(
        PermissionAction.Approve,
        PermissionType.Document
      )
    ) {
      // badge of the "Hàng chờ duyệt" item: a new upload may be pending
      this.documentService.refreshApprovalQueueCount()
      this.websocketStatusService
        .onDocumentConsumptionFinished()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.documentService.refreshApprovalQueueCount())
    }

    if (this.canViewDocumentTypes) {
      this.loadDocumentTypes()
      // types added or renamed under "Thuộc tính" show up after navigating
      // (listAll is cached until the type service changes something)
      this.router.events
        .pipe(
          filter((event) => event instanceof NavigationEnd),
          takeUntilDestroyed(this.destroyRef)
        )
        .subscribe(() => this.loadDocumentTypes())
      // counts change after an upload
      this.websocketStatusService
        .onDocumentConsumptionFinished()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(() => {
          this.documentTypeService.clearCache()
          this.loadDocumentTypes()
        })
    }

    this.djangoMessagesService.get().forEach((message) => {
      switch (message.level) {
        case DjangoMessageLevel.ERROR:
        case DjangoMessageLevel.WARNING:
          this.toastService.showError(message.message)
          break
        case DjangoMessageLevel.SUCCESS:
        case DjangoMessageLevel.INFO:
        case DjangoMessageLevel.DEBUG:
          this.toastService.showInfo(message.message)
          break
      }
    })
  }

  toggleSlimSidebar(): void {
    this.slimSidebarAnimating.set(true)
    const slimSidebarEnabled = !this.slimSidebarEnabled
    this.settingsService.set(SETTINGS_KEYS.SLIM_SIDEBAR, slimSidebarEnabled)
    if (slimSidebarEnabled) {
      this.settingsService.set(
        SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED,
        this.collapsedSectionsWith(CollapsibleSection.ATTRIBUTES, true)
      )
    }
    this.settingsService
      .storeSettings()
      .pipe(first())
      .subscribe({
        error: (error) => {
          this.toastService.showError(
            $localize`An error occurred while saving settings.`
          )
          console.warn(error)
        },
      })
    setTimeout(() => {
      this.slimSidebarAnimating.set(false)
    }, 200) // slightly longer than css animation for slim sidebar
  }

  toggleAttributesSections(event?: Event): void {
    event?.preventDefault()
    event?.stopPropagation()
    this.attributesSectionsCollapsed = !this.attributesSectionsCollapsed
  }

  toggleDocumentTypes(event?: Event): void {
    event?.preventDefault()
    event?.stopPropagation()
    this.documentTypesCollapsed = !this.documentTypesCollapsed
  }

  get canViewDocumentTypes(): boolean {
    return (
      this.permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.Document
      ) &&
      this.permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.DocumentType
      )
    )
  }

  loadDocumentTypes(): void {
    this.documentTypeService
      .listAll()
      .pipe(first())
      .subscribe({
        next: (result) => {
          this.documentTypeUrls.clear()
          this.documentTypes.set(result.results)
        },
        error: (error) => console.warn(error),
      })
  }

  /** `/documents` filtered by exactly this document type. */
  documentTypeUrl(type: DocumentType): UrlTree {
    let url = this.documentTypeUrls.get(type.id)
    if (!url) {
      url = this.documentListViewService.getQuickFilterUrl([
        { rule_type: FILTER_HAS_DOCUMENT_TYPE_ANY, value: type.id.toString() },
      ])
      this.documentTypeUrls.set(type.id, url)
    }
    return url
  }

  isDocumentTypeActive(type: DocumentType): boolean {
    if (!this.router.url.startsWith('/documents?')) {
      return false
    }
    const rules = this.documentListViewService.filterRules ?? []
    return (
      rules.length === 1 &&
      rules[0].rule_type === FILTER_HAS_DOCUMENT_TYPE_ANY &&
      rules[0].value === type.id.toString()
    )
  }

  toggleMenuCollapsed(): void {
    this.isMenuCollapsed.set(!this.isMenuCollapsed())
  }

  closeMobileSearch(): void {
    this.mobileSearchHidden.set(false)
  }

  setMobileSearchHidden(hidden: boolean): void {
    this.mobileSearchHidden.set(hidden)
  }

  get versionString(): string {
    this.settingsService.trackChanges()
    return `${environment.appTitle} v${this.settingsService.get(SETTINGS_KEYS.VERSION)}${environment.tag === 'prod' ? '' : ` #${environment.tag}`}`
  }

  get customAppTitle(): string {
    this.settingsService.trackChanges()
    return this.settingsService.get(SETTINGS_KEYS.APP_TITLE)
  }

  get canSaveSettings(): boolean {
    return (
      this.permissionsService.currentUserCan(
        PermissionAction.Change,
        PermissionType.UISettings
      ) &&
      this.permissionsService.currentUserCan(
        PermissionAction.Add,
        PermissionType.UISettings
      )
    )
  }

  get canManageAttributes(): boolean {
    return (
      this.permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.Tag
      ) ||
      this.permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.Correspondent
      ) ||
      this.permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.DocumentType
      ) ||
      this.permissionsService.currentUserCan(
        PermissionAction.View,
        PermissionType.CustomField
      )
    )
  }

  get slimSidebarEnabled(): boolean {
    this.settingsService.trackChanges()
    return this.settingsService.get(SETTINGS_KEYS.SLIM_SIDEBAR)
  }

  set slimSidebarEnabled(enabled: boolean) {
    this.settingsService.set(SETTINGS_KEYS.SLIM_SIDEBAR, enabled)
    this.settingsService
      .storeSettings()
      .pipe(first())
      .subscribe({
        error: (error) => {
          this.toastService.showError(
            $localize`An error occurred while saving settings.`
          )
          console.warn(error)
        },
      })
  }

  get attributesSectionsCollapsed(): boolean {
    return this.isSectionCollapsed(CollapsibleSection.ATTRIBUTES)
  }

  set attributesSectionsCollapsed(collapsed: boolean) {
    this.setSectionCollapsed(CollapsibleSection.ATTRIBUTES, collapsed)
  }

  get documentTypesCollapsed(): boolean {
    return this.isSectionCollapsed(CollapsibleSection.DOCUMENT_TYPES)
  }

  set documentTypesCollapsed(collapsed: boolean) {
    this.setSectionCollapsed(CollapsibleSection.DOCUMENT_TYPES, collapsed)
  }

  private isSectionCollapsed(section: CollapsibleSection): boolean {
    this.settingsService.trackChanges()
    return !!this.settingsService
      .get(SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED)
      ?.includes(section)
  }

  /** The stored collapsed sections, with only `section` changed. */
  private collapsedSectionsWith(
    section: CollapsibleSection,
    collapsed: boolean
  ): CollapsibleSection[] {
    const current: CollapsibleSection[] =
      this.settingsService.get(SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED) ??
      []
    const others = current.filter((s) => s !== section)
    return collapsed ? [...others, section] : others
  }

  private setSectionCollapsed(
    section: CollapsibleSection,
    collapsed: boolean
  ): void {
    this.settingsService.set(
      SETTINGS_KEYS.ATTRIBUTES_SECTIONS_COLLAPSED,
      this.collapsedSectionsWith(section, collapsed)
    )
    this.settingsService
      .storeSettings()
      .pipe(first())
      .subscribe({
        error: (error) => {
          this.toastService.showError(
            $localize`An error occurred while saving settings.`
          )
          console.warn(error)
        },
      })
  }

  get aiEnabled(): boolean {
    this.settingsService.trackChanges()
    return this.settingsService.get(SETTINGS_KEYS.AI_ENABLED)
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    if (!this.isMobileViewport()) {
      this.mobileSearchHidden.set(false)
    }
  }

  @HostListener('window:scroll')
  onWindowScroll(): void {
    const currentScrollY = window.scrollY

    if (!this.isMobileViewport() || this.isMenuCollapsed() === false) {
      this.mobileSearchHidden.set(false)
      this.lastScrollY = currentScrollY
      return
    }

    const delta = currentScrollY - this.lastScrollY

    if (currentScrollY <= 0 || delta < -SCROLL_THRESHOLD) {
      this.mobileSearchHidden.set(false)
    } else if (currentScrollY > SCROLL_THRESHOLD && delta > SCROLL_THRESHOLD) {
      this.mobileSearchHidden.set(true)
    }

    this.lastScrollY = currentScrollY
  }

  private isMobileViewport(): boolean {
    return window.innerWidth < 768
  }

  closeMenu() {
    this.isMenuCollapsed.set(true)
  }

  editProfile() {
    this.modalService.open(ProfileEditDialogComponent, {
      backdrop: 'static',
      size: 'xl',
    })
    this.closeMenu()
  }

  get openDocuments(): Document[] {
    return this.openDocumentsService.getOpenDocuments()
  }

  @HostListener('window:beforeunload')
  canDeactivate(): Observable<boolean> | boolean {
    return !this.openDocumentsService.hasDirty()
  }

  closeDocument(d: Document) {
    this.openDocumentsService
      .closeDocument(d)
      .pipe(first())
      .subscribe((confirmed) => {
        if (confirmed) {
          this.closeMenu()
          let route = this.activatedRoute.snapshot
          while (route.firstChild) {
            route = route.firstChild
          }
          if (
            route.component == DocumentDetailComponent &&
            route.params['id'] == d.id
          ) {
            this.router.navigate([''])
          }
        }
      })
  }

  closeAll() {
    // user may need to confirm losing unsaved changes
    this.openDocumentsService
      .closeAll()
      .pipe(first())
      .subscribe((confirmed) => {
        if (confirmed) {
          this.closeMenu()

          // TODO: is there a better way to do this?
          let route = this.activatedRoute
          while (route.firstChild) {
            route = route.firstChild
          }
          if (route.component === DocumentDetailComponent) {
            this.router.navigate([''])
          }
        }
      })
  }

  onDragStart(event: CdkDragStart) {
    this.settingsService.globalDropzoneEnabled.set(false)
  }

  onDragEnd(event: CdkDragEnd) {
    this.settingsService.globalDropzoneEnabled.set(true)
  }

  onDrop(event: CdkDragDrop<SavedView[]>) {
    const sidebarViews = this.savedViewService.sidebarViews.concat([])
    moveItemInArray(sidebarViews, event.previousIndex, event.currentIndex)

    this.settingsService.updateSidebarViewsSort(sidebarViews).subscribe({
      next: () => {
        this.toastService.showInfo($localize`Sidebar views updated`)
      },
      error: (e) => {
        this.toastService.showError($localize`Error updating sidebar views`, e)
      },
    })
  }

  private checkForUpdates() {
    this.remoteVersionService
      .checkForUpdates()
      .subscribe((appRemoteVersion: AppRemoteVersion) => {
        this.appRemoteVersion.set(appRemoteVersion)
      })
  }

  setUpdateChecking(enable: boolean) {
    this.settingsService.set(SETTINGS_KEYS.UPDATE_CHECKING_ENABLED, enable)
    this.settingsService
      .storeSettings()
      .pipe(first())
      .subscribe({
        error: (error) => {
          this.toastService.showError(
            $localize`An error occurred while saving update checking settings.`
          )
          console.warn(error)
        },
      })
    if (enable) {
      this.checkForUpdates()
    }
  }

  onLogout() {
    this.openDocumentsService.closeAll()
  }

  get showSidebarCounts(): boolean {
    this.settingsService.trackChanges()
    return (
      this.settingsService.get(SETTINGS_KEYS.SIDEBAR_VIEWS_SHOW_COUNT) &&
      !this.settingsService.organizingSidebarSavedViews()
    )
  }
}
