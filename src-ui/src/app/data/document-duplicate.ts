export interface DuplicateDocumentInfo {
  id: number
  title: string
  created: string
  added: string
  original_file_name: string | null
  owner: number | null
  owner_username: string | null
}

export enum DocumentDuplicateStatus {
  Pending = 'pending',
  Ignored = 'ignored',
  Resolved = 'resolved',
}

/** A pair of very similar documents found when `new_document` was uploaded. */
export interface DocumentDuplicate {
  id: number
  new_document: DuplicateDocumentInfo
  existing_document: DuplicateDocumentInfo
  /** percent, 0-100 */
  similarity: number
  status: DocumentDuplicateStatus
  created: string
}
