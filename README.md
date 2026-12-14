# Website Giày Cũ Rích

Website bán giày 2hand và giày order Nhật cho shop Giày Cũ Rích (giaycurich.com).
Công nghệ: Next.js. Sau này sẽ thêm Supabase (dữ liệu, đăng nhập) và chạy trên Cloudflare.

## Tiến độ
- [x] **Giai đoạn 1: Giao diện cho khách** (đang dùng 20 đôi giày mẫu, ảnh là hình vẽ minh họa)
- [ ] Giai đoạn 2: Trang admin, đăng hàng loạt, sửa nội dung
- [ ] Giai đoạn 3: Giỏ hàng, VietQR, giữ giày, tra cứu đơn, email
- [ ] Giai đoạn 4: Tối ưu, bảo mật, đưa lên mạng, hướng dẫn sử dụng

## Chạy thử trên máy tính (Windows)
1. Cài **Node.js** bản LTS tại https://nodejs.org (bấm Next liên tục là xong). Chỉ cần cài một lần.
2. Mở thư mục `giaycurich-web`, bấm vào thanh địa chỉ của cửa sổ thư mục, gõ `cmd` rồi Enter để mở cửa sổ lệnh ngay tại thư mục này.
3. Gõ `npm install` rồi Enter. Lần đầu sẽ mất 1–3 phút để tải các thư viện.
4. Gõ `npm run dev` rồi Enter. Khi thấy chữ `Ready`, mở trình duyệt vào **http://localhost:3000**.
5. Muốn dừng thì bấm `Ctrl + C` trong cửa sổ lệnh.

Mẹo: trong Chrome bấm `F12`, rồi bấm biểu tượng điện thoại (Toggle device toolbar) để xem web như trên iPhone.

> Lưu ý: thư mục này nằm trong OneDrive. Thư mục `node_modules` sinh ra sau bước 3 rất nặng (hàng chục nghìn file), nên OneDrive có thể đồng bộ lâu. Nếu thấy máy chậm, bạn có thể tạm dừng OneDrive khi chạy thử.

## Sửa thông tin shop
File `src/config/site.ts`: số Zalo, TikTok, nhóm Zalo… Chỗ nào để `""` là chưa điền. Giai đoạn 2 các mục này sẽ chuyển vào trang Cài đặt trong admin.

## Cấu trúc chính
- `src/app/[lang]/` các trang (vi = tiếng Việt, en = tiếng Anh)
- `src/lib/data.ts` lớp dữ liệu (giai đoạn 2 đổi sang Supabase)
- `src/lib/types.ts` cấu trúc 1 đôi giày. Mã `code` (GCR1, GCR2…) trùng mã hàng KiotViet
- `src/lib/i18n.ts` toàn bộ chữ tiếng Việt / tiếng Anh
- `src/data/` dữ liệu mẫu và nội dung trang
- `public/samples/` ảnh minh họa của 20 đôi mẫu
