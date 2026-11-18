import { Component, inject, signal } from '@angular/core'
import { NgbNavModule } from '@ng-bootstrap/ng-bootstrap'
import { saveAs } from 'file-saver'
import { NgxBootstrapIconsModule } from 'ngx-bootstrap-icons'
import { first } from 'rxjs'
import { BulkUploadRow } from 'src/app/data/bulk-upload'
import { BulkUploadService } from 'src/app/services/rest/bulk-upload.service'
import { ToastService } from 'src/app/services/toast.service'
import { UploadDocumentsService } from 'src/app/services/upload-documents.service'
import { PageHeaderComponent } from '../common/page-header/page-header.component'
import { UploadFileWidgetComponent } from './upload-file-widget/upload-file-widget.component'

export enum UploadTab {
  Single = 1,
  Bulk = 2,
}

/** A sheet row matched against the files of the selected folder. */
export interface MatchedRow {
  row: BulkUploadRow
  file: File | null
  errors: string[]
}

function normalisePath(path: string): string {
  return path
    .trim()
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '')
}

/** Path of a picked file relative to the selected folder (root name removed). */
export function relativePathInFolder(file: File): string {
  const full = normalisePath(file.webkitRelativePath || file.name)
  const slash = full.indexOf('/')
  return slash === -1 ? full : full.substring(slash + 1)
}

/**
 * Match each sheet row to a file of the selected folder. The sheet path is
 * relative to the folder (the folder name itself may be included); a bare file
 * name also matches when exactly one file in the folder has that name.
 */
export function matchRowsToFiles(
  rows: BulkUploadRow[],
  files: File[]
): MatchedRow[] {
  const byPath = new Map<string, File>()
  const byName = new Map<string, File[]>()
  for (const file of files) {
    const relative = relativePathInFolder(file).toLowerCase()
    byPath.set(relative, file)
    byPath.set(normalisePath(file.webkitRelativePath || '').toLowerCase(), file)
    const name = file.name.toLowerCase()
    byName.set(name, [...(byName.get(name) ?? []), file])
  }

  const used = new Set<File>()
  return rows.map((row) => {
    const errors = [...row.errors]
    let file: File = null
    if (row.path) {
      const path = normalisePath(row.path).toLowerCase()
      file = byPath.get(path) ?? null
      if (!file && !path.includes('/')) {
        const candidates = byName.get(path) ?? []
        if (candidates.length === 1) {
          file = candidates[0]
        } else if (candidates.length > 1) {
          errors.push(
            $localize`Several files are named "${row.path}"; give the path inside the folder.`
          )
        }
      }
      if (!file && errors.length === row.errors.length) {
        errors.push($localize`File not found in the selected folder: ${row.path}`)
      }
      if (file && used.has(file)) {
        errors.push($localize`This file is already used by another row.`)
        file = null
      }
      if (file) used.add(file)
    }
    return { row, file: errors.length ? null : file, errors }
  })
}

@Component({
  selector: 'pngx-upload',
  templateUrl: './upload.component.html',
  styleUrls: ['./upload.component.scss'],
  imports: [
    PageHeaderComponent,
    UploadFileWidgetComponent,
    NgbNavModule,
    NgxBootstrapIconsModule,
  ],
})
export class UploadComponent {
  private readonly bulkUploadService = inject(BulkUploadService)
  private readonly uploadDocumentsService = inject(UploadDocumentsService)
  private readonly toastService = inject(ToastService)

  readonly UploadTab = UploadTab
  readonly activeTab = signal<UploadTab>(UploadTab.Single)

  readonly downloadingTemplate = signal(false)
  readonly folderFiles = signal<File[]>([])
  readonly folderName = signal<string>(null)
  readonly sheetFile = signal<File>(null)
  readonly checking = signal(false)
  readonly matchedRows = signal<MatchedRow[]>(null)
  readonly uploaded = signal(false)

  get validRows(): MatchedRow[] {
    return (this.matchedRows() ?? []).filter((m) => m.file)
  }

  get invalidCount(): number {
    return (this.matchedRows() ?? []).length - this.validRows.length
  }

  downloadTemplate() {
    this.downloadingTemplate.set(true)
    this.bulkUploadService
      .downloadTemplate()
      .pipe(first())
      .subscribe({
        next: (blob) => {
          saveAs(blob, 'template.xlsx')
          this.downloadingTemplate.set(false)
        },
        error: (error) => {
          this.downloadingTemplate.set(false)
          this.toastService.showError(
            $localize`Error downloading the template.`,
            error
          )
        },
      })
  }

  onFolderSelected(event: Event) {
    const input = event.target as HTMLInputElement
    const files = Array.from(input.files ?? [])
    this.folderFiles.set(files)
    const first = files[0]
    this.folderName.set(
      first?.webkitRelativePath
        ? normalisePath(first.webkitRelativePath).split('/')[0]
        : null
    )
    this.resetCheck()
  }

  onSheetSelected(event: Event) {
    const input = event.target as HTMLInputElement
    this.sheetFile.set(input.files?.[0] ?? null)
    this.resetCheck()
  }

  private resetCheck() {
    this.matchedRows.set(null)
    this.uploaded.set(false)
  }

  check() {
    if (!this.sheetFile() || !this.folderFiles().length) return
    this.checking.set(true)
    this.resetCheck()
    this.bulkUploadService
      .parse(this.sheetFile())
      .pipe(first())
      .subscribe({
        next: (result) => {
          this.checking.set(false)
          this.matchedRows.set(
            matchRowsToFiles(result.rows, this.folderFiles())
          )
        },
        error: (error) => {
          this.checking.set(false)
          this.toastService.showError(
            error?.error?.detail ?? $localize`Error reading the Excel file.`,
            error
          )
        },
      })
  }

  upload() {
    const rows = this.validRows
    if (!rows.length || this.uploaded()) return
    for (const { row, file } of rows) {
      this.uploadDocumentsService.uploadFile(file, {
        title: row.title ?? undefined,
        correspondent: row.correspondent ?? undefined,
        document_type: row.document_type ?? undefined,
        tags: row.tags,
        created: row.created ?? undefined,
        archive_serial_number: row.archive_serial_number ?? undefined,
        note: row.note ?? undefined,
        parent: row.parent ?? undefined,
        citation: row.citation ?? undefined,
        custom_fields: row.custom_fields,
        view_users: row.view_users ?? undefined,
        view_groups: row.view_groups ?? undefined,
        change_users: row.change_users ?? undefined,
        change_groups: row.change_groups ?? undefined,
      })
    }
    this.uploaded.set(true)
    this.toastService.showInfo(
      $localize`Uploading ${rows.length} document(s). Progress is shown at the bottom of the page.`
    )
  }
}
