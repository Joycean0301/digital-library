export enum NotificationKind {
  ApprovalRequested = 'approval_requested',
  DocumentApproved = 'document_approved',
  DocumentRejected = 'document_rejected',
}

export interface AppNotification {
  id: number
  kind: NotificationKind
  document_id: number | null
  document_title: string
  document_in_trash: boolean
  actor_name: string | null
  reason: string
  created: string
  read_at: string | null
}
