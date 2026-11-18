import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing'
import { TestBed } from '@angular/core/testing'
import { environment } from 'src/environments/environment'
import { DocumentDuplicateService } from './document-duplicate.service'

const base = `${environment.apiBaseUrl}duplicates/`

describe('DocumentDuplicateService', () => {
  let service: DocumentDuplicateService
  let http: HttpTestingController

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
    service = TestBed.inject(DocumentDuplicateService)
    http = TestBed.inject(HttpTestingController)
  })

  afterEach(() => http.verify())

  it('lists pairs with paging', () => {
    service.list(2, 10).subscribe()
    const req = http.expectOne(`${base}?page=2&page_size=10`)
    expect(req.request.method).toEqual('GET')
    req.flush({ count: 0, results: [] })
  })

  it('lists with filters', () => {
    service.list(1, 100, { id: 7, newDocumentIds: [3, 4] }).subscribe()
    http
      .expectOne(`${base}?page=1&page_size=100&id=7&new_document__id__in=3,4`)
      .flush({ count: 0, results: [] })
  })

  it('refreshes the count and resets it on error', () => {
    service.refreshCount()
    http.expectOne(`${base}count/`).flush({ count: 3 })
    expect(service.count()).toEqual(3)
    service.refreshCount()
    http
      .expectOne(`${base}count/`)
      .flush('no', { status: 403, statusText: 'Forbidden' })
    expect(service.count()).toEqual(0)
  })

  it('ignores a pair and refreshes the count', () => {
    service.ignore(5).subscribe()
    const req = http.expectOne(`${base}5/ignore/`)
    expect(req.request.method).toEqual('POST')
    req.flush({})
    http.expectOne(`${base}count/`).flush({ count: 0 })
  })

  it('deletes one document of a pair and refreshes the count', () => {
    service.deleteDocument(5, 12).subscribe()
    const req = http.expectOne(`${base}5/delete_document/`)
    expect(req.request.body).toEqual({ document: 12 })
    req.flush({})
    http.expectOne(`${base}count/`).flush({ count: 1 })
    expect(service.count()).toEqual(1)
  })
})
