import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http'
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing'
import { TestBed } from '@angular/core/testing'
import { provideRouter } from '@angular/router'
import { of, throwError } from 'rxjs'
import { environment } from 'src/environments/environment'
import {
  AssistantAnswer,
  AssistantService,
  normalize,
} from './assistant.service'
import { PermissionsService } from './permissions.service'
import { CorrespondentService } from './rest/correspondent.service'
import { DocumentTypeService } from './rest/document-type.service'
import { DocumentService } from './rest/document.service'

describe('AssistantService', () => {
  let service: AssistantService
  let http: HttpTestingController
  let documentService: DocumentService
  let documentTypeService: DocumentTypeService
  let permissionsService: PermissionsService

  const types = [
    { id: 1, name: 'Hợp đồng', document_count: 12 },
    { id: 2, name: 'Báo cáo', document_count: 3 },
  ]

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
    service = TestBed.inject(AssistantService)
    http = TestBed.inject(HttpTestingController)
    documentService = TestBed.inject(DocumentService)
    documentTypeService = TestBed.inject(DocumentTypeService)
    permissionsService = TestBed.inject(PermissionsService)
    jest
      .spyOn(documentTypeService, 'listAll')
      .mockReturnValue(of({ count: 2, all: [1, 2], results: types }))
    jest
      .spyOn(TestBed.inject(CorrespondentService), 'listAll')
      .mockReturnValue(of({ count: 4, all: [], results: [] }))
    jest
      .spyOn(documentService, 'listFiltered')
      .mockReturnValue(of({ count: 42, all: [], results: [] }))
    jest
      .spyOn(documentService, 'getApprovalQueue')
      .mockReturnValue(of({ count: 5, all: [], results: [] }))
    jest.spyOn(permissionsService, 'currentUserCan').mockReturnValue(true)
  })

  function ask(question: string): AssistantAnswer {
    let answer: AssistantAnswer
    service.reply(question).subscribe((a) => (answer = a))
    return answer
  }

  it('normalizes Vietnamese text', () => {
    expect(normalize('  Tải LÊN tài liệu Đơn? ')).toEqual(
      'tai len tai lieu don'
    )
  })

  it.each([
    ['Xin chào', 'greeting'],
    ['bạn là ai vậy', 'greeting'],
    ['Cảm ơn nhé', 'thanks'],
    ['Hệ thống đang có bao nhiêu tài liệu?', 'document_count'],
    ['co bao nhieu tai lieu', 'document_count'],
    ['Có những loại tài liệu nào?', 'document_types'],
    ['Làm sao để tải tài liệu lên?', 'upload'],
    ['upload file thế nào', 'upload'],
    ['Tải hàng loạt bằng excel', 'bulk_upload'],
    ['Tìm kiếm tài liệu ở đâu', 'search'],
    ['Phê duyệt tài liệu hoạt động thế nào?', 'approval'],
    ['tai lieu trung lap thi sao', 'duplicates'],
    ['Tại sao tôi không tải xuống được', 'download'],
    ['Đồng nghiệp không thấy tài liệu của tôi', 'permissions'],
    ['chia sẻ cho nhóm', 'permissions'],
  ])('answers "%s" with the %s case', (question, intent) => {
    if (intent === 'duplicates') {
      service.reply(question).subscribe((a) => expect(a.intent).toBe(intent))
      http
        .expectOne(`${environment.apiBaseUrl}duplicates/count/`)
        .flush({ count: 0 })
      return
    }
    expect(ask(question).intent).toBe(intent)
  })

  it('falls back for unknown questions', () => {
    const answer = ask('thời tiết hôm nay')
    expect(answer.intent).toBe('fallback')
    expect(answer.text).toContain('chưa hiểu')
  })

  it('fills in live numbers', () => {
    const count = ask('bao nhiêu tài liệu')
    expect(count.text).toContain('42 tài liệu')
    expect(count.text).toContain('2 loại tài liệu')
    expect(count.text).toContain('4 đối tác')

    const typesAnswer = ask('loại tài liệu')
    expect(typesAnswer.text).toContain('Hợp đồng: 12 tài liệu')
    expect(typesAnswer.links).toHaveLength(2)

    expect(ask('phê duyệt').text).toContain('5 tài liệu đang chờ')

    let duplicates: AssistantAnswer
    service.reply('trùng lặp').subscribe((a) => (duplicates = a))
    http
      .expectOne(`${environment.apiBaseUrl}duplicates/count/`)
      .flush({ count: 3 })
    expect(duplicates.text).toContain('3 trường hợp')
  })

  it('explains approval without numbers to non approvers', () => {
    jest.spyOn(permissionsService, 'currentUserCan').mockReturnValue(false)
    const answer = ask('phê duyệt')
    expect(answer.text).toContain('không có quyền phê duyệt')
    expect(documentService.getApprovalQueue).not.toHaveBeenCalled()
  })

  it('handles an empty type list', () => {
    jest
      .spyOn(documentTypeService, 'listAll')
      .mockReturnValue(of({ count: 0, all: [], results: [] }))
    expect(ask('loại tài liệu').text).toContain('chưa có loại tài liệu')
  })

  it('answers with a generic text when the API fails', () => {
    jest
      .spyOn(documentService, 'listFiltered')
      .mockReturnValue(throwError(() => new Error('x')))
    const answer = ask('bao nhiêu tài liệu')
    expect(answer.intent).toBe('document_count')
    expect(answer.text).toContain('chưa lấy được số liệu')
  })
})
