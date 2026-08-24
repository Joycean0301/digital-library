import { HttpClient, HttpParams } from '@angular/common/http'
import { inject, Injectable } from '@angular/core'
import { Observable } from 'rxjs'
import { AnalyticsFilters, AnalyticsResponse } from 'src/app/data/analytics'
import { environment } from 'src/environments/environment'

@Injectable({
  providedIn: 'root',
})
export class AnalyticsService {
  private readonly http = inject(HttpClient)

  get(filters: AnalyticsFilters): Observable<AnalyticsResponse> {
    let params = new HttpParams()
      .set('added__date__gte', filters.start)
      .set('added__date__lte', filters.end)

    const multiValueFilters = {
      document_type__id__in: filters.documentTypeIds,
      correspondent__id__in: filters.correspondentIds,
      tags__id__in: filters.tagIds,
      storage_path__id__in: filters.storagePathIds,
    }
    Object.entries(multiValueFilters).forEach(([name, values]) => {
      if (values.length) params = params.set(name, values.join(','))
    })

    return this.http.get<AnalyticsResponse>(
      `${environment.apiBaseUrl}analytics/`,
      { params }
    )
  }
}
