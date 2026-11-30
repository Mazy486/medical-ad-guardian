# Changelog — Kiểm thử, Khắc phục Lỗi & Cập nhật Báo cáo

**Ngày:** 2026-11-29  
**Phạm vi:** Backend (`backend/`), Frontend (`frontend/`), Database Adapter (`adapter-layer.sql`), và Báo cáo Đồ án (`Capstone_Project_Report_Medical_Ad_Guardian_EN_Updated.docx`).

---

## 1. Các lỗi thực tế phát hiện & khắc phục trong lúc kiểm thử

### 1.1. Lỗi Regex trích xuất tên cơ sở / bác sĩ tràn qua ký tự xuống dòng
- **Tệp sửa:** `backend/src/common/utils/text.ts` (`extractDoctorNames`, `extractFacilityNames`)
- **Nguyên nhân:** Biểu thức chính quy dùng `\s+` và `\s?` nên khi dòng tiêu đề (`title`) kết thúc bằng cụm từ như `nha khoa` và dòng nội dung (`content`) ngay bên dưới bắt đầu bằng chữ viết hoa (ví dụ `\nNha khoa Sài Gòn Smile`), regex nuốt ký tự `\n` tạo ra thực thể giả `"nha khoa\nNha"`, làm `AiAnalyzerService` gắn nhầm cờ `UNLICENSED_OPERATION` (`SUSPECTED`) cho quảng cáo hợp lệ.
- **Khắc phục:** Thay `\s+` / `\s?` trong `extractDoctorNames()` và `extractFacilityNames()` bằng khoảng trắng ngang `[ \t]+` / `[ \t]?` để tên thực thể không bị ghép xuyên dòng.

### 1.2. Xung đột Rate Limit theo IP trên endpoint đăng nhập
- **Tệp thêm / sửa:**
  - Thêm `backend/src/auth/guards/login-throttler.guard.ts` (`LoginThrottlerGuard`)
  - Sửa `backend/src/auth/auth.controller.ts` (`AuthController.login`)
- **Nguyên nhân:** `ThrottlerGuard` mặc định giới hạn `5 requests / 60s` chỉ theo địa chỉ IP. Khi chạy kịch bản tích hợp `npm run test:flows` (đăng nhập liên tiếp 7 tài khoản demo) hoặc khi nhiều cán bộ đăng nhập qua cùng một IP/NAT, request thứ 6 bị chặn `429 Too Many Requests`.
- **Khắc phục:** Tạo `LoginThrottlerGuard` kế thừa `ThrottlerGuard`, ghi đè `getTracker()` theo cặp `${ip}:${email}`. Cơ chế vẫn chặn brute-force vào từng tài khoản riêng lẻ sau 5 lần/phút (`429`), nhưng không gây khóa nhầm giữa các tài khoản khác nhau.

### 1.3. Race Condition khi nhiều chuyên viên nhận việc đồng thời (`claim`)
- **Tệp sửa:** `backend/src/ad-processing/ad-processing.service.ts` (`ReviewService.claim`)
- **Nguyên nhân:** Phương thức `claim()` trước đây dùng `SELECT ... WHERE assigned_to IS NULL` rồi vòng lặp `save()`, dẫn đến khi 2 chuyên viên gọi `POST /review-queue/claim` đồng thời (`Promise.all`), cả hai cùng nhận trùng các mẫu tin giống nhau (`overlap = 2`).
- **Khắc phục:** Viết lại bằng câu lệnh PostgreSQL CTE nguyên tử với `FOR UPDATE SKIP LOCKED` (`WITH picked AS (... FOR UPDATE SKIP LOCKED) UPDATE ad_items ... RETURNING ...`) và unwrap kết quả `[rows, rowCount]` của driver TypeORM PostgreSQL → đảm bảo `overlap = 0`.

### 1.4. Lỗi ép kiểu SQL `bigint = text` trong Trigger đồng bộ AI → Backend
- **Tệp sửa:** `backend/src/database/adapter-layer.sql` (`sync_ads_classified_to_ai_analyses`)
- **Nguyên nhân:** Trong hàm trigger `sync_ads_classified_to_ai_analyses()`, cột `ai_analyses.ad_item_id` và `ad_items.id` có kiểu `BIGINT`/`BIGSERIAL`, nhưng câu lệnh SQL lại ép `NEW.ad_id::TEXT`, khiến PostgreSQL báo lỗi `operator does not exist: bigint = text` mỗi khi chèn kết quả AI vào `ads_classified`.
- **Khắc phục:** Thay `NEW.ad_id::TEXT` bằng `NEW.ad_id` ở các câu lệnh `UPDATE ai_analyses`, `INSERT INTO ai_analyses`, và `UPDATE ad_items`.

### 1.5. Đồng bộ assertion kiểm thử xác thực theo hành vi Production mới
- **Tệp sửa:** `backend/scripts/test-flows.js`
- **Nguyên nhân:** `AuthService.login()` đã chuyển sang cơ chế tự động phân giải vai trò hợp lệ phía server (thay vì trả `403 ROLE_NOT_GRANTED` khi client gửi `dto.role` không khớp hoặc khi cán bộ chưa có vai trò), nhưng 2 assertion cũ trong `test-flows.js` vẫn kỳ vọng mã lỗi `403`.
- **Khắc phục:** Cập nhật 2 assertion tại `backend/scripts/test-flows.js` (dòng 98–99 và 131–132) để kiểm tra đúng hành vi phân giải vai trò của phiên bản hiện tại (`ADMIN` cho `admin@demo.com`, và `role: null, needsRoleRequest: true` cho tài khoản `OFFICIAL` chưa được duyệt).

---

## 2. Bộ kiểm thử mới được bổ sung

- **Tệp thêm:**
  - `backend/test/unit.test.js` — Bộ Unit Test bằng `node:test`
  - `backend/scripts/test-stability.js` — Bộ kiểm thử tải, độ trễ, đồng thời, trigger adapter, soak và bảo mật
- **Tệp sửa:**
  - `backend/package.json` — Bổ sung script `test:unit` (`node --test test/unit.test.js`) và `test:stability` (`node scripts/test-stability.js`)

---

## 3. Kết quả chạy kiểm thử thực tế (sau các chỉnh sửa cuối)

### 3.1. Backend Unit Tests (`npm run test:unit`)
- **Kết quả:** **9/9 passed, 0 failed** (`9.18s`)
- **Phạm vi:** Chuẩn hóa tiếng Việt & hash (`normalizeText`, `contentHash`), so khớp `matchScore` (Levenshtein + Jaccard, $\beta = 0.6$), trích xuất SĐT / URL / số giấy phép / tên bác sĩ / tên cơ sở (kèm regression test không tràn dòng), `RiskService` (suy giảm theo tháng, tái phạm, giới hạn trần 100), `AiAnalyzerService` (nhãn `VIOLATION`/`NO_VIOLATION`, fallback khi `AI_SERVICE_URL` không truy cập được), và `QueueService` ở chế độ tắt RabbitMQ.

### 3.2. Backend Functional E2E Flows (`npm run test:flows`)
- **Kết quả:** **171/171 passed, 0 failed**
- **Phạm vi:** Toàn bộ 5 phân hệ nghiệp vụ A–E và đủ 6 vai trò (`ADMIN`, `SPECIALIST`, `MANAGER`, `CYBER_POLICE`, `FACILITY`, `CITIZEN`).

### 3.3. Backend Load, Concurrency & Stability (`npm run test:stability`)
- **Kết quả:** **17/17 passed, 0 failed**
- **Load & Latency Benchmark (750 requests đồng thời, 0.00% lỗi):**
  - `GET /` (N=150, C=30): avg **40.7 ms**, p95 **124.0 ms**, p99 **196.9 ms**, **701.2 req/s**
  - `GET /public/facilities` (N=150, C=30): avg **46.9 ms**, p95 **60.8 ms**, p99 **68.2 ms**, **623.8 req/s**
  - `GET /auth/me` (N=150, C=30): avg **61.8 ms**, p95 **83.6 ms**, p99 **90.0 ms**, **468.4 req/s**
  - `GET /ad-items?page=1&pageSize=20` (N=120, C=30): avg **137.3 ms**, p95 **172.6 ms**, p99 **180.9 ms**, **204.8 req/s**
  - `GET /violations?page=1&pageSize=20` (N=120, C=30): avg **102.7 ms**, p95 **119.5 ms**, p99 **126.5 ms**, **269.6 req/s**
  - `POST /prechecks` (N=60, C=15): avg **83.2 ms**, p95 **96.6 ms**, p99 **97.7 ms**, **176.3 req/s**
- **Các kiểm thử ổn định & bảo mật khác:**
  - `claim` đồng thời bởi 2 chuyên viên: `overlap = 0`
  - Trigger 2 chiều `adapter-layer.sql` (`ad_items` ↔ `crawl_ads`, `ads_classified` ↔ `ai_analyses`): **pass**
  - Soak test 25 chu kỳ liên tiếp (`POST /prechecks` → tra cứu → `GET /statistics/overview`): **0 lỗi** (5 chu kỳ đầu avg `77.1 ms`, 5 chu kỳ cuối avg `39.5 ms`)
  - Vô hiệu hóa tức thì `PermissionCache` (`200 → 403 → 200` không cần đăng nhập lại): **pass**
  - Chặn brute-force `LoginThrottlerGuard` (`401` × 5 → `429` × 2) và từ chối webhook sai secret (`400`): **pass**

### 3.4. Frontend Build & SSR Route Smoke Check (`frontend/`)
- `npm run build` (`Next.js 15.5.23`): biên dịch thành công trong `13.3s`, **89/89** trang static/app, **0 lỗi** TypeScript/build.
- Kiểm tra HTTP SSR trên **28 route chính** thuộc cả 6 cổng (`/login`, `/register`, `/role-request`, `/citizen/*`, `/admin/*`, `/specialist/*`, `/manager/*`, `/cyber-security/*`, `/facility/*`): **28/28 trả về HTTP 200 OK** (avg **14.3 ms**, max **60.9 ms**).

---

## 4. Cập nhật Báo cáo Capstone
- **Tệp tạo mới:** `Capstone_Project_Report_Medical_Ad_Guardian_EN_Updated.docx` (do tệp gốc `Capstone_Project_Report_Medical_Ad_Guardian_EN.docx` đang được mở khóa bởi tiến trình Word khác khi xuất).
- **Nội dung chính đã cập nhật:**
  - Bổ sung bối cảnh kế thừa từ `ad-monitoring-app-main`, `crawler-ai-model/`, và `init.sql` (7 bảng gốc) vs. phần xây dựng lại & cải tiến (`ABSTRACT`, Mục `2.2` + `Table 2.1`, Mục `5.3`).
  - Bổ sung chú thích `Figure 4.1`–`Figure 4.12` cho các sơ đồ Use-Case, làm sạch chú thích `Figure 5.3`–`Figure 5.11` (xóa placeholder và khớp đúng ảnh giao diện), chuẩn hóa các đường dẫn route thật trong Chương 4–6.
  - Bổ sung kết quả kiểm thử đơn vị, tải/độ trễ (`Table 6.1`), đồng thời/chịu lỗi/trigger (`Table 6.2`), và build/smoke check Frontend vào Chương 6 & Chương 7.
