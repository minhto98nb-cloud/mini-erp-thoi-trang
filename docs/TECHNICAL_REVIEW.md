# BÁO CÁO RÀ SOÁT & PHẢN BIỆN KỸ THUẬT: MINI-ERP THỜI TRANG SERVERLESS

**Phiên bản đối chiếu:** 1.0 (Đồng bộ 100% với kiến trúc triển khai `PROJECT.md`)  
**Phạm vi đánh giá:** Tài liệu thiết kế gốc *"MINI-ERP THỜI TRANG SERVERLESS"* (Google Apps Script, Google Sheets, Google Drive) và yêu cầu bổ sung tương thích thực tế trên điện thoại phổ thông **iOS Safari** và **Android Chrome / Samsung Internet**.  
**Ngữ cảnh vận hành mục tiêu:** Cửa hàng bán lẻ & gia công thời trang vận hành trên tài khoản Google cá nhân miễn phí (`@gmail.com`), quy mô 1.000–10.000 SKU, hàng trăm đơn/ngày, đa thiết bị Desktop (quầy thu ngân) & Mobile (kho, livestream, bán hàng tại quầy).

---

## MỤC LỤC
1. [Tóm tắt Điều hành & Ma trận Rủi ro](#1-tóm-tắt-điều-hành--ma-trận-rủi-ro)
2. [Phản biện Chi tiết theo 8 Trụ cột Kỹ thuật](#2-phản-biện-chi-tiết-theo-8-trụ-cột-kỹ-thuật)
   - [Trụ cột 1: Kiến trúc 3 tầng trên GAS / Sheets / Drive & Mô hình Hub-and-Spoke](#trụ-cột-1-kiến-trúc-3-tầng-trên-gas--sheets--drive--mô-hình-hub-and-spoke)
   - [Trụ cột 2: Lược đồ 7 bảng dữ liệu & Quan hệ PK / FK](#trụ-cột-2-lược-đồ-7-bảng-dữ-liệu--quan-hệ-pk--fk)
   - [Trụ cột 3: Xác thực & Phân quyền trên Google Apps Script](#trụ-cột-3-xác-thực--phân-quyền-trên-google-apps-script)
   - [Trụ cột 4: Xử lý Đồng thời & Toàn vẹn Giao dịch](#trụ-cột-4-xử-lý-đồng-thời--toàn-vẹn-giao-dịch)
   - [Trụ cột 5: Công thức Giá vốn (COGS) & Lợi nhuận](#trụ-cột-5-công-thức-giá-vốn-cogs--lợi-nhuận)
   - [Trụ cột 6: Lưu trữ, Nén & Hiển thị Ảnh Google Drive](#trụ-cột-6-lưu-trữ-nén--hiển-thị-ảnh-google-drive)
   - [Trụ cột 7: Tính tương thích & Cài đặt trên Thiết bị Di động (iOS & Android)](#trụ-cột-7-tính-tương-thích--cài-đặt-trên-thiết-bị-di-động-ios--android)
   - [Trụ cột 8: Hạn mức Tài khoản `@gmail.com` & Khả năng Mở rộng](#trụ-cột-8-hạn-mức-tài-khoản-gmailcom--khả-năng-mở-rộng)
3. [Quyết định Điều chỉnh Kiến trúc Áp dụng vào Hệ thống](#3-quyết-định-điều-chỉnh-kiến-trúc-áp-dụng-vào-hệ-thống)
4. [Ma trận Kiểm chứng & Đối chiếu Triển khai](#4-ma-trận-kiểm-chứng--đối-chiếu-triển-khai)

---

## 1. Tóm tắt Điều hành & Ma trận Rủi ro

### 1.1. Kết luận Đánh giá Tổng quan (Executive Verdict)
Tài liệu thiết kế gốc *"MINI-ERP THỜI TRANG SERVERLESS"* **mô hình hóa rất tốt bài toán nghiệp vụ đặc thù của ngành bán lẻ thời trang**: tách bảng ảnh `HinhAnh` (1–Nhiều) cho mẫu/vải/bảng size, tách bảng `NguonNhap` cho nhiều xưởng/shop đầu mối, chốt giá vốn tại thời điểm bán (`GiaVonApDung`) kết hợp theo dõi từng lô `LoNhap` (cộng phí ship/thuế), và lựa chọn đúng nền tảng $0 chi phí hạ tầng.

**Tuy nhiên, nếu triển khai nguyên văn bản thiết kế gốc lên tài khoản `@gmail.com` miễn phí và vận hành trên điện thoại iOS/Android thực tế, hệ thống sẽ sụp đổ ở môi trường sản xuất (Production Failure)** vì 3 nhóm nguyên nhân gốc rễ:
1. **Bế tắc Xác thực & Rò rỉ Bảo mật (`Critical`)**: Tài liệu gốc giả định `Session.getActiveUser().getEmail()` hoạt động trơn tru trên Web App. Thực tế trên tài khoản `@gmail.com`, chế độ `Execute as: Me` luôn trả về chuỗi rỗng `""` (khóa 100% nhân viên), còn chuyển sang `Execute as: User accessing the web app` lại buộc chủ shop chia sẻ quyền Editor file Google Sheets gốc — khiến mọi nhân viên mở thẳng Sheet để xem giá vốn, lợi nhuận hoặc tự sửa cột `VaiTro` thành `Admin`, đồng thời gây **vòng lặp đăng nhập OAuth vô tận** khi ghim ra màn hình chính iOS.
2. **Đứt gãy Toàn vẹn Kho & Sai lệch Công thức Tài chính (`Critical` / `High`)**: Google Sheets không có transaction ACID; việc thiếu `SpreadsheetApp.flush()` trước `releaseLock()` gây lỗi đọc dữ liệu cũ (bán trùng món cuối cùng), thiếu cơ chế rollback khi lỗi giữa chừng giữa 3 bảng `LoNhap` / `SanPham` / `DonBan`, thiếu `TrangThaiDon` và `ChiTietLo` để hoàn kho FIFO khi hủy đơn, và công thức `BienLoiNhuan_%` bị chia cho `0` (`-Infinity`) hoặc **đảo dấu thành `+500%` trên đơn bán lỗ/voucher vượt giá**.
3. **Đụng trần Nền tảng Web App, Ảnh Drive & Di động (`High` / `Medium`)**: Truy cập ảnh qua `lh3.googleusercontent.com` hoặc `drive.google.com/thumbnail` bị lỗi `403 Forbidden` do cơ chế chặn cookie bên thứ 3 (Chrome/Safari ITP) đối với file riêng tư; tải toàn bộ Base64 qua `google.script.run` làm tràn payload/RAM V8; `canvas.toDataURL('image/webp')` trên iOS Safari âm thầm rơi về PNG nặng gấp 8–10 lần; ảnh camera 48MP gây OOM sập tab trên Android 2–4 GB RAM; `CacheService` trần 100 KB/key vỡ ngay ở ~280–350 SKU; và bàn phím ảo Android/Safe-Area iOS che khuất thanh điều hướng.

Do đó, đội ngũ triển khai **giữ nguyên tinh thần nghiệp vụ và mô hình 3 tầng Serverless của thiết kế gốc**, đồng thời **áp dụng bắt buộc bộ điều chỉnh kiến trúc** được tổng hợp trong Báo cáo này và chuẩn hóa trong `PROJECT.md`.

### 1.2. Ma trận Rủi ro Toàn diện (8 Trụ cột Kỹ thuật)

| STT | Trụ cột | Vấn đề Kỹ thuật Cốt lõi | Mức độ | Rủi ro Vận hành Thực tế | Giải pháp Khắc phục (Đã đồng bộ `PROJECT.md`) |
|---|---|---|---|---|---|
| 1 | **Trụ cột 1**<br>Kiến trúc 3 tầng & Hub-Spoke | `google.script.run` xếp hàng 10 call/tab & dùng chung **30 slot thực thi đồng thời của Owner** (`Execute as: Me`) | **High** | 5–6 nhân viên mở app cùng lúc (mỗi người gọi 5–6 API khởi động) chạm ngưỡng 30 slot, văng lỗi `"Too many simultaneous executions"`. | Gộp dữ liệu khởi tạo vào **1 endpoint duy nhất `apiGetBootstrapData(token)`** (chỉ trả metadata, không kèm Base64). |
| 2 | **Trụ cột 1**<br>Kiến trúc 3 tầng & Hub-Spoke | `doPost(e)` chuyển hướng `302 Found`, **mất hoàn toàn HTTP Headers**, chặn CORS `OPTIONS` & bẫy trang HTML đăng nhập | **High** | Tích hợp Hub–Spoke dùng `Authorization`/`X-API-Key` header bị `undefined`; `fetch` JSON từ trình duyệt bị chặn CORS; thiếu `Anyone` làm `JSON.parse()` sập vì nhận HTML login. | Triển khai `doPost(e)` với `Execute as: Me` + `Anyone`; xác thực bằng **HMAC-SHA256 / secret + timestamp trong JSON body** đối chiếu `PropertiesService`; client ngoài dùng `text/plain` Simple Request. |
| 3 | **Trụ cột 1**<br>Kiến trúc 3 tầng & Hub-Spoke | Lộ quyền Caller Permissions khi dùng **GAS Libraries** giữa các chi nhánh | **Low-Medium** | Dùng GAS Library buộc share quyền Editor Sheet Hub cho tài khoản chạy Spoke, phá vỡ cách ly tài chính giữa các chi nhánh. | Dùng **`UrlFetchApp` + `doPost`** cho mô hình đa chi nhánh độc lập (chỉ dùng Library nếu cùng 1 Owner nội bộ). |
| 4 | **Trụ cột 2**<br>Lược đồ 7 bảng & PK/FK | `SanPham.MauSize` là 1 cột text đơn trị & thiếu thao tác tách biến thể SKU | **High** | Gộp nhiều màu/size vào 1 dòng làm không theo dõi được tồn kho/giá vốn riêng cho từng `(Mẫu × Màu × Size)`, gây bán âm thực tế. | Chuẩn hóa **1 Biến thể = 1 SKU (`MaSP`)** (vd: `VAY01-DO-S`), giữ nguyên 11 cột `SanPham` và thêm tính năng **Nhân bản biến thể (Duplicate SKU)**. |
| 5 | **Trụ cột 2**<br>Lược đồ 7 bảng & PK/FK | `DonBan` va chạm PK `MaDon` khi bán nhiều món, thiếu `TrangThaiDon` & `ChiTietLo` | **High** | Đơn 3 sản phẩm trùng `MaDon` phá PK; hủy đơn buộc xóa dòng (mất audit) và không biết hoàn trả đúng số lượng về từng lô `LoNhap` FIFO nào. | Giữ 12 cột gốc của `DonBan`, thêm 3 cột đuôi **`TrangThaiDon`, `ChiTietLo`, `GhiChu`**; sinh mã dòng đơn duy nhất & thêm `apiCancelSalesOrder` hoàn kho nguyên tử. |
| 6 | **Trụ cột 2**<br>Lược đồ 7 bảng & PK/FK | `KhachHang.SoDienThoai` bị Sheets ép kiểu số làm mất số `0` đầu; `LinkMua` XSS; `HinhAnh` mồ côi | **Medium** | `"0901234567"` biến thành `901234567` gây trượt tìm kiếm; `javascript:` trong `LinkMua` gây XSS; xóa ảnh đại diện để lại `FileID` hỏng ở `SanPham.AnhDaiDien_ID`. | Đặt định dạng `@` (Plain Text) + chuẩn hóa `+84`/`'` ở backend; kiểm tra URL chỉ nhận `http://`/`https://` + escape HTML; đồng bộ lại `AnhDaiDien_ID` khi xóa ảnh. |
| 7 | **Trụ cột 2**<br>Lược đồ 7 bảng & PK/FK | Mâu thuẫn định dạng lưu trữ `Archive_ERP_[Nam].xlsx` vs Google Sheet gốc | **Low-Medium** | File `.xlsx` tĩnh không thể mở/ghi nối tiếp bằng `SpreadsheetApp.openById()`; đặt tên `.xlsx` cho Google Sheet gây hiểu nhầm định dạng. | Lưu trữ vào **Google Sheet thuần `Archive_ERP_[Nam]`** trong `/ERP_ThoiTrang/_Archive/`, kèm nút/URL tải bản xuất `.xlsx` khi cần. |
| 8 | **Trụ cột 3**<br>Xác thực & Phân quyền GAS | Thế lưỡng nan `Session.getActiveUser().getEmail()` rỗng trên `@gmail.com` (`Execute as: Me`) vs lộ toàn bộ Sheet gốc (`Execute as: User`) | **Critical** | Hoặc 100% nhân viên không đăng nhập được, hoặc nhân viên mở trực tiếp Google Sheet đọc sạch giá vốn, lợi nhuận và tự sửa `PhanQuyen` thành `Admin`. | Cố định **`Execute as: Me` + `Anyone`**, Sheet/Drive Private 100%; chuyển sang **Hybrid Auth (Email + PIN hash SHA-256 + salt)**, token lưu `localStorage`, fallback `Session` chỉ khi khác rỗng. |
| 9 | **Trụ cột 3**<br>Xác thực & Phân quyền GAS | Phiên 12h vượt trần cứng `21.600s` (6h) của `CacheService` & nguy cơ rò rỉ trường giá vốn từ cache dùng chung | **High** | Truyền `43200` vào `CacheService.put()` văng lỗi `Invalid argument`; trả nhầm payload cache của Admin cho `NhanVien` làm lộ giá vốn. | Dùng HMAC token hạn `12h` kết hợp `CacheService` (`<= 21600s` sliding refresh); **luôn chạy bộ lọc RBAC (lược 12 trường nhạy cảm) sau khi đọc cache**. |
| 10 | **Trụ cột 4**<br>Đồng thời & Giao dịch | Thiếu `SpreadsheetApp.flush()` trước `releaseLock()`, thiếu Rollback đa bảng & `waitLock(30000)` ném Exception | **Critical** | Nhân viên B đọc stale buffer của A gây **bán âm tồn kho**; lỗi giữa chừng làm `LoNhap` bị trừ nhưng `SanPham`/`DonBan` không cập nhật; timeout văng lỗi thô. | Bọc `waitLock(30000)` trong `try...catch` (`LOCK_TIMEOUT`), đọc tươi trong lock, giữ Pre-mutation Snapshot, gọi **`SpreadsheetApp.flush()` trước `releaseLock()`**, rollback trả `WRITE_ROLLBACK`. |
| 11 | **Trụ cột 4**<br>Đồng thời & Giao dịch | Giữ `ScriptLock` khi gọi `DriveApp.createFile` & race condition tạo trùng thư mục `[MaSP]` | **Medium** | Upload ảnh mất 2–4s/ảnh giữ `ScriptLock` làm treo toàn bộ quầy thu ngân; 2 upload đồng thời tạo 2 thư mục trùng tên `[MaSP]`. | Tách `DriveApp.createFile` **ra ngoài `ScriptLock`**; chỉ khóa ngắn/cache bước `getOrCreateProductFolder` và bước ghi dòng `HinhAnh`; dọn file mồ côi nếu ghi Sheet lỗi. |
| 12 | **Trụ cột 5**<br>Công thức Giá vốn & Lợi nhuận | Chia cho `0` (`SoLuongNhap <= 0`, `DoanhThuThuan == 0`) & **đảo dấu dương giả (`+500%`)** khi `DoanhThuThuan < 0` | **High** | Voucher 100% gây `-Infinity`/`#NUM!` phá Dashboard; đơn lỗ (phí sàn + giảm giá > giá bán) cho ra biên lợi nhuận `+500%` sai lệch báo cáo. | Chặn `SoLuongNhap > 0`, `GiaNhapDonVi >= 0`, `PhiShip_Thue >= 0`; nếu `DoanhThuThuan <= 0` gán **`BienLoiNhuan_% = 0`**; chuẩn hóa FIFO tất định `(NgayNhap ASC, rowIndex ASC)` + đồng bộ `GiaVonBinhQuan`. |
| 13 | **Trụ cột 6**<br>Ảnh Drive & Nén Canvas | Link `lh3.googleusercontent.com` / `drive.google.com/thumbnail` bị `403 Forbidden` (cookie/ITP) vs lộ thiết kế nếu public | **High** | Nhân viên đăng nhập bằng PIN trên iPhone/Chrome không thấy toàn bộ ảnh sản phẩm (`403`), hoặc phải bật public link làm lộ mẫu thiết kế mới. | Giữ ảnh Drive **Private 100%**, bỏ hoàn toàn URL `lh3`/thumbnail; phục vụ Base64 Data URI theo lô nhỏ qua backend `DriveService.gs`. |
| 14 | **Trụ cột 6**<br>Ảnh Drive & Nén Canvas | Nạp sẵn toàn bộ Base64 đụng trần ~50 MB `google.script.run` / V8 Heap; iOS Safari `toDataURL('image/webp')` rơi về PNG; Android 48MP OOM; HEIC & Thùng rác 15 GB | **High** | Load 100 sản phẩm Base64 làm sập V8 / đứng mạng 4G; iPhone nén ra PNG ~2 MB đốt sạch 15 GB nhanh gấp 8 lần; chụp 48MP sập tab Chrome Android giá rẻ; file trong Trash vẫn ăn 15 GB. | Bootstrap chỉ trả metadata; gọi **`apiGetImagesBatch` tối đa 8 ảnh/lần** + `Map` cache; kiểm tra `startsWith('data:image/webp')` fallback **JPEG 0.82**; dùng `createImageBitmap` + `{ alpha: false }` + zero canvas; bắt lỗi HEIC & nhắc dọn Trash. |
| 15 | **Trụ cột 7**<br>Di động iOS & Android | iOS Standalone Cookie Partitioning gây **vòng lặp đăng nhập OAuth**; `HtmlService` chỉ cho 4 `addMetaTag` & bỏ qua `manifest.json` trong iframe | **Critical** | Ghim app ra màn hình chính iPhone theo thiết kế gốc bị lặp đăng nhập Google vô tận; không tạo được WebAPK/icon tùy biến trực tiếp trên `/exec`. | Deploy `Execute as: Me` + `Anyone` + **PIN + `localStorage`** cắt đứt vòng lặp OAuth; cấu hình đủ 4 `addMetaTag` + `XFrameOptionsMode.ALLOWALL` + hướng dẫn Web Shortcut (kèm tùy chọn vỏ PWA ngoài). |
| 16 | **Trụ cột 7**<br>Di động iOS & Android | iOS `<16px` auto-zoom, `100vh`/`fixed` jitter, `safe-area-inset` = `0px` trong iframe; bàn phím ảo Android che Bottom Nav; chạm nhầm `<44px` | **Medium** | Bấm ô nhập bị phóng to kẹt màn hình iPhone; thanh nav dính đè lên ô nhập khi mở bàn phím Samsung Internet/Chrome; thanh Home iPhone che nút nav. | App Shell flexbox (`inset: 0`), `font-size: 16px` cho input, `max(8px, env(safe-area-inset-bottom, 8px))`, lắng nghe `focusin` + `visualViewport` ẩn `.bottom-nav` (`keyboard-open`), nút `>= 44px` + `touch-action: manipulation`. |
| 17 | **Trụ cột 8**<br>Hạn mức `@gmail.com` & Mở rộng | `CacheService` trần **100 KB/key** (vỡ ở ~280–350 SKU), `PropertiesService` 9 KB/key, `DriveApp` rate limit ẩn & 300 đơn/ngày vượt 15k dòng sau < 2 tháng | **High** | Lưu danh mục 1.000–10.000 SKU vào 1 key `CacheService` ném lỗi `Argument too large`; đợi cuối năm mới archive làm `DonBan` phình >100k dòng khiến POS treo 10–15s/đơn. | Viết **Chunked Cache Helper (`< 90 KB`/chunk, <= 1000 item, TTL <= 21600s)**; cache `folderId` tránh `DriveApp` limit; chạy `apiArchiveYear` theo ngưỡng dòng (>10.000 dòng) hoặc cuối năm. |

---

## 2. Phản biện Chi tiết theo 8 Trụ cột Kỹ thuật

---

### Trụ cột 1: Kiến trúc 3 tầng trên GAS / Sheets / Drive & Mô hình Hub-and-Spoke

#### 1.1. Tầng giao diện trong Sandbox Iframe & Nghẽn cổ chai `google.script.run`
- **Tuyên bố trong tài liệu gốc**:
  > *"Hệ thống được phát hành trực tiếp qua đường dẫn `/exec` của Apps Script Web App... Điều phối các lệnh gọi bất đồng bộ qua `google.script.run`... hoàn toàn đáp ứng tốt nhu cầu quản lý từ 1.000 đến 10.000 mặt hàng và hàng trăm đơn phát sinh mỗi ngày."*
- **Hành vi thực tế của nền tảng**:
  - Khi người dùng mở URL `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`, Google không phục vụ HTML trực tiếp từ `script.google.com`. Toàn bộ mã nguồn `HtmlService` được biên dịch và nhúng trong một **sandboxed `<iframe>` cách ly nguồn gốc** chạy tại tên miền `https://n-...-script.googleusercontent.com` (chế độ `IFRAME` mặc định).
  - Cầu nối RPC `google.script.run` có **hàng đợi tối đa 10 lời gọi song song trên mỗi tab trình duyệt** (lệnh gọi thứ 11 bị trình duyệt giữ lại chờ đến khi có lệnh hoàn tất).
  - Quan trọng hơn: ở phía server, tài khoản `@gmail.com` giới hạn **30 lượt thực thi đồng thời trên mỗi User**, nhưng khi triển khai `Execute as: Me (Owner)`, **tất cả nhân viên đều chạy dưới danh nghĩa Owner nên dùng chung đúng 30 slot này**.
- **Kịch bản lỗi thực tế tại cửa hàng**:
  - Giờ cao điểm livestream buổi tối, có 6 nhân viên cùng mở app trên điện thoại. Nếu giao diện Frontend gọi song song 6 hàm riêng lẻ lúc khởi động (`getSession`, `getDashboard`, `getProducts`, `getCustomers`, `getSuppliers`, `getOrders`), tổng cộng `6 × 6 = 36` request bắn tới GAS cùng lúc → **6 request cuối bị từ chối với lỗi hệ thống `"Exception: There are too many scripts running simultaneously for this Google account"`**, làm màn hình khởi động của nhân viên bị trắng hoặc thiếu dữ liệu.
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - Hợp nhất toàn bộ dữ liệu khởi tạo màn hình đầu tiên vào **1 hàm API duy nhất: `apiGetBootstrapData(token)`**, trả về đồng thời `{ user, dashboard, products, customers, suppliers, recentOrders, recentLots }` (chỉ chứa metadata, tuyệt đối không nhúng chuỗi Base64 ảnh).
  - Phía Frontend tuần tự hóa các đợt tải ảnh bổ sung (`apiGetImagesBatch`) tối đa 8 ảnh/lần gọi và giữ cache trong RAM trình duyệt.

#### 1.2. Cơ chế `doPost(e)` trong Hub-and-Spoke: `302 Found`, Mất HTTP Header, CORS & HTML Login Trap
- **Tuyên bố trong tài liệu gốc**:
  > *"Các kho dữ liệu thành viên (Spokes) độc lập phục vụ từng chi nhánh, kết nối trao đổi dữ liệu an toàn thông qua Google Apps Script Libraries hoặc qua giao thức API nội bộ sử dụng `UrlFetchApp` với phương thức `doPost`."*
- **Hành vi thực tế của nền tảng**:
  1. **Chuyển hướng `HTTP 302 Found`**: Khi nhận request `POST` tới `/exec`, máy chủ `script.google.com` thực thi `doPost(e)` nhưng **trả mã `302 Found`** trỏ tới một URL một lần (one-time redirect URL) trên `script.googleusercontent.com`. Nếu client gọi API không bật `followRedirects` (hoặc dùng `curl` không có `-L`), client chỉ nhận body chuyển hướng rỗng hoặc lỗi 302; một số HTTP client còn tự hạ `POST` thành `GET` ở bước redirect nếu xử lý sai chuẩn.
  2. **Mất hoàn toàn HTTP Request Headers (`e.headers` không tồn tại)**: Đối tượng sự kiện `e` mà GAS truyền vào `doPost(e)` chỉ chứa `e.parameter`, `e.parameters`, `e.postData` (`contents`, `type`, `length`), `e.contentLength`, `e.queryString`, `e.pathInfo`. **GAS tước bỏ toàn bộ HTTP headers** — không có `e.headers`. Mọi cơ chế xác thực chuẩn REST như `Authorization: Bearer <token>` hoặc `X-Hub-Signature` đặt ở HTTP header đều vô hình ở server.
  3. **Chặn CORS & Preflight `OPTIONS`**: GAS Web App không hỗ trợ hàm `doOptions(e)` và không cho phép gắn header `Access-Control-Allow-Origin` tùy chỉnh. Nếu một ứng dụng web bên ngoài gửi `POST` với `Content-Type: application/json` hoặc header tùy biến, trình duyệt bắn preflight `OPTIONS` và bị chặn CORS ngay lập tức. Workaround duy nhất từ trình duyệt là dùng Simple Request (`Content-Type: text/plain;charset=utf-8`) và đọc JSON qua `JSON.parse(e.postData.contents)`.
  4. **Bẫy trả về trang HTML đăng nhập Google**: Nếu Deployment không đặt **`Execute as: Me`** và **`Who has access: Anyone`**, lời gọi `UrlFetchApp.fetch(hubUrl, { method: 'post', ... })` từ Spoke (vốn không mang cookie phiên trình duyệt) sẽ nhận mã `200 OK` chứa mã nguồn HTML trang `accounts.google.com`.
- **Kịch bản lỗi thực tế tại cửa hàng**:
  - Cửa hàng mở chi nhánh 2 (Spoke) gọi `UrlFetchApp.fetch()` lên Hub với header `Authorization: Bearer secret123` để đồng bộ đơn. Phía Hub kiểm tra header không thấy (hoặc deployment đang để `Anyone with Google account`), Hub trả về trang HTML đăng nhập Google. Spoke chạy `JSON.parse(response.getContentText())` và lập tức văng **`SyntaxError: Unexpected token '<', "<!doctype "... is not valid JSON`**.
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - Triển khai `doPost(e)` trong `Code.gs` với cấu hình **`Execute as: Me` + `Who has access: Anyone`**.
  - Đặt bí mật xác thực (`sharedSecret` hoặc chữ ký **HMAC-SHA256** tính qua `Utilities.computeHmacSha256Signature(timestamp + "." + payload, secret)`) + `timestamp` chống replay (cửa sổ hợp lệ ±300 giây) **nằm trực tiếp trong JSON body** (`e.postData.contents`), đối chiếu với khóa lưu trong `PropertiesService.getScriptProperties()`.
  - Trả về chuẩn JSON bằng `ContentService.createTextOutput(JSON.stringify(...)).setMimeType(ContentService.MimeType.JSON)`.

#### 1.3. So sánh `GAS Libraries` vs `UrlFetchApp` (`doPost`) cho Hub-and-Spoke
| Tiêu chí đánh giá | Google Apps Script Libraries | Web App API (`UrlFetchApp` + `doPost`) |
|---|---|---|
| **Phân quyền & Cách ly dữ liệu** | Chạy theo **quyền của người gọi (Caller Permissions)**. Muốn Spoke đọc/ghi dữ liệu Hub qua Library, tài khoản vận hành Spoke **bắt buộc phải được share quyền Editor trực tiếp vào file Sheet Hub** → Rò rỉ dữ liệu tài chính giữa các chi nhánh. | Chạy theo **`Execute as: Me` của Hub**. Spoke **không cần bất kỳ quyền truy cập nào vào Sheet/Drive của Hub** → Cách ly hoàn toàn kho trung tâm. |
| **Độ trễ thực thi** | Chạy trong cùng V8 Isolate (~`0–5 ms` overhead). | Tốn HTTP round-trip + `302` redirect + container startup (**~400 – 2.500 ms/lần**). |
| **Quản lý phiên bản** | Phải ghim số phiên bản (`Version N`); mỗi lần sửa Hub phải tạo Version mới và cập nhật từng Spoke (chế độ `HEAD` không an toàn trên production). | Tách rời (Decoupled): cập nhật deployment tại Hub, URL `/exec` phía Spoke giữ nguyên. |
| **Xử lý lỗi & Quota** | Ngoại lệ ném thẳng sang Spoke; không tốn quota `UrlFetchApp`. | Trả JSON lỗi chuẩn hóa; **tiêu tốn quota `UrlFetchApp`** (20.000 calls/ngày, 50 MB/ngày trên `@gmail.com`). |

**Kết luận**: Chỉ dùng GAS Library nếu mọi chi nhánh thuộc cùng 1 Owner và không cần tách quyền xem dữ liệu tổng hợp; trong mọi mô hình đa chi nhánh tách quyền, bắt buộc dùng **`UrlFetchApp` + `doPost` + HMAC/Secret trong JSON body**.

---

### Trụ cột 2: Lược đồ 7 bảng dữ liệu & Quan hệ PK / FK

#### 2.1. `SanPham.MauSize` một cột text vs Biến thể SKU Thời trang
- **Tuyên bố trong tài liệu gốc**:
  > *"SanPham: `MaSP, TenSP, DanhMuc, MauSize, GiaBanNiemYet, GiaVonBinhQuan, TonKho, TonToiThieu, AnhDaiDien_ID, TrangThai, CapNhat` | PK: `MaSP`"*
- **Hành vi thực tế & Bất cập nghiệp vụ**:
  - Một mẫu đầm thời trang điển hình có 2–3 màu × 3–4 size = 6–12 biến thể. Nếu tạo 1 dòng `MaSP = "VAY01"` và gõ `MauSize = "Đỏ (S, M, L), Đen (S, M)"`, `TonKho = 12`, bảng `SanPham` và `LoNhap` (vốn liên kết FK qua `MaSP`) **không thể biết** `Đỏ - M` còn mấy chiếc và `Đen - S` đã hết hàng hay chưa. Đồng thời, nhiều xưởng may tính giá sỉ khác nhau cho size lớn (`XL/XXL`) hoặc màu đặc biệt.
- **Kịch bản lỗi thực tế tại cửa hàng**:
  - Khách đặt mua `VAY01 - Đỏ - Size S`. Trên hệ thống thấy `TonKho = 12`, nhân viên xác nhận đơn, nhưng khi ra kho kiểm tra thì `Đỏ - Size S` đã bán hết từ hôm qua, 12 cái còn lại toàn là `Đen - Size L`. Cửa hàng buộc phải xin lỗi hủy đơn khách, mất uy tín và mất phí phạt hủy đơn sàn TMĐT.
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - Giữ nguyên cấu trúc 11 cột chuẩn của `SanPham` để không phá vỡ schema gốc, áp dụng quy ước nghiêm ngặt: **1 Biến thể Màu/Size = 1 mã SKU (`MaSP`)**, ví dụ `VAY01-DO-S` (`MauSize: "Đỏ - S"`), `VAY01-DEN-L` (`MauSize: "Đen - L"`).
  - Bổ sung chức năng **"Nhân bản biến thể (Duplicate SKU)"** trên giao diện `ProductService` / `Scripts.html` cho phép sao chép nhanh `TenSP`, `DanhMuc`, `GiaBanNiemYet`, `TonToiThieu`, `AnhDaiDien_ID` sang biến thể mới chỉ trong 2 giây nhưng vẫn quản lý `TonKho`, `LoNhap` và `DonBan` độc lập tuyệt đối.

#### 2.2. `DonBan`: Va chạm PK `MaDon` với giỏ nhiều món & Thiếu `TrangThaiDon`, `ChiTietLo`
- **Tuyên bố trong tài liệu gốc**:
  > *"DonBan: `MaDon, NgayBan, MaKH, TenKH, MaSP, SoLuong, GiaBanThucTe, GiamGia_PhiSan, GiaVonApDung, LoiNhuan, BienLoiNhuan_%, NguoiTao` | PK: `MaDon`"*
- **Hành vi thực tế & 3 Lỗ hổng dữ liệu**:
  1. **Va chạm Khóa chính (`PK: MaDon`)**: Một khách hàng tại quầy thường mua 2–5 sản phẩm trong cùng 1 hóa đơn. Vì mỗi dòng `DonBan` chỉ chứa 1 cột `MaSP` và 1 cột `SoLuong`, nếu ghi 3 dòng có cùng `MaDon = "DH001"`, cột khóa chính `MaDon` bị trùng lặp — mọi thao tác tra cứu/cập nhật/hủy theo `MaDon` chỉ trúng dòng đầu tiên và bỏ sót 2 dòng sau.
  2. **Thiếu `TrangThaiDon`**: Thiết kế gốc không có trạng thái đơn (`HoanThanh`, `DaHuy`, `HoanTra`). Khi khách đổi/trả hàng hoặc hủy đơn, nhân viên không có cách nào hủy hợp lệ ngoài việc xóa thẳng dòng trong Google Sheet — làm mất dấu vết kiểm toán (audit trail) và sai lệch doanh thu/tồn kho.
  3. **Thiếu `ChiTietLo` khiến hủy đơn FIFO không thể hoàn kho đúng lô**: Khi đơn hàng xuất kho theo cơ chế FIFO trừ dần vào nhiều lô `LoNhap` có giá vốn khác nhau, bảng `DonBan` gốc chỉ lưu duy nhất con số trung bình `GiaVonApDung`. Khi hủy đơn, hệ thống không biết đã lấy bao nhiêu cái từ lô nào để cộng trả lại `LoNhap.TonConLai`.
- **Kịch bản lỗi thực tế tại cửa hàng**:
  - Đơn `DH001` bán 4 chiếc áo `AO01-TRANG-M`, hệ thống FIFO trừ `2` chiếc ở `LO01` (giá vốn `100.000đ`) và `2` chiếc ở `LO02` (giá vốn `150.000đ`), ghi `GiaVonApDung = 125.000đ`. Hai ngày sau khách báo hủy đơn. Do không lưu `ChiTietLo`, nhân viên hoặc không hoàn được `LoNhap` (làm lệch vĩnh viễn `SUM(LoNhap.TonConLai)` với `SanPham.TonKho`), hoặc cộng bừa `4` chiếc vào `LO02` khiến giá vốn tồn kho bị đẩy lên sai lệch!
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - Giữ nguyên thứ tự 12 cột gốc của `DonBan`, **bổ sung 3 cột vận hành ở cuối bảng**: `TrangThaiDon` (mặc định `'HoanThanh'`, hủy là `'DaHuy'`), `ChiTietLo` (chuỗi JSON `[{"maLo":"LO01","soLuong":2,"giaVon":100000},...]`), và `GhiChu`.
  - Hỗ trợ giỏ hàng nhiều sản phẩm trong `apiCreateSalesOrder(token, orderDto)` bằng cách phát sinh mã dòng duy nhất cho từng mặt hàng (`DH20261203-001-1`, `DH20261203-001-2`, hoặc nhóm mã hóa đơn chung trong `GhiChu`), đảm bảo `MaDon` luôn là PK duy nhất.
  - Triển khai `apiCancelSalesOrder(token, maDon)`: đọc `ChiTietLo` dưới `ScriptLock`, cộng hoàn chính xác từng lô vào `LoNhap.TonConLai`, tính lại `SanPham.TonKho` và `GiaVonBinhQuan`, rồi đổi `TrangThaiDon = 'DaHuy'`.

#### 2.3. `KhachHang.SoDienThoai` mất số `0` đầu, `HinhAnh` mồ côi, `NguonNhap.LinkMua` XSS & `LoNhap` FIFO
- **`KhachHang.SoDienThoai` bị Google Sheets ép kiểu số**:
  - *Hành vi thực tế*: Khi `setValues()` ghi `"0901234567"` vào ô định dạng mặc định (`Automatic`), Google Sheets tự động chuyển thành số `901234567`, **cắt mất số `0` ở đầu**. Khi khách đọc số `"0901234567"` để tìm lại hồ sơ VIP, truy vấn chuỗi so khớp thất bại hoặc tạo trùng bản ghi khách hàng mới; khi nhập `+84 901 234 567` cũng gây trùng lặp.
  - *Khắc phục*: Trong `initDatabase()`, ép định dạng Plain Text `sheet.getRange('C:C').setNumberFormat('@')` cho cột `SoDienThoai`; ở backend (`apiSaveCustomer`, `apiListCustomers`), chuẩn hóa số điện thoại (đổi đầu `+84`/`84` thành `0`, xóa khoảng trắng/dấu chấm/gạch ngang) và đảm bảo lưu dạng chuỗi (giữ `'` prefix khi cần).
- **Tham chiếu mồ côi `HinhAnh` ↔ `SanPham.AnhDaiDien_ID`**:
  - *Hành vi thực tế*: Khi gọi xóa ảnh đang được chọn làm `AnhDaiDien_ID` của sản phẩm, `DriveService` gọi `file.setTrashed(true)` và xóa dòng ở `HinhAnh`, nhưng `SanPham.AnhDaiDien_ID` vẫn giữ ID tệp đã vào thùng rác → giao diện danh mục hiển thị lỗi không tải được ảnh đại diện.
  - *Khắc phục*: Trong `apiDeleteProductImage(token, idAnh)`, kiểm tra ngay trong vùng khóa Sheet nếu `SanPham.AnhDaiDien_ID === deletedFileId` thì tự động cập nhật sang `FileID` của ảnh còn lại có `ThuTu` nhỏ nhất (hoặc `""` nếu hết ảnh).
- **Lỗ hổng XSS qua `NguonNhap.LinkMua`**:
  - *Hành vi thực tế*: Nếu kẻ xấu hoặc dữ liệu copy-paste đưa `javascript:fetch(...)` hoặc `data:text/html,...` vào ô `LinkMua` và Frontend render `<a href="...">`, người dùng bấm vào link nhập hàng sẽ kích hoạt mã độc ngay trong ngữ cảnh phiên đăng nhập Web App.
  - *Khắc phục*: Backend (`apiSaveSupplier`) và Frontend bắt buộc kiểm tra giao thức URL chỉ cho phép `http://` hoặc `https://` (trả `VALIDATION_ERROR` nếu sai), luôn dùng `escapeHtml()` và `target="_blank" rel="noopener noreferrer"`.
- **Thứ tự FIFO tất định trên `LoNhap`**:
  - *Hành vi thực tế*: Nếu trong cùng 1 ngày (`2026-12-03`) shop nhập 2 lô `LO01` và `LO02` với giá khác nhau, việc chỉ sắp xếp theo `NgayNhap` (hai giá trị bằng nhau) có thể tạo thứ tự không ổn định tùy engine JS.
  - *Khắc phục*: Luôn lọc `TonConLai > 0` và sắp xếp theo khóa kép tất định **`(NgayNhap ASC, rowIndex ASC)`**.

#### 2.4. Mâu thuẫn định dạng `Archive_ERP_[Nam].xlsx`
- **Tuyên bố trong tài liệu gốc**:
  > *"chuyển toàn bộ các bản ghi của bảng DonBan và LoNhap đã tất toán sang một file Google Sheets lưu trữ riêng (`Archive_ERP_[Nam].xlsx`)"*
- **Hành vi thực tế của nền tảng**:
  - `SpreadsheetApp.create("Archive_ERP_2026")` tạo một **Google Sheets thuần** (MIME `application/vnd.google-apps.spreadsheet`), không có đuôi `.xlsx` và không phải tệp nhị phân Excel.
  - Ngược lại, nếu chuyển đổi thành tệp `.xlsx` thực sự (qua endpoint `/export?format=xlsx`), tệp `.xlsx` tĩnh trên Drive **không thể mở và ghi nối tiếp bằng `SpreadsheetApp.openById()`** ở những lần lưu trữ tiếp theo trong cùng năm hoặc năm kế tiếp.
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - Tạo và ghi nối tiếp vào **Google Sheet thuần đặt tên `Archive_ERP_[Nam]`** lưu trong thư mục `/ERP_ThoiTrang/_Archive/`. Khi `Admin` cần tải file Excel về máy kế toán, trả kèm liên kết xuất file `https://docs.google.com/spreadsheets/d/{archiveId}/export?format=xlsx`.

---

### Trụ cột 3: Xác thực & Phân quyền trên Google Apps Script

#### 3.1. Thế lưỡng nan chết người của `Session.getActiveUser().getEmail()` trên `@gmail.com`
- **Tuyên bố trong tài liệu gốc**:
  > *"Auth.gs: Nhận diện người dùng đang đăng nhập thông qua `Session.getActiveUser().getEmail()`. Đối chiếu bảng `PhanQuyen` để xác định vai trò (`Admin` hoặc `NhanVien`). Tự động lược bỏ các trường nhạy cảm... khỏi gói dữ liệu JSON trước khi trả về máy client nếu người dùng là `NhanVien`."*
- **Hành vi thực tế của nền tảng (Verified GAS Security Model)**:
  GAS Web App chỉ có 2 chế độ quyền thực thi (`Execute as`), và **cả hai đều làm sập thiết kế `Auth.gs` gốc trên tài khoản `@gmail.com`**:
  1. **Nếu Deploy `Execute as: Me (Owner)`**: Theo chính sách bảo vệ quyền riêng tư tài khoản cá nhân của Google, `Session.getActiveUser().getEmail()` **luôn trả về chuỗi rỗng `""`** đối với mọi người dùng `@gmail.com` khác (API này chỉ trả về email đáng tin cậy trong cùng tổ chức trả phí Google Workspace có quản trị viên domain, hoặc đôi khi chỉ cho chính Owner).
     - *Hậu quả*: Mọi `NhanVien` truy cập Web App đều có `email = ""`, không khớp bất kỳ dòng nào trong `PhanQuyen` → **100% nhân viên bị từ chối truy cập ngay từ giây đầu tiên**.
  2. **Nếu Deploy `Execute as: User accessing the web app`**: `Session.getActiveUser().getEmail()` lấy được email sau khi nhân viên bấm màn hình xin quyền OAuth (kèm cảnh báo *"Google hasn't verified this app"*). **NHƯNG** lúc này mọi lệnh `SpreadsheetApp.openById()` và `DriveApp` đều chạy bằng **danh nghĩa tài khoản của nhân viên**. Muốn đọc/ghi đơn hàng, chủ shop **bắt buộc phải cấp quyền Editor (Chỉnh sửa)** file Google Sheet tổng và thư mục Drive `/ERP_ThoiTrang/` cho toàn bộ nhân viên!
     - *Hậu quả bảo mật thảm họa*: Chỉ cần mở Google Drive cá nhân → mục *"Được chia sẻ với tôi"*, nhân viên thấy ngay file Sheet tổng, mở xem toàn bộ cột `GiaNhapDonVi`, `GiaVonThucTe`, `GiaVonBinhQuan`, `LoiNhuan`, **và thậm chí sửa trực tiếp ô `VaiTro` của mình trong sheet `PhanQuyen` từ `NhanVien` thành `Admin`**. Toàn bộ tầng lọc RBAC ở `Auth.gs` trở thành vô nghĩa. Ngoài ra, trên iPhone khi ghim ra màn hình chính, OAuth còn vướng vòng lặp đăng nhập vô tận (xem Trụ cột 7).

#### 3.2. Giải pháp Xác thực Lai (Hybrid Auth) & Lọc Dữ liệu Hậu Cache (Aligned `PROJECT.md`)
- **Kiến trúc triển khai cố định**:
  - Deploy Web App với **`Execute as: Me (Owner)`** và **`Who has access: Anyone`**.
  - File Google Sheet trung tâm và thư mục Drive `/ERP_ThoiTrang/` đặt **Private 100% (chỉ một mình Owner có quyền truy cập)**. Nhân viên không bao giờ biết và không thể mở trực tiếp Sheet/Drive gốc.
- **Mở rộng bảng `PhanQuyen` & Băm mật khẩu**:
  - Giữ nguyên 3 cột gốc và thêm 2 cột đuôi: `['Email', 'HoTen', 'VaiTro', 'PinHash', 'TrangThai']`.
  - `PinHash`: Băm PIN (4–8 ký tự/chữ số) cùng chuỗi muối ngẫu nhiên (`PIN_SALT` lưu trong `PropertiesService.getScriptProperties()`) bằng `Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, ...)` — tuyệt đối không lưu PIN dạng văn bản thuần trong Sheet.
  - `TrangThai`: `'Active'` hoặc `'Locked'` (cho phép Admin khóa ngay nhân viên nghỉ việc mà không xóa lịch sử).
- **Xử lý Giới hạn Trần `21.600s` (6 giờ) của `CacheService` cho Phiên 12 giờ**:
  - *Bẫy nền tảng*: `PROJECT.md` định nghĩa phiên đăng nhập **12 giờ (`12h TTL`)**, nhưng hàm `CacheService.put(key, value, expirationInSeconds)` có **trần cứng tối đa là `21.600` giây (6 giờ)**. Nếu code truyền `43200` (12 giờ), GAS sẽ ném ngoại lệ `Invalid argument: expirationInSeconds` và làm sập `apiLogin`!
  - *Khắc phục kỹ thuật*: Sử dụng **Signed HMAC Token** (chứa `email`, `vaiTro`, `exp = now + 43200000`, `jti`, ký bằng `HMAC_SECRET` lưu trong `PropertiesService`) kết hợp lưu trạng thái/thu hồi trong `CacheService` với tham số TTL hợp lệ **`21600` giây** và tự động gia hạn trượt (sliding refresh `<= 21600s`) mỗi khi người dùng thao tác (hoặc lưu phiên vào `CacheService` với `21600s` sliding refresh + kiểm tra chữ ký HMAC cho phép kéo dài đủ 12h ca bán hàng mà không bao giờ truyền `> 21600` vào `CacheService.put`). Client lưu `token` vào `localStorage`.
  - *Fallback SSO thông minh*: Trong `apiGetSessionInfo(token)`, nếu chưa có `token` nhưng `Session.getActiveUser().getEmail()` trả về giá trị khác rỗng (ngữ cảnh Owner đang mở trực tiếp hoặc tài khoản Google Workspace) và khớp tài khoản `Active` trong `PhanQuyen`, hệ thống tự cấp phiên token hợp lệ mà không đòi PIN; mọi tài khoản `@gmail.com` thông thường đi qua form `apiLogin(email, pin)`.
- **Lọc RBAC Bắt buộc Sau Cache (Post-Cache Field Stripping)**:
  - Tuyệt đối không lưu dữ liệu đã gán quyền lẫn lộn vào cache rồi trả thẳng ra client. Luôn lấy dữ liệu từ Sheet hoặc Cache, sau đó chạy hàm lọc `stripSensitiveFieldsForRole(payload, user.vaiTro)` ở tầng biên API trước khi trả về client.
  - Khi `user.vaiTro !== 'Admin'` (`NhanVien`), phải **tước bỏ triệt để toàn bộ 12 trường nhạy cảm** sau:
    `GiaVonApDung`, `GiaVonBinhQuan`, `LoiNhuan`, `BienLoiNhuan_%`, `GiaNhapDonVi`, `PhiShip_Thue`, `GiaVonThucTe`, `ChiTietLo`, `PinHash`, `tongVon`, `tongLoiNhuan`, `bienLoiNhuanTB`.
  - Các API quản trị (`apiManageUsers`, `apiArchiveYear`, `apiInitDatabase` qua API) kiểm tra `user.vaiTro === 'Admin'`, trả `{ ok: false, code: 'FORBIDDEN' }` nếu là `NhanVien`.

---

### Trụ cột 4: Xử lý Đồng thời & Toàn vẹn Giao dịch

#### 4.1. Cơ chế `LockService.getScriptLock().waitLock(30000)` & Bẫy Write Buffering (`SpreadsheetApp.flush()`)
- **Tuyên bố trong tài liệu gốc**:
  > *"Sử dụng khóa đồng thời `LockService.getScriptLock()` với thời gian chờ tối đa 30 giây để ngăn chặn xung đột dữ liệu (Race Condition) khi nhiều nhân viên cùng xuất kho một sản phẩm hoặc cùng nhập hàng đồng thời."*
- **Hành vi thực tế của nền tảng**:
  1. **`waitLock(30000)` ném Exception khi hết giờ**: Khác với `tryLock(30000)` (trả về `false`), `waitLock(30000)` **ném thẳng `Error: Lock timeout`** nếu đợi quá 30 giây. Nếu không bọc trong `try...catch`, GAS trả lỗi thô cho Frontend. Ngoài ra, toàn hệ thống dùng chung 1 `ScriptLock`: nếu mỗi giao dịch đọc+ghi 3 sheet tốn ~2,5–3 giây, chỉ cần 11–12 nhân viên bấm "Lưu đơn" cùng giây, người thứ 12 sẽ chạm mốc 30 giây và bị `LOCK_TIMEOUT`.
  2. **Ghi đệm bất đồng bộ (Write Buffering) & Stale Read**: Để tối ưu hiệu năng, `SpreadsheetApp` **không ghi ngay lập tức lệnh `setValues()` xuống file Google Sheets vật lý**, mà gộp trong bộ nhớ đệm (write buffer) cho đến khi script kết thúc hoặc khi gặp lệnh `SpreadsheetApp.flush()`.
     - *Lỗ hổng chí mạng*: Nếu code gọi `lock.releaseLock()` ở cuối hàm **trước** khi gọi `SpreadsheetApp.flush()` (hoặc chỉ để GAS tự flush lúc kết thúc hàm sau khi `finally` đã nhả lock!), request thứ 2 đang xếp hàng sẽ lao vào vùng khóa và gọi `getValues()` **đúng vào khoảnh khắc dữ liệu của request thứ 1 vẫn nằm trong buffer chưa ghi xuống file** → **Đọc dữ liệu cũ (Stale Read)!**
- **Kịch bản lỗi thực tế tại cửa hàng**:
  - Mẫu váy `VAY01-DO-S` chỉ còn đúng `TonKho = 1` chiếc cuối cùng.
  - Lúc 20:05:00.100, Nhân viên A (livestream) bấm chốt đơn `1` chiếc. Lúc 20:05:00.300, Nhân viên B (tại quầy) cũng bấm chốt đơn `1` chiếc.
  - Nhân viên A lấy `ScriptLock`, trừ `TonKho` từ `1 -> 0` bằng `setValues()`, rời khỏi khối `try` và nhả `lock.releaseLock()` trong `finally` **mà chưa gọi `SpreadsheetApp.flush()`**.
  - Nhân viên B nhận `ScriptLock` ngay lập tức ở mili-giây kế tiếp, đọc `SanPham.getValues()` thấy `TonKho` vẫn bằng `1`, trừ tiếp thành `0` (hoặc `-1` sau khi flush chồng đè)! Cả hai nhân viên đều báo "Chốt đơn thành công" cho 1 chiếc váy duy nhất.

#### 4.2. Thiếu Transaction ACID trên 3 Sheet & Quy trình Giao dịch Nguyên tử
- **Hành vi thực tế**: Google Sheets không có `BEGIN TRANSACTION / COMMIT / ROLLBACK`. Một lệnh tạo đơn `apiCreateSalesOrder` phải ghi đổi đồng thời **3 sheet riêng biệt** (`LoNhap`, `SanPham`, `DonBan`). Nếu `LoNhap.setValues()` thành công nhưng `SanPham.setValues()` hoặc `DonBan.setValues()` gặp lỗi mạng nội bộ Google, vượt giới hạn ô hoặc timeout 6 phút, trạng thái kho bị xé lẻ vĩnh viễn (`LoNhap.TonConLai` đã giảm nhưng `DonBan` chưa có đơn và `SanPham.TonKho` giữ nguyên).
- **Quy trình Giao dịch Nguyên tử Chuẩn hóa (Aligned `PROJECT.md`)**:
  1. Gọi `lock.waitLock(30000)` trong `try...catch`; nếu bắt lỗi timeout → trả `{ ok: false, code: 'LOCK_TIMEOUT' }`.
  2. **Đọc tươi (Fresh Read) bên trong khóa**: Đọc `LoNhap`, `SanPham` trực tiếp từ Sheet bằng `getDataRange().getValues()` (tuyệt đối không dùng dữ liệu tồn kho từ `CacheService`).
  3. Kiểm tra điều kiện tồn kho (`TonKho >= SoLuong`), tính toán mảng thay đổi trên RAM.
  4. Lưu **Pre-mutation Snapshot**: Sao lưu bản gốc các hàng/vùng dữ liệu của `LoNhap`, `SanPham` và chỉ số dòng cuối của `DonBan` trước khi ghi.
  5. Ghi theo lô `range.setValues()`, sau đó gọi **`SpreadsheetApp.flush()` bắt buộc BÊN TRONG khối `try` TRƯỚC KHI nhả khóa**.
  6. Nếu ghi hoặc `flush()` ném ngoại lệ → khối `catch` thực hiện **Compensating Rollback** (ghi trả lại snapshot gốc của `LoNhap`, `SanPham`, xóa các dòng `DonBan` mới chèn dở nếu có, gọi `SpreadsheetApp.flush()`), trả `{ ok: false, code: 'WRITE_ROLLBACK' }`.
  7. Chỉ vô hiệu hóa/cập nhật `CacheService` sau khi `flush()` thành công; luôn gọi `lock.releaseLock()` trong `finally`.

#### 4.3. Tách `DriveApp.createFile` khỏi `ScriptLock` & Khóa ngắn cho Thư mục Drive
- **Hành vi thực tế**: Lệnh `DriveApp.createFile(blob)` mất trung bình **1,5 – 4 giây/ảnh** (lâu hơn nếu ảnh 250 KB trên mạng chậm). Nếu giữ `ScriptLock` toàn cục trong lúc upload ảnh, chỉ cần 3 nhân viên tải lên 10 ảnh cho mẫu mới sẽ khóa chết toàn bộ quầy thu ngân suốt 25–40 giây → mọi giao dịch `DonBan` văng `LOCK_TIMEOUT`. Ngược lại, nếu kiểm tra `root.getFoldersByName(maSp)` mà không đồng bộ hóa, 2 request upload đầu tiên cho `VAY01` chạy song song sẽ tạo ra **2 thư mục trùng tên `VAY01`** trên Drive.
- **Phương án khắc phục**:
  - Giữ `DriveApp.createFile(blob)` hoàn toàn **bên ngoài `ScriptLock` giao dịch kho**.
  - Cho hàm `getOrCreateProductFolder(maSp)`: ưu tiên tra `folderId` từ `CacheService`; nếu chưa có mới xin khóa ngắn tạo/tìm thư mục và cache lại ID.
  - Sau khi tạo xong file Drive, chỉ xin `ScriptLock` rất ngắn (`< 300ms`) để ghi 1 dòng vào sheet `HinhAnh` và cập nhật `SanPham.AnhDaiDien_ID` (nếu trống). Nếu ghi Sheet thất bại, gọi `file.setTrashed(true)` để dọn sạch file Drive mồ côi.

---

### Trụ cột 5: Công thức Giá vốn (COGS) & Lợi nhuận

#### 5.1. Rủi ro Đầu vào Âm / Bằng 0 tại `LoNhap`
- **Tuyên bố trong tài liệu gốc**:
  > *"`GiaVonThucTe = (GiaNhapDonVi * SoLuongNhap + PhiShip_Thue) / SoLuongNhap`"*
- **Hành vi thực tế & Lỗi toán học**:
  - Nếu `SoLuongNhap <= 0`: Phép chia cho `0` tạo giá trị `Infinity` hoặc `NaN` trong JavaScript; khi ghi xuống Google Sheets sẽ hiển thị lỗi `#NUM!` hoặc `#DIV/0!`, lây lan sang toàn bộ cột `GiaVonBinhQuan` của `SanPham` và báo cáo Dashboard. Nếu nhập số âm sẽ làm giảm sai tồn kho.
  - Nếu `GiaNhapDonVi < 0` hoặc `PhiShip_Thue < 0`: Tạo ra `GiaVonThucTe` âm, thổi phồng lợi nhuận ảo.
- **Phương án khắc phục**: Xác thực đầu vào chặt chẽ ở `apiCreatePurchaseLot` trước khi vào khóa: `SoLuongNhap` phải là số nguyên `> 0`, `GiaNhapDonVi >= 0`, `PhiShip_Thue >= 0` (trả `VALIDATION_ERROR` nếu vi phạm). Làm tròn giá vốn VND theo `Math.round()`.

#### 5.2. Lỗi Chia cho `0` & Nghịch lý Đảo dấu Âm tại `DonBan.BienLoiNhuan_%`
- **Tuyên bố trong tài liệu gốc**:
  > *"`LoiNhuan = (GiaBanThucTe - GiamGia_PhiSan - GiaVonApDung) * SoLuong`"*  
  > *"`BienLoiNhuan_% = (LoiNhuan / ((GiaBanThucTe - GiamGia_PhiSan) * SoLuong)) * 100`"*
- **Hành vi thực tế & 2 Kịch bản Sai số Nghiêm trọng**:
  1. **Kịch bản A — Đơn tặng KOL / Voucher 100% (`DoanhThuThuan == 0`)**:
     - Bán váy `GiaBanThucTe = 250.000đ`, áp voucher 100% `GiamGia_PhiSan = 250.000đ`, `GiaVonApDung = 120.000đ`, `SoLuong = 1`.
     - `DoanhThuThuan = (250.000 - 250.000) * 1 = 0đ`; `LoiNhuan = -120.000đ`.
     - Công thức gốc tính: `(-120.000 / 0) * 100 = -Infinity` → ghi xuống Sheets thành `"-Infinity"` hoặc `#NUM!`, phá hỏng mọi phép tính tổng hợp `bienLoiNhuanTB` trên Dashboard.
  2. **Kịch bản B — Xả kho / Phí sàn + Voucher vượt Giá bán (`DoanhThuThuan < 0` — Bẫy Đảo dấu Dương Giả)**:
     - Flash-sale chiếc áo với `GiaBanThucTe = 100.000đ`, nhưng tổng `GiamGia_PhiSan` (voucher shop + phí sàn TikTok/Shopee + freeship) là `120.000đ`, `GiaVonApDung = 80.000đ`, `SoLuong = 1`.
     - `DoanhThuThuan = (100.000 - 120.000) * 1 = -20.000đ`.
     - `LoiNhuan = (-20.000 - 80.000) * 1 = -100.000đ` (**Thực tế lỗ nặng 100.000đ**).
     - Công thức gốc: `BienLoiNhuan_% = (-100.000 / -20.000) * 100 = +500%`!! **Số âm chia số âm biến thành `+500%`**, làm báo cáo tài chính hiển thị đơn hàng lỗ nặng thành siêu lợi nhuận `+500%`!
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - Tính `doanhThuThuan = (GiaBanThucTe - GiamGia_PhiSan) * SoLuong`.
  - Áp dụng guard bắt buộc: **nếu `doanhThuThuan <= 0` thì gán `BienLoiNhuan_% = 0`** (tuyệt đối không chia cho số `<= 0`).
  - Khi `doanhThuThuan > 0`, tính `Math.round((loiNhuan / doanhThuThuan) * 10000) / 100` (làm tròn 2 chữ số thập phân).

#### 5.3. Ví dụ Số học Chuẩn hóa: Tách Lô FIFO Nhiều Đợt, Đồng bộ `GiaVonBinhQuan` & Hoàn Kho Hủy Đơn
Tài liệu gốc chưa mô tả thuật toán xử lý khi một đơn bán tiêu thụ đồng thời nhiều lô `LoNhap` có giá vốn khác nhau và cách đồng bộ lại `SanPham.GiaVonBinhQuan`. Cơ chế chuẩn hóa được áp dụng như sau:

- **Trạng thái đầu kỳ của SKU `VAY01-DO-S`**:
  - Lô `LO01` (`NgayNhap: 2026-11-01`, dòng 2): `TonConLai = 2`, `GiaVonThucTe = 100.000đ`.
  - Lô `LO02` (`NgayNhap: 2026-11-15`, dòng 3): `TonConLai = 5`, `GiaVonThucTe = 150.000đ`.
  - `SanPham`: `TonKho = 7`, `GiaVonBinhQuan = Math.round((2 * 100.000 + 5 * 150.000) / 7) = 135.714đ`.
- **Phát sinh Đơn bán `DH001`**: `SoLuong = 4`, `GiaBanThucTe = 250.000đ`, `GiamGia_PhiSan = 10.000đ`.
  1. **Tiêu thụ FIFO tất định theo `(NgayNhap ASC, rowIndex ASC)`**:
     - Rút `2` cái từ `LO01` (`LO01.TonConLai: 2 → 0`, tổng giá vốn lô `= 2 × 100.000 = 200.000đ`).
     - Rút `2` cái từ `LO02` (`LO02.TonConLai: 5 → 3`, tổng giá vốn lô `= 2 × 150.000 = 300.000đ`).
  2. **Chốt Snapshot `GiaVonApDung` tại thời điểm bán**:
     - `GiaVonApDung = Math.round((200.000 + 300.000) / 4) = 125.000đ`.
     - `LoiNhuan = (250.000 - 10.000 - 125.000) * 4 = 460.000đ`.
     - `BienLoiNhuan_% = Math.round((460.000 / 960.000) * 10000) / 100 = 47.92%`.
     - Ghi cột `ChiTietLo = '[{"maLo":"LO01","soLuong":2,"giaVon":100000},{"maLo":"LO02","soLuong":2,"giaVon":150000}]'`.
  3. **Đồng bộ `SanPham` từ các lô còn tồn**:
     - `SanPham.TonKho = 0 + 3 = 3`.
     - `SanPham.GiaVonBinhQuan = Math.round((3 * 150.000) / 3) = 150.000đ` (nếu `TonKho == 0`, đặt `GiaVonBinhQuan = 0`).
  4. **Khi hủy đơn `apiCancelSalesOrder(token, 'DH001')`**:
     - Đọc `ChiTietLo`, cộng `+2` vào `LO01.TonConLai` (`0 → 2`) và `+2` vào `LO02.TonConLai` (`3 → 5`).
     - Tính lại `SanPham.TonKho = 7`, `SanPham.GiaVonBinhQuan = 135.714đ`.
     - Cập nhật `DonBan.TrangThaiDon = 'DaHuy'` (bảo toàn lịch sử giao dịch).
- *(Tương thích tồn kho khởi tạo)*: Nếu cửa hàng nhập tồn đầu kỳ trực tiếp vào `SanPham.TonKho` mà chưa tạo bản ghi `LoNhap` tương ứng cho phần chênh lệch, phần số lượng chưa khớp lô sẽ lấy `SanPham.GiaVonBinhQuan` làm fallback (chỉ khi `SanPham.TonKho >= SoLuong`), đảm bảo không chặn bán hàng khi chuyển đổi dữ liệu cũ.

---

### Trụ cột 6: Lưu trữ, Nén & Hiển thị Ảnh Google Drive

#### 6.1. Lỗi `403 Forbidden` trên `lh3.googleusercontent.com` / `drive.google.com/thumbnail` & Mâu thuẫn Bảo mật
- **Tuyên bố trong tài liệu gốc**:
  > *"Ảnh công khai/Ảnh đại diện nhanh: Sử dụng định dạng URL thumbnail tối ưu của Google theo cấu trúc `https://lh3.googleusercontent.com/d/{FILE_ID}` hoặc `https://drive.google.com/thumbnail?id={FILE_ID}&sz=w800`... Ảnh bảo mật nội bộ: Trích xuất trực tiếp chuỗi Base64 Data URI thông qua dịch vụ backend Apps Script... ngăn chặn việc chia sẻ URL công khai ra ngoài doanh nghiệp."*
- **Hành vi thực tế của nền tảng**:
  - Giao diện Web App chạy trong sandbox iframe `script.googleusercontent.com` (khác origin với `lh3.googleusercontent.com` và `drive.google.com`).
  - Dưới chính sách chặn cookie bên thứ 3 của Google (2024+), Chrome Storage Partitioning và cơ chế **Intelligent Tracking Prevention (ITP)** trên Apple Safari iOS, thẻ `<img src="https://lh3.googleusercontent.com/d/...">` hoặc `drive.google.com/thumbnail` gửi đi **không mang theo cookie xác thực Drive** (chưa kể nhân viên dùng PIN trên `@gmail.com` thậm chí không đăng nhập tài khoản Google của Owner trên máy).
  - Kết quả: Với mọi ảnh đặt chế độ riêng tư (Private), hai URL trên trả về **`HTTP 403 Forbidden`** (hoặc chuyển hướng HTML về trang đăng nhập Google), làm ảnh sản phẩm bị vỡ icon hoàn toàn.
  - Ngược lại, nếu bật quyền chia sẻ *"Anyone with the link"* (`ANYONE_WITH_LINK`) để URL `lh3`/thumbnail hiển thị được, thì bất kỳ ai có `FileID` đều xem được ảnh mẫu thiết kế chưa ra mắt, ảnh tag giá gốc của xưởng — **mâu thuẫn trực tiếp với yêu cầu bảo mật nội bộ của chính tài liệu gốc**. Ngoài ra, các endpoint `lh3`/`thumbnail` là URL không chính thức, dễ bị Google thay đổi hoặc giới hạn tần suất (rate-limit).
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - Giữ toàn bộ thư mục `/ERP_ThoiTrang/[MaSP]/` ở chế độ **Private 100%** thuộc quyền Owner.
  - Loại bỏ hoàn toàn URL `lh3.googleusercontent.com` và `drive.google.com/thumbnail`; mọi ảnh sản phẩm đều phục vụ qua backend `DriveService.gs` dưới dạng **Base64 Data URI**.

#### 6.2. Quá tải `google.script.run` (~50 MB) & `CacheService` (100 KB) khi Tải ảnh Base64
- **Hành vi thực tế của nền tảng**:
  - Mã hóa Base64 làm phình kích thước nhị phân thêm **+33%** (ảnh nén 150–250 KB biến thành chuỗi 200–333 KB).
  - Cầu nối `google.script.run` giới hạn payload thực tế ở ngưỡng **~50 MB** (và container V8 chỉ có ~100 MB RAM heap, dễ treo trình duyệt di động ngay từ >10 MB JSON), trong khi `CacheService` có trần **100 KB/key**.
  - *Kịch bản lỗi*: Cửa hàng có 200 mẫu sản phẩm, mỗi mẫu gửi kèm 1 ảnh Base64 (~250 KB) ngay trong `getBootstrapData()` → payload đạt **~50 MB**, gây lỗi `"Exceeded memory limit"` ở backend GAS hoặc sập tab trên iPhone/Android qua mạng 4G.
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - **Metadata-First Bootstrap**: `apiGetBootstrapData(token)` và `apiGetProductImages(token, maSp)` chỉ trả `FileID` và metadata (`HinhAnh`), **0 byte Base64**.
  - **Tải lười theo lô nhỏ (`apiGetImagesBatch`)**: Client chỉ yêu cầu ảnh cho các thẻ sản phẩm đang hiển thị hoặc khi mở thư viện ảnh, mỗi lần gọi **tối đa 8 `fileIds`** (~1,5–2 MB/lần gọi), hoàn toàn an toàn dưới ngưỡng `google.script.run` và V8 heap.
  - **Cache trình duyệt (`Map`)**: Client lưu `Map<fileId, dataUri>` trong phiên làm việc để chuyển tab hoặc mở lại modal không phải gọi lại server; phía backend `DriveService.gs` bỏ qua an toàn các `FileID` đã bị xóa/hỏng thay vì làm lỗi cả lô.

#### 6.3. Bẫy WebP trên iOS Safari `<canvas>` (Im lặng rơi về PNG 2 MB) & OOM Camera 48MP trên Android Giá rẻ
- **Tuyên bố trong tài liệu gốc**:
  > *"hình ảnh được xử lý trực tiếp trên trình duyệt bằng thẻ `<canvas>`. Chiều ngang ảnh được điều chỉnh tối đa 1000px, chuyển đổi sang định dạng WebP/JPEG chất lượng 0.82 để dung lượng giảm còn khoảng 150–250 KB/ảnh."*
- **Hành vi thực tế của nền tảng**:
  1. **iOS Safari âm thầm rơi về PNG khi gọi `toDataURL('image/webp')`**: Dù iOS Safari 14+ *hiển thị* được ảnh WebP, bộ máy **WebKit trên iOS Safari KHÔNG hỗ trợ mã hóa (encode) WebP** qua `canvas.toDataURL('image/webp', 0.82)` hoặc `canvas.toBlob(..., 'image/webp')`. Theo chuẩn HTML Living Standard, trình duyệt không ném lỗi mà **âm thầm rơi về `image/png` (`data:image/png;base64,...`) không nén mất dữ liệu và bỏ qua tham số `0.82`**!
     - *Kịch bản lỗi*: Nhân viên dùng iPhone chụp ảnh mẫu váy mới tại kho. Client gọi `toDataURL('image/webp', 0.82)` không kiểm tra chuỗi đầu ra, tạo thành file PNG 1000×1333px nặng **1,8–2,5 MB** (lớn gấp 8–10 lần mục tiêu 150–250 KB). Nếu không sửa, 15 GB Drive chỉ chứa được ~6.000–10.000 ảnh thay vì 60.000–100.000 ảnh như tính toán, đồng thời làm nghẽn mạng khi tải lên và tải về.
  2. **Tràn bộ nhớ (OOM Crash) với ảnh 48MP trên Android phổ thông (2–4 GB RAM) & iOS**: Camera điện thoại Android phổ thông (Redmi, Samsung A-series, Oppo/Vivo) và iPhone đời mới chụp ảnh 12MP–48MP (`8000 × 6000` px). Giải mã ảnh 48MP thành bitmap RGBA nguyên cỡ tiêu tốn `8000 × 6000 × 4 ≈ 192 MB` RAM liên tục (lên tới `~384 MB` tính cả canvas và bộ đệm Skia/WebGL). Mở 2–3 ảnh liên tiếp trong iframe GAS trên máy Android RAM 2–4 GB gây **sập tab trình duyệt (`"Aw, Snap!"`)**.
  3. **Ảnh `.heic` trên iPhone & 15 GB dùng chung với Thùng rác/Gmail**: Chọn ảnh `.heic` qua app *Tệp (Files)* trên iOS hoặc mở trên Android cũ khiến `Image()` giải mã thất bại; ngoài ra, tệp đưa vào thùng rác bằng `file.setTrashed(true)` **vẫn chiếm trọn 15 GB hạn mức dùng chung (Drive + Gmail + Photos) suốt 30 ngày** trước khi bị xóa vĩnh viễn, và `DriveApp` có giới hạn số lần gọi ẩn mỗi ngày (`"Service invoked too many times for one day: drive"`).
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - **Kiểm tra định dạng WebP thực tế**: Sau `canvas.toDataURL('image/webp', 0.82)`, bắt buộc kiểm tra `dataUrl.startsWith('data:image/webp')`. Nếu `false` (iOS Safari), chuyển ngay sang **`canvas.toDataURL('image/jpeg', 0.82)`** và gửi đúng `mimeType` thực tế lên `apiUploadProductImage`.
  - **Chống OOM cho Android phổ thông**: Ưu tiên `createImageBitmap(file, { resizeWidth: 1000, resizeQuality: 'medium' })` (chỉ thu nhỏ khi ảnh gốc > 1000px để không phóng to mờ ảnh nhỏ), fallback sang `Image()` + `URL.createObjectURL(file)`. Luôn tạo context `{ alpha: false }`. Trong khối `finally`, giải phóng bộ nhớ tức thì: `URL.revokeObjectURL()`, `bitmap.close()`, `canvas.width = 0; canvas.height = 0`. Tải nhiều ảnh theo hàng đợi tuần tự (sequential queue).
  - **Xử lý HEIC & Dung lượng**: Bắt lỗi giải mã HEIC bằng thông báo tiếng Việt hướng dẫn chọn ảnh JPEG/PNG hoặc chụp trực tiếp; cache `folderId` của `[MaSP]` để giảm gọi `DriveApp` và hướng dẫn Owner dọn Thùng rác Drive định kỳ.

---

### Trụ cột 7: Tính tương thích & Cài đặt trên Thiết bị Di động (iOS & Android)

#### 7.1. Giới hạn 4 thẻ `addMetaTag` của `HtmlService`, Vô hiệu hóa `manifest.json` & Thực tế Web Shortcut vs WebAPK
- **Tuyên bố trong tài liệu gốc**:
  > *"Hàm `doGet()` thiết lập tiêu đề và đính kèm cấu hình hiển thị di động chuẩn thông qua `.addMetaTag('viewport', 'width=device-width, initial-scale=1')`... hỗ trợ cơ chế ghim ra màn hình chính (Add to Home Screen) dưới dạng Web Shortcut trực quan..."*  
  > Bổ sung yêu cầu: *"tương thích các dòng điện thoại phổ thông như androi và ios"*
- **Hành vi thực tế của nền tảng**:
  - Bộ lọc bảo mật của `HtmlService` **xóa sạch mọi thẻ `<meta>`** viết trong `Index.html`. Hàm server-side `HtmlOutput.addMetaTag(name, content)` **chỉ cho phép duy nhất 4 tên thẻ trong danh sách trắng (whitelist)**:
    1. `viewport`
    2. `mobile-web-app-capable`
    3. `apple-mobile-web-app-capable`
    4. `google-site-verification`
  - GAS không cung cấp API nào để chèn `<link rel="manifest">`, `<link rel="apple-touch-icon">`, `<meta name="theme-color">` vào tài liệu vỏ ngoài `script.google.com`. Nếu viết các thẻ này vào `Index.html`, chúng nằm sâu trong `<iframe>` của `script.googleusercontent.com` nên **cả iOS Safari lẫn Android Chrome / Samsung Internet đều bỏ qua hoàn toàn** khi người dùng bấm *Add to Home Screen*.
  - **Thực tế cài đặt trên hai hệ điều hành**:
    - **iOS Safari** (*Chia sẻ → Thêm vào MH chính*): Tạo **Web Shortcut** với biểu tượng mặc định là ảnh chụp màn hình/chữ cái (không có custom shop icon). Khi bật `apple-mobile-web-app-capable = yes`, app mở toàn màn hình không thanh địa chỉ Safari (nhưng không có offline Service Worker).
    - **Android Chrome / Samsung Internet** (*Menu ⋮ → Thêm vào màn hình chính / Cài đặt*): Vì URL `/exec` không có `manifest.json` + Service Worker cùng nguồn, Android tạo **Home Screen Web Shortcut** thay vì gói cài đặt **WebAPK** chuẩn Play Store.
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - Trong `Code.gs` `doGet()`, thiết lập đầy đủ thẻ hợp lệ được GAS hỗ trợ:
    - `.addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')`
    - `.addMetaTag('apple-mobile-web-app-capable', 'yes')`
    - `.addMetaTag('mobile-web-app-capable', 'yes')`
    - `.setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)`
  - Tài liệu `MOBILE_INSTALL_GUIDE.md` và modal hướng dẫn ngay trong app phải mô tả **trung thực, từng bước** thao tác ghim Web Shortcut cho **iOS Safari** và **Android Chrome / Samsung Internet**; đồng thời ghi chú tùy chọn **External PWA Shell** (nhờ bật `XFrameOptionsMode.ALLOWALL`, cửa hàng nào muốn biểu tượng logo riêng hoặc WebAPK trên Android có thể bọc URL `/exec` vào một trang tĩnh siêu nhẹ trên GitHub Pages/Cloudflare Pages kèm `manifest.json`).

#### 7.2. Vòng lặp Đăng nhập OAuth trên iOS Standalone (Cookie Partitioning)
- **Hành vi thực tế của nền tảng**:
  - Khi người dùng iOS mở Web Shortcut có `apple-mobile-web-app-capable=yes`, iOS WebKit khởi chạy một **kho chứa cookie/storage độc lập (Standalone Container)** tách biệt hoàn toàn khỏi trình duyệt Safari thông thường.
  - Nếu Web App yêu cầu đăng nhập Google (`Anyone with Google account` hoặc `Execute as: User`), chuỗi chuyển hướng đa tên miền (`accounts.google.com` → `script.google.com` → `script.googleusercontent.com`) không giữ được cookie chéo trang dưới ITP và Standalone Container → **gây vòng lặp đăng nhập Google vô tận** (đặc biệt nặng khi máy đăng nhập từ 2 tài khoản Gmail trở lên).
- **Kịch bản lỗi thực tế tại cửa hàng**:
  - Nhân viên bán hàng ghim ERP ra màn hình chính iPhone. Mỗi lần bấm icon ở quầy, iPhone bắt đăng nhập Gmail, chuyển hướng xong lại bắt đăng nhập lại mãi mãi — tính năng "ghim ra màn hình chính" hoàn toàn tê liệt trên iOS.
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - Chế độ **`Execute as: Me` + `Who has access: Anyone`** loại bỏ hoàn toàn bước chuyển hướng Google OAuth trong WebKit Standalone.
  - Xác thực qua **Email + PIN** trong app (`Auth.gs`) và lưu `token` trong `localStorage`. Nếu iOS xóa `localStorage` sau >7 ngày không mở app, `apiGetSessionInfo(token)` trả về `{ authenticated: false }` và SPA hiển thị lại form đăng nhập PIN mượt mà, không lặp chuyển hướng.

#### 7.3. Lỗi CSS/Viewport trên iOS Safari & Bàn phím ảo trên Android Chrome / Samsung Internet
- **Hành vi thực tế của nền tảng**:
  1. **Tự động phóng to (Auto-Zoom `< 16px`) trên iOS Safari**: Mọi thẻ `<input>`, `<select>`, `<textarea>` có `font-size < 16px` trong iframe GAS khi chạm vào sẽ bị iOS Safari tự động phóng to khung nhìn và **không tự thu nhỏ lại** sau khi đóng bàn phím, làm thanh tiêu đề và nút lưu bị đẩy lệch khỏi màn hình.
  2. **Lỗi `100vh`, giật `position: fixed` & sụp `env(safe-area-inset-bottom)`**: Trên Safari và Chrome di động, `100vh` tính cả chiều cao thanh địa chỉ khi thu gọn nên làm che khuất nút dưới đáy; `position: fixed` trong iframe bị giật khi cuộn đàn hồi (rubber-band scroll); đặc biệt bên trong iframe chéo nguồn `script.googleusercontent.com`, hàm **`env(safe-area-inset-bottom)` thường trả về `0px`** trên iPhone tai thỏ/Dynamic Island, khiến thanh Bottom Nav đè lên vạch vuốt Home của iOS.
  3. **Bàn phím ảo Android Chrome / Samsung Internet đẩy Bottom Nav đè lên Form**: Trên **Samsung Internet**, Android Chrome (<108) và WebView Android giá rẻ, khi mở bàn phím ảo, trình duyệt thu hẹp chiều cao khung nhìn bố cục (`window.innerHeight` / `100%`), **đẩy thanh Bottom Navigation Bar trồi lên giữa màn hình che mất ô đang nhập hoặc nút "Lưu đơn"**. Trên Chrome Android mới, `window.visualViewport.height` giảm 35–50% trong khi layout viewport giữ nguyên.
  4. **Độ trễ chạm 300ms & bấm nhầm trên màn hình nhỏ**: Thiếu `touch-action: manipulation` và vùng chạm `< 44px` khiến nhân viên bấm nhanh ở quầy dễ bị zoom nhầm hoặc gửi trùng đơn hàng (`double-submit`).
- **Phương án khắc phục (Aligned `PROJECT.md`)**:
  - **Bố cục App Shell Flexbox**: Dùng `html, body { height: 100%; overflow: hidden; }` + `.app-shell { position: fixed; inset: 0; display: flex; flex-direction: column; overflow: hidden; }` + `.app-main { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; }` + `.bottom-nav { flex-shrink: 0; padding-bottom: max(8px, env(safe-area-inset-bottom, 8px)); }`.
  - Bắt buộc **`font-size: 16px`** cho mọi `input, select, textarea` trên mobile (`<= 768px`) để triệt tiêu auto-zoom iOS.
  - Lắng nghe `focusin`/`focusout` trên các ô nhập liệu kết hợp `window.visualViewport?.addEventListener('resize', ...)` (phát hiện chiều cao giảm > 25%) để bật class **`body.keyboard-open`** ẩn `.bottom-nav` trong lúc gõ trên Android/iOS.
  - Chuẩn hóa **`min-height: 44px; min-width: 44px`** cho mọi nút bấm/tab điều hướng, bật **`touch-action: manipulation`**, và khóa nút submit (`disabled` + spinner) trong khi chờ `google.script.run` phản hồi.

---

### Trụ cột 8: Hạn mức Tài khoản `@gmail.com` & Khả năng Mở rộng

#### 8.1. Bảng Đối chiếu Hạn mức Chính thức & Hạn mức Ẩn (`@gmail.com`)
| Tài nguyên / Dịch vụ | Thiết kế gốc đề cập | Hạn mức thực tế đã xác minh (`@gmail.com`) | Tác động & Giải pháp Bắt buộc |
|---|---|---|---|
| **Thời gian thực thi / lần** | 6 phút / lần | **6 phút / lần** (trần cứng) | Không xử lý hàng loạt ảnh hoặc nghìn dòng cùng lúc; tách lô nhỏ, hỗ trợ checkpoint nếu archive lớn. |
| **Thời gian Trigger / ngày** | 90 phút / ngày | **90 phút / ngày**, tối đa **20 triggers / user / script** | Trigger cảnh báo tồn kho/archive chạy tối đa 1 lần/ngày vào ban đêm. |
| **Thực thi đồng thời** | 30 cuộc gọi song song | **30 / user** & **1.000 / script**. **BẪY**: Dưới `Execute as: Me`, toàn bộ nhân viên dùng chung 30 slot của Owner! | Gộp khởi tạo thành **1 call `apiGetBootstrapData`**, tải ảnh tuần tự theo lô nhỏ. |
| **`google.script.run`** | Không đề cập | **10 calls song song / tab trình duyệt**; **~50 MB** trần payload (mobile dễ treo >10 MB); **~100 MB V8 heap** | Không trả Base64 trong bootstrap/list; dùng `apiGetImagesBatch` tối đa **8 ảnh/lần**. |
| **`CacheService`** | Cache danh mục 10–25 phút | **100 KB / key**, **250 ký tự / key**, **~1.000 items max** (FIFO đuổi), **21.600 giây (6 giờ) max TTL** | **Vỡ ở ~280–350 SKU** nếu lưu cả bảng `SanPham` (~350 bytes/SKU) vào 1 key → ném `Argument too large`! Viết **Chunked Cache Helper (`< 90 KB`/chunk)**, TTL `<= 21600s`. |
| **`PropertiesService`** | Không đề cập | **9 KB / key**, **500 KB tổng / store**, **250 ký tự / key** | Chỉ lưu cấu hình gọn (`SPREADSHEET_ID`, `ROOT_FOLDER_ID`, `HMAC_SECRET`, `PIN_SALT`). |
| **`UrlFetchApp`** | 20.000 calls / ngày | **20.000 calls / ngày**, **50 MB / ngày** tổng băng thông, **50 MB / call**, URL max **2 KB** | Đủ cho đồng bộ Hub–Spoke theo batch đơn/kỳ, không dùng stream ảnh. |
| **`DriveApp` (Hạn mức ẩn)** | Chỉ nêu 15 GB | **15 GB dùng chung** (Drive + Gmail + Photos + Trash) & **Hạn mức gọi API ẩn theo ngày** (`"Service invoked too many times for one day: drive"`) | Cache `folderId` của `[MaSP]`, không lặp `getFoldersByName`/`getFileById` thừa; dọn Trash định kỳ. |
| **Google Sheets** | 10.000–15.000 dòng | **10 triệu ô / file**, **250 Spreadsheets tạo mới / ngày**; độ trễ V8 tăng vọt từ >15.000 dòng | Dùng `getValues()`/`setValues()` theo lô; archive định kỳ sang Google Sheet `Archive_ERP_[Nam]`. |

#### 8.2. Kiểm chứng Toán học Khả năng Mở rộng (1.000–10.000 SKU & Hàng trăm đơn/ngày)
- Thiết kế gốc khẳng định một dự án đơn điểm đáp ứng tốt *"1.000 đến 10.000 mặt hàng và hàng trăm đơn phát sinh mỗi ngày"* và chỉ cần *"đóng băng dữ liệu vào cuối mỗi năm tài chính"*.
- **Kiểm chứng thực tế**:
  - Với mức **300 đơn/ngày** (trung bình 1,5 dòng sản phẩm/đơn = 450 dòng/ngày), chỉ sau **1 năm** bảng `DonBan` sinh ra **109.500 – 164.250 dòng**!
  - Ngưỡng tối ưu 10.000–15.000 dòng của Google Sheets bị phá vỡ **chỉ sau 33–50 ngày (chưa đầy 2 tháng)**, chứ không chờ được đến cuối năm! Lúc `DonBan` đạt 60.000 dòng, mỗi lần `getDataRange().getValues()` + giữ `ScriptLock` sẽ tốn 6–15 giây, gây hàng loạt lỗi `LOCK_TIMEOUT` ở quầy thu ngân.
- **Khắc phục**:
  - Thiết kế `ArchiveService.gs` (`apiArchiveYear`) cho phép Admin kích hoạt lưu trữ **theo năm hoặc ngay khi số dòng `DonBan` vượt ngưỡng cảnh báo (>10.000 dòng)**, chuyển toàn bộ `DonBan` đã tất toán và `LoNhap` có `TonConLai == 0` sang Google Sheet gốc **`Archive_ERP_[Nam]`**, luôn giữ `TonConLai > 0` ở file vận hành chính.

---

## 3. Quyết định Điều chỉnh Kiến trúc Áp dụng vào Hệ thống

Toàn bộ các điểm điều chỉnh dưới đây đã được chuẩn hóa 100% thành hợp đồng kỹ thuật trong `PROJECT.md` để các phân hệ Backend (M2), Frontend (M3) và Tài liệu vận hành (M4) triển khai đồng bộ:

### 3.1. Lược đồ Chuẩn hóa 7 Bảng Google Sheets (Đúng tên & thứ tự cột)
1. **`SanPham`** (`PK: MaSP`, 1 biến thể Màu/Size = 1 SKU):  
   `MaSP`, `TenSP`, `DanhMuc`, `MauSize`, `GiaBanNiemYet`, `GiaVonBinhQuan`, `TonKho`, `TonToiThieu`, `AnhDaiDien_ID`, `TrangThai`, `CapNhat`
2. **`HinhAnh`** (`PK: ID_Anh`, `FK: MaSP`):  
   `ID_Anh`, `MaSP`, `LoaiAnh`, `FileID`, `ThuTu`, `NgayThem`
3. **`NguonNhap`** (`PK: ID_Nguon`, `FK: MaSP`, `LinkMua` chỉ nhận `http://`/`https://`):  
   `ID_Nguon`, `MaSP`, `TenShop_Xuong`, `LinkMua`, `GiaThamKhao`, `GhiChu`
4. **`LoNhap`** (`PK: MaLo`, `FK: MaSP, ID_Nguon`):  
   `MaLo`, `NgayNhap`, `MaSP`, `ID_Nguon`, `SoLuongNhap`, `GiaNhapDonVi`, `PhiShip_Thue`, `GiaVonThucTe`, `TonConLai`, `GhiChu`
5. **`KhachHang`** (`PK: MaKH`, cột `SoDienThoai` định dạng Plain Text `@`):  
   `MaKH`, `TenKH`, `SoDienThoai`, `NhomKH`, `GhiChu`
6. **`DonBan`** (`PK: MaDon`, `FK: MaKH, MaSP`, bổ sung 3 cột đuôi vận hành):  
   `MaDon`, `NgayBan`, `MaKH`, `TenKH`, `MaSP`, `SoLuong`, `GiaBanThucTe`, `GiamGia_PhiSan`, `GiaVonApDung`, `LoiNhuan`, `BienLoiNhuan_%`, `NguoiTao`, **`TrangThaiDon`**, **`ChiTietLo`**, **`GhiChu`**
7. **`PhanQuyen`** (`PK: Email`, bổ sung 2 cột đuôi bảo mật):  
   `Email`, `HoTen`, `VaiTro`, **`PinHash`**, **`TrangThai`**

### 3.2. Danh sách 12 Trường Nhạy cảm Bắt buộc Lược bỏ cho `NhanVien` (RBAC Contract)
Khi `user.vaiTro !== 'Admin'`, tầng biên API (`Auth.gs`) **bắt buộc xóa sạch** 12 thuộc tính sau khỏi mọi đối tượng trả về (sau bước đọc Cache):
- `GiaVonApDung`
- `GiaVonBinhQuan`
- `LoiNhuan`
- `BienLoiNhuan_%`
- `GiaNhapDonVi`
- `PhiShip_Thue`
- `GiaVonThucTe`
- `ChiTietLo`
- `PinHash`
- `tongVon`
- `tongLoiNhuan`
- `bienLoiNhuanTB`

*(Vai trò `NhanVien` vẫn nhận đầy đủ `TonKho`, `GiaBanNiemYet`, `GiaBanThucTe`, `GiamGia_PhiSan`, doanh thu thuần, cảnh báo tồn kho thấp, danh mục nhà cung cấp `NguonNhap`, khách hàng `KhachHang` và hình ảnh sản phẩm).*

### 3.3. Bộ 23 Hàm API Backend Chuẩn hóa (`{ ok, data?, code?, message? }`) & 10 Mã lỗi
Mọi hàm `api*` gọi từ `google.script.run` trả về phong bì thống nhất `{ ok: true, data: ... }` hoặc `{ ok: false, code: '...', message: '...' }`. Ngoại trừ `apiLogin` và `apiGetSessionInfo`, tất cả các hàm đều nhận `token` làm tham số đầu tiên:

- **Nhóm Khởi tạo & Phiên (`Code.gs`, `Auth.gs`)**:
  1. `apiInitDatabase(token)` — Khởi tạo 7 sheet, tiêu đề chuẩn, định dạng `@` cho `SoDienThoai` (yêu cầu `Admin` nếu DB đã có người dùng).
  2. `apiGetSessionInfo(token)` — Kiểm tra `token` (hoặc fallback `Session.getActiveUser().getEmail()` khi khác rỗng), trả `{ authenticated, user?, authMode }`.
  3. `apiLogin(email, pin)` — Xác thực `Email` + `PIN` (SHA-256 + salt) với `PhanQuyen`, trả `{ token, user }`.
  4. `apiLogout(token)` — Thu hồi phiên đăng nhập.
  5. `apiManageUsers(token, action, userDto)` — Chỉ `Admin`: tạo/sửa/khóa/đặt lại PIN người dùng `PhanQuyen`.
- **Nhóm Tổng quan & Sản phẩm (`ProductService.gs`)**:
  6. `apiGetBootstrapData(token)` — Tải gộp dữ liệu khởi động (đã lọc RBAC, chỉ metadata, không Base64).
  7. `apiGetDashboard(token, filter)` — Thống kê `doanhThu`, `soDon`, hàng sắp hết `lowStockProducts`, `topProducts` (kèm `loiNhuan`, `bienLoiNhuan` chỉ cho `Admin`).
  8. `apiSaveProduct(token, productDto)` — Tạo/cập nhật `SanPham` (hỗ trợ nhân bản SKU biến thể).
  9. `apiListProducts(token, query)` — Liệt kê sản phẩm đã lọc RBAC.
  10. `apiSaveSupplier(token, supplierDto)` — Thêm/sửa `NguonNhap` (chỉ chấp nhận URL `http://`/`https://`).
  11. `apiDeleteSupplier(token, idNguon)` — Xóa `NguonNhap`.
- **Nhóm Hình ảnh Drive (`DriveService.gs`)**:
  12. `apiUploadProductImage(token, imageDto)` — Lưu ảnh vào `/ERP_ThoiTrang/[MaSP]/` (ngoài `ScriptLock`) và ghi `HinhAnh`.
  13. `apiDeleteProductImage(token, idAnh)` — `setTrashed(true)`, xóa dòng `HinhAnh` và đồng bộ `SanPham.AnhDaiDien_ID`.
  14. `apiGetProductImages(token, maSp)` — Trả metadata ảnh của sản phẩm từ `HinhAnh`.
  15. `apiGetImagesBatch(token, fileIds)` — Trả `{ [fileId]: dataUri }` (tối đa **8** ảnh/lần gọi).
- **Nhóm Giao dịch Kho, Bán hàng, Khách hàng & Lưu trữ (`TradeService.gs`, `ArchiveService.gs`)**:
  16. `apiCreatePurchaseLot(token, lotDto)` — Nhập lô `LoNhap` dưới `ScriptLock(30s)`, tính `GiaVonThucTe`, cập nhật `TonKho` & `GiaVonBinhQuan`.
  17. `apiListPurchaseLots(token, filter)` — Liệt kê `LoNhap` (lược bỏ trường chi phí cho `NhanVien`).
  18. `apiCreateSalesOrder(token, orderDto)` — Kiểm tra tồn kho, trừ lô FIFO `(NgayNhap ASC, rowIndex ASC)`, chốt `GiaVonApDung`, tính `LoiNhuan` & `BienLoiNhuan_%` an toàn, ghi `ChiTietLo`, `flush()` trước `releaseLock()`.
  19. `apiCancelSalesOrder(token, maDon)` — Hoàn trả `ChiTietLo` về `LoNhap`, tính lại `SanPham.TonKho` & `GiaVonBinhQuan`, đổi `TrangThaiDon = 'DaHuy'`.
  20. `apiListSalesOrders(token, filter)` — Liệt kê `DonBan` đã lọc RBAC.
  21. `apiSaveCustomer(token, customerDto)` — Thêm/cập nhật `KhachHang` kèm chuẩn hóa `SoDienThoai`.
  22. `apiListCustomers(token, query)` — Liệt kê `KhachHang`.
  23. `apiArchiveYear(token, year)` — Chỉ `Admin`: chuyển `DonBan` đã tất toán & `LoNhap` (`TonConLai == 0`) sang Google Sheet `Archive_ERP_[year]` (kèm link xuất `.xlsx`).

- **10 Mã lỗi chuẩn (`code`)**:
  `UNAUTHORIZED`, `FORBIDDEN`, `VALIDATION_ERROR`, `NOT_FOUND`, `DUPLICATE_KEY`, `INSUFFICIENT_STOCK`, `LOCK_TIMEOUT`, `WRITE_ROLLBACK`, `DRIVE_ERROR`, `INTERNAL_ERROR`.

### 3.4. Đặc tả Nén ảnh Client, Giao diện Mobile & Cấu trúc Thư mục Mã nguồn
- **Nén ảnh Client (`Scripts.html`)**: Chiều ngang tối đa `1000px`; dùng `createImageBitmap` khi trình duyệt hỗ trợ + context `{ alpha: false }` + giải phóng bộ nhớ canvas ngay trong `finally`; xuất `image/webp` chất lượng `0.82` và kiểm tra `startsWith('data:image/webp')` để fallback `image/jpeg` `0.82` trên iOS Safari; bắt lỗi `.heic` với hướng dẫn rõ ràng.
- **UX Đa thiết bị (`Index.html`, `Styles.html`)**: Breakpoint `768px` (Desktop Table / Mobile Card UI + Bottom Nav); App Shell flexbox; `font-size: 16px` cho input; `padding-bottom: max(8px, env(safe-area-inset-bottom, 8px))`; ẩn Bottom Nav khi `body.keyboard-open` (`focusin` + `visualViewport`); nút chạm `>= 44px`, `touch-action: manipulation`, khóa double-submit; tính nhẩm trực tiếp **Doanh thu thuần** cho mọi vai trò và chỉ hiển thị **Ước tính Lợi nhuận / Biên %** cho `Admin`; render an toàn chống XSS (`escapeHtml` / `textContent`).
- **Bố cục Thư mục Chuẩn (`D:\vs_code\ponytail-main\mini_erp_thoi_trang\`)**:
  - `src\`: `appsscript.json`, `Code.gs`, `Auth.gs`, `ProductService.gs`, `DriveService.gs`, `TradeService.gs`, `ArchiveService.gs`, `Index.html`, `Styles.html`, `Scripts.html`
  - `docs\`: `TECHNICAL_REVIEW.md`, `DEPLOYMENT_GUIDE.md`, `MOBILE_INSTALL_GUIDE.md`
  - `tests\`: `gas_mocks.js`, `gas_loader.js`, `syntax_and_static.test.js`, `backend_erp.test.js`, `frontend_logic.test.js`, `e2e\erp_tier1_features.test.js`, `e2e\erp_tier2_boundaries.test.js`, `e2e\erp_tier3_pairwise.test.js`, `e2e\erp_tier4_scenarios.test.js`

---

## 4. Ma trận Kiểm chứng & Đối chiếu Triển khai

| Mã Phản biện | Trụ cột | Điểm Kiểm soát Kiến trúc | Tệp Triển khai (`mini_erp_thoi_trang/`) | Phương pháp & Kịch bản Kiểm chứng |
|---|---|---|---|---|
| **CR-01** | Trụ cột 1 | 1 call khởi tạo `apiGetBootstrapData` (0 Base64); `doPost(e)` đọc HMAC/secret + timestamp trong `e.postData.contents` | `src\Code.gs`, `src\Scripts.html` | `tests\backend_erp.test.js` & `tests\e2e\`: xác nhận payload bootstrap không chứa `data:image/`; kiểm thử `doPost` từ chối chữ ký sai/hết hạn và nhận JSON hợp lệ khi thiếu `e.headers`. |
| **CR-02** | Trụ cột 2 | Đủ 7 sheet đúng thứ tự cột + cột đuôi (`DonBan`, `PhanQuyen`), `@` format `SoDienThoai`, `LinkMua` chỉ `http/https`, Duplicate SKU, `Archive_ERP_[Nam]` native Sheet | `src\Code.gs`, `src\ProductService.gs`, `src\TradeService.gs`, `src\ArchiveService.gs` | `tests\backend_erp.test.js` & `tests\e2e\`: `initDatabase` tạo đủ 7 sheet và set `@`; lưu `0901234567` giữ nguyên số `0`; từ chối `javascript:alert(1)`; nhân bản SKU không đụng khóa chính. |
| **CR-03** | Trụ cột 3 | Hybrid Email+PIN (`PinHash` SHA-256 + salt, `TrangThai`), `Session` fallback khi khác rỗng, `CacheService` TTL `<= 21600s`, lọc sạch **12 trường nhạy cảm** sau cache cho `NhanVien` | `src\Auth.gs`, `src\appsscript.json` | `tests\backend_erp.test.js` & `tests\e2e\`: kiểm tra `CacheService.put` không vượt `21600`; test `NhanVien` không bao giờ nhận 12 trường nhạy cảm ở `Bootstrap`/`Dashboard`/`Products`/`Lots`/`Orders`; test khóa tài khoản (`Locked`) & phân quyền `FORBIDDEN`. |
| **CR-04** | Trụ cột 4 | `ScriptLock.waitLock(30000)` bắt lỗi `LOCK_TIMEOUT`, đọc tươi trong lock, **`SpreadsheetApp.flush()` trước `releaseLock()`**, snapshot + `WRITE_ROLLBACK`, `DriveApp.createFile` ngoài lock | `src\TradeService.gs`, `src\DriveService.gs` | `tests\backend_erp.test.js` & `tests\e2e\`: mock lỗi `setValues` giữa chừng trên `SanPham` sau khi sửa `LoNhap` → xác nhận dữ liệu hoàn nguyên (`WRITE_ROLLBACK`); kiểm tra thứ tự `flush()` trước `releaseLock()`; xác nhận upload ảnh không giữ lock kho. |
| **CR-05** | Trụ cột 5 | Chặn `SoLuongNhap <= 0`; `BienLoiNhuan_% = 0` khi `DoanhThuThuan <= 0`; tách lô FIFO `(NgayNhap ASC, rowIndex ASC)` + đồng bộ `GiaVonBinhQuan` + `apiCancelSalesOrder` | `src\TradeService.gs` | `tests\backend_erp.test.js` & `tests\e2e\`: test kịch bản `2 @ 100k + 2 @ 150k -> GiaVonApDung = 125k`; test voucher 100% & bán lỗ (`DoanhThuThuan < 0`) trả `BienLoiNhuan_% === 0` (không `+500%`/`-Infinity`); test hủy đơn khôi phục chính xác từng lô. |
| **CR-06** | Trụ cột 6 | Bỏ `lh3`/thumbnail; `apiGetImagesBatch` tối đa 8 ảnh + `Map` cache; WebP `startsWith` → JPEG 0.82 fallback; `createImageBitmap` + `{ alpha: false }` + zero canvas; đồng bộ `AnhDaiDien_ID` khi xóa | `src\DriveService.gs`, `src\Scripts.html` | `tests\frontend_logic.test.js`, `tests\backend_erp.test.js`, `tests\e2e\`: mock Safari trả `data:image/png...` khi gọi WebP → xác nhận fallback sang `image/jpeg`; kiểm tra giới hạn 8 fileId/batch; xóa ảnh đại diện tự động chuyển `AnhDaiDien_ID`. |
| **CR-07** | Trụ cột 7 | Đủ 4 `addMetaTag` hợp lệ + `ALLOWALL`; App Shell flex + `16px` input + `max(8px, env(safe-area-inset-bottom, 8px))` + `keyboard-open` (`visualViewport`) + nút `>= 44px` + hướng dẫn cài iOS/Android | `src\Code.gs`, `src\Index.html`, `src\Styles.html`, `src\Scripts.html`, `docs\DEPLOYMENT_GUIDE.md`, `docs\MOBILE_INSTALL_GUIDE.md` | `tests\syntax_and_static.test.js` & `tests\frontend_logic.test.js`: kiểm tra sự hiện diện của đủ meta tag, CSS App Shell, quy tắc `16px`, `safe-area-inset-bottom`, `44px`, `touch-action`, handler `visualViewport` và tính nhẩm lợi nhuận tách riêng theo vai trò. |
| **CR-08** | Trụ cột 8 | Chunked `CacheService` (`< 90 KB`/chunk, `<= 1000` items, TTL `<= 21600s`), cache `folderId`, `apiArchiveYear` lưu Google Sheet gốc `Archive_ERP_[Nam]` | `src\ProductService.gs`, `src\DriveService.gs`, `src\ArchiveService.gs`, `docs\DEPLOYMENT_GUIDE.md` | `tests\backend_erp.test.js` & `tests\e2e\`: test ghi/đọc cache > 150 KB danh mục sản phẩm tự động tách thành nhiều chunk `< 90 KB`; test `apiArchiveYear` chuyển đúng đơn & lô `TonConLai == 0` và giữ nguyên lô `TonConLai > 0`. |
