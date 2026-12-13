import { CustomFieldInstance } from './custom-field-instance'
import { DocumentNote } from './document-note'
import { ObjectWithPermissions } from './object-with-permissions'

export enum DisplayMode {
  TABLE = 'table',
  SMALL_CARDS = 'smallCards',
  LARGE_CARDS = 'largeCards',
}

export enum DisplayField {
  TITLE = 'title',
  CREATED = 'created',
  ADDED = 'added',
  TAGS = 'tag',
  CORRESPONDENT = 'correspondent',
  DOCUMENT_TYPE = 'documenttype',
  STORAGE_PATH = 'storagepath',
  CUSTOM_FIELD = 'custom_field_',
  NOTES = 'note',
  OWNER = 'owner',
  SHARED = 'shared',
  ASN = 'asn',
  PAGE_COUNT = 'pagecount',
  LAST_VIEWED = 'lastviewed',
}

export const DEFAULT_DISPLAY_FIELDS = [
  {
    id: DisplayField.TITLE,
    name: $localize`Title`,
  },
  {
    id: DisplayField.CREATED,
    name: $localize`Created`,
  },
  {
    id: DisplayField.ADDED,
    name: $localize`Added`,
  },
  {
    id: DisplayField.TAGS,
    name: $localize`Tags`,
  },
  {
    id: DisplayField.CORRESPONDENT,
    name: $localize`Correspondent`,
  },
  {
    id: DisplayField.DOCUMENT_TYPE,
    name: $localize`Document type`,
  },
  {
    id: DisplayField.NOTES,
    name: $localize`Notes`,
  },
  {
    id: DisplayField.OWNER,
    name: $localize`Owner`,
  },
  {
    id: DisplayField.SHARED,
    name: $localize`Shared`,
  },
  {
    id: DisplayField.ASN,
    name: $localize`ASN`,
  },
  {
    id: DisplayField.PAGE_COUNT,
    name: $localize`Pages`,
  },
  {
    id: DisplayField.LAST_VIEWED,
    name: $localize`Last viewed`,
  },
]

export const DEFAULT_DASHBOARD_VIEW_PAGE_SIZE = 10

export const DEFAULT_DASHBOARD_DISPLAY_FIELDS = [
  DisplayField.CREATED,
  DisplayField.TITLE,
  DisplayField.TAGS,
  DisplayField.CORRESPONDENT,
]

/** The documents list opens sorted by what the user viewed most recently. */
export const DEFAULT_SORT_FIELD = 'last_viewed'

export const DOCUMENT_SORT_FIELDS = [
  { field: 'last_viewed', name: $localize`Recently viewed` },
  { field: 'archive_serial_number', name: $localize`ASN` },
  { field: 'correspondent__name', name: $localize`Correspondent` },
  { field: 'title', name: $localize`Title` },
  { field: 'document_type__name', name: $localize`Document type` },
  { field: 'created', name: $localize`Created` },
  { field: 'added', name: $localize`Added` },
  { field: 'modified', name: $localize`Modified` },
  { field: 'num_notes', name: $localize`Notes` },
  { field: 'owner', name: $localize`Owner` },
  { field: 'page_count', name: $localize`Pages` },
]

export const DOCUMENT_SORT_FIELDS_FULLTEXT = [
  {
    field: 'score',
    name: $localize`:Score is a value returned by the full text search engine and specifies how well a result matches the given query:Search score`,
  },
]

export interface SearchHit {
  score?: number
  rank?: number

  highlights?: string
  note_highlights?: string
}

export interface Document extends ObjectWithPermissions {
  correspondent?: number

  document_type?: number

  storage_path?: number

  title?: string

  citation?: DocumentCitation

  citation_text?: string

  content?: string

  tags?: number[]

  checksum?: string

  // UTC
  created?: string // ISO string

  modified?: string // ISO string

  added?: string // ISO string

  mime_type?: string

  deleted_at?: string // ISO string

  original_file_name?: string

  archived_file_name?: string

  download_url?: string

  thumbnail_url?: string

  archive_serial_number?: number

  notes?: DocumentNote[]

  __search_hit__?: SearchHit

  custom_fields?: CustomFieldInstance[]

  // write-only field
  remove_inbox_tags?: boolean

  page_count?: number

  /** When the current user last opened it ("recently viewed"); null if never. */
  last_viewed?: Date

  duplicate_documents?: Document[]

  // Versioning
  root_document?: number
  versions?: DocumentVersionInfo[]

  // Parent/child relationships
  parent?: number
  children?: DocumentRelationSummary[]
  related?: DocumentRelationSummary[]

  // Approval workflow
  approval_status?: DocumentApprovalStatus
  rejection_reason?: string
  approval_at?: Date
  /** Owner's username (read only), for users who cannot list users */
  owner_username?: string

  // Frontend only
  __changedFields?: string[]
}

export type DocumentCitationType = 'article-journal' | 'book'

export interface DocumentCitationAuthor {
  given?: string
  family?: string
}

export interface DocumentCitation {
  type: DocumentCitationType
  title: string
  author?: DocumentCitationAuthor[]
  issued?: { 'date-parts': [[number]] }
  'container-title'?: string
  volume?: string
  issue?: string
  page?: string
  publisher?: string
  edition?: string
  DOI?: string
  URL?: string
}

export enum DocumentApprovalStatus {
  Pending = 'pending',
  Approved = 'approved',
  Rejected = 'rejected',
}

export interface DocumentVersionInfo {
  id: number
  added?: Date
  version_label?: string
  checksum?: string
  is_root: boolean
}

export interface DocumentRelationSummary {
  id: number
  title: string
}
