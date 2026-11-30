# 📊 TÀI LIỆU SƠ ĐỒ KẾT NỐI BACKEND – UI

Tài liệu này chứa mã nguồn Mermaid thô của 2 sơ đồ kiến trúc và tương tác giữa UI, Backend, PostgreSQL và các dịch vụ ngoài.

---

## 1. SƠ ĐỒ KIẾN TRÚC TỔNG QUAN (Architecture Flowchart)

File gốc: `so_do_tong_quan.mmd`

```mermaid
flowchart TB
    %% ================= FRONTEND =================
    subgraph UI_LAYER["🖥️ TẦNG GIAO DIỆN (Next.js 15 UI Portal)"]
        direction TB
        Citizen["Phân hệ Người dân (/citizen)"]
        Specialist["Phân hệ Chuyên viên (/specialist)"]
        Manager["Phân hệ Lãnh đạo (/manager)"]
        Admin["Phân hệ Quản trị (/admin)"]
        Facility["Phân hệ Cơ sở KCB (/facility)"]
        CyberPolice["Phân hệ An ninh mạng (/cyber-security)"]
    end

    %% ================= BACKEND =================
    subgraph BACKEND_LAYER["⚙️ TẦNG XỬ LÝ BACKEND (NestJS Application)"]
        direction TB
        
        subgraph GATEWAY["Cổng giao tiếp & Bảo mật"]
            REST_API["RESTful API Endpoints (~225 APIs)"]
            AuthGuard["Xác thực JWT & Phân quyền RBAC (37 quyền)"]
        end

        subgraph CORE_MODULES["Các Module Xử lý Nghiệp vụ"]
            AuthMod["Auth & User Module<br/>(Đăng nhập, duyệt quyền, tài khoản)"]
            InfoMod["Info Source Module<br/>(Quản lý nguồn tin, cơ sở KCB, danh mục)"]
            AdMod["Ad Processing Module<br/>(Thu thập, lọc tin, điều phối AI)"]
            ViolateMod["Violations Module<br/>(Lập hồ sơ, thẩm quyền, ra quyết định phạt)"]
            QueueMod["Queue & Sync Manager<br/>(Điều phối tác vụ nền, webhook callback)"]
        end

        subgraph DATA_ACCESS["Tầng truy cập dữ liệu"]
            TypeORM["TypeORM / Database Adapter Client"]
        end

        REST_API --> AuthGuard
        AuthGuard --> CORE_MODULES
        CORE_MODULES --> TypeORM
    end

    %% ================= DATABASE =================
    subgraph DB_LAYER["🗄️ CƠ SỞ DỮ LIỆU"]
        PostgreSQL[("PostgreSQL Database<br/>- Users, Roles, Permissions<br/>- Ad Items, Violations<br/>- Facilities, Legal Docs<br/>- Audit Logs")]
    end

    %% ================= EXTERNAL SERVICES =================
    subgraph EXT_LAYER["🌐 CÁC DỊCH VỤ NGOÀI (External Services)"]
        RabbitMQ["RabbitMQ Message Queue<br/>(Hàng đợi phân tích bất đồng bộ)"]
        AI_Engine["AI Engine (FastAPI / ONNX / Whisper)<br/>(Phân loại vi phạm, OCR, bóc băng âm thanh)"]
        Crawlers["Crawler Workers<br/>(Google Search & Facebook Ads Crawler)"]
        GoogleOAuth["Google OAuth 2.0 Provider<br/>(Xác thực tài khoản người dùng)"]
    end

    %% ================= KẾT NỐI GIỮA CÁC TẦNG =================
    UI_LAYER -- "HTTP/HTTPS (REST API, JWT Token)" --> REST_API

    TypeORM -- "SQL Query / Triggers / Connection Pool" --> PostgreSQL

    AuthMod -. "Xác thực OAuth Token" .-> GoogleOAuth
    QueueMod -. "Đẩy job bất đồng bộ" .-> RabbitMQ
    RabbitMQ -. "Phân phối tác vụ" .-> AI_Engine
    AdMod -. "Kích hoạt phiên cào tin (HTTP Trigger)" .-> Crawlers
    Crawlers -. "Đẩy dữ liệu thu thập (Webhook Callback)" .-> REST_API
    AdMod -. "Fallback / Phân tích nội dung trực tiếp" .-> AI_Engine
```

---

## 2. SƠ ĐỒ LUỒNG TUẦN TỰ TƯƠNG TÁC (Sequence Diagram)

File gốc: `so_do_tuong_tac.mmd`

```mermaid
sequenceDiagram
    autonumber
    actor User as Người dùng / Cán bộ
    participant UI as Next.js 15 Frontend
    participant API as NestJS API Gateway
    participant Guard as Auth & RBAC Guard
    participant Service as Business Service
    participant DB as PostgreSQL
    participant ExtService as Dịch vụ Ngoài (AI / Crawler / OAuth)

    %% Giai đoạn 1: UI Gửi Yêu Cầu
    User->>UI: Thao tác giao diện (Xem vi phạm, Gửi phân tích,...)
    UI->>API: Gửi HTTP Request (REST API + Bearer JWT Token)

    %% Giai đoạn 2: Backend Kiểm tra Quyền
    API->>Guard: Kiểm tra tính hợp lệ của Token & Quyền (37 Permissions)
    alt Không đủ quyền hoặc Token hết hạn
        Guard-->>UI: Phản hồi lỗi 401 Unauthorized / 403 Forbidden
        UI-->>User: Hiển thị thông báo lỗi trên giao diện
    else Hợp lệ
        Guard->>Service: Chuyển tiếp Request vào Service nghiệp vụ
        
        %% Giai đoạn 3: Truy cập Database
        Service->>DB: Truy vấn dữ liệu hiện tại (SELECT)
        DB-->>Service: Trả về kết quả truy vấn
        
        %% Giai đoạn 4: Giao tiếp Dịch vụ ngoài (Nếu cần)
        opt Cần giao tiếp dịch vụ bên ngoài (AI, Crawler, OAuth)
            Service->>ExtService: Kích hoạt phiên cào / Gửi phân tích AI / Xác thực Google
            ExtService-->>Service: Phản hồi kết quả xử lý (hoặc gửi qua Webhook)
        end
        
        %% Giai đoạn 5: Cập nhật CSDL & Trả kết quả
        Service->>DB: Ghi dữ liệu cập nhật / Ghi Audit Log (INSERT/UPDATE)
        DB-->>Service: Xác nhận lưu trữ thành công
        Service-->>API: Đóng gói DTO kết quả
        API-->>UI: Trả về HTTP 200/201 JSON Response
        UI-->>User: Cập nhật giao diện tương ứng (Real-time)
    end
```
