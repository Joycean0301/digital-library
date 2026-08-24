export interface AnalyticsFilters {
  start: string
  end: string
  documentTypeIds: number[]
  correspondentIds: number[]
  tagIds: number[]
  storagePathIds: number[]
}

export interface AnalyticsPeriod {
  start: string
  end: string
  granularity: 'day' | 'month'
}

export interface AnalyticsSummary {
  documents_total: number
  documents_inbox: number
  document_type_count: number
  correspondent_count: number
}

export interface AnalyticsTimelineItem {
  date: string
  count: number
}

export interface AnalyticsBreakdownItem {
  id?: number
  name: string
  count: number
  mime_type?: string
  color?: string
}

export interface AnalyticsDistribution {
  items: AnalyticsBreakdownItem[]
  other_count: number
  unassigned_count: number
  total_count: number
  category_count: number
}

export interface AnalyticsResponse {
  period: AnalyticsPeriod
  summary: AnalyticsSummary
  timeline: AnalyticsTimelineItem[]
  breakdowns: {
    document_types: AnalyticsBreakdownItem[]
    correspondents: AnalyticsBreakdownItem[]
    file_formats: AnalyticsBreakdownItem[]
  }
  distributions: {
    document_types: AnalyticsDistribution
    tags: AnalyticsDistribution
    correspondents: AnalyticsDistribution
  }
}
