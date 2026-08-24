import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import { provideHttpClientTesting } from '@angular/common/http/testing'
import { ComponentFixture, TestBed } from '@angular/core/testing'
import { NgbModal } from '@ng-bootstrap/ng-bootstrap'
import { allIcons, NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { of, Subject } from 'rxjs'
import { Document } from 'src/app/data/document'
import { DocumentService } from 'src/app/services/rest/document.service'
import { UserService } from 'src/app/services/rest/user.service'
import { ApprovalQueueComponent } from './approval-queue.component'

const docs: Document[] = [
  { id: 1, title: 'Doc 1', owner: 5 },
  { id: 2, title: 'Doc 2', owner: 6 },
]

describe('ApprovalQueueComponent', () => {
  let component: ApprovalQueueComponent
  let fixture: ComponentFixture<ApprovalQueueComponent>
  let documentService: DocumentService
  let userService: UserService
  let modalService: NgbModal

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ApprovalQueueComponent, NgxBootstrapIconsModule.pick(allIcons)],
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents()

    documentService = TestBed.inject(DocumentService)
    userService = TestBed.inject(UserService)
    modalService = TestBed.inject(NgbModal)
    jest.spyOn(userService, 'listAll').mockReturnValue(
      of({
        count: 1,
        all: [5],
        results: [{ id: 5, username: 'nguyenvana' }],
      })
    )
    jest
      .spyOn(documentService, 'getApprovalQueue')
      .mockReturnValue(of({ count: 2, results: docs }))

    fixture = TestBed.createComponent(ApprovalQueueComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  it('should load the queue on init', () => {
    expect(component.documents().length).toEqual(2)
    expect(component.total()).toEqual(2)
  })

  it('should resolve owner names, falling back to id', () => {
    expect(component.ownerName(docs[0])).toEqual('nguyenvana')
    expect(component.ownerName(docs[1])).toEqual('#6')
  })

  it('should toggle selection', () => {
    component.toggle(docs[0])
    expect(component.isSelected(docs[0])).toBeTruthy()
    component.toggle(docs[0])
    expect(component.isSelected(docs[0])).toBeFalsy()
    component.toggleAll(true)
    expect(component.selected().size).toEqual(2)
  })

  it('should approve selected and reload', () => {
    const approveSpy = jest
      .spyOn(documentService, 'bulkApprove')
      .mockReturnValue(of({}))
    const reloadSpy = jest.spyOn(component, 'reload')
    component.approve([1, 2])
    expect(approveSpy).toHaveBeenCalledWith([1, 2])
    expect(reloadSpy).toHaveBeenCalled()
  })

  it('should open the reject dialog and reject on confirm', () => {
    const confirmed = new Subject<string>()
    const close = jest.fn()
    jest.spyOn(modalService, 'open').mockReturnValue({
      componentInstance: { confirmed, count: 0 },
      close,
    } as any)
    const rejectSpy = jest
      .spyOn(documentService, 'bulkReject')
      .mockReturnValue(of({}))

    component.reject([1])
    confirmed.next('bad content')

    expect(rejectSpy).toHaveBeenCalledWith([1], 'bad content')
    expect(close).toHaveBeenCalled()
  })

  it('should do nothing when approving an empty selection', () => {
    const approveSpy = jest.spyOn(documentService, 'bulkApprove')
    component.approve([])
    expect(approveSpy).not.toHaveBeenCalled()
  })
})
