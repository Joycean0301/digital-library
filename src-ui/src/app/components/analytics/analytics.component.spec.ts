import { ComponentFixture, TestBed } from '@angular/core/testing'
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router'
import { allIcons, NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { of, throwError } from 'rxjs'
import { routes } from 'src/app/app-routing.module'
import { AnalyticsResponse } from 'src/app/data/analytics'
import {
  FILTER_ADDED_FROM,
  FILTER_ADDED_TO,
  FILTER_CORRESPONDENT,
  FILTER_DOCUMENT_TYPE,
  FILTER_HAS_ANY_TAG,
  FILTER_HAS_TAGS_ALL,
} from 'src/app/data/filter-rule-type'
import { DocumentListViewService } from 'src/app/services/document-list-view.service'
import {
  PermissionAction,
  PermissionType,
} from 'src/app/services/permissions.service'
import { AnalyticsService } from 'src/app/services/rest/analytics.service'
import { CorrespondentService } from 'src/app/services/rest/correspondent.service'
import { DocumentTypeService } from 'src/app/services/rest/document-type.service'
import { StoragePathService } from 'src/app/services/rest/storage-path.service'
import { TagService } from 'src/app/services/rest/tag.service'
import { AnalyticsComponent } from './analytics.component'

const analyticsResponse: AnalyticsResponse = {
  period: {
    start: '2026-07-21',
    end: '2026-08-19',
    granularity: 'day',
  },
  summary: {
    documents_total: 42,
    documents_inbox: 5,
    document_type_count: 3,
    correspondent_count: 4,
  },
  timeline: [
    { date: '2026-08-18', count: 0 },
    { date: '2026-08-19', count: 7 },
  ],
  breakdowns: {
    document_types: [{ id: 1, name: 'Invoice', count: 20 }],
    correspondents: [{ id: 2, name: 'Acme', count: 15 }],
    file_formats: [
      { name: 'application/pdf', mime_type: 'application/pdf', count: 30 },
    ],
  },
  distributions: {
    document_types: {
      items: [{ id: 1, name: 'Invoice', count: 20 }],
      other_count: 10,
      unassigned_count: 12,
      total_count: 42,
      category_count: 3,
    },
    tags: {
      items: [{ id: 3, name: 'Important', count: 18, color: '#ff0000' }],
      other_count: 8,
      unassigned_count: 6,
      total_count: 32,
      category_count: 5,
    },
    correspondents: {
      items: [{ id: 2, name: 'Acme', count: 15 }],
      other_count: 20,
      unassigned_count: 7,
      total_count: 42,
      category_count: 4,
    },
  },
}

const emptyResults = of({ count: 0, results: [] })

describe('AnalyticsComponent', () => {
  let component: AnalyticsComponent
  let fixture: ComponentFixture<AnalyticsComponent>
  let analyticsService: { get: jest.Mock }
  let router: { navigate: jest.Mock; navigateByUrl: jest.Mock }
  let documentListViewService: { getQuickFilterUrl: jest.Mock }

  beforeEach(async () => {
    analyticsService = { get: jest.fn(() => of(analyticsResponse)) }
    router = {
      navigate: jest.fn(() => Promise.resolve(true)),
      navigateByUrl: jest.fn(() => Promise.resolve(true)),
    }
    documentListViewService = {
      getQuickFilterUrl: jest.fn(() => '/documents?filtered=1'),
    }

    await TestBed.configureTestingModule({
      imports: [AnalyticsComponent, NgxBootstrapIconsModule.pick(allIcons)],
      providers: [
        { provide: AnalyticsService, useValue: analyticsService },
        { provide: Router, useValue: router },
        {
          provide: ActivatedRoute,
          useValue: {
            queryParamMap: of(
              convertToParamMap({
                added__date__gte: '2026-07-21',
                added__date__lte: '2026-08-19',
                document_type__id__in: '1,2',
              })
            ),
          },
        },
        { provide: DocumentListViewService, useValue: documentListViewService },
        {
          provide: DocumentTypeService,
          useValue: { listAll: () => emptyResults },
        },
        {
          provide: CorrespondentService,
          useValue: { listAll: () => emptyResults },
        },
        { provide: TagService, useValue: { listAll: () => emptyResults } },
        {
          provide: StoragePathService,
          useValue: { listAll: () => emptyResults },
        },
      ],
    }).compileComponents()

    fixture = TestBed.createComponent(AnalyticsComponent)
    component = fixture.componentInstance
    fixture.detectChanges()
  })

  it('should restore filters from the URL and render analytics', () => {
    expect(component.appliedFilters.documentTypeIds).toEqual([1, 2])
    expect(analyticsService.get).toHaveBeenCalledWith(component.appliedFilters)
    expect(fixture.nativeElement.textContent).toContain('42')
    expect(fixture.nativeElement.textContent).toContain('Invoice')
    expect(fixture.nativeElement.textContent).toContain('Acme')
    expect(fixture.nativeElement.textContent).toContain('PDF')
  })

  it('should render pie charts between the summary and timeline', () => {
    const summary = fixture.nativeElement.querySelector(
      '[aria-label="Document summary"]'
    )
    const pies = fixture.nativeElement.querySelector('.analytics-pie-charts')
    const timeline = fixture.nativeElement
      .querySelector('#analytics-timeline-title')
      .closest('section')

    expect(pies.textContent).toContain('Document Types')
    expect(pies.textContent).toContain('Tags')
    expect(pies.textContent).toContain('Correspondents')
    expect(
      summary.compareDocumentPosition(pies) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    expect(
      pies.compareDocumentPosition(timeline) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
  })

  it('should apply filters through query parameters', () => {
    component.draftFilters.tagIds = [8, 9]
    component.applyFilters()

    expect(router.navigate).toHaveBeenCalledWith(
      [],
      expect.objectContaining({
        queryParams: expect.objectContaining({ tags__id__in: '8,9' }),
      })
    )
  })

  it('should default to the most recent 30 inclusive days', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 7, 19, 12))

    const filters = (component as any).defaultFilters()

    expect(filters.start).toEqual('2026-07-21')
    expect(filters.end).toEqual('2026-08-19')
    jest.useRealTimers()
  })

  it('should reject a reversed date range before calling the API', () => {
    router.navigate.mockClear()
    component.draftFilters.start = '2026-08-20'
    component.draftFilters.end = '2026-08-19'
    component.applyFilters()

    expect(router.navigate).not.toHaveBeenCalled()
    expect(component.error()).toContain('start date')
  })

  it('should open a breakdown in the filtered documents list', () => {
    component.openDocumentType({ id: 12, name: 'Invoice', count: 5 })

    expect(documentListViewService.getQuickFilterUrl).toHaveBeenCalledWith(
      expect.arrayContaining([
        { rule_type: FILTER_ADDED_FROM, value: '2026-07-21' },
        { rule_type: FILTER_ADDED_TO, value: '2026-08-19' },
        { rule_type: FILTER_DOCUMENT_TYPE, value: '12' },
      ])
    )
    expect(router.navigateByUrl).toHaveBeenCalledWith('/documents?filtered=1')
  })

  it('should open pie slices with exact and unassigned filters', () => {
    component.openTagSlice(component.tagSlices[0])
    expect(documentListViewService.getQuickFilterUrl).toHaveBeenLastCalledWith(
      expect.arrayContaining([{ rule_type: FILTER_HAS_TAGS_ALL, value: '3' }])
    )

    component.openTagSlice(
      component.tagSlices.find((slice) => slice.kind === 'unassigned')
    )
    expect(documentListViewService.getQuickFilterUrl).toHaveBeenLastCalledWith(
      expect.arrayContaining([
        { rule_type: FILTER_HAS_ANY_TAG, value: 'false' },
      ])
    )

    component.openDocumentTypeSlice(
      component.documentTypeSlices.find((slice) => slice.kind === 'unassigned')
    )
    expect(documentListViewService.getQuickFilterUrl).toHaveBeenLastCalledWith(
      expect.arrayContaining([{ rule_type: FILTER_DOCUMENT_TYPE, value: null }])
    )

    component.openCorrespondentSlice(
      component.correspondentSlices.find((slice) => slice.kind === 'unassigned')
    )
    expect(documentListViewService.getQuickFilterUrl).toHaveBeenLastCalledWith(
      expect.arrayContaining([{ rule_type: FILTER_CORRESPONDENT, value: null }])
    )
  })

  it('should show an error when the API fails', () => {
    analyticsService.get.mockReturnValue(throwError(() => new Error('failed')))
    component.reload()
    fixture.detectChanges()

    expect(component.loading()).toBeFalsy()
    expect(fixture.nativeElement.textContent).toContain(
      'Unable to load analytics'
    )
  })

  it('should show an empty state when no documents match', () => {
    component.data.set({
      ...analyticsResponse,
      summary: {
        documents_total: 0,
        documents_inbox: 0,
        document_type_count: 0,
        correspondent_count: 0,
      },
      timeline: [],
      breakdowns: {
        document_types: [],
        correspondents: [],
        file_formats: [],
      },
      distributions: {
        document_types: {
          items: [],
          other_count: 0,
          unassigned_count: 0,
          total_count: 0,
          category_count: 0,
        },
        tags: {
          items: [],
          other_count: 0,
          unassigned_count: 0,
          total_count: 0,
          category_count: 0,
        },
        correspondents: {
          items: [],
          other_count: 0,
          unassigned_count: 0,
          total_count: 0,
          category_count: 0,
        },
      },
    })
    fixture.detectChanges()

    expect(fixture.nativeElement.textContent).toContain(
      'No documents match these filters'
    )
  })

  it('should register a protected analytics route', () => {
    const appFrameRoute = routes.find((route) => route.children)
    const analyticsRoute = appFrameRoute.children.find(
      (route) => route.path === 'analytics'
    )

    expect(analyticsRoute.component).toBe(AnalyticsComponent)
    expect(analyticsRoute.data.requiredPermission).toEqual({
      action: PermissionAction.View,
      type: PermissionType.Document,
    })
  })
})
