import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import { provideHttpClientTesting } from '@angular/common/http/testing'
import { ComponentFixture, TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
  Router,
} from '@angular/router'
import { NgbModal } from '@ng-bootstrap/ng-bootstrap'
import { allIcons, NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { BehaviorSubject, of, Subject, throwError } from 'rxjs'
import {
  DocumentDuplicate,
  DocumentDuplicateStatus,
} from 'src/app/data/document-duplicate'
import { PermissionsService } from 'src/app/services/permissions.service'
import { DocumentDuplicateService } from 'src/app/services/rest/document-duplicate.service'
import { ToastService } from 'src/app/services/toast.service'
import { DuplicatesComponent } from './duplicates.component'

function pair(id: number, similarity = 91.5): DocumentDuplicate {
  return {
    id,
    similarity,
    status: DocumentDuplicateStatus.Pending,
    created: '2026-11-18T10:00:00Z',
    new_document: {
      id: id * 10 + 1,
      title: `Mới ${id}`,
      created: '2026-11-18',
      added: '2026-11-18T10:00:00Z',
      original_file_name: 'moi.pdf',
      owner: 1,
      owner_username: 'user1',
    },
    existing_document: {
      id: id * 10,
      title: `Cũ ${id}`,
      created: '2026-01-01',
      added: '2026-01-01T10:00:00Z',
      original_file_name: 'cu.pdf',
      owner: 2,
      owner_username: 'user2',
    },
  }
}

describe('DuplicatesComponent', () => {
  let fixture: ComponentFixture<DuplicatesComponent>
  let component: DuplicatesComponent
  let service: DocumentDuplicateService
  let permissionsService: PermissionsService
  let toastService: ToastService
  let modalService: NgbModal

  function create(results: DocumentDuplicate[]) {
    jest
      .spyOn(service, 'list')
      .mockReturnValue(of({ count: results.length, results }))
    fixture = TestBed.createComponent(DuplicatesComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DuplicatesComponent, NgxBootstrapIconsModule.pick(allIcons)],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
    service = TestBed.inject(DocumentDuplicateService)
    permissionsService = TestBed.inject(PermissionsService)
    toastService = TestBed.inject(ToastService)
    modalService = TestBed.inject(NgbModal)
    jest.spyOn(permissionsService, 'currentUserCan').mockReturnValue(true)
    jest
      .spyOn(permissionsService, 'currentUserOwnsObject')
      .mockImplementation((doc: any) => doc.owner === 1)
  })

  it('shows one row per pair: new first, existing after, with %', () => {
    create([pair(1, 97), pair(2, 85)])
    const rows = fixture.debugElement.queryAll(By.css('.duplicate-row'))
    expect(rows).toHaveLength(2)
    const links = rows[0].queryAll(By.css('a.doc-link'))
    expect(links[0].nativeElement.textContent).toContain('Mới 1')
    expect(links[0].nativeElement.getAttribute('href')).toEqual(
      '/documents/11/details'
    )
    expect(links[1].nativeElement.textContent).toContain('Cũ 1')
    expect(links[1].nativeElement.getAttribute('href')).toEqual(
      '/documents/10/details'
    )
    const badge = rows[0].query(By.css('.similarity')).nativeElement
    expect(badge.textContent).toContain('97%')
    expect(badge.classList).toContain('text-bg-danger')
    expect(
      rows[1].query(By.css('.similarity')).nativeElement.classList
    ).toContain('text-bg-warning')
    expect(service.count()).toEqual(2)
  })

  it('shows an empty state', () => {
    create([])
    expect(
      fixture.debugElement.query(By.css('.empty-state')).nativeElement
        .textContent
    ).toContain('No duplicate documents')
  })

  it('ignores a pair', () => {
    create([pair(1)])
    const ignoreSpy = jest.spyOn(service, 'ignore').mockReturnValue(of(pair(1)))
    const infoSpy = jest.spyOn(toastService, 'showInfo')
    const listSpy = jest.spyOn(service, 'list')
    fixture.debugElement.query(By.css('.ignore-pair')).nativeElement.click()
    expect(ignoreSpy).toHaveBeenCalledWith(1)
    expect(infoSpy).toHaveBeenCalled()
    expect(listSpy).toHaveBeenCalledTimes(2)
  })

  it('shows an error when ignoring fails', () => {
    create([pair(1)])
    jest
      .spyOn(service, 'ignore')
      .mockReturnValue(throwError(() => new Error('x')))
    const errorSpy = jest.spyOn(toastService, 'showError')
    component.ignore(pair(1))
    expect(errorSpy).toHaveBeenCalled()
    expect(component.busyId()).toBeNull()
  })

  it('deletes the chosen document after confirmation', () => {
    create([pair(1)])
    const confirmClicked = new Subject<void>()
    const dialog: any = { confirmClicked, buttonsEnabled: true }
    const modalRef: any = { componentInstance: dialog, close: jest.fn() }
    jest.spyOn(modalService, 'open').mockReturnValue(modalRef)
    const deleteSpy = jest
      .spyOn(service, 'deleteDocument')
      .mockReturnValue(of(pair(1)))

    const target = pair(1).new_document
    component.delete(pair(1), target)
    expect(dialog.messageBold).toContain('Mới 1')
    confirmClicked.next()
    expect(deleteSpy).toHaveBeenCalledWith(1, 11)
    expect(modalRef.close).toHaveBeenCalled()
  })

  it('keeps the dialog open when delete fails', () => {
    create([pair(1)])
    const confirmClicked = new Subject<void>()
    const dialog: any = { confirmClicked, buttonsEnabled: true }
    const modalRef: any = { componentInstance: dialog, close: jest.fn() }
    jest.spyOn(modalService, 'open').mockReturnValue(modalRef)
    jest
      .spyOn(service, 'deleteDocument')
      .mockReturnValue(throwError(() => new Error('x')))
    const errorSpy = jest.spyOn(toastService, 'showError')
    component.delete(pair(1), pair(1).existing_document)
    confirmClicked.next()
    expect(errorSpy).toHaveBeenCalled()
    expect(dialog.buttonsEnabled).toBe(true)
    expect(modalRef.close).not.toHaveBeenCalled()
  })

  it('disables deleting a document the user may not delete', () => {
    create([pair(1)])
    fixture.debugElement.query(By.css('.delete-toggle')).nativeElement.click()
    fixture.detectChanges()
    const newItem = document.querySelector('.delete-new') as HTMLButtonElement
    const existingItem = document.querySelector(
      '.delete-existing'
    ) as HTMLButtonElement
    expect(newItem.disabled).toBe(false) // owner 1 = current user
    expect(existingItem.disabled).toBe(true) // owner 2
  })

  it('loads another page', () => {
    create([pair(1)])
    const listSpy = jest.spyOn(service, 'list')
    component.onPageChange(2)
    expect(listSpy).toHaveBeenLastCalledWith(2, 25, {})
  })

  it('shows the case id of each pair', () => {
    create([pair(7)])
    const row = fixture.debugElement.query(By.css('.duplicate-row'))
    expect(row.nativeElement.id).toEqual('duplicate-7')
    expect(row.query(By.css('.case-id')).nativeElement.textContent).toContain(
      '#7'
    )
  })
})

describe('DuplicatesComponent with ?case=', () => {
  let fixture: ComponentFixture<DuplicatesComponent>
  let service: DocumentDuplicateService
  const queryParams = new BehaviorSubject(convertToParamMap({ case: '12' }))

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [DuplicatesComponent, NgxBootstrapIconsModule.pick(allIcons)],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: ActivatedRoute, useValue: { queryParamMap: queryParams } },
      ],
    })
    service = TestBed.inject(DocumentDuplicateService)
    jest.spyOn(service, 'refreshCount').mockImplementation(() => {})
  })

  it('shows only that case and can go back to all', () => {
    const listSpy = jest
      .spyOn(service, 'list')
      .mockReturnValue(of({ count: 1, results: [pair(12)] }))
    fixture = TestBed.createComponent(DuplicatesComponent)
    fixture.detectChanges()
    expect(listSpy).toHaveBeenCalledWith(1, 25, { id: 12 })
    expect(
      fixture.debugElement.query(By.css('.case-filter')).nativeElement
        .textContent
    ).toContain('Showing case #12')
    // the badge keeps counting every case
    expect(service.refreshCount).toHaveBeenCalled()

    const router = TestBed.inject(Router)
    const navigateSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true)
    fixture.debugElement.query(By.css('.show-all')).nativeElement.click()
    expect(navigateSpy).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: {},
      })
    )
  })

  it('says when the case was already handled', () => {
    jest.spyOn(service, 'list').mockReturnValue(of({ count: 0, results: [] }))
    fixture = TestBed.createComponent(DuplicatesComponent)
    fixture.detectChanges()
    expect(
      fixture.debugElement.query(By.css('.case-filter')).nativeElement
        .textContent
    ).toContain('already been handled')
  })
})
