import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import { provideHttpClientTesting } from '@angular/common/http/testing'
import { ComponentFixture, TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap'
import { allIcons, NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { of, throwError } from 'rxjs'
import {
  BulkUserImportResult,
  UserService,
} from 'src/app/services/rest/user.service'
import { ToastService } from 'src/app/services/toast.service'
import { BulkUserImportDialogComponent } from './bulk-user-import-dialog.component'

describe('BulkUserImportDialogComponent', () => {
  let component: BulkUserImportDialogComponent
  let fixture: ComponentFixture<BulkUserImportDialogComponent>
  let userService: UserService
  let toastService: ToastService

  const file = new File(['username\nalice'], 'users.csv', { type: 'text/csv' })

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        BulkUserImportDialogComponent,
        NgxBootstrapIconsModule.pick(allIcons),
      ],
      providers: [
        NgbActiveModal,
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(BulkUserImportDialogComponent)
    component = fixture.componentInstance
    userService = TestBed.inject(UserService)
    toastService = TestBed.inject(ToastService)
    fixture.detectChanges()
  })

  it('should explain the file format with a help tip', () => {
    fixture.detectChanges()
    expect(
      fixture.debugElement.query(By.css('pngx-help-tip.file-help'))
    ).not.toBeNull()
    expect(component.help).toContain('username')
  })

  it('should select a file from the input', () => {
    const event = {
      target: { files: [file] },
    } as unknown as Event
    component.onFileSelected(event)
    expect(component.selectedFile()).toBe(file)
  })

  it('should not submit without a file', () => {
    const spy = jest.spyOn(userService, 'bulkCreate')
    component.submit()
    expect(spy).not.toHaveBeenCalled()
  })

  it('should submit the file, store the result and emit on success', () => {
    const result: BulkUserImportResult = {
      created: 2,
      failed: 0,
      results: [
        {
          row: 2,
          username: 'alice',
          status: 'created',
          generated_password: 'secret123',
        },
        {
          row: 3,
          username: 'bob',
          status: 'created',
          generated_password: null,
        },
      ],
    }
    jest.spyOn(userService, 'bulkCreate').mockReturnValue(of(result))
    const emitSpy = jest.spyOn(component.succeeded, 'emit')

    component.selectedFile.set(file)
    component.submit()

    expect(component.loading()).toBeFalsy()
    expect(component.result()).toEqual(result)
    expect(emitSpy).toHaveBeenCalledWith(result)
  })

  it('should render the success report in the template', () => {
    const result: BulkUserImportResult = {
      created: 1,
      failed: 1,
      results: [
        {
          row: 2,
          username: 'alice',
          status: 'created',
          generated_password: 'secret123',
        },
        {
          row: 3,
          username: 'dupe',
          status: 'error',
          errors: { username: ['already exists'] },
        },
      ],
    }
    jest.spyOn(userService, 'bulkCreate').mockReturnValue(of(result))
    component.selectedFile.set(file)
    component.submit()
    fixture.detectChanges()

    const text: string = fixture.nativeElement.textContent
    // Summary line + per-row outcomes + the generated password all render
    expect(text).toContain('Created 1 user(s)')
    expect(text).toContain('alice')
    expect(text).toContain('secret123')
    expect(text).toContain('dupe')
    expect(text).toContain('already exists')
    // A "Done" button replaces the Import controls once a result is shown
    const buttons: HTMLButtonElement[] = Array.from(
      fixture.nativeElement.querySelectorAll('.modal-footer button')
    )
    expect(buttons.some((b) => b.textContent.trim() === 'Done')).toBeTruthy()
  })

  it('should not emit succeeded when nothing was created', () => {
    const result: BulkUserImportResult = {
      created: 0,
      failed: 1,
      results: [
        {
          row: 2,
          username: 'dupe',
          status: 'error',
          errors: { username: ['already exists'] },
        },
      ],
    }
    jest.spyOn(userService, 'bulkCreate').mockReturnValue(of(result))
    const emitSpy = jest.spyOn(component.succeeded, 'emit')

    component.selectedFile.set(file)
    component.submit()

    expect(component.result().failed).toEqual(1)
    expect(emitSpy).not.toHaveBeenCalled()
  })

  it('should show an error toast when the request fails', () => {
    jest
      .spyOn(userService, 'bulkCreate')
      .mockReturnValue(throwError(() => new Error('boom')))
    const toastSpy = jest.spyOn(toastService, 'showError')

    component.selectedFile.set(file)
    component.submit()

    expect(component.loading()).toBeFalsy()
    expect(toastSpy).toHaveBeenCalled()
  })

  it('should format row errors into a readable string', () => {
    expect(
      component.errorText({ username: ['already exists'], groups: ['missing'] })
    ).toEqual('username: already exists; groups: missing')
    expect(component.errorText(undefined)).toEqual('')
  })
})
