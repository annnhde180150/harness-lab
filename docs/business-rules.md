# Quy tắc nghiệp vụ gốc – Ví điểm thưởng KDN Coffee

Tài liệu này là nguồn gốc của mọi quy tắc M1–M4. Nhóm dùng nó để viết `docs/business-rules.md` ở Bước 2.

## Quy ước chung

- **Giờ Việt Nam:** mọi khái niệm "ngày" đều tính theo giờ Việt Nam (Asia/Ho_Chi_Minh, UTC+7, không có giờ mùa hè). Đầu vào có thể ở dạng `Z` hoặc có offset khác, phải đổi sang giờ Việt Nam trước khi lấy ngày.
- **Thời điểm giao dịch:** mỗi request có `at` là thời điểm giao dịch. Không dùng giờ hệ thống.
- **Thứ tự request:** trong một app, các request được gửi theo thứ tự `at` không giảm.
- **Dữ liệu:** lưu trong bộ nhớ. Mỗi lần gọi `createApp()` có kho dữ liệu riêng.
- **Mã khách hàng:** `:id` là chuỗi bất kỳ. Khách chưa có giao dịch nào thì có 0 điểm, hạng `SILVER`.