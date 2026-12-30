# Tìm sách theo ngữ nghĩa

## Phạm vi và kiến trúc

Vue gọi GET `/api/catalogue?mode=semantic&q=...`. PHP gửi duy nhất id, tên sách, tác giả, thể loại, từ khóa và mô tả sang FastAPI. Không gửi tài khoản, email, lịch sử mượn hoặc mật khẩu. Python chạy mô hình trên CPU, trả ID đã xếp hạng. PHP kiểm tra ID trong danh mục hiện tại và lấy lại số bản, khả dụng, kệ từ MariaDB. Không có chatbot hay thay đổi recommendation.

Chế độ thường tiếp tục dùng bộ lọc từ khóa hiện có. Trong chế độ ngữ nghĩa, hybrid giữ tối đa 20 kết quả từ khóa theo thứ tự hiện có, sau đó bổ sung kết quả E5 không trùng. Các bộ lọc thể loại, khả dụng và phân trang áp dụng sau xếp hạng. Frontend không gọi Python trực tiếp và không hiển thị điểm dưới dạng độ tin cậy.

## Mô hình và tài nguyên

Chọn [intfloat/multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small), MIT, revision `614241f622f53c4eeff9890bdc4f31cfecc418b3`. Model card công bố 12 lớp, vector 384 chiều, tối đa 512 token và hỗ trợ đa ngôn ngữ. Kiểm chứng tiếng Việt bằng danh mục local. Trọng số safetensors khoảng 471 MB, toàn bộ snapshot tải chọn lọc đo được 514.957.460 byte. Không commit trọng số.

Python 3.13, FastAPI 0.168.4 (MIT), Sentence Transformers 6.3.0 (Apache-2.0), Transformers 5.27.1 (Apache-2.0), PyTorch 2.11.0 (BSD), NumPy 2.3.5 (BSD). Các phiên bản trực tiếp được cố định trong `semantic/requirements.txt`. Docker cài bản PyTorch CPU. Phụ thuộc gián tiếp chưa có lockfile đầy đủ.

Encode dùng tiền tố `query: ` và `passage: `, batch 16, chuẩn hóa vector, hai luồng CPU, một worker. Cosine = dot(q,d)/(norm(q)*norm(d)); với vector chuẩn hóa, tương đương tích vô hướng. Ngưỡng 0,875 được hiệu chỉnh thận trọng từ thăm dò local, không phải xác suất liên quan.

Đo container sau warmup/restart khoảng 676,6 MiB RAM, giới hạn 2 GiB và 2 CPU. Đây là một thời điểm, chưa phải peak RSS. Cần dành thêm RAM cho Docker build. Một lần giải nén image đã làm Docker mất kết nối và Windows báo thiếu bộ nhớ ảo; build lại sau phục hồi thành công.

## Index và đồng bộ

SQLite chỉ làm kho lưu ID, fingerprint nội dung, phiên bản và vector float32. NumPy thực hiện xếp hạng, không dùng vector database. Mỗi truy vấn PHP lấy snapshot danh mục được phép cung cấp, Python so fingerprint và chỉ encode sách thay đổi. Sách bị xóa/ngừng cung cấp bị loại khỏi cache trong giao dịch tiếp theo. PHP lọc lại sách đang có bản in_service trước khi trả kết quả.

Index được đồng bộ trước mỗi lần tìm kiếm, và scheduler chạy lại lệnh đồng bộ 15 phút một lần khi có `SEMANTIC_KEY`. Không có job chạy ngay tại thời điểm lưu sách. Index và mô hình có phiên bản. Cache tồn tại qua restart bằng volume. Vector lỗi được tính lại; SQLite hỏng được chuyển sang `.corrupt` và tạo mới khi khởi động. Giao dịch SQLite bảo vệ dữ liệu khi tiến trình bị ngắt.

Làm nóng hoặc đồng bộ trước giờ sử dụng bằng `docker compose exec api php /srv/app/api/bin/semantic-index.php`. Thêm `--rebuild` để tính lại toàn bộ. Lần đầu tạo index có thể vượt timeout 3 giây của PHP, khi đó ứng dụng tìm từ khóa và có thông báo. Dùng CLI warmup để tránh trải nghiệm này.

## Chạy bằng Docker

Đặt `SEMANTIC_KEY` thành chuỗi bí mật ngẫu nhiên trong `.env` rồi chạy `docker compose --profile ai up -d --build`. Healthcheck là `/health`, trả 503 khi mô hình chưa sẵn sàng. Service AI không publish cổng host, frontend chỉ truy cập PHP. Chỉ có model download trong giai đoạn build cần Internet, runtime dùng `local_files_only` và `HF_HUB_OFFLINE=1`.

Không bật profile AI thì ứng dụng chính vẫn chạy. Nếu URL/key rỗng, AI lỗi, bận hoặc timeout thì PHP tự dùng tìm kiếm thường. Giới hạn mặc định 20 lần/phút/IP cho truy vấn ngữ nghĩa (đổi bằng `SEMANTIC_RATE_LIMIT`), tối đa 300 ký tự. API nội bộ yêu cầu key, tối đa 10.000 sách và 8 MiB request, từ chối trường ngoài danh mục, một tác vụ embedding tại một thời điểm (yêu cầu đến sau đợi tối đa 1,5 giây rồi mới nhận 503), lỗi không log nội dung truy vấn. Không publish service này ra Internet. Cách đặt nó phía sau Vercel nằm ở [deployment](deployment.md).

Local demo dùng Vue `http://127.0.0.1:5174/#/tra-cuu` proxy PHP Docker `http://localhost:8080`. Override local trong `.local/semantic-compose.yaml` chỉ dành cho demo. Không dùng khóa demo khi triển khai.

## Đánh giá trên tập độc lập

`semantic/queries-eval.json` gồm 61 truy vấn viết từ danh mục demo, 51 truy vấn có sách phù hợp và 10 không có. Tệp được commit trước lần chạy đầu tiên. Ngưỡng 0,875 và cách ghép hybrid giữ nguyên, không chỉnh sau khi xem kết quả. Nhãn do người triển khai gán, chưa có thủ thư hay người dùng độc lập duyệt, nên "độc lập" ở đây chỉ có nghĩa là không dùng để chỉnh tham số.

Đo ngày 30/12/2026 trên bản clone sạch chạy Docker Desktop, 96 đầu sách còn bản đang phục vụ. Hybrid đo qua đúng đường PHP mà trang web dùng.

| Phương pháp | Precision@5 | Recall@5 | MRR | NDCG@5 | p50 | p95 | Từ chối đúng |
|---|---:|---:|---:|---:|---:|---:|---:|
| Keyword | 0,094 | 0,323 | 0,354 | 0,335 | 22 ms | 31 ms | 10/10 |
| Semantic | 0,055 | 0,190 | 0,255 | 0,213 | 37 ms | 44 ms | 10/10 |
| Hybrid | 0,114 | 0,365 | 0,433 | 0,393 | 46 ms | 58 ms | 10/10 |

Hybrid vẫn là lựa chọn tốt nhất trong ba cách, nhưng chất lượng còn thấp: chỉ 22/51 truy vấn có sách phù hợp trong 5 kết quả đầu, và 27/51 truy vấn không trả về gì. Theo nhóm (NDCG@5 của hybrid): tên sách 1,00; chủ đề 0,71; không dấu 0,59 (toàn bộ nhờ từ khóa, semantic đạt 0); diễn đạt nhu cầu 0,10; đồng nghĩa 0,09; lỗi chính tả 0. Nghĩa là phần "hiểu câu mô tả" hiện đóng góp rất ít.

Nguyên nhân nhiều khả năng nhất là ngưỡng 0,875 quá chặt: nó được chọn để không trả kết quả lạc đề, và loại luôn phần lớn sách đúng. Mô tả sách demo từ số 25 trở đi theo cùng một câu mẫu cũng làm các vector gần nhau. Muốn chỉnh ngưỡng thì phải coi tập 61 truy vấn này là tập phát triển và viết một tập kiểm tra mới.

Tài nguyên trên cùng lần chạy: service AI 677–733 MiB RAM, cả stack khoảng 0,9 GiB; khởi động lại service đến khi healthy mất 11 giây; lần tìm đầu sau đó 54 ms, các lần sau 32–34 ms (vector đã lưu trong volume). Image AI 2,8 GB. Chưa đo tải nhiều người dùng cùng lúc.

Chạy lại: xuất các đầu sách còn bản đang phục vụ (sáu trường danh mục và id), rồi `SEMANTIC_KEY=... python -m semantic.evaluate --queries semantic/queries-eval.json --catalogue <export.json> --api http://127.0.0.1:8080 --service <URL service AI>`. Từng truy vấn, ID và thời gian nằm trong `docs/semantic-search-results-independent.json`.

## Đánh giá trên tập phát triển

`semantic/queries.json` gồm 16 truy vấn, 10 có sách phù hợp và 6 không có. Nhãn 0–3 được người triển khai đối chiếu tên/mô tả danh mục, chưa được thủ thư hoặc người dùng độc lập duyệt. Đây là bộ nhãn sơ bộ, không phải bộ chuẩn đã xác nhận bởi chuyên gia. Dữ liệu 100 đầu sách export local là giả lập, mô tả ngắn, có hai đầu sách thử. Snapshot được phép hiển thị trong service tích hợp có 98 đầu sách.

| Phương pháp | Precision@5 | Recall@5 | MRR | NDCG@5 |
|---|---:|---:|---:|---:|
| Keyword | 0,100 | 0,317 | 0,400 | 0,357 |
| Semantic | 0,080 | 0,203 | 0,400 | 0,292 |
| Hybrid | 0,160 | 0,420 | 0,600 | 0,526 |

Các chỉ số lấy trung bình trên 10 truy vấn dương. Precision chia cố định cho 5 kể cả khi có ít kết quả. Cả ba cách từ chối đúng 6/6 truy vấn âm. Ngưỡng và hybrid được chọn trên cùng bộ nhỏ, chưa có tập kiểm tra độc lập nên có nguy cơ overfit. Không kết luận AI nói chung tốt hơn. Hybrid là lựa chọn thử nghiệm vì tốt hơn trên bộ hiện tại.

Đợt đo thứ hai: keyword p50/p95 2.058/2.150 ms; Python semantic 55/867 ms. Hybrid cộng thời gian hai request khoảng 2.108/3.000 ms, chỉ là ước lượng đánh giá offline. Không so sánh trực tiếp độ trễ PHP qua localhost Docker với Python trực tiếp để kết luận hiệu năng. API tích hợp warmup từng qua test đọc trạng thái thực tế khoảng 122–150 ms cho cả test. Tạo embedding lần đầu 100 đầu sách trong thăm dò Python mất khoảng 2,26 giây gồm cả query và HTTP. Chưa đo độc lập peak RAM hoặc embedding throughput.

Ví dụ thực tế: “Tôi muốn học Python nhưng chưa biết lập trình” trả ID 25 “Lập trình Python qua dự án nhỏ”; “Sách giúp ôn tập xác suất thống kê” trả ID 39 “Xác suất trong trò chơi”. Câu hỏi lịch sử Việt Nam, thị giác máy tính và vé máy bay trả rỗng ở ngưỡng hiện tại. Tìm không dấu/lỗi chính tả vẫn có trường hợp bị bỏ sót.

Chạy lại bằng `SEMANTIC_KEY=... python -m semantic.evaluate --catalogue <export.json>`. Export chỉ sáu trường danh mục và ID. JSON đo được lưu trong `docs/semantic-search-results.json`, có từng truy vấn, nhãn, ID, thời gian. Bộ đo dùng HTTP keyword thật; hybrid offline ghép keyword trước semantic giống cách tích hợp.

## Kiểm thử và giới hạn

Unit Python kiểm tra incremental update, xóa, restart cache, vector hỏng, validation, authorization, service bận và lỗi index. `python -m unittest discover -s semantic/tests -v`.

Ba unit test Python và hai API/E2E Semantic Search đã qua. `SEMANTIC_DOCKER_TESTS=1 node --test tests/semantic-fallback.test.mjs` đã qua bốn trường hợp AI 503, timeout, JSON hỏng và ID không tồn tại. Timeout fallback đo khoảng 3,31 giây gồm chi phí docker exec. Test này mở server mô phỏng tạm để container PHP gọi và chỉ đọc dữ liệu sách demo, có ghi bộ đếm rate limit.

`SEMANTIC_DEMO_URL=http://localhost:8080 SEMANTIC_WEB_URL=http://127.0.0.1:5174 node --test tests/semantic.test.mjs` kiểm tra ID, khả dụng mới nhất, giới hạn truy vấn và trình duyệt. Bộ này yêu cầu danh mục demo có sách Python. Các suite khác dùng MariaDB test riêng cổng 3311, không reset database chính.

Regression đã qua 95 quy tắc PHP, API 38, nghiệp vụ 28, security 20, account-security 16, upgrade 1. E2E 29/29 sau khi gộp giao diện mới. Production build qua. Docker profile AI build/run và restart cache đã thử thực tế; lỗi thiếu username PyTorch đã được sửa bằng user Linux có home directory.

Còn thiếu nhãn do người khác duyệt, load test kéo dài, đo peak RAM và benchmark các mô hình thay thế. Workflow CI có job chạy mô hình thật nhưng chưa được chạy trên GitHub. Ngưỡng có thể bỏ sót kết quả và không bảo đảm loại hết mọi truy vấn lạc đề. Không có dữ liệu nghiệp vụ hoặc tài khoản được gửi tới dịch vụ AI bên ngoài.
