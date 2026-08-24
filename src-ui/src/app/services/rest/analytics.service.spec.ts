import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing'
import { TestBed } from '@angular/core/testing'
import { AnalyticsFilters } from 'src/app/data/analytics'
import { environment } from 'src/environments/environment'
import { AnalyticsService } from './analytics.service'

describe('AnalyticsService', () => {
  let service: AnalyticsService
  let httpTestingController: HttpTestingController

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        AnalyticsService,
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
    service = TestBed.inject(AnalyticsService)
    httpTestingController = TestBed.inject(HttpTestingController)
  })

  afterEach(() => httpTestingController.verify())

  it('should request analytics with date and attribute filters', () => {
    const filters: AnalyticsFilters = {
      start: '2026-07-21',
      end: '2026-08-19',
      documentTypeIds: [1, 2],
      correspondentIds: [3],
      tagIds: [4, 5],
      storagePathIds: [6],
    }

    service.get(filters).subscribe()

    const request = httpTestingController.expectOne(
      (candidate) => candidate.url === `${environment.apiBaseUrl}analytics/`
    )
    expect(request.request.method).toEqual('GET')
    expect(request.request.params.get('added__date__gte')).toEqual('2026-07-21')
    expect(request.request.params.get('added__date__lte')).toEqual('2026-08-19')
    expect(request.request.params.get('document_type__id__in')).toEqual('1,2')
    expect(request.request.params.get('correspondent__id__in')).toEqual('3')
    expect(request.request.params.get('tags__id__in')).toEqual('4,5')
    expect(request.request.params.get('storage_path__id__in')).toEqual('6')
    request.flush({})
  })

  it('should omit empty attribute filters', () => {
    service
      .get({
        start: '2026-07-21',
        end: '2026-08-19',
        documentTypeIds: [],
        correspondentIds: [],
        tagIds: [],
        storagePathIds: [],
      })
      .subscribe()

    const request = httpTestingController.expectOne(
      (candidate) => candidate.url === `${environment.apiBaseUrl}analytics/`
    )
    expect(request.request.params.has('document_type__id__in')).toBeFalsy()
    expect(request.request.params.has('correspondent__id__in')).toBeFalsy()
    expect(request.request.params.has('tags__id__in')).toBeFalsy()
    expect(request.request.params.has('storage_path__id__in')).toBeFalsy()
    request.flush({})
  })
})
