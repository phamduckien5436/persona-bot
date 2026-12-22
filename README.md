# Trợ lý sản phẩm CukCuk

Nền tảng nội bộ để BA, PD, PO, PM và UI/UX cùng dùng AI cho phân hệ **Thực đơn, món** của CukCuk web. AI làm việc dựa trên một kho dùng chung: persona → use case → lưu ý → chi tiết. Đội góp ý càng nhiều thì kho càng đúng.

| Trang | Dùng để |
|---|---|
| Tư vấn | Hỏi AI. Câu trả lời dẫn mục trong kho đã dùng, bấm vào để xem. Chấm Đúng, Cần sửa hoặc Sai. |
| Kho persona | Xem, thêm, sửa, xác nhận persona, use case, lưu ý và kiến thức chung. |
| Cần duyệt | Quyết định các thay đổi AI đề xuất, xác nhận các giả định, chạy đúc rút ngay. |
| Test luồng | Chọn persona và use case, thêm ảnh màn hình, AI đóng vai rồi trả danh sách vấn đề. |
| Cài đặt | Nhập API key, chọn mô hình, kiểm tra kết nối. |

## Chạy thử

Cần Node.js 22.13 trở lên.

```sh
npm install
npm start
```

Mở http://localhost:3000, vào **Cài đặt** và nhập API key tạo ở https://platform.claude.com. Phí API tính riêng với gói Claude cá nhân. Chưa có key thì vẫn xem và sửa được kho.

Nếu không muốn nhập key trên giao diện:

```sh
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

## Cho cả đội dùng

Chép `.env.example` thành `.env`, đặt `HOST=0.0.0.0` và `APP_PASSWORD`. Ứng dụng không chịu mở ra ngoài nếu thiếu mật khẩu. Mật khẩu đi qua HTTP thường nên chỉ dùng trong mạng nội bộ, hoặc đặt sau một máy chủ có HTTPS.

Bản này dùng một mật khẩu chung. Tên và vị trí là do mỗi người tự khai, chưa có tài khoản hay phân quyền.

## AI học thế nào

Mỗi ngày sau 22 giờ (đổi bằng `LEARN_HOUR`), nếu ứng dụng đang chạy, AI đọc các câu hỏi và góp ý mới rồi:

- ghi điều mới vào kho với nhãn **Giả định**, kèm câu gốc và tên người nói;
- không tự sửa mục đang có, chỉ đề xuất ở trang **Cần duyệt**;
- nêu câu nó muốn hỏi đội.

Đây là học qua kho dữ liệu, không phải huấn luyện lại mô hình. Dữ liệu ban đầu lấy từ tài liệu công khai của CukCuk, có link nguồn. Bốn persona ban đầu là phỏng đoán, đội cần xác nhận hoặc sửa.

## Cần biết

- Câu hỏi, góp ý, nội dung kho và ảnh màn hình được gửi tới Claude API. Hãy che thông tin khách hàng trước.
- Mặc định dùng Claude Opus 5.6, mô hình này yêu cầu lưu dữ liệu 30 ngày phía Anthropic. Nếu bộ lọc an toàn từ chối, API tự chuyển sang mô hình dự phòng.
- Test luồng đọc ảnh màn hình, chưa tự bấm trên web hay prototype. Kết quả dùng để lọc lỗi sớm, không thay người dùng thật.
- Dữ liệu và API key nằm trong thư mục `data/`, không đưa lên git. Sao lưu thư mục này khi ứng dụng đã tắt.

## Phát triển

```sh
npm run check   # kiểm tra kiểu
npm test        # dùng máy chủ AI giả, không tốn phí
```
