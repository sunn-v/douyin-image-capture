# Cắt ảnh Douyin

App web nhỏ chạy trên máy nhà (ví dụ Mac mini), mở từ iPhone hoặc PC qua Tailscale.

- **Video:** dán link, kéo timeline (hoặc lùi/tới từng khung hình), bấm **Cắt ảnh** để tải khung hình đó về dưới dạng PNG đúng độ phân giải gốc của video.
- **Bài slide ảnh:** dán link, tải từng ảnh hoặc **Tải tất cả** để nhận một file zip chứa mọi ảnh (ảnh gốc, không watermark).
- **Bố cục:** trên máy tính có 3 cột: lịch sử (có ô tìm theo tiêu đề hoặc kênh), trình phát hoặc ảnh slide, và cột phải gồm các khung hình đã cắt (tải lại từng ảnh hoặc tải zip) cùng thông tin bài. Trên điện thoại là 1 cột, lịch sử mở bằng nút ☰ ở góc.
- **Lịch sử:** mọi bài đã mở hiện ở cuối trang kèm ảnh bìa và kênh. Bấm vào bài để mở lại trong app, bấm tên kênh để mở kênh trên Douyin, **Mở link** để mở bài gốc, nút **Xoá lịch sử** để xoá hết. Lịch sử lưu trong `history.json` và ảnh bìa trong `history-thumbs/` cạnh app (giữ 500 bài gần nhất), nên iPhone và PC thấy chung.

Ảnh luôn được lưu vào máy đang mở app (iPhone lưu vào Tệp, PC vào thư mục Tải xuống).

## Chạy

Cần Node.js 18 trở lên, không cần cài thêm thư viện.

```sh
npm start            # mở http://localhost:8787
PORT=9000 npm start  # đổi cổng
npm test
```

Từ iPhone: mở `http://<tên-máy-tailscale>:8787`.

## Cách hoạt động

- `douyin.js` đọc link chia sẻ, mở trang chia sẻ di động `iesdouyin.com/share/...` và lấy dữ liệu trong `window._ROUTER_DATA`. Nếu trang không có dữ liệu thì thử API web của Douyin.
- `server.js` tải hộ video và ảnh qua `/api/media` (chỉ cho phép tên miền của Douyin) để trình duyệt cắt được khung hình mà không bị chặn CORS.
- `public/index.html` là toàn bộ giao diện. Khung hình được cắt trong trình duyệt bằng canvas.

## Giới hạn đã biết

- Douyin hay đổi cách chặn tải tự động. Nếu báo "Douyin không trả dữ liệu", phần đọc link trong `douyin.js` cần được cập nhật.
- Đừng mở cổng này ra Internet công khai: chỉ dùng trong mạng Tailscale hoặc mạng nhà.
