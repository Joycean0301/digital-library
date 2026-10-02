import { DecimalPipe } from '@angular/common'
import { Component, inject, OnDestroy, OnInit, signal } from '@angular/core'
import { FormsModule } from '@angular/forms'
import { ActivatedRoute, ParamMap, Router } from '@angular/router'
import * as mimeTypeNames from 'mime-names'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { forkJoin, Subject, takeUntil } from 'rxjs'
import {
  AnalyticsBreakdownItem,
  AnalyticsDistribution,
  AnalyticsFilters,
  AnalyticsResponse,
  AnalyticsTimelineItem,
} from 'src/app/data/analytics'
import { Correspondent } from 'src/app/data/correspondent'
import { DocumentType } from 'src/app/data/document-type'
import { FilterRule } from 'src/app/data/filter-rule'
import {
  FILTER_ADDED_FROM,
  FILTER_ADDED_TO,
  FILTER_CORRESPONDENT,
  FILTER_DOCUMENT_TYPE,
  FILTER_HAS_ANY_TAG,
  FILTER_HAS_CORRESPONDENT_ANY,
  FILTER_HAS_DOCUMENT_TYPE_ANY,
  FILTER_HAS_STORAGE_PATH_ANY,
  FILTER_HAS_TAGS_ALL,
  FILTER_HAS_TAGS_ANY,
  FILTER_IS_IN_INBOX,
  FILTER_MIME_TYPE,
} from 'src/app/data/filter-rule-type'
import { StoragePath } from 'src/app/data/storage-path'
import { Tag } from 'src/app/data/tag'
import { DocumentListViewService } from 'src/app/services/document-list-view.service'
import { AnalyticsService } from 'src/app/services/rest/analytics.service'
import { CorrespondentService } from 'src/app/services/rest/correspondent.service'
import { DocumentTypeService } from 'src/app/services/rest/document-type.service'
import { StoragePathService } from 'src/app/services/rest/storage-path.service'
import { TagService } from 'src/app/services/rest/tag.service'
import { SelectComponent } from '../common/input/select/select.component'
import { PageHeaderComponent } from '../common/page-header/page-header.component'
import {
  AnalyticsPieChartComponent,
  AnalyticsPieSlice,
} from './pie-chart/analytics-pie-chart.component'

const QUERY_PARAMS = {
  START: 'added__date__gte',
  END: 'added__date__lte',
  DOCUMENT_TYPES: 'document_type__id__in',
  CORRESPONDENTS: 'correspondent__id__in',
  TAGS: 'tags__id__in',
  STORAGE_PATHS: 'storage_path__id__in',
}

@Component({
  selector: 'pngx-analytics',
  templateUrl: './analytics.component.html',
  styleUrls: ['./analytics.component.scss'],
  imports: [
    DecimalPipe,
    FormsModule,
    NgxBootstrapIconsModule,
    AnalyticsPieChartComponent,
    PageHeaderComponent,
    SelectComponent,
  ],
})
export class AnalyticsComponent implements OnInit, OnDestroy {
  private readonly analyticsService = inject(AnalyticsService)
  private readonly route = inject(ActivatedRoute)
  private readonly router = inject(Router)
  private readonly documentListViewService = inject(DocumentListViewService)
  private readonly documentTypeService = inject(DocumentTypeService)
  private readonly correspondentService = inject(CorrespondentService)
  private readonly tagService = inject(TagService)
  private readonly storagePathService = inject(StoragePathService)
  private readonly destroy$ = new Subject<void>()

  readonly data = signal<AnalyticsResponse>(null)
  readonly loading = signal(false)
  readonly error = signal<string>(null)

  documentTypes: DocumentType[] = []
  correspondents: Correspondent[] = []
  tags: Tag[] = []
  storagePaths: StoragePath[] = []
  appliedFilters: AnalyticsFilters
  draftFilters: AnalyticsFilters = this.defaultFilters()

  readonly presets = [
    { label: $localize`7 days`, days: 7 },
    { label: $localize`30 days`, days: 30 },
    { label: $localize`90 days`, days: 90 },
    { label: $localize`12 months`, days: 365 },
  ]

  readonly documentTypesPieTitle = $localize`Document Types`
  readonly tagsPieTitle = $localize`Tags`
  readonly correspondentsPieTitle = $localize`Correspondents`
  readonly typesCenterLabel = $localize`Types`
  readonly tagsCenterLabel = $localize`Tags`
  readonly correspondentsCenterLabel = $localize`Correspondents`
  readonly otherLabel = $localize`Other`
  readonly noDocumentTypeLabel = $localize`No document type`
  readonly untaggedLabel = $localize`Untagged`
  readonly noCorrespondentLabel = $localize`No correspondent`
  readonly tagDistributionNote = $localize`One document may contribute to more than one tag slice.`

  private readonly piePalette = [
    '#0d6efd',
    '#6f42c1',
    '#198754',
    '#fd7e14',
    '#dc3545',
  ]

  ngOnInit(): void {
    this.loadFilterOptions()
    this.route.queryParamMap
      .pipe(takeUntil(this.destroy$))
      .subscribe((params) => {
        if (!params.has(QUERY_PARAMS.START) || !params.has(QUERY_PARAMS.END)) {
          this.navigateWithFilters(this.defaultFilters(), true)
          return
        }
        this.appliedFilters = this.filtersFromParams(params)
        this.draftFilters = this.cloneFilters(this.appliedFilters)
        this.reload()
      })
  }

  ngOnDestroy(): void {
    this.destroy$.next()
    this.destroy$.complete()
  }

  private loadFilterOptions(): void {
    forkJoin({
      documentTypes: this.documentTypeService.listAll('name'),
      correspondents: this.correspondentService.listAll('name'),
      tags: this.tagService.listAll('name'),
      storagePaths: this.storagePathService.listAll('name'),
    })
      .pipe(takeUntil(this.destroy$))
      .subscribe(({ documentTypes, correspondents, tags, storagePaths }) => {
        this.documentTypes = documentTypes.results
        this.correspondents = correspondents.results
        this.tags = tags.results
        this.storagePaths = storagePaths.results
      })
  }

  private defaultFilters(days = 30): AnalyticsFilters {
    const end = new Date()
    const start = new Date(end)
    start.setDate(start.getDate() - (days - 1))
    return {
      start: this.dateToInputValue(start),
      end: this.dateToInputValue(end),
      documentTypeIds: [],
      correspondentIds: [],
      tagIds: [],
      storagePathIds: [],
    }
  }

  private dateToInputValue(value: Date): string {
    const year = value.getFullYear()
    const month = `${value.getMonth() + 1}`.padStart(2, '0')
    const day = `${value.getDate()}`.padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  private parseIds(params: ParamMap, name: string): number[] {
    return (params.get(name) ?? '')
      .split(',')
      .filter((value) => /^\d+$/.test(value))
      .map(Number)
  }

  private filtersFromParams(params: ParamMap): AnalyticsFilters {
    return {
      start: params.get(QUERY_PARAMS.START),
      end: params.get(QUERY_PARAMS.END),
      documentTypeIds: this.parseIds(params, QUERY_PARAMS.DOCUMENT_TYPES),
      correspondentIds: this.parseIds(params, QUERY_PARAMS.CORRESPONDENTS),
      tagIds: this.parseIds(params, QUERY_PARAMS.TAGS),
      storagePathIds: this.parseIds(params, QUERY_PARAMS.STORAGE_PATHS),
    }
  }

  private cloneFilters(filters: AnalyticsFilters): AnalyticsFilters {
    return {
      ...filters,
      documentTypeIds: [...filters.documentTypeIds],
      correspondentIds: [...filters.correspondentIds],
      tagIds: [...filters.tagIds],
      storagePathIds: [...filters.storagePathIds],
    }
  }

  private navigateWithFilters(filters: AnalyticsFilters, replaceUrl = false) {
    return this.router.navigate([], {
      relativeTo: this.route,
      replaceUrl,
      queryParams: {
        [QUERY_PARAMS.START]: filters.start,
        [QUERY_PARAMS.END]: filters.end,
        [QUERY_PARAMS.DOCUMENT_TYPES]: filters.documentTypeIds.length
          ? filters.documentTypeIds.join(',')
          : null,
        [QUERY_PARAMS.CORRESPONDENTS]: filters.correspondentIds.length
          ? filters.correspondentIds.join(',')
          : null,
        [QUERY_PARAMS.TAGS]: filters.tagIds.length
          ? filters.tagIds.join(',')
          : null,
        [QUERY_PARAMS.STORAGE_PATHS]: filters.storagePathIds.length
          ? filters.storagePathIds.join(',')
          : null,
      },
    })
  }

  applyFilters(): void {
    if (!this.draftFilters.start || !this.draftFilters.end) {
      this.error.set($localize`Choose both a start date and an end date.`)
      return
    }
    if (this.draftFilters.start > this.draftFilters.end) {
      this.error.set($localize`The start date must not be after the end date.`)
      return
    }
    this.error.set(null)
    this.navigateWithFilters(this.draftFilters)
  }

  resetFilters(): void {
    this.navigateWithFilters(this.defaultFilters())
  }

  applyPreset(days: number): void {
    const preset = this.defaultFilters(days)
    this.draftFilters.start = preset.start
    this.draftFilters.end = preset.end
  }

  reload(): void {
    this.loading.set(true)
    this.error.set(null)
    this.analyticsService
      .get(this.appliedFilters)
      .pipe(takeUntil(this.destroy$))
      .subscribe({
        next: (data) => {
          this.data.set(data)
          this.loading.set(false)
        },
        error: () => {
          this.loading.set(false)
          this.error.set(
            $localize`Unable to load analytics. Check the filters and try again.`
          )
        },
      })
  }

  get timelineMaximum(): number {
    return Math.max(
      ...(this.data()?.timeline.map((item) => item.count) ?? [0]),
      1
    )
  }

  get timelineMinimumWidth(): number {
    return Math.max((this.data()?.timeline.length ?? 0) * 32, 640)
  }

  timelineHeight(item: AnalyticsTimelineItem): number {
    return item.count === 0
      ? 0
      : Math.max((item.count / this.timelineMaximum) * 100, 4)
  }

  breakdownWidth(
    item: AnalyticsBreakdownItem,
    items: AnalyticsBreakdownItem[]
  ): number {
    const maximum = Math.max(...items.map((value) => value.count), 1)
    return Math.max((item.count / maximum) * 100, 4)
  }

  get documentTypeSlices(): AnalyticsPieSlice[] {
    return this.distributionSlices(
      this.data()?.distributions?.document_types,
      this.noDocumentTypeLabel
    )
  }

  get tagSlices(): AnalyticsPieSlice[] {
    return this.distributionSlices(
      this.data()?.distributions?.tags,
      this.untaggedLabel,
      true
    )
  }

  get correspondentSlices(): AnalyticsPieSlice[] {
    return this.distributionSlices(
      this.data()?.distributions?.correspondents,
      this.noCorrespondentLabel
    )
  }

  private distributionSlices(
    distribution: AnalyticsDistribution,
    unassignedLabel: string,
    useItemColors = false
  ): AnalyticsPieSlice[] {
    if (!distribution) return []

    const slices: AnalyticsPieSlice[] = distribution.items.map(
      (item, index) => ({
        key: `item-${item.id}`,
        name: item.name,
        count: item.count,
        color:
          useItemColors && item.color
            ? item.color
            : this.piePalette[index % this.piePalette.length],
        kind: 'item',
        item,
      })
    )
    if (distribution.other_count > 0) {
      slices.push({
        key: 'other',
        name: this.otherLabel,
        count: distribution.other_count,
        color: '#6c757d',
        kind: 'other',
      })
    }
    if (distribution.unassigned_count > 0) {
      slices.push({
        key: 'unassigned',
        name: unassignedLabel,
        count: distribution.unassigned_count,
        color: '#adb5bd',
        kind: 'unassigned',
      })
    }
    return slices
  }

  formatTimelineDate(item: AnalyticsTimelineItem): string {
    const [year, month, day] = item.date.split('-').map(Number)
    const date = new Date(year, month - 1, day)
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: this.data()?.period.granularity === 'day' ? 'numeric' : undefined,
      year: this.data()?.period.granularity === 'month' ? 'numeric' : undefined,
    }).format(date)
  }

  formatFileType(item: AnalyticsBreakdownItem): string {
    const mimeType = item.mime_type ?? item.name
    return (
      mimeTypeNames[mimeType]?.extensions?.[0]?.toUpperCase() ??
      mimeTypeNames[mimeType]?.name ??
      mimeType
    )
  }

  private baseDocumentFilters(): FilterRule[] {
    const filters: FilterRule[] = [
      { rule_type: FILTER_ADDED_FROM, value: this.appliedFilters.start },
      { rule_type: FILTER_ADDED_TO, value: this.appliedFilters.end },
    ]
    this.appliedFilters.documentTypeIds.forEach((id) =>
      filters.push({ rule_type: FILTER_HAS_DOCUMENT_TYPE_ANY, value: `${id}` })
    )
    this.appliedFilters.correspondentIds.forEach((id) =>
      filters.push({ rule_type: FILTER_HAS_CORRESPONDENT_ANY, value: `${id}` })
    )
    this.appliedFilters.tagIds.forEach((id) =>
      filters.push({ rule_type: FILTER_HAS_TAGS_ANY, value: `${id}` })
    )
    this.appliedFilters.storagePathIds.forEach((id) =>
      filters.push({ rule_type: FILTER_HAS_STORAGE_PATH_ANY, value: `${id}` })
    )
    return filters
  }

  openDocuments(additionalFilters: FilterRule[] = []): void {
    const url = this.documentListViewService.getQuickFilterUrl([
      ...this.baseDocumentFilters(),
      ...additionalFilters,
    ])
    this.router.navigateByUrl(url)
  }

  openInbox(): void {
    this.openDocuments([{ rule_type: FILTER_IS_IN_INBOX, value: 'true' }])
  }

  openTimelineBucket(item: AnalyticsTimelineItem): void {
    let end = item.date
    if (this.data().period.granularity === 'month') {
      const [year, month] = item.date.split('-').map(Number)
      end = this.dateToInputValue(new Date(year, month, 0))
    }
    const filters = this.baseDocumentFilters().filter(
      (filter) =>
        filter.rule_type !== FILTER_ADDED_FROM &&
        filter.rule_type !== FILTER_ADDED_TO
    )
    const url = this.documentListViewService.getQuickFilterUrl([
      ...filters,
      { rule_type: FILTER_ADDED_FROM, value: item.date },
      { rule_type: FILTER_ADDED_TO, value: end },
    ])
    this.router.navigateByUrl(url)
  }

  openDocumentType(item: AnalyticsBreakdownItem): void {
    this.openDocuments([
      { rule_type: FILTER_DOCUMENT_TYPE, value: `${item.id}` },
    ])
  }

  openCorrespondent(item: AnalyticsBreakdownItem): void {
    this.openDocuments([
      { rule_type: FILTER_CORRESPONDENT, value: `${item.id}` },
    ])
  }

  openDocumentTypeSlice(slice: AnalyticsPieSlice): void {
    if (slice.kind === 'item') {
      this.openDocumentType(slice.item)
    } else if (slice.kind === 'unassigned') {
      this.openDocuments([{ rule_type: FILTER_DOCUMENT_TYPE, value: null }])
    }
  }

  openTagSlice(slice: AnalyticsPieSlice): void {
    if (slice.kind === 'item') {
      this.openDocuments([
        { rule_type: FILTER_HAS_TAGS_ALL, value: `${slice.item.id}` },
      ])
    } else if (slice.kind === 'unassigned') {
      this.openDocuments([{ rule_type: FILTER_HAS_ANY_TAG, value: 'false' }])
    }
  }

  openCorrespondentSlice(slice: AnalyticsPieSlice): void {
    if (slice.kind === 'item') {
      this.openCorrespondent(slice.item)
    } else if (slice.kind === 'unassigned') {
      this.openDocuments([{ rule_type: FILTER_CORRESPONDENT, value: null }])
    }
  }

  openFileType(item: AnalyticsBreakdownItem): void {
    this.openDocuments([{ rule_type: FILTER_MIME_TYPE, value: item.mime_type }])
  }
}
