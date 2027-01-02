# Kiến trúc website Giày Cũ Rích

Viết ngày 2/1/2027, theo code đang chạy trên web (nhánh `main`, bản gộp PR 41). Chưa tính các PR còn mở: 5, 11, 28, 42.

Nguồn: mình đọc code trong repo. Một phần quy tắc nằm trong cơ sở dữ liệu Supabase mà repo không có bản lưu, nên mình đọc thêm ở đó (chỉ xem, không sửa). Chỗ nào chưa chắc thì có dấu **[Chưa chắc]** và gom ở mục 6.

---

## 1. Sơ đồ tổng quan

### Ai dùng

| Ai | Dùng ở đâu | Làm được gì |
|---|---|---|
| Khách | Web `/vi` hoặc `/en`, không cần tài khoản | Xem, lọc giày, đặt mua, quét QR, tra cứu đơn bằng số điện thoại |
| Nhân viên | `/admin` (đăng nhập email) và nhóm Telegram | Xử lý đơn, đăng và sửa giày, gửi ảnh cho khách, ghi cọc, soạn bài Instagram |
| Chủ shop | `/admin` và nhóm Telegram | Như nhân viên, thêm: duyệt đăng Instagram, quản lý nhân viên, cài Telegram, cài báo đơn, xóa giày và xóa đơn |
| App trên máy tiệm | App GCR và app Menu ảnh (code không nằm trong repo này) | Lấy file Excel để nhập KiotViet, lấy danh sách bài cần ghi SOLD, lấy ảnh giày |

### Các phần nối với nhau

```
   KHÁCH              NHÂN VIÊN, CHỦ SHOP            MÁY TIỆM
     |                  |            |                  |
  web /vi /en        /admin     nhóm Telegram        app GCR
     |                  |            |                  |
     +---------+--------+------------+---------+--------+
               |                               |
               v                               v
     +------------------------------------------------+
     |  WEB (Next.js, chạy trên Vercel)               |
     |  trang web + các cổng nhận tin ở /api          |
     +------------------------------------------------+
               |
               v
     +------------------------------------------------+
     |  SUPABASE                                      |
     |  giày, đơn, phiếu cọc, tài khoản, kho ảnh      |
     |  và các quy tắc khóa giày, khớp tiền, đổi Sold |
     +------------------------------------------------+
```

Trang khách và `/admin` cũng gọi thẳng Supabase, không phải lúc nào cũng đi qua `/api`. Supabase tự chặn theo quyền: khách không đọc được bảng đơn hàng.

### Dịch vụ bên ngoài

| Dịch vụ | Dùng để | Chiều nối |
|---|---|---|
| Vercel | Chạy web, 4 việc hẹn giờ mỗi ngày | |
| Supabase | Lưu dữ liệu, ảnh, đăng nhập `/admin` | Hai chiều |
| SePay | Báo tiền vừa vào tài khoản | SePay gọi vào `/api/sepay` |
| MB Bank (VietQR) | Tài khoản nhận tiền đang bật trong code | Web tự vẽ mã QR, không gọi sang ngân hàng |
| Telegram | Nhận ảnh, mã, file Excel; báo đơn, nhắc cọc | Hai chiều |
| Gmail | Gửi mail báo đơn đã có tiền | Web gửi đi |
| Instagram (Meta) | Đăng bài, đọc caption xem đã ghi SOLD chưa | Web gọi sang |
| KiotViet | **Chưa nối trực tiếp.** Chỉ qua file Excel, app GCR và nút "Copy cho KiotViet" | |
| Viettel Post | Chỉ là link tra hành trình. Mã vận đơn do nhân viên dán tay | |
| Zalo | Chỉ là link nhắn shop | |

Việc hẹn giờ trong `vercel.json` (giờ Việt Nam): 3:00 tách nền ảnh còn sót, 3:30 up nốt ảnh Telegram còn sót, 9:00 nhắc giày cọc, 22:00 tổng kết ngày. Ghi chú trong code nói gói Hobby của Vercel có thể chạy trễ gần 1 tiếng.

---

## 2. Luồng đặt hàng

```
 Bấm "Mua ngay"
      |
 Điền thông tin -> xem lại -> "Xác nhận, lấy mã QR"
      |
 Supabase tạo đơn DHxxxx + KHÓA GIÀY 5 PHÚT
      |
 Hiện mã QR có sẵn số tiền và nội dung
      |
      +-- tiền vào, đủ, giày còn bán ---> đơn đổi trạng thái
      |                                     |
      |                     +---------------+---------------+
      |                     |                               |
      |              giao hàng: "paid"            lấy tại shop: "holding"
      |              giày SOLD OUT                giày "Đang được giữ"
      |                                                     |
      |                                       khách tới lấy, shop đổi "Hoàn tất"
      |                                                     |
      |                                               giày SOLD OUT
      |
      +-- hết 5 phút chưa có tiền ------> giày tự mở bán lại
```

### Từng bước

1. **Bấm mua.** Nút chỉ hiện khi giày "Còn hàng". Lúc này giày **chưa bị khóa**.
2. **Điền thông tin.** Có 3 cách nhận:
   - Giao tận nơi: cộng 25.000đ.
   - Lấy tại shop: chọn ngày trong vòng 1 tháng.
   - Giao trong ngày: bắt buộc trả đủ tiền giày, phí ship báo sau.

   Hai cách đầu được chọn cọc (từ 100.000đ) hoặc trả đủ.
3. **Bấm "Xác nhận, lấy mã QR".** Hàm `place_order` trong Supabase kiểm tra lại mọi thứ, lấy giá từ kho dữ liệu chứ không tin giá trên màn hình, tạo đơn, rồi khóa giày 5 phút. Hai người bấm cùng lúc thì chỉ một người được. Một số điện thoại có tối đa 3 đơn chưa trả trong 1 giờ.
4. **Mã QR.** Web vẽ mã có sẵn số tiền và nội dung dạng `HH2618 DH1011`. Người khác mở trang lúc này thấy "Đang có người đặt".
5. **Hết 5 phút.** Giày tự mở bán lại, không cần ai bấm. Đơn vẫn nằm ở "Chờ chuyển khoản", code không có chỗ tự hủy. Khách bấm "Tạo lại mã" để khóa thêm 5 phút nếu giày còn và đơn chưa quá 1 giờ.
6. **Tiền vào.** SePay gọi `/api/sepay`. Web kiểm tra chữ ký, rồi hàm `apply_bank_tx` tìm mã `DHxxxx` trong nội dung chuyển khoản và so số tiền. Cùng một giao dịch gửi lại thì không tính hai lần.
7. **Màn hình khách.** Trang hỏi lại mỗi 4 giây, thấy đơn có tiền thì hiện "Thanh toán thành công".
8. **Báo shop.** Đơn có tiền thì Telegram báo vào nhóm đã tick, kèm mail nếu Gmail đã cài. Đơn mới chưa trả tiền thì không báo.

Shop cũng xác nhận tay được trong `/admin`: đổi trạng thái đơn thì giày đổi theo và vẫn có tin báo.

### Kết quả khi tiền vào

| Tình huống | Web làm gì |
|---|---|
| Đủ tiền, giao hàng (kể cả mới cọc) | Đơn "Đã nhận tiền", giày **Sold out** |
| Đủ tiền, lấy tại shop (kể cả đã trả đủ) | Đơn "Đang giữ giày", giày "Đang được giữ". Bấm "Hoàn tất" mới Sold out |
| Chuyển thiếu | Đơn vẫn chờ, ghi "CHUYỂN THIẾU" |
| Đơn đã hủy, hoặc giày không còn bán | Ghi "CẦN HOÀN TIỀN", shop tự hoàn |
| Không có mã đơn, hoặc mã không khớp | Chỉ lưu giao dịch, không đổi đơn nào. Mình không thấy chỗ nào trong `/admin` hiện các giao dịch này |

"Đủ tiền" nghĩa là đủ số phải chuyển: tiền cọc đã chọn, hoặc cả đơn nếu chọn trả đủ.

**Hai điều cần biết:**
- Nút "Tôi đã chuyển khoản" chỉ chuyển màn hình. Nó không báo shop và không giữ giày thêm.
- Tiền về trễ sau 5 phút vẫn được nhận nếu giày còn bán, kể cả khi người khác đang trong 5 phút của họ. Ai có tiền vào trước thì được đôi đó.

### Sau khi Sold out

Giày hiện "Sold out" thêm 14 ngày rồi tự ẩn khỏi web. Hủy một đơn đã có tiền thì giày mở bán lại, trừ khi đôi đó đang có phiếu cọc.

---

## 3. Luồng giữ giày và đăng hàng

### 3a. Giữ giày

Có 2 đường giữ giày đang chạy:

| | Đơn web "Lấy tại shop" | Phiếu cọc |
|---|---|---|
| Ai tạo | Khách đặt trên web, tiền vào | Nhân viên ghi ở `/admin` → Giày cọc, hoặc nhắn `cọc HH2475 ...` trong Telegram |
| Giữ tối đa | 1 tháng | 1 tháng |
| Khách lấy | Đổi đơn sang "Hoàn tất", hoặc nhắn `đã lấy` | Bấm "Khách đã lấy", hoặc nhắn `đã lấy` |
| Khách bỏ | Hủy đơn, hoặc nhắn `bỏ cọc` | Bấm "Khách bỏ cọc", hoặc nhắn `bỏ cọc` |

- Khách lấy thì giày thành Sold out. Khách bỏ thì giày mở bán lại.
- Đơn web đã trả đủ thì không bỏ cọc qua Telegram được, phải hủy trong `/admin` vì cần hoàn tiền.
- Nhắn `hẹn lại 3 ngày nữa` để dời ngày, tối đa 90 ngày kể từ hôm nhắn.
- Bot nhắc lúc 9 giờ sáng: trước hạn 1 ngày, khi bắt đầu quá hạn, rồi 3 ngày một lần.
- **Quá hạn không tự mở bán lại**, phải có người xử lý.
- Đôi có phiếu cọc thì Supabase chặn không cho tự mở bán lại.

> **Nút "Giữ giày" trên trang giày chưa hoạt động.** Khách bấm chỉ thấy dòng "Đặt hàng online sẽ mở ở giai đoạn 3...", câu này đã cũ.

### 3b. Đăng hàng

```
 File Excel KiotViet (thả vào Telegram, hoặc nhập trong /admin)
      |
 Web thêm giày mới, trạng thái ẨN (chưa có ảnh)
      |
 Nhân viên gửi ảnh (Telegram hoặc /admin)
      |
 Web nén ảnh, lưu kho ảnh, gắn đúng mã
      |
 Giày TỰ HIỆN lên web ---> máy chủ tách nền ảnh đầu để đặt lên kệ
      |
 Bài Instagram có sẵn trong "Chờ duyệt"
      |
 Chủ shop bấm duyệt ---> đăng lên Instagram
```

**Đưa giày lên**
- File Excel: web lấy mã, tên, giá, tồn kho. Size là số ở cuối tên, tự đổi ra cm theo bảng size. Tên chưa ghi hãng thì thêm "Onitsuka Tiger".
- Thêm tay từng đôi trong `/admin` → Giày cũng được.
- File thả vào **Telegram** còn được xếp hàng để app GCR nhập các mã mới vào KiotViet. Nhập file trong `/admin` thì không có bước này.

**Gửi ảnh qua Telegram**
- Từng đôi: gửi ảnh, rồi nhắn mã ngay bên dưới. Bot lấy ảnh nằm giữa mã trước và mã này.
- Hàng loạt: nhắn `bắt đầu`, gửi đúng 6 ảnh mỗi đôi theo thứ tự file, rồi nhắn `xong`.
- Nhắn nhầm mã: sửa tin nhắn đó, bot tự chuyển ảnh.
- Mã chưa có trên web: bot giữ ảnh (dọn sau 60 ngày), khi có mã thì tự up.

**Gửi ảnh trong `/admin`**
- Chọn ảnh từng đôi, up theo tên file (`HH2475_1.jpg`), hoặc chọn hàng loạt trên điện thoại (6 ảnh một đôi).

**Instagram**
- Khung và caption tự điền sẵn. Chỉ chủ shop đăng được. Giày nữ sang @giaycuxinh.sg, giày nam sang @giaycurich.sg. Unisex thì size EU 39 trở xuống sang trang nữ.
- Phải giữ trang mở trong lúc đăng nhiều bài.
- Đôi đã bán thì bài chưa đăng tự rút. Bài đã đăng vào ô "Chờ set SOLD"; web không tự sửa caption được.

**Bán tại tiệm**
- Nhắn `bán HH2475` hoặc `mở lại HH2475` trong Telegram, đổi trạng thái trong `/admin`, hoặc nhập file Excel có tồn kho bằng 0.

---

## 4. Mỗi thư mục làm gì

| Thư mục | Làm gì |
|---|---|
| `src/app/[lang]/` | Các trang khách xem: trang chủ, trang giày, order Nhật, tra cứu đơn, trang nội dung |
| `src/app/admin/` | Vỏ và màu sắc của trang quản trị |
| `src/app/api/` | Các cổng máy móc: SePay, Telegram, Instagram, báo đơn, tách nền, KiotViet, ảnh khung |
| `src/app/globals.css` | Gần như toàn bộ màu, chữ, bố cục trang khách |
| `src/components/` | Các mảnh giao diện trang khách: đầu trang, thẻ giày, kệ giày, form mua, hổ há miệng |
| `src/components/admin/` | Các mục trong `/admin`, kèm phần đọc Excel, nén ảnh, tách nền, ghép khung |
| `src/config/` | Thông tin shop (`site.ts`), tài khoản nhận tiền (`payment.ts`), địa chỉ Supabase (`supabase.ts`) |
| `src/data/` | Bảng size, tỉnh thành, chữ của trang nội dung, giày mẫu |
| `src/lib/` | Phần dùng chung: đọc giày, tạo mã QR, định dạng tiền, chữ Việt và Anh (`i18n.ts`) |
| `src/lib/server/` | Phần chỉ chạy trên máy chủ: bot Telegram, cọc, đăng Instagram, báo đơn, tách nền |
| `src/proxy.ts` | Tự chuyển khách vào `/vi` hoặc `/en` |
| `supabase/migrations/` | Các lần thay đổi cơ sở dữ liệu **từ 21/12/2026** |
| `supabase/functions/tg-bot/` | Phần chạy trên Supabase, làm việc cần quyền cao cho bot và SePay |
| `public/brand/` | Logo, hổ, biểu tượng app quản trị |
| `public/khung/`, `assets/khung/` | Hình khung giày và phông chữ để ghép khung |
| `public/models/`, `public/ort/` | Bộ máy tách nền |
| `public/samples/`, `public/real/` | Ảnh mẫu. Trang Order Nhật vẫn đang dùng `samples` |
| `public/*.bat` | Chương trình cài và gỡ "copy ảnh" cho máy Windows của shop |

---

## 5. Khi chỉ đổi giao diện

### KHÔNG được đụng

| File hoặc thư mục | Đụng vào thì hỏng gì |
|---|---|
| `src/app/api/` (tất cả) | Nhận tiền, bot, báo đơn, Instagram |
| `src/lib/server/` (tất cả) | Như trên |
| `supabase/` (tất cả) | Khóa giày, khớp tiền, Sold out, phân quyền |
| `src/config/payment.ts` | **Tiền vào sai tài khoản** |
| `src/config/supabase.ts` | Mất kết nối dữ liệu |
| `src/lib/vietqr.ts` | Mã QR quét không được hoặc sai tiền |
| `src/lib/supabase.ts`, `sb-browser.ts`, `data.ts`, `types.ts`, `format.ts` | Đọc giày, đặt đơn, ẩn hiện giày, tính ngày |
| `src/lib/cutmask.ts`, `frame-draw.ts`, `frame-name.ts` | Tách nền, ảnh khung |
| `src/components/admin/kiotviet.ts`, `images.ts`, `cutout.ts`, `copyPhotos.ts`, `frames.ts` | Đọc Excel, up ảnh, copy ảnh, khung. Bot Telegram cũng dùng `kiotviet.ts` |
| `src/data/size-chart.ts`, `provinces.ts` | Đổi size ra cm, địa chỉ giao hàng |
| `src/proxy.ts` | Đường link vào web |
| `next.config.ts`, `vercel.json`, `package.json`, `package-lock.json`, `tsconfig.json` | Web không chạy được, mất việc hẹn giờ |
| `public/models/`, `public/ort/`, `public/khung/`, `assets/khung/`, `public/*.bat` | Tách nền, khung, copy ảnh |

### Được sửa phần nhìn, KHÔNG sửa phần xử lý

Các file này trộn giao diện với xử lý. Chỉ đổi chữ, màu, bố cục, và phải thử lại sau khi sửa.

| File | Phải giữ nguyên |
|---|---|
| `src/components/Checkout.tsx` | Các lệnh `place_order`, `renew_order_lock`, `order_status`, đồng hồ, kiểm tra thông tin |
| `src/components/TigerQr.tsx`, đoạn `.co__qr...` trong `globals.css`, 3 ảnh `public/brand/qr-tiger*.webp` | Vị trí và cỡ mã QR trong miệng hổ. Sửa xong phải quét thử |
| `src/components/ProductActions.tsx` | Điều kiện chỉ hiện nút mua khi còn hàng |
| `src/components/OrderLookup.tsx` | Lệnh tra cứu, cách tính tiền đã trả |
| `src/components/ShopBrowser.tsx`, `SizeFinder.tsx` | Cách lọc và link lọc |
| `src/components/admin/*.tsx` | Mọi lệnh lưu, đổi trạng thái, xóa |
| `src/app/[lang]/` | Dòng `dynamic = "force-dynamic"`, các lệnh lấy giày, tên mục `kho-giay` và `hang-moi` (nhiều link trỏ tới) |
| `src/lib/i18n.ts` | Đổi câu chữ được. Giữ tên mục bên trái và các chỗ `{n}`, `{min}`, `{total}`, `{phone}`, `{carrier}` |
| `src/config/site.ts` | Giữ các số `shippingFee`, `deposit`, `soldHideAfterDays` |

### Sửa thoải mái

`globals.css` (trừ đoạn mã QR), `admin.css`, `Header`, `Footer`, `Logo`, `Title`, `Gallery`, `ProductCard`, `ShelfItem`, `FloatingContact`, `JapanAsk`, chữ trong `src/data/pages.ts`, logo và hổ ngủ trong `public/brand/`. Giữ nguyên các đường link và nhãn trạng thái giày.

Trang `/admin` cũng dùng `globals.css`, nên đổi màu hoặc nút chung thì nhìn lại cả `/admin`.

### Con số phải sửa ở 2 nơi

Phí ship 25.000đ, cọc tối thiểu 100.000đ và khóa 5 phút nằm ở cả web (`site.ts`, `payment.ts`) lẫn Supabase (`place_order`, và `renew_order_lock` cho 5 phút). Đổi một nơi thì số khách thấy khác số thật.

---

## 6. Chỗ chưa chắc và chỗ lệch

### Chưa chắc

1. **[Chưa chắc] Khóa bí mật trên Vercel.** Mình thấy code cần khóa của SePay, Telegram, Gmail và Instagram, nhưng không kiểm tra từng khóa đã cài đủ hay còn hạn.
2. **[Chưa chắc] Hàm `tg-bot` trên Supabase.** Mình đọc bản trong repo, chưa so từng dòng với bản đang chạy.
3. **[Chưa chắc] Hai app máy tiệm.** Code không có trong repo, nên tài liệu chỉ ghi phần web cung cấp cho app.
4. **[Chưa chắc] Giờ chạy thật** của các việc hẹn giờ. Mình chỉ đọc lịch cài, chưa xem nhật ký.

### Lệch hoặc thiếu, đã kiểm tra

1. **Repo thiếu phần gốc của cơ sở dữ liệu.** Các bảng đầu tiên và vài hàm quan trọng (`renew_order_lock`, `order_status`, `lookup_orders`, `orders_notify`, hàng đợi ảnh) chỉ có trên Supabase. Nếu phải dựng lại từ repo thì không đủ.
2. **Ảnh khung cho app Menu ảnh chưa chạy hết.** File `20261227_anh_khung.sql` có trong repo nhưng chưa chạy trên Supabase. Đôi nào chưa có bài Instagram thì app chưa lấy được ảnh khung.
3. **Nút "Giữ giày"** chưa hoạt động (mục 3a).
4. **Trang Order Nhật** đang hiện giày mẫu và ảnh vẽ, chưa phải hàng thật.
5. **README.md đã cũ.** Nó vẫn ghi giai đoạn 2, 3, 4 chưa làm và sẽ chạy trên Cloudflare.
6. **Hủy đơn cũ có thể mở khóa nhầm.** Hủy một đơn đang chờ tiền sẽ bỏ khóa của đôi giày, kể cả khi khóa đó thuộc về khách mới hơn. Mình thấy khi đọc quy tắc, chưa thử thật.
7. **Đổi tay trong mục Giày** có thể mở bán lại một đôi đang giữ cho đơn web. Supabase chỉ chặn đôi có phiếu cọc.
8. **Hai cách nhập Excel xử lý khác nhau.** Tồn kho bằng 0 mà giày đang giữ cho đơn web: thả vào Telegram thì giữ nguyên, nhập trong `/admin` thì chuyển sang Sold.
9. **Trang nội dung còn chỗ trống.** `src/data/pages.ts` vẫn có đoạn "[Chờ chủ shop cập nhật]".
