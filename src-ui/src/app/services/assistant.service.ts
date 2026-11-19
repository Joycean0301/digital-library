import { HttpClient } from '@angular/common/http'
import { inject, Injectable } from '@angular/core'
import { UrlTree } from '@angular/router'
import { catchError, forkJoin, map, Observable, of } from 'rxjs'
import { FILTER_HAS_DOCUMENT_TYPE_ANY } from 'src/app/data/filter-rule-type'
import { environment } from 'src/environments/environment'
import { DocumentListViewService } from './document-list-view.service'
import {
  PermissionAction,
  PermissionsService,
  PermissionType,
} from './permissions.service'
import { CorrespondentService } from './rest/correspondent.service'
import { DocumentTypeService } from './rest/document-type.service'
import { DocumentService } from './rest/document.service'

/*
 * "Trợ lý AI" demo: there is no language model behind it yet. Questions are
 * matched against a fixed list of intents (keywords, if/else) and answered
 * with prepared Vietnamese texts, some of them filled with live numbers from
 * the API. The page streams the answer word by word to look like a model.
 */

export interface AssistantLink {
  label: string
  url: string | UrlTree
}

export interface AssistantAnswer {
  intent: string
  text: string
  links?: AssistantLink[]
}

interface Intent {
  id: string
  /** Matches when every word of at least one group is in the question. */
  keywords: string[][]
  answer: () => Observable<Omit<AssistantAnswer, 'intent'>>
}

/** Starter prompts of the empty state. */
export const SUGGESTIONS = [
  'Hệ thống đang có bao nhiêu tài liệu?',
  'Làm sao để tải tài liệu lên?',
  'Có những loại tài liệu nào?',
  'Phê duyệt tài liệu hoạt động thế nào?',
]

/** Lower-case, no Vietnamese diacritics, single spaces. */
export function normalize(text: string): string {
  return (text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function matches(question: string, groups: string[][]): boolean {
  const padded = ` ${question} `
  return groups.some((group) =>
    group.every((word) => padded.includes(` ${normalize(word)} `))
  )
}

const FALLBACK_TEXT = `Xin lỗi, mình chưa hiểu câu hỏi này. Đây là bản demo nên mình chỉ trả lời được một số chủ đề cơ bản:

• Số lượng tài liệu và các loại tài liệu
• Tải tài liệu lên (từng file hoặc hàng loạt)
• Tìm kiếm, phê duyệt, kiểm tra trùng lặp
• Phân quyền, chia sẻ và tải xuống tài liệu

Bạn thử hỏi lại theo một trong các chủ đề trên nhé.`

const ERROR_TEXT = `Mình chưa lấy được số liệu lúc này. Bạn thử lại sau ít phút, hoặc xem trực tiếp ở trang Phân tích nhé.`

@Injectable({
  providedIn: 'root',
})
export class AssistantService {
  private readonly http = inject(HttpClient)
  private readonly documentService = inject(DocumentService)
  private readonly documentTypeService = inject(DocumentTypeService)
  private readonly correspondentService = inject(CorrespondentService)
  private readonly documentListViewService = inject(DocumentListViewService)
  private readonly permissionsService = inject(PermissionsService)

  /** Ordered: the first intent that matches answers. */
  readonly intents: Intent[] = [
    {
      id: 'thanks',
      keywords: [['cam', 'on'], ['thank'], ['thanks']],
      answer: () =>
        of({
          text: 'Không có gì! Nếu cần thêm thông tin về Thư viện số, bạn cứ hỏi mình nhé.',
        }),
    },
    {
      id: 'document_count',
      keywords: [
        ['bao', 'nhieu', 'tai', 'lieu'],
        ['tong', 'so', 'tai', 'lieu'],
        ['so', 'luong', 'tai', 'lieu'],
        ['thong', 'ke'],
      ],
      answer: () => this.documentCount(),
    },
    {
      id: 'document_types',
      keywords: [
        ['loai', 'tai', 'lieu'],
        ['danh', 'muc'],
        ['phan', 'loai'],
      ],
      answer: () => this.documentTypes(),
    },
    {
      id: 'bulk_upload',
      keywords: [['hang', 'loat'], ['excel'], ['template'], ['nhieu', 'file']],
      answer: () =>
        of({
          text: `Để tải nhiều tài liệu cùng lúc, bạn vào trang Tải lên → tab "Tải hàng loạt":

• Bước 1: Tải file mẫu template.xlsx và điền mỗi dòng một tài liệu. Sheet "Hướng dẫn" giải thích từng cột, sheet "Danh mục" liệt kê đối tác, loại tài liệu, nhãn đang có.
• Bước 2: Chọn thư mục chứa các file và chọn file Excel đã điền.
• Bước 3: Bấm "Kiểm tra" để xem dòng nào hợp lệ, dòng nào lỗi, rồi bấm tải lên. Chỉ các dòng hợp lệ được tải.

Lưu ý: cột nhận nhiều giá trị (như Nhãn, Nhóm xem) thì các giá trị cách nhau bởi dấu phẩy, ví dụ "Nhãn A, Nhãn B".`,
          links: [{ label: 'Mở trang Tải lên', url: '/upload' }],
        }),
    },
    {
      id: 'upload',
      keywords: [
        ['tai', 'len'],
        ['upload'],
        ['them', 'tai', 'lieu'],
        ['dua', 'tai', 'lieu'],
      ],
      answer: () =>
        of({
          text: `Tải một tài liệu lên rất đơn giản:

• Bấm nút "Upload" ở trang Tài liệu (hoặc mở trang Tải lên).
• Kéo thả file vào khung, hoặc bấm để chọn file từ máy.
• Hệ thống tự đọc nội dung (OCR), gợi ý loại tài liệu, đối tác, nhãn và kiểm tra trùng lặp.

Tài liệu bạn tải lên sẽ được chia sẻ quyền xem cho các nhóm bạn đang thuộc. Nếu tài khoản cần phê duyệt, tài liệu sẽ nằm trong Hàng chờ duyệt cho tới khi được duyệt.`,
          links: [{ label: 'Mở trang Tải lên', url: '/upload' }],
        }),
    },
    {
      id: 'search',
      keywords: [['tim'], ['loc'], ['search']],
      answer: () =>
        of({
          text: `Có mấy cách để tìm tài liệu:

• Ô tìm kiếm ở thanh trên cùng: gõ từ khóa để tìm theo tiêu đề và nội dung.
• Trang Tài liệu: dùng các bộ lọc Nhãn, Đối tác, Loại tài liệu, Ngày, Trường tùy chỉnh.
• Thanh bên "Danh mục tài liệu": bấm vào một loại để xem ngay các tài liệu thuộc loại đó.

Bạn có thể lưu một bộ lọc hay dùng thành "Bộ lọc đã lưu" để mở lại nhanh.`,
          links: [{ label: 'Mở trang Tài liệu', url: '/documents' }],
        }),
    },
    {
      id: 'approval',
      keywords: [['duyet'], ['approve'], ['approval']],
      answer: () => this.approval(),
    },
    {
      id: 'duplicates',
      keywords: [['trung'], ['duplicate']],
      answer: () => this.duplicates(),
    },
    {
      id: 'download',
      keywords: [
        ['tai', 'xuong'],
        ['download'],
        ['in', 'tai', 'lieu'],
        ['khong', 'tai', 'duoc'],
      ],
      answer: () =>
        of({
          text: `Xem được tài liệu không có nghĩa là tải được tài liệu. Muốn tải xuống, in, gửi email hay tạo liên kết chia sẻ, tài khoản cần quyền "Tải xuống tài liệu".

• Quản trị viên cấp quyền này cho từng người hoặc từng nhóm ở trang Người dùng & Nhóm (bảng phân quyền).
• Quản trị tối cao và nhóm "Người phê duyệt" có sẵn quyền này.

Nếu không có quyền, bạn vẫn xem được tài liệu trên màn hình nhưng sẽ không thấy các nút tải xuống.`,
        }),
    },
    {
      id: 'permissions',
      keywords: [
        ['quyen'],
        ['chia', 'se'],
        ['nhom'],
        ['khong', 'thay', 'tai', 'lieu'],
      ],
      answer: () =>
        of({
          text: `Một tài liệu chỉ hiện với:

• Người sở hữu (người tải lên)
• Những người hoặc nhóm được cấp quyền xem hoặc sửa trên chính tài liệu đó
• Quản trị tối cao

Quyền "Quản trị viên" không tự động cho xem tài liệu của người khác. Khi tải từng file lên, tài liệu được chia sẻ quyền xem cho các nhóm của người tải; khi tải hàng loạt, bạn chọn người và nhóm ở các cột phân quyền. Nếu một đồng nghiệp không thấy tài liệu, hãy kiểm tra họ đã ở đúng nhóm chưa.`,
          links: [{ label: 'Người dùng & Nhóm', url: '/usersgroups' }],
        }),
    },
    {
      id: 'greeting',
      keywords: [
        ['xin', 'chao'],
        ['chao'],
        ['hello'],
        ['hi'],
        ['ban', 'la', 'ai'],
        ['giup', 'gi'],
      ],
      answer: () =>
        of({
          text: `Xin chào! Mình là Trợ lý AI của Thư viện số (bản demo). Mình có thể giúp bạn:

• Xem nhanh số lượng tài liệu và các loại tài liệu
• Hướng dẫn tải tài liệu lên, từng file hoặc hàng loạt bằng Excel
• Giải thích tìm kiếm, phê duyệt, kiểm tra trùng lặp
• Giải thích phân quyền, chia sẻ và tải xuống

Bạn muốn hỏi gì nào?`,
        }),
    },
  ]

  reply(question: string): Observable<AssistantAnswer> {
    const normalized = normalize(question)
    const intent = this.intents.find((i) => matches(normalized, i.keywords))
    if (!intent) {
      return of({ intent: 'fallback', text: FALLBACK_TEXT })
    }
    return intent.answer().pipe(
      map((answer) => ({ intent: intent.id, ...answer })),
      catchError(() => of({ intent: intent.id, text: ERROR_TEXT }))
    )
  }

  private documentCount(): Observable<Omit<AssistantAnswer, 'intent'>> {
    return forkJoin({
      documents: this.documentService.listFiltered(1, 1, null, null, [], {
        truncate_content: true,
      }),
      types: this.documentTypeService.listAll(),
      correspondents: this.correspondentService.listAll(),
    }).pipe(
      map(({ documents, types, correspondents }) => ({
        text: `Hiện bạn có thể xem ${documents.count} tài liệu trong Thư viện số, thuộc ${types.count} loại tài liệu và ${correspondents.count} đối tác.

Con số này chỉ tính những tài liệu tài khoản của bạn được phép xem. Trang Phân tích có biểu đồ chi tiết theo thời gian, loại tài liệu và đối tác.`,
        links: [
          { label: 'Mở trang Phân tích', url: '/analytics' },
          { label: 'Xem tất cả tài liệu', url: '/documents' },
        ],
      }))
    )
  }

  private documentTypes(): Observable<Omit<AssistantAnswer, 'intent'>> {
    return this.documentTypeService.listAll().pipe(
      map((result) => {
        const types = result.results
        if (!types.length) {
          return {
            text: 'Hệ thống chưa có loại tài liệu nào. Bạn có thể tạo loại tài liệu ở mục Thuộc tính → Loại tài liệu.',
          }
        }
        const lines = types
          .map((t) => `• ${t.name}: ${t.document_count ?? 0} tài liệu`)
          .join('\n')
        return {
          text: `Thư viện số đang có ${types.length} loại tài liệu:

${lines}

Bấm vào một loại bên dưới (hoặc ở mục "Danh mục tài liệu" trên thanh bên) để xem các tài liệu thuộc loại đó.`,
          links: types.slice(0, 6).map((t) => ({
            label: t.name,
            url: this.documentListViewService.getQuickFilterUrl([
              {
                rule_type: FILTER_HAS_DOCUMENT_TYPE_ANY,
                value: t.id.toString(),
              },
            ]),
          })),
        }
      })
    )
  }

  private approval(): Observable<Omit<AssistantAnswer, 'intent'>> {
    const intro = `Tài liệu do người dùng thường tải lên sẽ ở trạng thái "Chờ duyệt": chỉ người tải lên và người phê duyệt thấy, và tài liệu chưa xuất hiện trong kết quả tìm kiếm. Người có quyền phê duyệt vào "Hàng chờ duyệt" để duyệt hoặc từ chối.`
    const canApprove = this.permissionsService.currentUserCan(
      PermissionAction.Approve,
      PermissionType.Document
    )
    if (!canApprove) {
      return of({
        text: `${intro}

Tài khoản của bạn không có quyền phê duyệt, nên tài liệu bạn tải lên có thể cần chờ người phê duyệt xử lý.`,
      })
    }
    return this.documentService.getApprovalQueue(1, 1).pipe(
      map((result) => ({
        text: `${intro}

Hiện có ${result.count} tài liệu đang chờ bạn phê duyệt.`,
        links: [{ label: 'Mở Hàng chờ duyệt', url: '/approvals' }],
      }))
    )
  }

  private duplicates(): Observable<Omit<AssistantAnswer, 'intent'>> {
    return this.http
      .get<{ count: number }>(`${environment.apiBaseUrl}duplicates/count/`)
      .pipe(
        map((result) => ({
          text: `Mỗi khi có tài liệu mới, hệ thống so sánh nó với toàn bộ tài liệu đã có. File giống hệt nhau được tính 100%; còn lại hệ thống so nội dung chữ, và từ 80% trở lên thì được coi là có thể trùng lặp.

Hiện có ${result.count} trường hợp trùng lặp đang chờ xử lý. Ở trang Trùng lặp, bạn có thể bỏ qua cặp đó hoặc chuyển một trong hai tài liệu vào thùng rác.`,
          links: [{ label: 'Mở trang Trùng lặp', url: '/duplicates' }],
        }))
      )
  }
}
