/**
 * Help texts for the "?" icons in the user, group and bulk import dialogs and
 * in the permissions grid. Paragraphs are separated by a blank line; lines
 * starting with "• " become a bullet list (see HelpTipComponent).
 *
 * The source text is Vietnamese on purpose: it is what users read, and the
 * explanations describe this product's own behaviour.
 */

export const USER_HELP = {
  username: $localize`Tên dùng để đăng nhập vào hệ thống, phải là duy nhất.

• Chỉ nên dùng chữ không dấu, số và các ký tự . @ + - _ (không có khoảng trắng).
• Tên tài khoản xuất hiện ở chủ sở hữu tài liệu, ghi chú, lịch sử thay đổi và danh sách chọn người dùng khi phân quyền.
• Có thể đổi tên sau này, nhưng người dùng phải đăng nhập lại bằng tên mới.`,

  email: $localize`Địa chỉ email của người dùng (không bắt buộc).

• Dùng khi người dùng quên mật khẩu và yêu cầu đặt lại qua email.
• Dùng để gửi thông báo nếu hệ thống đã cấu hình gửi email.
• Không dùng để đăng nhập: đăng nhập luôn bằng Tên tài khoản.`,

  password: $localize`Mật khẩu đăng nhập.

• Khi tạo tài khoản mới: nhập mật khẩu ban đầu rồi gửi cho người dùng; họ có thể tự đổi lại trong Hồ sơ.
• Khi sửa tài khoản: giữ nguyên ô này nếu không muốn đổi mật khẩu.
• Nếu bạn đổi mật khẩu của chính mình, hệ thống sẽ tự đăng xuất để bạn đăng nhập lại bằng mật khẩu mới.
• Mật khẩu quá ngắn, quá đơn giản hoặc giống tên tài khoản có thể bị từ chối khi lưu.`,

  firstName: $localize`Tên của người dùng, ví dụ "An".

Chỉ dùng để hiển thị (cùng với Họ) ở các nơi như chủ sở hữu tài liệu, ghi chú, lời chào. Không ảnh hưởng đến đăng nhập hay phân quyền.`,

  lastName: $localize`Họ và tên đệm của người dùng, ví dụ "Nguyễn Văn".

Chỉ dùng để hiển thị (cùng với Tên). Không ảnh hưởng đến đăng nhập hay phân quyền.`,

  active: $localize`Bật: người dùng đăng nhập và làm việc bình thường.

Tắt: người dùng không đăng nhập được nữa, nhưng tài khoản, tài liệu họ sở hữu, ghi chú và lịch sử vẫn được giữ nguyên.

Nên tắt thay vì xóa khi một người nghỉ việc hoặc tạm ngừng sử dụng, để không mất dấu vết ai đã tải lên hoặc sửa tài liệu.`,

  admin: $localize`Quản trị viên (staff) được vào các trang quản trị kỹ thuật:

• Trạng thái hệ thống, Nhật ký (log) và trang quản trị Django.

Lưu ý quan trọng: quyền này KHÔNG cho xem tài liệu của người khác. Muốn thấy tài liệu, người dùng vẫn phải là chủ sở hữu, được chia sẻ (cho người dùng hoặc cho nhóm của họ), hoặc là Quản trị tối cao.

Các quyền khác (tài liệu, nhãn, người dùng…) vẫn do bảng Phân quyền và Nhóm quyết định.`,

  superuser: $localize`Quản trị tối cao có TOÀN BỘ quyền trong hệ thống, bất kể bảng Phân quyền và Nhóm:

• Xem, sửa, xóa mọi tài liệu và mọi đối tượng, kể cả của người khác và tài liệu chưa được chia sẻ.
• Duyệt / từ chối tài liệu trong Hàng chờ duyệt; tài liệu họ tải lên không phải chờ duyệt.
• Tải xuống, in, chia sẻ mọi tài liệu.
• Quản lý người dùng, nhóm và cấu hình hệ thống; chỉ Quản trị tối cao mới tạo được Quản trị tối cao khác.

Chỉ nên cấp cho một vài người phụ trách hệ thống. Khi bật, các ô trong bảng Phân quyền không còn tác dụng với người này.`,

  groups: $localize`Các nhóm mà người dùng thuộc về.

• Người dùng tự động có mọi quyền của các nhóm này. Ô quyền được kế thừa từ nhóm hiện mờ trong bảng Phân quyền và không bỏ chọn được ở đây; muốn bỏ thì sửa quyền của nhóm.
• Khi người dùng tải tài liệu lên (tải đơn), mọi thành viên trong các nhóm của họ được cấp quyền XEM tài liệu đó.
• Nhóm cũng được dùng khi chia sẻ tài liệu (cột Nhóm xem / Nhóm sửa khi tải hàng loạt, hoặc nút Quyền trên tài liệu).

Thêm hoặc bỏ nhóm có hiệu lực từ lần tải trang tiếp theo của người dùng.`,

  twoFactor: $localize`Người dùng đang bật xác thực hai yếu tố: khi đăng nhập phải nhập thêm mã từ ứng dụng xác thực trên điện thoại.

Nút bên dưới tắt xác thực hai yếu tố cho người dùng này. Dùng khi họ mất điện thoại hoặc không còn mã khôi phục; sau đó họ có thể tự bật lại trong Hồ sơ.`,
}

export const GROUP_HELP = {
  name: $localize`Tên nhóm, ví dụ "Phòng Hành chính" hoặc "Người phê duyệt".

• Nhóm gom nhiều người dùng có cùng quyền: phân quyền một lần cho nhóm thay vì cho từng người.
• Thành viên được thêm ở hộp thoại Sửa người dùng (ô Nhóm).
• Đổi tên nhóm không làm mất thành viên hay quyền đã cấp.
• Xóa nhóm thì mọi thành viên mất các quyền kế thừa từ nhóm này, và tài liệu đang chia sẻ cho nhóm không còn được chia sẻ cho họ nữa.`,
}

export const PERMISSIONS_HELP = {
  overview: $localize`Bảng này là phân quyền TOÀN CỤC: cho phép người dùng (hoặc nhóm) vào khu vực nào và làm thao tác gì.

Với tài liệu và các đối tượng có chủ sở hữu, quyền toàn cục chưa đủ để thấy đối tượng của người khác. Một người chỉ thấy một tài liệu khi:
• họ là chủ sở hữu, hoặc tài liệu không có chủ sở hữu;
• tài liệu được chia sẻ cho họ hoặc cho nhóm của họ;
• hoặc họ là Quản trị tối cao.

Cách tích: mỗi dòng là một loại dữ liệu, mỗi cột là một thao tác. Ô "Tất cả" bật mọi thao tác của dòng đó. Ô mờ là quyền kế thừa từ nhóm.`,

  columnAll: $localize`Bật hoặc tắt cùng lúc mọi thao tác (Thêm, Sửa, Xóa, Xem) của dòng này.`,
  columnAdd: $localize`Được tạo mới loại dữ liệu này. Với Tài liệu: được tải tài liệu lên (tải đơn và tải hàng loạt).`,
  columnChange: $localize`Được sửa thông tin của các đối tượng mà người dùng xem được (là chủ sở hữu hoặc được chia sẻ quyền sửa).`,
  columnDelete: $localize`Được xóa các đối tượng của mình. Với Tài liệu: tài liệu bị xóa được chuyển vào Thùng rác và có thể khôi phục.`,
  columnView: $localize`Được vào trang và xem danh sách loại dữ liệu này. Thiếu quyền Xem thì mục tương ứng bị ẩn khỏi menu và các thao tác khác cũng không dùng được.`,

  types: {
    Document: $localize`Tài liệu trong thư viện.

• Xem: vào trang Tài liệu, mở và đọc tài liệu được phép xem.
• Thêm: tải tài liệu lên.
• Sửa: đổi tiêu đề, đối tác, nhãn, trường tùy chỉnh… của tài liệu.
• Xóa: chuyển tài liệu của mình vào Thùng rác.

Tài liệu chờ duyệt chỉ hiện với người tải lên và người có quyền Phê duyệt. Muốn tải file về cần thêm quyền "Tải xuống tài liệu".`,
    Tag: $localize`Nhãn dùng để phân loại và lọc tài liệu.

• Xem: thấy và lọc theo nhãn.
• Thêm/Sửa/Xóa: quản lý danh sách nhãn ở trang Thuộc tính → Nhãn.

Muốn gắn nhãn cho tài liệu cần quyền Sửa tài liệu.`,
    Correspondent: $localize`Đối tác: cơ quan, đơn vị hoặc cá nhân gửi / nhận tài liệu.

• Xem: thấy và lọc theo đối tác.
• Thêm/Sửa/Xóa: quản lý danh sách đối tác ở trang Thuộc tính → Đối tác.`,
    DocumentType: $localize`Loại tài liệu, ví dụ Hợp đồng, Công văn, Báo cáo.

• Xem: thấy và lọc theo loại.
• Thêm/Sửa/Xóa: quản lý danh sách loại ở trang Thuộc tính → Loại tài liệu.`,
    CustomField: $localize`Trường tùy chỉnh: các ô thông tin thêm như Số hiệu, Ngày ký, Giá trị…

• Xem: thấy và điền giá trị các trường (khi có quyền Sửa tài liệu).
• Thêm/Sửa/Xóa: tạo trường mới, đổi tên, xóa trường. Xóa một trường sẽ xóa giá trị của nó trên mọi tài liệu.`,
    SavedView: $localize`Bộ lọc đã lưu: các bộ lọc tài liệu được đặt tên, hiện ở thanh bên và trang Bộ lọc đã lưu.

• Xem: thấy các bộ lọc được chia sẻ.
• Thêm/Sửa/Xóa: tự tạo và quản lý bộ lọc của mình.`,
    Note: $localize`Ghi chú trên tài liệu (tab Ghi chú).

• Xem: đọc ghi chú.
• Thêm: viết ghi chú mới.
• Sửa/Xóa: sửa hoặc xóa ghi chú.

Chỉ áp dụng cho những tài liệu mà người dùng xem được.`,
    ShareLink: $localize`Liên kết chia sẻ: đường dẫn cho người ngoài hệ thống mở tài liệu mà không cần đăng nhập.

• Thêm: tạo liên kết chia sẻ. Cần thêm quyền "Tải xuống tài liệu", vì liên kết cho phép người nhận lấy file.
• Xem/Xóa: xem danh sách và thu hồi liên kết đã tạo.`,
    History: $localize`Lịch sử thay đổi (nhật ký kiểm toán): ai đã sửa gì, lúc nào trên tài liệu.

• Xem: thấy tab Lịch sử trên trang tài liệu.

Các thao tác khác hầu như không cần cấp.`,
    PaperlessTask: $localize`Tác vụ nền: tiến trình xử lý tài liệu sau khi tải lên (OCR, nhận dạng…).

• Xem: vào trang Tác vụ, thấy tài liệu nào đang xử lý, thành công hay lỗi, kèm số đỏ báo lỗi ở thanh bên.
• Sửa/Xóa: đánh dấu đã xem hoặc xóa tác vụ khỏi danh sách.

Người tải tài liệu lên nên có quyền Xem để theo dõi tiến trình.`,
    AppConfig: $localize`Cấu hình ứng dụng: các thiết lập chung của cả hệ thống (OCR, tên và logo ứng dụng…).

• Xem/Sửa: vào trang Cấu hình và thay đổi thiết lập. Ảnh hưởng đến MỌI người dùng, chỉ nên cấp cho người quản trị.`,
    UISettings: $localize`Cài đặt giao diện cá nhân của chính người dùng: ngôn ngữ, giao diện sáng/tối, số tài liệu mỗi trang, các bộ lọc hiện ở thanh bên…

• Xem/Sửa: vào trang Cài đặt và lưu thay đổi.

Nên cấp cho mọi người dùng; thiếu quyền này người dùng không lưu được thiết lập của mình.`,
    User: $localize`Tài khoản người dùng.

• Xem: vào trang Người dùng & Nhóm, thấy danh sách người dùng và chọn được người dùng khi chia sẻ tài liệu.
• Thêm/Sửa/Xóa: tạo, sửa, xóa tài khoản (kể cả nhập hàng loạt từ file).

Người có quyền Sửa người dùng có thể tự nâng quyền cho người khác, chỉ nên cấp cho người quản trị.`,
    Group: $localize`Nhóm người dùng.

• Xem: thấy danh sách nhóm, chọn được nhóm khi chia sẻ tài liệu.
• Thêm/Sửa/Xóa: tạo nhóm, đổi tên, sửa quyền của nhóm, xóa nhóm. Sửa quyền của nhóm ảnh hưởng đến mọi thành viên.`,
    DocumentApprove: $localize`Được duyệt hoặc từ chối tài liệu người khác tải lên.

• Thấy mục Hàng chờ duyệt (kèm số đỏ đếm tài liệu đang chờ) và các tài liệu đang chờ duyệt.
• Tài liệu do chính người này tải lên được duyệt ngay, không phải chờ.`,
    DocumentApproval: $localize`Tài liệu người dùng này tải lên được đưa thẳng vào thư viện, không phải chờ phê duyệt.

Khác với quyền Phê duyệt: người này không duyệt được tài liệu của người khác.`,
    DocumentDownload: $localize`Được lấy file tài liệu ra khỏi hệ thống: tải xuống, in, tải hàng loạt, gửi email, tạo liên kết chia sẻ.

Không có quyền này, người dùng vẫn đọc được tài liệu trên màn hình nhưng các nút tải / in / chia sẻ bị ẩn.`,
    GlobalStatistics: $localize`Thống kê toàn cục: trang Thống kê và các con số tổng được tính trên TOÀN BỘ thư viện.

Không có quyền này, thống kê chỉ tính trên những tài liệu mà người dùng xem được.`,
    SystemMonitoring: $localize`Giám sát hệ thống: xem trang Trạng thái hệ thống (dung lượng, cơ sở dữ liệu, tác vụ nền, phiên bản…).

Quản trị viên (staff) và Quản trị tối cao luôn có quyền này.`,
  } as { [type: string]: string },
}

export const BULK_IMPORT_HELP = $localize`Dùng file mẫu tải ở bước 1 (Excel .xlsx). File CSV cũ với tên cột tiếng Anh (username, email, groups…) vẫn dùng được.

• Tên tài khoản (bắt buộc): tên đăng nhập, không trùng với tài khoản đã có và không lặp lại trong file.
• Email, Tên, Họ: không bắt buộc; email nếu điền phải hợp lệ.
• Nhóm: nhận nhiều nhóm. Danh sách thả xuống chỉ chọn được một nhóm mỗi lần; muốn nhiều nhóm thì gõ tên, cách nhau bởi dấu phẩy (,), ví dụ: Phòng A, Phòng B. Nhóm phải có sẵn.
• Mật khẩu: để trống thì hệ thống tự tạo mật khẩu mạnh; nếu điền phải đủ mạnh.
• Quản trị viên, Quản trị tối cao: chọn Có / Không. Chỉ Quản trị tối cao mới tạo được các tài khoản này.

Bấm "Kiểm tra" để xem từng dòng hợp lệ hay lỗi, vì sao; lúc này chưa tạo tài khoản nào. Sau đó bấm "Tạo tài khoản": chỉ các dòng hợp lệ được tạo. Mật khẩu tự tạo chỉ hiện MỘT lần; hãy sao chép và gửi cho từng người.`
