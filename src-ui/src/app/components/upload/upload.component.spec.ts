import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import { provideHttpClientTesting } from '@angular/common/http/testing'
import { ComponentFixture, TestBed } from '@angular/core/testing'
import { By } from '@angular/platform-browser'
import { provideRouter } from '@angular/router'
import { NgxBootstrapIconsModule, allIcons } from 'ngx-bootstrap-icons'
import { provideUiTour } from 'ngx-ui-tour-ng-bootstrap'
import { of, throwError } from 'rxjs'
import { BulkUploadRow } from 'src/app/data/bulk-upload'
import { PermissionsService } from 'src/app/services/permissions.service'
import { BulkUploadService } from 'src/app/services/rest/bulk-upload.service'
import { ToastService } from 'src/app/services/toast.service'
import { UploadDocumentsService } from 'src/app/services/upload-documents.service'
import {
  UploadComponent,
  UploadTab,
  matchRowsToFiles,
  relativePathInFolder,
} from './upload.component'

jest.mock('file-saver', () => ({ saveAs: jest.fn() }))
import { saveAs } from 'file-saver'

function folderFile(relativePath: string): File {
  const name = relativePath.split('/').pop()
  const file = new File(['x'], name, { type: 'application/pdf' })
  Object.defineProperty(file, 'webkitRelativePath', { value: relativePath })
  return file
}

function row(overrides: Partial<BulkUploadRow>): BulkUploadRow {
  return {
    row: 2,
    path: '',
    title: null,
    correspondent: null,
    correspondent_name: null,
    document_type: null,
    document_type_name: null,
    tags: [],
    tag_names: [],
    created: null,
    archive_serial_number: null,
    note: null,
    parent: null,
    parent_title: null,
    citation: null,
    custom_fields: {},
    custom_field_names: [],
    view_users: null,
    view_groups: null,
    change_users: null,
    change_groups: null,
    permission_names: [],
    errors: [],
    ...overrides,
  }
}

describe('matchRowsToFiles', () => {
  const files = [
    folderFile('Ho_so/hop-dong/vb001.pdf'),
    folderFile('Ho_so/vb002.pdf'),
    folderFile('Ho_so/a/trung.pdf'),
    folderFile('Ho_so/b/trung.pdf'),
  ]

  it('computes the path inside the selected folder', () => {
    expect(relativePathInFolder(files[0])).toEqual('hop-dong/vb001.pdf')
    expect(relativePathInFolder(new File([''], 'loose.pdf'))).toEqual(
      'loose.pdf'
    )
  })

  it('matches relative paths, paths with the folder name and backslashes', () => {
    const result = matchRowsToFiles(
      [
        row({ row: 2, path: 'hop-dong/vb001.pdf' }),
        row({ row: 3, path: 'Ho_so\\vb002.pdf' }),
      ],
      files
    )
    expect(result[0].file).toBe(files[0])
    expect(result[0].errors).toEqual([])
    expect(result[1].file).toBe(files[1])
  })

  it('matches a unique bare file name, case-insensitively', () => {
    const result = matchRowsToFiles([row({ path: 'VB001.PDF' })], files)
    expect(result[0].file).toBe(files[0])
  })

  it('reports ambiguous, missing and reused files', () => {
    const result = matchRowsToFiles(
      [
        row({ row: 2, path: 'trung.pdf' }),
        row({ row: 3, path: 'khong-co.pdf' }),
        row({ row: 4, path: 'vb002.pdf' }),
        row({ row: 5, path: 'vb002.pdf' }),
      ],
      files
    )
    expect(result[0].file).toBeNull()
    expect(result[0].errors[0]).toContain('trung.pdf')
    expect(result[1].file).toBeNull()
    expect(result[1].errors[0]).toContain('khong-co.pdf')
    expect(result[2].file).toBe(files[1])
    expect(result[3].file).toBeNull()
    expect(result[3].errors).toHaveLength(1)
  })

  it('keeps the sheet errors and never uploads such rows', () => {
    const result = matchRowsToFiles(
      [row({ path: 'vb002.pdf', errors: ['Unknown tag: x'] })],
      files
    )
    expect(result[0].file).toBeNull()
    expect(result[0].errors).toEqual(['Unknown tag: x'])
  })
})

describe('UploadComponent', () => {
  let component: UploadComponent
  let fixture: ComponentFixture<UploadComponent>
  let bulkUploadService: BulkUploadService
  let uploadDocumentsService: UploadDocumentsService
  let toastService: ToastService

  const files = [
    folderFile('Ho_so/hop-dong/vb001.pdf'),
    folderFile('Ho_so/vb002.pdf'),
  ]

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [UploadComponent, NgxBootstrapIconsModule.pick(allIcons)],
      providers: [
        provideRouter([]),
        provideUiTour(),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
    jest
      .spyOn(TestBed.inject(PermissionsService), 'currentUserCan')
      .mockReturnValue(true)
    bulkUploadService = TestBed.inject(BulkUploadService)
    uploadDocumentsService = TestBed.inject(UploadDocumentsService)
    toastService = TestBed.inject(ToastService)
    fixture = TestBed.createComponent(UploadComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  function clickTab(selector: string) {
    fixture.debugElement.query(By.css(selector)).nativeElement.click()
    fixture.detectChanges()
  }

  function openBulkTab() {
    clickTab('a.tab-bulk')
  }

  function select(selector: string, selected: File[]) {
    const input = fixture.debugElement.query(By.css(selector)).nativeElement
    Object.defineProperty(input, 'files', {
      value: selected,
      configurable: true,
    })
    input.dispatchEvent(new Event('change'))
    fixture.detectChanges()
  }

  it('switches tabs on the first click', () => {
    openBulkTab()
    expect(component.activeTab()).toBe(UploadTab.Bulk)
    expect(fixture.debugElement.query(By.css('.bulk-upload'))).not.toBeNull()
    expect(fixture.debugElement.query(By.css('.single-upload'))).toBeNull()

    clickTab('a.tab-single')
    expect(component.activeTab()).toBe(UploadTab.Single)
    expect(fixture.debugElement.query(By.css('.single-upload'))).not.toBeNull()
    expect(fixture.debugElement.query(By.css('.bulk-upload'))).toBeNull()
  })

  it('shows the single upload widget first', () => {
    expect(
      fixture.debugElement.query(By.css('pngx-upload-file-widget'))
    ).not.toBeNull()
    expect(fixture.debugElement.query(By.css('.bulk-upload'))).toBeNull()
    expect(
      fixture.debugElement.query(By.css('.single-permission-note'))
    ).not.toBeNull()
  })

  it('shows "only the uploader" for a row without permissions', () => {
    openBulkTab()
    component.matchedRows.set([
      { row: row({ path: 'a.pdf' }), file: files[0], errors: [] },
    ])
    fixture.detectChanges()
    expect(
      fixture.debugElement.query(By.css('.permission-info')).nativeElement
        .textContent
    ).toContain('Only the uploader can view')
  })

  it('downloads the template', () => {
    jest
      .spyOn(bulkUploadService, 'downloadTemplate')
      .mockReturnValue(of(new Blob()))
    openBulkTab()
    fixture.debugElement
      .query(By.css('.download-template'))
      .nativeElement.click()
    expect(saveAs).toHaveBeenCalledWith(expect.any(Blob), 'template.xlsx')
    expect(component.downloadingTemplate()).toBe(false)
  })

  it('shows an error if the template download fails', () => {
    jest
      .spyOn(bulkUploadService, 'downloadTemplate')
      .mockReturnValue(throwError(() => new Error('nope')))
    const toastSpy = jest.spyOn(toastService, 'showError')
    component.downloadTemplate()
    expect(toastSpy).toHaveBeenCalled()
    expect(component.downloadingTemplate()).toBe(false)
  })

  it('checks the sheet against the folder and uploads only valid rows', () => {
    openBulkTab()
    select('.folder-input', files)
    expect(component.folderName()).toEqual('Ho_so')
    expect(
      fixture.debugElement.query(By.css('.folder-summary')).nativeElement
        .textContent
    ).toContain('2')

    const checkButton = fixture.debugElement.query(
      By.css('.check-rows')
    ).nativeElement
    expect(checkButton.disabled).toBe(true)
    select('.sheet-input', [new File(['x'], 'filled.xlsx')])
    expect(checkButton.disabled).toBe(false)

    jest.spyOn(bulkUploadService, 'parse').mockReturnValue(
      of({
        rows: [
          row({
            row: 2,
            path: 'hop-dong/vb001.pdf',
            title: 'Hợp đồng',
            correspondent: 1,
            document_type: 2,
            tags: [3, 4],
            created: '2024-03-25',
            archive_serial_number: 17,
            note: 'Ghi chú',
            parent: 9,
            parent_title: 'Văn bản gốc',
            citation: { type: 'book', title: 'Hợp đồng' },
            custom_fields: { '5': 'abc' },
            custom_field_names: ['Số hiệu'],
            view_groups: [1],
            permission_names: ['Nhóm xem: nhom1'],
          }),
          row({ row: 3, path: 'khong-co.pdf' }),
        ],
      })
    )
    checkButton.click()
    fixture.detectChanges()
    expect(component.validRows).toHaveLength(1)
    expect(component.invalidCount).toBe(1)
    expect(
      fixture.debugElement.queryAll(By.css('.bulk-rows tbody tr'))
    ).toHaveLength(2)
    const extra = fixture.debugElement.query(By.css('.extra-info')).nativeElement
      .textContent
    expect(extra).toContain('#9 Văn bản gốc')
    expect(extra).toContain('Has a note')
    expect(extra).toContain('Has a citation')
    expect(extra).toContain('Số hiệu')
    expect(extra).toContain('Nhóm xem: nhom1')

    const uploadSpy = jest
      .spyOn(uploadDocumentsService, 'uploadFile')
      .mockImplementation(() => {})
    const infoSpy = jest.spyOn(toastService, 'showInfo')
    fixture.debugElement.query(By.css('.upload-rows')).nativeElement.click()
    expect(uploadSpy).toHaveBeenCalledTimes(1)
    expect(uploadSpy).toHaveBeenCalledWith(files[0], {
      title: 'Hợp đồng',
      correspondent: 1,
      document_type: 2,
      tags: [3, 4],
      created: '2024-03-25',
      archive_serial_number: 17,
      note: 'Ghi chú',
      parent: 9,
      citation: { type: 'book', title: 'Hợp đồng' },
      custom_fields: { '5': 'abc' },
      view_users: undefined,
      view_groups: [1],
      change_users: undefined,
      change_groups: undefined,
    })
    expect(infoSpy).toHaveBeenCalled()

    // no double upload
    component.upload()
    expect(uploadSpy).toHaveBeenCalledTimes(1)

    // choosing another sheet resets the check
    select('.sheet-input', [new File(['y'], 'other.xlsx')])
    expect(component.matchedRows()).toBeNull()
    expect(component.uploaded()).toBe(false)
  })

  it('shows the server message if the sheet cannot be read', () => {
    component.folderFiles.set(files)
    component.sheetFile.set(new File(['x'], 'bad.xlsx'))
    jest
      .spyOn(bulkUploadService, 'parse')
      .mockReturnValue(
        throwError(() => ({ error: { detail: 'Sheet không có cột' } }))
      )
    const toastSpy = jest.spyOn(toastService, 'showError')
    component.check()
    expect(toastSpy).toHaveBeenCalledWith('Sheet không có cột', expect.anything())
    expect(component.checking()).toBe(false)
    expect(component.matchedRows()).toBeNull()
  })

  it('does nothing without a sheet, folder or valid rows', () => {
    const parseSpy = jest.spyOn(bulkUploadService, 'parse')
    component.check()
    expect(parseSpy).not.toHaveBeenCalled()
    const uploadSpy = jest.spyOn(uploadDocumentsService, 'uploadFile')
    component.upload()
    expect(uploadSpy).not.toHaveBeenCalled()
  })
})
