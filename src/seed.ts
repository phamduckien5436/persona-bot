// Kho khởi tạo cho CukCuk web, phân hệ Thực đơn. Nguồn: tài liệu hướng dẫn công khai của CukCuk.
// Mục có `src` lấy từ tài liệu. Mục không có `src` là suy đoán và được gắn nhãn "giả định".
const DOC = 'https://helpv2.cukcuk.vn/vi/kb/';
const ADD = DOC + '1060100_them_mon_an';
const DEL = DOC + 'huong-dan-xoa-thuc-don-nha-hang';
const IMPORT = DOC + '1060100_nhap_khau_thuc_don';
const COMBO = DOC + '1060100_them_combo';
const PRICE = DOC + '1060100_cap_nhat_gia_hang_loat';
const TIMED = DOC + 'thiet-lap-gia-mon-theo-thoi-gian-tren-web-quan-ly';
const PREF = DOC + 'them_so_thich_phuc_vu_cho_thuc_don';
const PHOTO = DOC + '1060100_cap_nhat_anh_hang_loat';
const ROLE = 'https://helpv2.cukcuk.com/en/kb/lam-the-nao-de-vai-tro-quan-ly-nha-hang-khong-duoc-thao-tac-tren-menu-thuc-don/';

export interface SeedNote { text: string; severity: 'cao' | 'trung bình' | 'thấp'; src?: string }
export interface SeedCase { title: string; goal: string; steps: string; exceptions: string; frequency: string; src?: string; notes: SeedNote[] }
export interface SeedPersona { title: string; summary: string; context: string; goals: string; devices: string; skill: string; src?: string; cases: SeedCase[] }

export const personas: SeedPersona[] = [
  {
    title: 'Quản lý nhà hàng',
    summary: 'Người khai báo và giữ thực đơn luôn đúng để nhân viên ghi order, tính tiền',
    context: 'Vừa trông ca vừa sửa thực đơn, hay bị ngắt giữa chừng',
    goals: 'Thực đơn trên máy bán hàng luôn đúng món, đúng giá',
    devices: 'Trình duyệt web trên máy tính',
    skill: 'Thạo nghiệp vụ nhà hàng, không rành kỹ thuật',
    src: DOC.replace('/kb/', '/ac/') + '1060100_quan_ly_thuc_don',
    cases: [
      {
        title: 'Thêm một món mới', goal: 'Món xuất hiện đúng nhóm, đúng giá trên màn hình bán hàng',
        steps: 'Thực đơn → Thêm → Loại: Món ăn → chọn món thông thường, theo nguyên vật liệu hoặc theo nhóm → khai báo Thông tin chung → lưu',
        exceptions: 'Món bán theo kg hoặc theo con; món nằm trong nhóm; món chưa muốn cho hiện khi bán', frequency: 'Khi có món mới', src: ADD,
        notes: [
          { text: 'Tích "Không hiển thị trên thực đơn" thì món không hiện trên màn hình bán hàng, dù đã lưu thành công', severity: 'cao', src: ADD },
          { text: 'Món con trong món theo nhóm mặc định không hiện riêng, phải tích "Hiển thị trên thực đơn"', severity: 'trung bình', src: ADD },
          { text: 'Ba kiểu món (thông thường, theo nguyên vật liệu, theo nhóm) dễ gây nhầm nếu giao diện không giải thích bằng ví dụ', severity: 'cao' },
        ],
      },
      {
        title: 'Ngừng bán hoặc xóa món', goal: 'Món không còn được bán, dữ liệu bán hàng cũ vẫn giữ nguyên',
        steps: 'Chọn món → Xóa. Nếu món đã bán: mở món → Thông tin chung → Ngừng bán → Cất; hoặc Tiện ích khác → Món ngừng bán để làm nhiều món',
        exceptions: 'Món đã có hóa đơn; món đang nằm trong món theo nhóm hoặc theo nguyên vật liệu', frequency: 'Khi hết món hoặc đổi thực đơn', src: DEL,
        notes: [
          { text: 'Món đã phát sinh bán hàng không xóa được, phần mềm báo "đã được sử dụng". Cần chỉ ngay lối sang Ngừng bán', severity: 'cao', src: DEL },
          { text: 'Phải xóa món theo nguyên vật liệu hoặc theo nhóm trước rồi mới xóa được món thông thường mà chúng dùng', severity: 'trung bình', src: DEL },
        ],
      },
      {
        title: 'Cập nhật giá nhiều món', goal: 'Giá mới đúng cho mọi món cần đổi, không sót và không nhầm',
        steps: 'Thực đơn → Tiện ích khác → Cập nhật giá → tải file Excel mẫu → sửa giá → chọn file → Tiếp tục → kiểm tra dữ liệu → Thực hiện',
        exceptions: 'Một số món không hợp lệ; món chưa tích "Thay đổi theo thời giá" nên không có trong file', frequency: 'Khi giá nguyên liệu đổi hoặc theo mùa', src: PRICE,
        notes: [
          { text: 'Món chưa tích "Thay đổi theo thời giá" sẽ không có trong file cập nhật, người dùng dễ tưởng là bị thiếu', severity: 'cao', src: PRICE },
          { text: 'Bước kiểm tra chỉ cập nhật các món hợp lệ. Phải nói rõ món nào lỗi và vì sao trước khi thực hiện', severity: 'cao', src: PRICE },
        ],
      },
      {
        title: 'Đặt giá theo thời gian', goal: 'Giá tự đổi đúng ngày, đúng giờ mà không phải canh',
        steps: 'Bật chính sách giá theo thời gian trong Thiết lập chung → Thực đơn → Tiện ích khác → Thiết lập giá món theo thời gian → Thêm → chọn món, nhập giá → lưu',
        exceptions: 'Chưa bật chính sách; hai đợt giá trùng thời gian', frequency: 'Dịp lễ, khuyến mại, giờ vàng', src: TIMED,
        notes: [
          { text: 'Giá chỉ tự đổi khi chính sách giá theo thời gian đang bật ở một màn hình khác', severity: 'cao', src: TIMED },
          { text: 'Sửa khung giờ ngay trong một món sẽ cập nhật cho toàn bộ thực đơn, cần cảnh báo trước khi lưu', severity: 'cao', src: ADD },
        ],
      },
      {
        title: 'Tạo combo', goal: 'Combo bán được với đúng món thành phần và đúng giá',
        steps: 'Khai báo các món thành phần → Thực đơn → Thêm → Loại: Combo → chọn Cố định món hoặc Tùy chọn món → nhập giá → lưu',
        exceptions: 'Khách không chọn đủ số món; món thành phần khác thuế suất', frequency: 'Theo chương trình bán hàng', src: COMBO,
        notes: [
          { text: 'Các món thành phần phải được khai báo trước khi tạo combo. Đang tạo dở mà thiếu món thì không nên bắt làm lại từ đầu', severity: 'trung bình', src: COMBO },
          { text: 'Món trong combo có thuế suất khác nhau thì nên hỏi cơ quan thuế trước khi đặt thuế cho combo', severity: 'cao', src: COMBO },
        ],
      },
      {
        title: 'Gán sở thích phục vụ cho nhiều món', goal: 'Nhân viên chọn nhanh yêu cầu thường gặp như ít đá, thêm trứng',
        steps: 'Danh mục → Sở thích phục vụ → Thêm → Áp dụng cho món → lọc, Lấy dữ liệu, tích món → mũi tên sang phải → Đồng ý',
        exceptions: 'Sở thích có tốn nguyên vật liệu, phải thêm từ thực đơn và món đã có định lượng', frequency: 'Khi thiết lập ban đầu', src: PREF,
        notes: [{ text: 'Áp dụng cho nhiều sở thích sẽ gán tất cả sở thích đã chọn cho tất cả món đã chọn, cần xem trước kết quả', severity: 'trung bình', src: PREF }],
      },
    ],
  },
  {
    title: 'Người thiết lập ban đầu',
    summary: 'Người nhập toàn bộ thực đơn khi nhà hàng mới dùng CukCuk',
    context: 'Có sẵn file Excel hoặc quyển thực đơn giấy, phải xong trước ngày khai trương',
    goals: 'Đưa hàng trăm món lên hệ thống nhanh, ít sai',
    devices: 'Máy tính, làm việc song song với Excel',
    skill: 'Dùng Excel tốt, lần đầu dùng CukCuk',
    cases: [
      {
        title: 'Nhập khẩu thực đơn từ Excel', goal: 'Toàn bộ món vào hệ thống trong một lần, biết rõ món nào lỗi',
        steps: 'Thực đơn → Nhập khẩu → tải file mẫu → chép dữ liệu → tải file lên → chọn Cập nhật hoặc Bỏ qua khi trùng mã → Tiếp tục → kiểm tra dữ liệu → Thực hiện',
        exceptions: 'Món trùng mã; món không hợp lệ; sai tên cột', frequency: 'Một lần khi bắt đầu, vài lần khi sửa hàng loạt', src: IMPORT,
        notes: [
          { text: 'Khi trùng mã, "Cập nhật" ghi đè dữ liệu đang có bằng dữ liệu trong file. Phải nói rõ hậu quả trước khi chọn', severity: 'cao', src: IMPORT },
          { text: 'Người dùng cần biết từng dòng lỗi ở đâu và sửa ngay được, không phải dò lại cả file', severity: 'cao' },
        ],
      },
      {
        title: 'Cập nhật ảnh cho nhiều món', goal: 'Mỗi món có đúng ảnh của nó',
        steps: 'Đặt tên ảnh trùng mã món → Thực đơn → Tiện ích → Cập nhật ảnh → Chọn ảnh → sửa tên các ảnh bị đánh dấu X → Cập nhật',
        exceptions: 'Tên ảnh không khớp mã món; hơn 100 ảnh; ảnh nặng quá 1 MB', frequency: 'Khi thiết lập ban đầu', src: PHOTO,
        notes: [
          { text: 'Tên file ảnh phải trùng chính xác với mã món, trong khi người dùng thường nhớ tên món chứ không nhớ mã', severity: 'cao', src: PHOTO },
          { text: 'Mỗi lần tối đa 100 ảnh, mỗi ảnh tối đa 1 MB. Cần báo giới hạn trước khi chọn ảnh', severity: 'trung bình', src: PHOTO },
        ],
      },
    ],
  },
  {
    title: 'Kế toán hoặc quản lý kho',
    summary: 'Người khai định lượng để tính xuất kho và giá vốn',
    context: 'Làm giờ hành chính, đối chiếu với sổ kho và công thức của bếp',
    goals: 'Giá vốn và tồn kho sát thực tế',
    devices: 'Máy tính',
    skill: 'Thạo số liệu, ít tham gia bán hàng',
    cases: [
      {
        title: 'Khai định lượng nguyên vật liệu cho món', goal: 'Bán món nào thì kho trừ đúng nguyên liệu của món đó',
        steps: 'Mở món → tab Định lượng nguyên vật liệu → thêm nguyên vật liệu và số lượng → lưu',
        exceptions: 'Đơn vị nhập kho khác đơn vị chế biến; món có nhiều cỡ', frequency: 'Khi có món mới hoặc đổi công thức', src: ADD,
        notes: [
          { text: 'Định lượng là căn cứ tính xuất kho, nên sai số nhỏ sẽ cộng dồn theo từng lần bán', severity: 'cao', src: ADD },
          { text: 'Cần thấy ngay món nào chưa khai định lượng', severity: 'trung bình' },
        ],
      },
      {
        title: 'Kiểm tra giá vốn của combo', goal: 'Biết combo có lãi hay không trước khi bán',
        steps: 'Mở combo → xem giá vốn tự tính theo món thành phần → tích "Tự nhập giá vốn" nếu cần số khác',
        exceptions: 'Combo tùy chọn món, giá vốn đổi theo món khách chọn', frequency: 'Khi tạo hoặc đổi combo', src: COMBO,
        notes: [{ text: 'Cần phân biệt rõ giá vốn tự tính và giá vốn nhập tay', severity: 'trung bình', src: COMBO }],
      },
    ],
  },
  {
    title: 'Chủ nhà hàng',
    summary: 'Người quyết định ai được sửa thực đơn và giá',
    context: 'Ít vào phần mềm, có thể quản lý nhiều cơ sở từ xa',
    goals: 'Không ai tự ý đổi món, đổi giá',
    devices: 'Máy tính, điện thoại',
    skill: 'Xem số liệu là chính, ít thao tác',
    cases: [
      {
        title: 'Giới hạn quyền sửa thực đơn', goal: 'Chỉ người được phép mới thêm, sửa, xóa món',
        steps: 'Thiết lập → Quản lý vai trò → bỏ tích quyền quản lý thực đơn của vai trò cần chặn → lưu',
        exceptions: 'Một người giữ nhiều vai trò', frequency: 'Hiếm, thường khi có nhân sự mới', src: ROLE,
        notes: [
          { text: 'Người bị bỏ quyền không còn thêm, sửa, xóa được món. Giao diện nên nói lý do thay vì chỉ mất nút', severity: 'trung bình' },
        ],
      },
    ],
  },
];

export const knowledge: { title: string; kind: 'fact' | 'rule'; src?: string }[] = [
  { title: 'Món đã có hóa đơn, khuyến mại, phiếu báo hàng hoặc sở thích phục vụ thì không xóa được, chỉ ngừng bán', kind: 'fact', src: DEL },
  { title: 'Ảnh đại diện món nên theo tỉ lệ 4:3', kind: 'fact', src: ADD },
  { title: 'Yêu cầu chế biến nhập khi ghi order sẽ tự cập nhật vào Sở thích phục vụ của món', kind: 'fact', src: ADD },
  { title: 'Thực đơn khai trên web được dùng để ghi order và tính tiền, nên lỗi khai báo sẽ lộ ra lúc đang phục vụ khách', kind: 'fact', src: DOC.replace('/kb/', '/ac/') + '1060100_quan_ly_thuc_don' },
  { title: 'Thao tác ảnh hưởng tới nhiều món phải cho xem trước số món bị ảnh hưởng', kind: 'rule' },
];
