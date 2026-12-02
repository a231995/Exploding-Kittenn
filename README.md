# Exploding Cats Online — V4

Game thẻ bài online nhiều người chơi (2–6 người), dùng Node.js, Express và Socket.IO.

## Điểm mới trong V4
- Bộ minh họa riêng cho 8 nhóm lá bài, được cắt thành ảnh WebP tối ưu dung lượng.
- Lá bài có khung màu theo loại, ảnh lớn, bóng đổ, hiệu ứng ánh sáng và chuyển động khi hover/chọn.
- Hoạt ảnh lá bài bay từ chồng bài về tay khi rút.
- Hiệu ứng hành động nổi ở giữa bàn (rút bài, tấn công, đảo chiều, tiên tri, xáo bài, móc túi, gỡ bom, Mèo Nổ).
- Nhân vật đối thủ có hiệu ứng nhấn khi họ thực hiện hành động.
- Chồng bài rút và chồng bài đã đánh có chiều sâu giả lập.
- Âm thanh được phát theo sự kiện đồng bộ từ máy chủ để tránh phát lặp khi người chơi thao tác.

## Chạy trên Windows
1. Cài Node.js phiên bản 18 trở lên.
2. Giải nén thư mục game.
3. Mở thư mục `exploding-cats-online-v4` trong File Explorer.
4. Bấm thanh địa chỉ, gõ `cmd`, nhấn Enter.
5. Chạy:

```bash
npm install
npm start
```

6. Mở trình duyệt tại `http://localhost:3000`.

## Chơi cùng bạn bè
Để bạn bè ở máy khác truy cập được, cần deploy server lên hosting hỗ trợ Node.js và WebSocket (ví dụ Render), sau đó chia sẻ URL public. `localhost` chỉ dùng trên máy đang chạy server.

## Cấu trúc
- `server.js` — luật chơi và Socket.IO server.
- `public/index.html` — giao diện.
- `public/style.css` — giao diện và hoạt ảnh.
- `public/app.js` — tương tác, hiệu ứng và âm thanh.
- `public/cards/` — hình minh họa lá bài.
- `public/avatars/` — hình nhân vật.
- `public/images/` — hình nền phòng chơi.

## Ghi chú
- Phòng chơi lưu trong RAM; khởi động lại server sẽ xóa các phòng đang hoạt động.
- Gói này đã được rà soát cú pháp JavaScript. Việc cài dependency trong môi trường đóng gói bị timeout nên cần chạy `npm install` trên máy của bạn để tải thư viện và kiểm tra vận hành thực tế.
- Hình minh họa là artwork mới tạo cho dự án, không sử dụng hình ảnh lá bài gốc.
