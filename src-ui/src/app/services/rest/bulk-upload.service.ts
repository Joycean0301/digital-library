import { HttpClient } from '@angular/common/http'
import { inject, Injectable } from '@angular/core'
import { Observable } from 'rxjs'
import { BulkUploadParseResult } from 'src/app/data/bulk-upload'
import { environment } from 'src/environments/environment'

@Injectable({
  providedIn: 'root',
})
export class BulkUploadService {
  private readonly http = inject(HttpClient)

  private readonly baseUrl = `${environment.apiBaseUrl}bulk_upload/`

  downloadTemplate(): Observable<Blob> {
    return this.http.get(`${this.baseUrl}template/`, { responseType: 'blob' })
  }

  parse(file: File): Observable<BulkUploadParseResult> {
    const formData = new FormData()
    formData.append('file', file, file.name)
    return this.http.post<BulkUploadParseResult>(
      `${this.baseUrl}parse/`,
      formData
    )
  }
}
