# 📊 FLOW DỮ LIỆU MẪU TIN VÀ TÍCH HỢP API AI

Tài liệu thể hiện quy trình Backend tiếp nhận mẫu tin quảng cáo, gọi/nhận kết quả từ API AI bên ngoài (xem AI như một dịch vụ black box độc lập), cập nhật trạng thái trong PostgreSQL và trả dữ liệu hiển thị cho UI.

---

## 1. SƠ ĐỒ TUẦN TỰ (Sequence Diagram)
File nguồn: `flow_du_lieu_mau_tin_ai.mmd`

```mermaid
sequenceDiagram
    autonumber
    actor Specialist as Chuyên viên / Người dùng
    participant UI as Giao diện UI (Next.js)
    participant Backend as Backend Service (NestJS)
    participant DB as CSDL PostgreSQL
    participant AI as API AI Phân tích (External AI Service)

    %% Bước 1: Tiếp nhận mẫu tin
    Note over Backend,DB: 1. TIẾP NHẬN & TIỀN XỬ LÝ MẪU TIN
    Backend->>DB: Lưu mẫu tin quảng cáo thu thập được (Status: COLLECTED)
    Backend->>Backend: Chạy bộ lọc tự động (Whitelist, trùng lặp, từ khóa thô)
    Backend->>DB: Cập nhật mẫu tin đạt điều kiện (Status: FILTERED)

    %% Bước 2: Kích hoạt phân tích AI
    Note over UI,Backend: 2. KÍCH HOẠT GỬI MẪU TIN SANG AI
    alt Kích hoạt tự động hoặc Chuyên viên bấm phân tích trên UI
        UI->>Backend: Yêu cầu phân tích mẫu tin (POST /ad-processing/items/{id}/analyze)
    end
    Backend->>DB: Cập nhật trạng thái mẫu tin (Status: AI_ANALYZING)
    Backend-->>UI: Phản hồi tiến trình: Đang gửi mẫu tin sang AI

    %% Bước 3: Giao tiếp với API AI bên ngoài (Black Box)
    Note over Backend,AI: 3. GIAO TIẾP VỚI API AI BÊN NGOÀI
    Backend->>AI: Gửi Payload mẫu tin (POST /api/v1/analyze-ad)<br/>{ text, media_urls, source_type, keywords }
    Note over AI: AI xử lý phân loại & đối soát luật<br/>(Dịch vụ ngoài độc lập)
    AI-->>Backend: Trả về kết quả phân tích (JSON Response)<br/>{ label: VIOLATION/SUSPECTED/NO_VIOLATION,<br/>  confidence, risk_score, detected_keywords, violations_found }

    %% Bước 4: Lưu kết quả & Cập nhật trạng thái
    Note over Backend,DB: 4. CẬP NHẬT KẾT QUẢ VÀO CƠ SỞ DỮ LIỆU
    Backend->>DB: Lưu kết quả phân tích AI (ai_analysis_result JSONB)
    Backend->>DB: Cập nhật trạng thái mẫu tin (Status: AI_ANALYZED)
    DB-->>Backend: Xác nhận cập nhật thành công

    %% Bước 5: Trả dữ liệu hiển thị cho UI
    Note over UI,Backend: 5. TRẢ DỮ LIỆU VÀ HIỂN THỊ TRÊN UI
    UI->>Backend: Lấy thông tin chi tiết mẫu tin đã phân tích (GET /ad-processing/items/{id})
    Backend->>DB: Truy vấn mẫu tin kèm kết quả AI & hồ sơ liên quan
    DB-->>Backend: Trả về dữ liệu chi tiết
    Backend-->>UI: Phản hồi kết quả phân tích AI đầy đủ
    UI-->>Specialist: Hiển thị nhãn vi phạm, điểm rủi ro, từ khóa vi phạm & đề xuất xử lý
```

---

## 2. SƠ ĐỒ LUỒNG DỮ LIỆU & VÒNG ĐỜI TRẠNG THÁI (Data Flow & State Lifecycle)
File nguồn: `flow_du_lieu_mau_tin_ai_flowchart.mmd`

```mermaid
flowchart LR
    %% ================= CÁC THỰC THỂ CHÍNH =================
    subgraph INTAKE["1. TIẾP NHẬN DỮ LIỆU"]
        direction TB
        Source["Nguồn thu thập / Phản ánh<br/>(Crawler / Người dân gửi)"]
        RawAd["Mẫu tin quảng cáo thô<br/><b>[Status: COLLECTED]</b>"]
        Filter["Bộ lọc tự động Backend<br/>(Loại trùng, Whitelist, từ khóa)"]
        FilteredAd["Mẫu tin hợp lệ<br/><b>[Status: FILTERED]</b>"]
        
        Source --> RawAd --> Filter --> FilteredAd
    end

    subgraph BACKEND_ORCHESTRATOR["2. BACKEND XỬ LÝ & ĐIỀU PHỐI (NestJS)"]
        direction TB
        Dispatch["Bộ điều phối AI (AiAnalyzerService)<br/>- Chuyển trạng thái: <b>AI_ANALYZING</b><br/>- Chuẩn hóa payload văn bản/hình ảnh"]
        SaveResult["Xử lý & Lưu kết quả<br/>- Chuyển trạng thái: <b>AI_ANALYZED</b><br/>- Lưu chi tiết vi phạm & điểm rủi ro"]
    end

    subgraph EXTERNAL_AI["3. API AI BÊN NGOÀI (External Service)"]
        direction TB
        API_Endpoint["API Endpoint Phân Tích<br/>POST /api/v1/analyze"]
        AI_Process["Xử lý mô hình AI<br/>(Phân loại, OCR, trích xuất thực thể)"]
        AI_Output["Kết quả phân tích JSON:<br/>- Nhãn: VIOLATION / SUSPECTED / NO_VIOLATION<br/>- Điểm rủi ro (Risk Score)<br/>- Danh sách từ khóa sai phạm"]

        API_Endpoint --> AI_Process --> AI_Output
    end

    subgraph STORAGE["4. CƠ SỞ DỮ LIỆU"]
        DB[("PostgreSQL Database<br/>- Bảng: ad_items<br/>- Cột: status = 'AI_ANALYZED'<br/>- Cột: ai_analysis_result (JSONB)")]
    end

    subgraph PRESENTATION["5. TẦNG HIỂN THỊ (Frontend Next.js)"]
        direction TB
        UI_API["Gọi API Backend<br/>GET /ad-processing/items/{id}"]
        UI_View["Giao diện Chuyên viên (/specialist)<br/>- Nhãn đánh giá AI<br/>- Từ khóa nghi vấn bôi đỏ<br/>- Đề xuất lập hồ sơ vi phạm"]

        UI_API --> UI_View
    end

    %% ================= LIÊN KẾT LUỒNG DỮ LIỆU =================
    FilteredAd -- "Gửi mẫu tin cần phân tích" --> Dispatch
    Dispatch -- "HTTP POST Request (Payload mẫu tin)" --> API_Endpoint
    AI_Output -- "HTTP JSON Response (Kết quả)" --> SaveResult

    Dispatch -. "Cập nhật status = AI_ANALYZING" .-> DB
    SaveResult -- "Ghi kết quả & status = AI_ANALYZED" --> DB

    UI_API -- "Truy vấn mẫu tin kèm kết quả AI" --> SaveResult
    SaveResult -. "Đọc dữ liệu từ DB" .-> DB
    SaveResult -- "Trả JSON đầy đủ cho UI" --> UI_API
```
