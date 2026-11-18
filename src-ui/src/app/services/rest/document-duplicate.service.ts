import { HttpClient, HttpParams } from '@angular/common/http'
import { inject, Injectable, signal } from '@angular/core'
import { Observable, tap } from 'rxjs'
import { DocumentDuplicate } from 'src/app/data/document-duplicate'
import { Results } from 'src/app/data/results'
import { environment } from 'src/environments/environment'

@Injectable({
  providedIn: 'root',
})
export class DocumentDuplicateService {
  private readonly http = inject(HttpClient)

  private readonly baseUrl = `${environment.apiBaseUrl}duplicates/`

  /** Pending duplicate pairs visible to the user (sidebar badge). */
  readonly count = signal(0)

  list(page = 1, pageSize = 25): Observable<Results<DocumentDuplicate>> {
    const params = new HttpParams()
      .set('page', page.toString())
      .set('page_size', pageSize.toString())
    return this.http.get<Results<DocumentDuplicate>>(this.baseUrl, { params })
  }

  refreshCount(): void {
    this.http
      .get<{ count: number }>(`${this.baseUrl}count/`)
      .subscribe({
        next: (result) => this.count.set(result.count),
        error: () => this.count.set(0),
      })
  }

  ignore(id: number): Observable<DocumentDuplicate> {
    return this.http
      .post<DocumentDuplicate>(`${this.baseUrl}${id}/ignore/`, {})
      .pipe(tap(() => this.refreshCount()))
  }

  deleteDocument(id: number, documentId: number): Observable<DocumentDuplicate> {
    return this.http
      .post<DocumentDuplicate>(`${this.baseUrl}${id}/delete_document/`, {
        document: documentId,
      })
      .pipe(tap(() => this.refreshCount()))
  }
}
