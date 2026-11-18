import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import { provideHttpClientTesting } from '@angular/common/http/testing'
import { ComponentFixture, TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap'
import { saveAs } from 'file-saver'
import { allIcons, NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { of, throwError } from 'rxjs'
import {
  BulkUserCheckResult,
  BulkUserImportResult,
  UserService,
} from 'src/app/services/rest/user.service'
import { ToastService } from 'src/app/services/toast.service'
import { BulkUserImportDialogComponent } from './bulk-user-import-dialog.component'

jest.mock('file-saver', () => ({ saveAs: jest.fn() }))

const checked: BulkUserCheckResult = {
  valid: 1,
  invalid: 1,
  rows: [
    {
      row: 2,
      username: 'an',
      email: 'an@vien69.vn',
      first_name: 'An',
      last_name: 'Nguyễn',
      groups: ['Phòng A'],
      is_staff: true,
      is_superuser: false,
      password: 'generated',
      status: 'ok',
      errors: {},
    },
    {
      row: 3,
      username: 'taken',
      email: '',
      first_name: '',
      last_name: '',
      groups: [],
      is_staff: false,
      is_superuser: false,
      password: 'provided',
      status: 'error',
      errors: { username: ['already exists'], groups: ['missing'] },
    },
  ],
}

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
    expect(component.help).toContain('Kiểm tra')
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
    component.checkResult.set(checked)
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
    component.checkResult.set(checked)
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
    component.checkResult.set(checked)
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
    component.checkResult.set(checked)
    component.submit()

    expect(component.loading()).toBeFalsy()
    expect(toastSpy).toHaveBeenCalled()
  })

  it('should format row errors into a readable string', () => {
    expect(
      component.errorText({ username: ['already exists'], groups: ['missing'] })
    ).toEqual('Username: already exists; Groups: missing')
    expect(component.errorText(undefined)).toEqual('')
  })

  it('should download the template', () => {
    jest
      .spyOn(userService, 'downloadBulkTemplate')
      .mockReturnValue(of(new Blob(['x'])))
    fixture.debugElement
      .query(By.css('.download-template'))
      .nativeElement.click()
    expect(saveAs).toHaveBeenCalledWith(
      expect.any(Blob),
      'template_nguoi_dung.xlsx'
    )
    expect(component.downloadingTemplate()).toBeFalsy()
  })

  it('should show an error when the template download fails', () => {
    jest
      .spyOn(userService, 'downloadBulkTemplate')
      .mockReturnValue(throwError(() => new Error('x')))
    const toastSpy = jest.spyOn(toastService, 'showError')
    component.downloadTemplate()
    expect(toastSpy).toHaveBeenCalled()
    expect(component.downloadingTemplate()).toBeFalsy()
  })

  it('should not create anything before the file was checked', () => {
    const spy = jest.spyOn(userService, 'bulkCreate')
    component.onFileSelected({ target: { files: [file] } } as any)
    fixture.detectChanges()
    const create = fixture.debugElement.query(By.css('.create-users'))
    expect(create.nativeElement.disabled).toBe(true)
    component.submit()
    expect(spy).not.toHaveBeenCalled()
  })

  it('should check the file and show every row', () => {
    const checkSpy = jest
      .spyOn(userService, 'bulkCheck')
      .mockReturnValue(of(checked))
    component.onFileSelected({ target: { files: [file] } } as any)
    fixture.detectChanges()
    fixture.debugElement.query(By.css('.check-file')).nativeElement.click()
    fixture.detectChanges()
    expect(checkSpy).toHaveBeenCalledWith(file)

    const rows = fixture.debugElement.queryAll(By.css('.check-row'))
    expect(rows).toHaveLength(2)
    expect(rows[0].nativeElement.textContent).toContain('Phòng A')
    expect(rows[0].nativeElement.textContent).toContain('Admin')
    expect(rows[1].nativeElement.classList).toContain('table-danger')
    const errors = rows[1].queryAll(By.css('.row-error'))
    expect(errors.map((e) => e.nativeElement.textContent.trim())).toEqual([
      'Username: already exists',
      'Groups: missing',
    ])
    expect(
      fixture.debugElement.query(By.css('.check-summary')).nativeElement
        .textContent
    ).toContain('with errors')

    const create = fixture.debugElement.query(By.css('.create-users'))
    expect(create.nativeElement.disabled).toBe(false)
    expect(create.nativeElement.textContent).toContain('Create 1 account(s)')

    // choosing another file needs a new check
    component.onFileSelected({ target: { files: [file] } } as any)
    fixture.detectChanges()
    expect(fixture.debugElement.query(By.css('.check-row'))).toBeNull()
    expect(create.nativeElement.disabled).toBe(true)
  })

  it('should not enable creating when no row is valid', () => {
    jest
      .spyOn(userService, 'bulkCheck')
      .mockReturnValue(of({ valid: 0, invalid: 1, rows: [checked.rows[1]] }))
    component.selectedFile.set(file)
    component.check()
    fixture.detectChanges()
    expect(
      fixture.debugElement.query(By.css('.create-users')).nativeElement.disabled
    ).toBe(true)
  })

  it('should show an error toast when checking fails', () => {
    jest
      .spyOn(userService, 'bulkCheck')
      .mockReturnValue(throwError(() => new Error('x')))
    const toastSpy = jest.spyOn(toastService, 'showError')
    component.check()
    expect(toastSpy).not.toHaveBeenCalled() // no file yet
    component.selectedFile.set(file)
    component.check()
    expect(toastSpy).toHaveBeenCalled()
    expect(component.checking()).toBeFalsy()
    expect(component.checkResult()).toBeNull()
  })

  it('should keep unknown field names as they are', () => {
    expect(component.fieldLabel('other')).toEqual('other')
    expect(component.errorMessages(undefined)).toEqual([])
  })
})
