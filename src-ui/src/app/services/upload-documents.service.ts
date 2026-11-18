import { HttpEventType } from '@angular/common/http'
import { Injectable, inject } from '@angular/core'
import { EMPTY, Subscription, timer } from 'rxjs'
import { catchError, switchMap } from 'rxjs/operators'
import {
  PaperlessTask,
  PaperlessTaskStatus,
} from '../data/paperless-task'
import { PermissionsService } from './permissions.service'
import { DocumentService } from './rest/document.service'
import { TasksService } from './tasks.service'
import {
  FileStatus,
  FileStatusPhase,
  WebsocketStatusService,
} from './websocket-status.service'

/** Optional metadata sent with an upload (fields accepted by post_document). */
export interface UploadMetadata {
  title?: string
  correspondent?: number
  document_type?: number
  tags?: number[]
  /** ISO date, e.g. 2024-03-25 */
  created?: string
  archive_serial_number?: number
  note?: string
  parent?: number
  /** CSL-JSON citation */
  citation?: object
  /** custom field id -> value */
  custom_fields?: { [id: string]: any }
  /** object permissions; nothing set means only the uploader sees it */
  view_users?: number[]
  view_groups?: number[]
  change_users?: number[]
  change_groups?: number[]
}

const PERMISSION_FIELDS = [
  'view_users',
  'view_groups',
  'change_users',
  'change_groups',
] as const

@Injectable({
  providedIn: 'root',
})
export class UploadDocumentsService {
  private documentService = inject(DocumentService)
  private tasksService = inject(TasksService)
  private websocketStatusService = inject(WebsocketStatusService)
  private permissionsService = inject(PermissionsService)

  private uploadSubscriptions: Array<Subscription> = []
  private taskStatusSubscriptions = new Map<string, Subscription>()

  public uploadFile(file: File, metadata?: UploadMetadata) {
    let formData = new FormData()
    formData.append('document', file, file.name)
    formData.append('from_webui', 'true')
    if (metadata?.title) formData.append('title', metadata.title)
    if (metadata?.correspondent != null)
      formData.append('correspondent', metadata.correspondent.toString())
    if (metadata?.document_type != null)
      formData.append('document_type', metadata.document_type.toString())
    metadata?.tags?.forEach((tag) => formData.append('tags', tag.toString()))
    if (metadata?.created)
      formData.append('created', `${metadata.created}T00:00:00`)
    if (metadata?.archive_serial_number != null)
      formData.append(
        'archive_serial_number',
        metadata.archive_serial_number.toString()
      )
    if (metadata?.note) formData.append('note', metadata.note)
    if (metadata?.parent != null)
      formData.append('parent', metadata.parent.toString())
    if (metadata?.citation)
      formData.append('citation', JSON.stringify(metadata.citation))
    if (metadata?.custom_fields && Object.keys(metadata.custom_fields).length)
      formData.append('custom_fields', JSON.stringify(metadata.custom_fields))
    if (metadata) {
      // bulk upload: exactly the permissions of the row (none = owner only)
      for (const field of PERMISSION_FIELDS) {
        metadata[field]?.forEach((id) => formData.append(field, id.toString()))
      }
    } else {
      // single upload: the uploader's groups may view the document
      this.permissionsService
        .currentUserGroups()
        .forEach((id) => formData.append('view_groups', id.toString()))
    }
    let status = this.websocketStatusService.newFileUpload(file.name)

    status.message = $localize`Connecting...`
    this.websocketStatusService.statusChanged()

    this.uploadSubscriptions[file.name] = this.documentService
      .uploadDocument(formData)
      .subscribe({
        next: (event) => {
          if (event.type == HttpEventType.UploadProgress) {
            status.updateProgress(
              FileStatusPhase.UPLOADING,
              event.loaded,
              event.total
            )
            status.message = $localize`Uploading...`
            this.websocketStatusService.statusChanged()
          } else if (event.type == HttpEventType.Response) {
            const taskId = event.body['task_id'] ?? event.body.toString()
            const needsApproval = event.body['needs_approval'] ?? false
            this.websocketStatusService.uploadAccepted(
              status,
              taskId,
              needsApproval
            )
            if (!needsApproval) {
              this.pollTaskStatus(status, taskId)
            }
            this.uploadSubscriptions[file.name]?.complete()
          }
        },
        error: (error) => {
          switch (error.status) {
            case 400: {
              this.websocketStatusService.fail(status, error.error.document)
              break
            }
            default: {
              this.websocketStatusService.fail(
                status,
                $localize`HTTP error: ${error.status} ${error.statusText}`
              )
              break
            }
          }
          this.uploadSubscriptions[file.name]?.complete()
        },
      })
  }

  private pollTaskStatus(status: FileStatus, taskId: string) {
    const pollingSubscription = timer(1000, 1000)
      .pipe(
        switchMap(() => {
          if (status.phase >= FileStatusPhase.SUCCESS) {
            this.stopTaskStatusPolling(taskId)
            return EMPTY
          }
          return this.tasksService
            .list(1, 1, { task_id: taskId })
            .pipe(catchError(() => EMPTY))
        })
      )
      .subscribe((response) => {
        const task = response.results[0]
        if (!task) {
          return
        }

        if (task.status === PaperlessTaskStatus.Success) {
          this.websocketStatusService.completeUpload(
            status,
            task.related_document_ids?.[0] ?? task.result_data?.document_id
          )
          this.stopTaskStatusPolling(taskId)
        } else if (
          task.status === PaperlessTaskStatus.Failure ||
          task.status === PaperlessTaskStatus.Revoked
        ) {
          this.websocketStatusService.fail(
            status,
            this.getTaskFailureMessage(task)
          )
          this.stopTaskStatusPolling(taskId)
        }
      })

    this.taskStatusSubscriptions.set(taskId, pollingSubscription)
  }

  private stopTaskStatusPolling(taskId: string) {
    this.taskStatusSubscriptions.get(taskId)?.unsubscribe()
    this.taskStatusSubscriptions.delete(taskId)
  }

  private getTaskFailureMessage(task: PaperlessTask): string {
    return (
      task.result_data?.message ??
      task.result_data?.error ??
      $localize`Document processing failed.`
    )
  }
}
