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
  errors: string[]
}

export interface BulkUploadParseResult {
  rows: BulkUploadRow[]
}
