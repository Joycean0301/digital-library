/** One validated row of a filled bulk upload sheet (from /api/bulk_upload/parse/). */
export interface BulkUploadRow {
  row: number
  path: string
  title: string | null
  correspondent: number | null
  correspondent_name: string | null
  document_type: number | null
  document_type_name: string | null
  tags: number[]
  tag_names: string[]
  /** ISO date, e.g. 2024-03-25 */
  created: string | null
  archive_serial_number: number | null
  note: string | null
  parent: number | null
  parent_title: string | null
  /** CSL-JSON citation, already validated by the server */
  citation: object | null
  /** custom field id -> value */
  custom_fields: { [id: string]: any }
  custom_field_names: string[]
  /** object permissions (null = not set) */
  view_users: number[] | null
  view_groups: number[] | null
  change_users: number[] | null
  change_groups: number[] | null
  permission_names: string[]
  errors: string[]
}

export interface BulkUploadParseResult {
  rows: BulkUploadRow[]
}
