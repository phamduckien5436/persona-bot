# Trợ lý sản phẩm CukCuk

Nền tảng nội bộ để BA, PD, PO, PM và UI/UX cùng dùng AI cho phân hệ **Thực đơn, món** của CukCuk web. AI làm việc dựa trên một kho dùng chung: persona → use case → lưu ý → chi tiết. Đội góp ý càng nhiều thì kho càng đúng.

| Trang | Dùng để |
|---|---|
| Tư vấn | Hỏi AI. Câu trả lời dẫn mục trong kho đã dùng, bấm vào để xem. Chấm Đúng, Cần sửa hoặc Sai. |
| Kho persona | Xem, thêm, sửa, xác nhận persona, use case, lưu ý và kiến thức chung. |
| Cần duyệt | Duyệt ghi chú gửi từ Claude của mọi người, quyết định các thay đổi AI đề xuất, xác nhận các giả định, chạy đúc rút ngay. |
| Test luồng | Chọn persona và use case, thêm ảnh màn hình, AI đóng vai rồi trả danh sách vấn đề. |
| Kết nối Claude | Mời từng người nối Claude của họ vào kho, xem ai đã gửi bao nhiêu ghi chú, thu hồi quyền. |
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

## Gom ghi chú từ Claude của từng người

Mọi người tiếp tục dùng Claude bằng tài khoản cá nhân. Một connector (chuẩn MCP) cho Claude của họ gửi ghi chú đã chắt lọc về trang **Cần duyệt**, và lấy lại kiến thức đã duyệt. Phần này không cần API key.

**Bật connector.** Claude gọi từ máy chủ của Anthropic nên ứng dụng cần một địa chỉ HTTPS công khai.

*Cách 1: chạy trên VPS Linux.* Cần quyền sudo, [Docker](https://docs.docker.com/engine/install/), và một tên miền (hoặc tên miền con) có bản ghi A trỏ về IP của VPS. Cổng 80 và 443 phải mở ra internet.

```sh
git clone -b claude/project-thread-vvj8wa https://github.com/phamduckien5436/testtt.git
cd testtt
sudo ./cai-vps.sh kho.example.com
```

Lệnh này dựng ứng dụng, tự xin chứng chỉ HTTPS và in ra địa chỉ cùng mật khẩu trang quản trị. Nếu VPS đã có Nginx hay phần mềm khác giữ cổng 80 hoặc 443, lệnh không đụng vào nó mà in ra đoạn cấu hình cần thêm. Vào trang quản trị, mở **Kết nối Claude** và tạo mã mời.

- Cập nhật: `git pull && sudo ./cai-vps.sh`. Dữ liệu và mật khẩu được giữ nguyên.
- Mật khẩu nằm trong file `.env` cạnh lệnh cài.
- Dữ liệu nằm trong Docker volume `cukcuk_data`. Chưa có sao lưu tự động, hãy bật sao lưu của VPS.
- Trang quản trị cũng nằm trên internet, ai có mật khẩu đều xem và sửa được kho.

*Cách 2: thử trên máy mình bằng [đường hầm tạm của Cloudflare](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).*

1. Cài `cloudflared`, chạy `cloudflared tunnel --url http://localhost:3000`, chép địa chỉ `https://….trycloudflare.com` nó in ra.
2. Đặt `PUBLIC_URL=<địa chỉ đó>` trong `.env` rồi chạy `npm start`.
3. Mở http://localhost:3000, vào **Kết nối Claude**, tạo mã mời.

Địa chỉ tạm đổi mỗi lần chạy lại đường hầm, khi đó mọi người phải thêm lại connector. Khi để `HOST` mặc định, đường hầm chỉ mở phần connector, giao diện quản trị từ chối mọi địa chỉ khác localhost. Đừng cấu hình đường hầm đổi header `Host` thành localhost, vì làm vậy sẽ mở luôn giao diện.

**Mỗi người làm một lần:**

1. Mở https://claude.ai/customize/connectors, chọn **Add custom connector**, dán `<PUBLIC_URL>/mcp`. Gói Free thêm được một connector.
2. Bấm **Connect**, nhập mã mời.
3. Dán nội dung [`cukcuk-ghi-chu.md`](public/cukcuk-ghi-chu.md) vào phần **Instructions** của dự án Claude. Tải lên làm file dự án cũng được, nhưng Instructions được áp dụng cho mọi đoạn chat trong dự án.

Lần đầu Claude gọi công cụ sẽ hỏi xin phép. Cuối tuần, gõ "tổng kết ghi chú" để Claude vét những ý còn sót.

**Giới hạn:**

- Claude có thể quên ghi, nên vẫn cần bước tổng kết. Khi tổng kết, nó chỉ chắc chắn đọc được đoạn chat đang mở.
- Máy chủ giới hạn độ dài ghi chú, nhưng không tự nhận ra thông tin khách hàng. File hướng dẫn dặn Claude không gửi, người duyệt vẫn cần để ý.
- Ghi chú có tên người gửi. Hãy báo rõ cho mọi người trước khi mời.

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
