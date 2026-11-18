import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing'
import { TestBed } from '@angular/core/testing'
import { environment } from 'src/environments/environment'
import { BulkUploadService } from './bulk-upload.service'

describe('BulkUploadService', () => {
  let service: BulkUploadService
  let httpTestingController: HttpTestingController

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
    service = TestBed.inject(BulkUploadService)
    httpTestingController = TestBed.inject(HttpTestingController)
  })

  afterEach(() => httpTestingController.verify())

  it('downloads the template as a blob', () => {
    service.downloadTemplate().subscribe()
    const req = httpTestingController.expectOne(
      `${environment.apiBaseUrl}bulk_upload/template/`
    )
    expect(req.request.method).toEqual('GET')
    expect(req.request.responseType).toEqual('blob')
    req.flush(new Blob())
  })

  it('posts the filled sheet for parsing', () => {
    const file = new File(['x'], 'filled.xlsx')
    let result
    service.parse(file).subscribe((r) => (result = r))
    const req = httpTestingController.expectOne(
      `${environment.apiBaseUrl}bulk_upload/parse/`
    )
    expect(req.request.method).toEqual('POST')
    expect((req.request.body as FormData).get('file')).toBeTruthy()
    req.flush({ rows: [] })
    expect(result).toEqual({ rows: [] })
  })
})
