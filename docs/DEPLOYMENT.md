# HƯỚNG DẪN TRIỂN KHAI, CÀI ĐẶT DI ĐỘNG (iOS / ANDROID) & ĐỒNG BỘ GIT
**Dự án:** Mini-ERP Thời Trang Serverless (`mini_erp_thoi_trang`)

---

## 1. Cấu trúc thư mục dự án

```text
mini_erp_thoi_trang/
├── .gitignore                  # Loại trừ .clasp.json, .env, node_modules khi đồng bộ Git
├── .clasp.json.example         # Mẫu cấu hình clasp (trỏ rootDir tới src/)
├── docs/
│   ├── TECHNICAL_REVIEW.md     # Báo cáo rà soát & phản biện kỹ thuật 8 trụ cột
│   └── DEPLOYMENT.md           # Tài liệu hướng dẫn triển khai, iOS/Android & Git
├── src/                        # Mã nguồn đưa lên Google Apps Script
│   ├── appsscript.json         # Manifest GAS V8, timezone Asia/Ho_Chi_Minh, Web App
│   ├── Code.gs                 # Bootstrap, 7-sheet schema, LockService, doGet/doPost
│   ├── Auth.gs                 # Đăng nhập Email + PIN (SHA-256 + salt), RBAC
│   ├── ProductService.gs       # Danh mục SKU, NguonNhap, Dashboard, CacheService
│   ├── DriveService.gs         # Thư mục /ERP_ThoiTrang/[MaSP]/, ảnh Base64 Private
│   ├── TradeService.gs         # Nhập lô LoNhap, xuất đơn DonBan (FIFO), hủy đơn
│   ├── ArchiveService.gs       # Lưu trữ cuối năm Archive_ERP_[Nam]
│   ├── Index.html              # Khung SPA 5 phân hệ + hướng dẫn cài đặt di động
│   ├── Styles.html             # CSS Responsive (Desktop Table / Mobile Card UI + App Shell)
│   └── Scripts.html            # Logic client, nén ảnh <canvas> iOS/Android, tính nhẩm biên LN
└── tests/                      # Bộ kiểm thử tự động (Node.js + GAS mocks)
```

---

## 2. Triển khai lên Google Apps Script & Google Sheets

### Bước 1: Tạo Google Sheet trung tâm
1. Đăng nhập tài khoản Google của chủ cửa hàng (Owner).
2. Tạo một Google Sheet mới (ví dụ: `Mini_ERP_Thoi_Trang_DB`).
3. Từ thanh menu Google Sheet, chọn **Tiện ích mở rộng (Extensions) -> Apps Script**.

### Bước 2: Đưa mã nguồn `src/` vào Apps Script

#### Cách A — Đồng bộ tự động bằng `clasp` (khuyên dùng nếu dùng Git)
1. Cài đặt `clasp`: `npm install -g @google/clasp` và đăng nhập `clasp login`.
2. Tại thư mục `mini_erp_thoi_trang/`, sao chép `.clasp.json.example` thành `.clasp.json` và điền `scriptId` lấy từ **Project Settings** trong Apps Script Editor.
3. Đẩy toàn bộ mã nguồn trong `src/` lên Apps Script:
   ```bash
   clasp push
   ```

#### Cách B — Sao chép thủ công trên trình duyệt
1. Trong Apps Script Editor, vào **Project Settings** (bánh răng) -> bật **Show "appsscript.json" manifest file in editor**, sau đó dán nội dung `src/appsscript.json`.
2. Tạo các tệp Script (`.gs`) tương ứng: `Code`, `Auth`, `ProductService`, `DriveService`, `TradeService`, `ArchiveService` và dán nội dung từ `src/*.gs`.
3. Tạo các tệp HTML (`.html`) tương ứng: `Index`, `Styles`, `Scripts` (lưu ý: không gõ đuôi `.html` khi tạo tên tệp trong Editor) và dán nội dung từ `src/*.html`.

### Bước 3: Cấu hình Script Properties (Khuyến nghị bảo mật)
Trong Apps Script Editor, vào **Project Settings -> Script Properties -> Add script property**:
- `AUTH_SALT`: Chuỗi bí mật bất kỳ để băm PIN nhân sự (ví dụ: `SHOP_XYZ_SALT_2026`).
- `INITIAL_ADMIN_PIN`: Mã PIN khởi tạo cho tài khoản Admin đầu tiên (nếu bỏ trống sẽ mặc định là `123456` — cần đổi ngay sau lần đăng nhập đầu).
- `HUB_SPOKE_SECRET`: Chuỗi bí mật dùng cho API `doPost` nếu kết nối nhiều chi nhánh Hub–Spoke.

### Bước 4: Khởi tạo 7 sheet cơ sở dữ liệu
1. Trong Apps Script Editor, chọn file `Code.gs`, chọn hàm `initDatabase` trên thanh công cụ và nhấn **Run**.
2. Cấp quyền truy cập Google Sheets và Google Drive cho dự án khi được hỏi.
3. Kiểm tra lại Google Sheet: 7 trang tính (`SanPham`, `HinhAnh`, `NguonNhap`, `LoNhap`, `KhachHang`, `DonBan`, `PhanQuyen`) đã được tạo đầy đủ tiêu đề cột; cột `SoDienThoai` trong `KhachHang` được định dạng Plain Text (`@`); và `PhanQuyen` đã có 1 tài khoản `Admin` đầu tiên.

### Bước 5: Phát hành Web App (`/exec`)
1. Nhấn **Deploy -> New deployment**.
2. Chọn loại **Web app**:
   - **Execute as:** `Me` (`USER_DEPLOYING` — bắt buộc để nhân viên không cần quyền Editor trực tiếp trên Google Sheet gốc).
   - **Who has access:** `Anyone` (`ANYONE_ANONYMOUS` — ứng dụng tự bảo vệ bằng màn hình đăng nhập Email + mã PIN nội bộ, tránh vòng lặp đăng nhập OAuth trên iOS).
3. Nhấn **Deploy** và sao chép đường dẫn `.../exec` để gửi cho đội ngũ cửa hàng.

---

## 3. Hướng dẫn cài đặt & sử dụng trên điện thoại (iOS & Android)

### Trên iPhone / iPad (iOS Safari)
1. Mở trình duyệt **Safari** (không dùng trình duyệt mở lồng trong Zalo/Messenger) và truy cập đường dẫn `/exec` của Web App.
2. Nhấn nút **Chia sẻ (Share)** (biểu tượng ô vuông có mũi tên hướng lên ở thanh dưới/trên).
3. Cuộn xuống chọn **Thêm vào Màn hình chính (Add to Home Screen)**.
4. Đặt tên (ví dụ: `Mini-ERP`) và nhấn **Thêm (Add)**.
5. Mở ứng dụng từ biểu tượng ngoài màn hình chính và đăng nhập bằng Email + mã PIN được Admin cấp.

### Trên điện thoại Android (Chrome / Samsung Internet)
1. Mở trình duyệt **Chrome** (hoặc **Samsung Internet**) và truy cập đường dẫn `/exec`.
2. Nhấn biểu tượng menu **`⋮`** (góc trên bên phải).
3. Chọn **Thêm vào màn hình chính (Add to Home screen)** hoặc **Cài đặt ứng dụng (Install app)**.
4. Xác nhận **Thêm (Add)** để tạo lối tắt trên màn hình chính.

### Lưu ý vận hành thực tế trên điện thoại phổ thông
- **Chụp/chọn ảnh trên iOS:** Ảnh chụp mặc định dạng HEIC trên iPhone có thể không giải mã được trực tiếp qua `<canvas>` nếu trình duyệt không tự chuyển đổi; ứng dụng đã có cơ chế fallback sang JPEG (chất lượng `0.82`) và báo lỗi rõ ràng nếu gặp tệp HEIC chưa chuyển đổi (khuyến nghị chọn *Settings -> Camera -> Formats -> Most Compatible* trên iOS nếu chụp trực tiếp nhiều).
- **Tránh tràn RAM trên Android phổ thông:** Hệ thống tự dùng `createImageBitmap` thu nhỏ chiều ngang tối đa `1000px` trước khi upload.
- **Bàn phím ảo:** Khi chạm vào ô nhập liệu trên Android/iOS, thanh điều hướng dưới đáy sẽ tự ẩn để không che nút lưu đơn.

---

## 4. Quy trình đồng bộ Git (`git` + `clasp`)

Để quản lý phiên bản mã nguồn sạch sẽ và không làm lộ `scriptId` hoặc thông tin cấu hình riêng:

1. **Khởi tạo Git (nếu chưa có repo):**
   ```bash
   cd mini_erp_thoi_trang
   git init
   git add .
   git commit -m "feat: initial Mini-ERP Thoi Trang Serverless"
   ```
2. **Kết nối remote (GitHub / GitLab / Bitbucket):**
   ```bash
   git remote add origin <URL_REPO_CUA_BAN>
   git branch -M main
   git push -u origin main
   ```
3. **Nguyên tắc an toàn:**
   - Tệp `.clasp.json` và `.env` đã được khai báo trong `.gitignore` — **không bao giờ** ép commit các tệp chứa `scriptId`, `AUTH_SALT` hoặc `HUB_SPOKE_SECRET`.
   - Khi sửa code cục bộ: chạy kiểm thử -> `clasp push` lên Apps Script -> `git commit` & `git push`.

---

## 5. Chạy bộ kiểm thử tự động cục bộ

Yêu cầu **Node.js (>= 18)**. Chạy toàn bộ kiểm thử từ thư mục gốc workspace hoặc `mini_erp_thoi_trang/`:

```bash
node mini_erp_thoi_trang/tests/syntax_and_static.test.js
node mini_erp_thoi_trang/tests/backend_erp.test.js
node mini_erp_thoi_trang/tests/frontend_logic.test.js
node mini_erp_thoi_trang/tests/e2e/erp_tier1_features.test.js
node mini_erp_thoi_trang/tests/e2e/erp_tier2_boundaries.test.js
node mini_erp_thoi_trang/tests/e2e/erp_tier3_pairwise.test.js
node mini_erp_thoi_trang/tests/e2e/erp_tier4_scenarios.test.js
```

---

## 6. Triển khai lớp vỏ PWA lên Cloudflare Pages (khắc phục triệt để lỗi `/u/2/` & cài đặt chuẩn PWA)

Thư mục `pwa_shell/` cung cấp sẵn lớp vỏ tĩnh (`index.html`, `manifest.json`, `icon.svg`, `_headers`) nhúng Web App `/exec` qua `<iframe>` toàn màn hình (tương thích với `XFrameOptionsMode.ALLOWALL` đã cấu hình trong `Code.gs`).

1. **Kiểm tra URL trong `pwa_shell/index.html`:**
   - Thuộc tính `src` của `#gas-frame` phải là URL sạch dạng `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec` (**không** chứa `/u/0/`, `/u/2/`).
2. **Đẩy dự án lên GitHub / GitLab** (theo Mục 4).
3. **Tạo project trên Cloudflare Pages:**
   - Vào **Cloudflare Dashboard -> Workers & Pages -> Create -> Pages -> Connect to Git**.
   - Chọn repository của bạn.
   - **Build command:** *(để trống)*
   - **Build output directory:** `mini_erp_thoi_trang/pwa_shell` *(hoặc `pwa_shell` nếu repo root là `mini_erp_thoi_trang`)*.
4. **Deploy:** Sau khoảng 30 giây, Cloudflare Pages cấp đường dẫn dạng `https://<ten-du-an>.pages.dev` (có HTTPS miễn phí). Nhân viên chỉ cần mở đúng link này để đăng nhập và ghim ra màn hình chính iOS/Android.

---

## 7. Triển khai lớp vỏ PWA lên GitHub Pages (miễn phí, không cần đổi tên miền)

`pwa_shell/index.html` và `pwa_shell/manifest.json` đã dùng đường dẫn tương đối (`./`), tương thích cả khi chạy ở thư mục con `https://<user>.github.io/<repo>/`.

1. Khởi tạo Git ngay trong thư mục `mini_erp_thoi_trang/` và đẩy lên GitHub (nhánh `main`).
2. Trên GitHub, vào **Settings -> Pages -> Build and deployment -> Source**, chọn **GitHub Actions**.
3. Workflow có sẵn tại `.github/workflows/deploy-pages.yml` sẽ tự động phát hành thư mục `pwa_shell/` lên GitHub Pages mỗi khi bạn push lên `main` (hoặc bạn có thể bấm **Actions -> Run workflow** để chạy ngay).
4. Mở đường dẫn `https://<user>.github.io/<repo>/` trên điện thoại iOS/Android hoặc máy tính để đăng nhập và ghim ra màn hình chính.
