import {
  HttpEventType,
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http'
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing'
import { TestBed } from '@angular/core/testing'
import { PaperlessTaskStatus } from '../data/paperless-task'
import { environment } from 'src/environments/environment'
import { UploadDocumentsService } from './upload-documents.service'
import {
  FileStatusPhase,
  WebsocketStatusService,
} from './websocket-status.service'

describe('UploadDocumentsService', () => {
  let httpTestingController: HttpTestingController
  let uploadDocumentsService: UploadDocumentsService
  let websocketStatusService: WebsocketStatusService

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        UploadDocumentsService,
        WebsocketStatusService,
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })

    httpTestingController = TestBed.inject(HttpTestingController)
    uploadDocumentsService = TestBed.inject(UploadDocumentsService)
    websocketStatusService = TestBed.inject(WebsocketStatusService)
  })

  afterEach(() => {
    httpTestingController.verify()
    jest.useRealTimers()
  })

  it('calls post_document api endpoint on upload', () => {
    const file = new File(
      [new Blob(['testing'], { type: 'application/pdf' })],
      'file.pdf'
    )
    uploadDocumentsService.uploadFile(file)
    const req = httpTestingController.match(
      `${environment.apiBaseUrl}documents/post_document/`
    )
    expect(req[0].request.method).toEqual('POST')

    req[0].flush('123-456')
  })

  it('sends optional metadata with the upload', () => {
    const file = new File(
      [new Blob(['testing'], { type: 'application/pdf' })],
      'file.pdf'
    )
    uploadDocumentsService.uploadFile(file, {
      title: 'Hợp đồng',
      correspondent: 2,
      document_type: 3,
      tags: [4, 5],
      created: '2024-03-25',
      archive_serial_number: 17,
      note: 'Ghi chú',
      parent: 9,
      citation: { type: 'book', title: 'Sách' },
      custom_fields: { '5': 'abc' },
    })
    const req = httpTestingController.expectOne(
      `${environment.apiBaseUrl}documents/post_document/`
    )
    const body = req.request.body as FormData
    expect(body.get('title')).toEqual('Hợp đồng')
    expect(body.get('correspondent')).toEqual('2')
    expect(body.get('document_type')).toEqual('3')
    expect(body.getAll('tags')).toEqual(['4', '5'])
    expect(body.get('created')).toEqual('2024-03-25T00:00:00')
    expect(body.get('archive_serial_number')).toEqual('17')
    expect(body.get('note')).toEqual('Ghi chú')
    expect(body.get('parent')).toEqual('9')
    expect(JSON.parse(body.get('citation') as string)).toEqual({
      type: 'book',
      title: 'Sách',
    })
    expect(JSON.parse(body.get('custom_fields') as string)).toEqual({
      '5': 'abc',
    })
    req.flush('123-456')

    uploadDocumentsService.uploadFile(file)
    const plain = httpTestingController.expectOne(
      `${environment.apiBaseUrl}documents/post_document/`
    )
    const plainBody = plain.request.body as FormData
    expect(plainBody.get('title')).toBeNull()
    expect(plainBody.getAll('tags')).toEqual([])
    expect(plainBody.get('citation')).toBeNull()
    expect(plainBody.get('custom_fields')).toBeNull()
    plain.flush('123-456')
  })

  it('updates progress during upload and failure', () => {
    const file = new File(
      [new Blob(['testing'], { type: 'application/pdf' })],
      'file.pdf'
    )
    const file2 = new File(
      [new Blob(['testing'], { type: 'application/pdf' })],
      'file2.pdf'
    )
    uploadDocumentsService.uploadFile(file)
    uploadDocumentsService.uploadFile(file2)

    expect(websocketStatusService.getConsumerStatusNotCompleted()).toHaveLength(
      2
    )
    expect(
      websocketStatusService.getConsumerStatus(FileStatusPhase.UPLOADING)
    ).toHaveLength(0)

    const req = httpTestingController.match(
      `${environment.apiBaseUrl}documents/post_document/`
    )

    req[0].event({
      type: HttpEventType.UploadProgress,
      loaded: 100,
      total: 300,
    })

    expect(
      websocketStatusService.getConsumerStatus(FileStatusPhase.UPLOADING)
    ).toHaveLength(1)
    expect(
      websocketStatusService.getConsumerStatus(FileStatusPhase.UPLOADING)[0]
        .getProgress()
    ).toBeCloseTo(1 / 15)

    req[0].flush({ task_id: '123-456', needs_approval: true })

    const status = websocketStatusService.getConsumerStatus(
      FileStatusPhase.SUCCESS
    )[0]
    expect(status.getPhaseProgress()).toEqual(1)
    expect(status.needsApproval).toBe(true)
    expect(status.message).toEqual(
      'Uploaded successfully. Awaiting approval.'
    )
  })

  it('finishes the upload from the task API when websocket updates are missed', () => {
    jest.useFakeTimers()
    const file = new File(
      [new Blob(['testing'], { type: 'application/pdf' })],
      'file.pdf'
    )
    uploadDocumentsService.uploadFile(file)

    httpTestingController
      .expectOne(`${environment.apiBaseUrl}documents/post_document/`)
      .flush({ task_id: '123-456', needs_approval: false })

    jest.advanceTimersByTime(1000)
    const taskRequest = httpTestingController.expectOne(
      (request) =>
        request.url === `${environment.apiBaseUrl}tasks/` &&
        request.params.get('task_id') === '123-456'
    )
    taskRequest.flush({
      count: 1,
      next: null,
      previous: null,
      all: [1],
      results: [
        {
          task_id: '123-456',
          status: PaperlessTaskStatus.Success,
          related_document_ids: [42],
        },
      ],
    })

    const status = websocketStatusService.getConsumerStatusCompleted()[0]
    expect(status.phase).toEqual(FileStatusPhase.SUCCESS)
    expect(status.documentId).toEqual(42)
    expect(status.message).toEqual('Upload successful.')
  })

  it('updates progress on failure', () => {
    const file = new File(
      [new Blob(['testing'], { type: 'application/pdf' })],
      'file.pdf'
    )
    uploadDocumentsService.uploadFile(file)

    let req = httpTestingController.match(
      `${environment.apiBaseUrl}documents/post_document/`
    )

    expect(
      websocketStatusService.getConsumerStatus(FileStatusPhase.FAILED)
    ).toHaveLength(0)

    req[0].flush(
      {},
      {
        status: 400,
        statusText: 'failed',
      }
    )

    expect(
      websocketStatusService.getConsumerStatus(FileStatusPhase.FAILED)
    ).toHaveLength(1)

    uploadDocumentsService.uploadFile(file)

    req = httpTestingController.match(
      `${environment.apiBaseUrl}documents/post_document/`
    )

    req[0].flush(
      {},
      {
        status: 500,
        statusText: 'failed',
      }
    )

    expect(
      websocketStatusService.getConsumerStatus(FileStatusPhase.FAILED)
    ).toHaveLength(2)
  })
})
