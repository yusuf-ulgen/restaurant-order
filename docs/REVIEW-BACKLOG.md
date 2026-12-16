# İnceleme Bulguları ve Öneriler

İnceleme: 2026-10-08. Temel: `467737b` (Faz 5 birleştirildi). İzleme: [#8](https://github.com/yusuf-ulgen/restaurant-order/issues/8), düzeltme incelemesi: [PR #9](https://github.com/yusuf-ulgen/restaurant-order/pull/9).

Doğrulanmış hatalar, belge uyumsuzlukları ve ürün önerileri ayrı değerlendirilir. Öneriler onaylanmış mimari veya tamamlanmış özellik değildir. Uygulamaya başlanırken ilgili bulgu için odaklı issue açılır; test, ADR ve PR bağlantıları buraya eklenir.

| Kimlik | Öncelik / Durum | Bulgu ve Sonraki Adım |
| :--- | :--- | :--- |
| R01 | P0 / Görev dalında düzeltildi, incelemede | Eşit hesap bölme negatif borç üretebiliyordu (0.02 / 4). Artan kuruşlar kişilere birer birer dağıtıldı; kesirli kuruş girdileri reddediliyor. Toplamın korunması, negatif olmama ve adil dağılım regresyon testleri eklendi. |
| R02 | P1 / Öneri, ADR gerekli | Masa durumu doluluk, hazırlık ve ödeme kavramlarını karıştırıyor. Fiziksel masa, masa oturumu, sipariş kalemi hazırlığı ve hesap ödemesi ayrılmalı; ekran rozetleri bunlardan türetilmeli. Faz 6 öncesinde çoklu sipariş turları, kısmi servis, hazırlık sırasında hesap isteme, boş oturumu kapatma, taşıma ve birleştirme tanımlanmalı. |
| R03 | P1 / Belge düzeltildi, ürün kararı ertelendi | Durum örnekleri müşteri iptali, mutfağın servis yapması ve ödeme tahsilatında RBAC ile çelişiyordu. Mevcut izinler korundu. Müşterinin iptal talebi ayrı bir öneridir; doğrudan iptal hakkı vermez. |
| R04 | P1 / Öneri | Önce tek bir tam restoran akışı sunulmalı: oturum aç, menüye bak, sipariş ver, hazırla, servis et, nakit/harici terminal ödemesini kaydet, kapat. Faz 7 müşteri akışının Faz 8 siparişe, Faz 13 hesabın Faz 16 ödemeye bağımlılığı netleştirilmeli. Gelişmiş ödeme, yazdırma, bahşiş ve raporlama ilk pilot dışında tutulabilir. |
| R05 | P1 / Güvenlik önerisi | Statik QR imzası değiştirmeyi engeller, kopyalamayı engellemez. Menü erişimi ile güncel masa oturumu erişimi ayrılmalı; süre sonu/iptal, birden fazla misafir, kapatma/taşıma/birleştirme davranışı belirlenmeli. `table_session_id` kapsamlı müşteri belirtecinin verilme ve oturuma katılma politikası tanımlanmalı. |
| R06 | P1 / Uygulama açığı | Politika OpenAPI'den üretim gerektiriyor; TypeScript sözleşmeleri hâlen elle tutuluyor. Tekrarlanabilir üretim ve CI sapma denetimi eklenmeli. Geniş `literal union | string` tanımları ancak bilinmeyen değer politikası ve istemci testleriyle daraltılmalı. |
| R07 | P1 / Güvenilirlik önerisi | Redis `IN_PROGRESS` TTL rezervasyonu, çökme veya kira süresi dolduğunda dış etkinin en fazla bir kez oluşmasını tek başına garanti etmez. Kalıcı işletme kapsamlı iş anahtarları, istek karmaları, sahiplik/fencing, sağlayıcı idempotency desteği ve mutabakat tanımlanmalı. Belirsiz yazdırma sonucu ve açık yeniden baskı görünür olmalı. İş yürütme henüz plan aşamasındadır; bu bulgu gerçek üretim ödemelerinin yinelendiğinin kanıtı değildir. |
| R08 | P1 / Kısmen kapatıldı | Faz 9 ile negatif müşteri akışları, gerçek HTTP/worker/iki API yolu, ekran güncellemesi ve sunucudan WebSocket iptali testleri eklendi; önceki yalnızca iki health testi tanımı güncel değildir. Fiziksel FCM ve üretim yük ölçümü R13'te, sonraki alanların kabul testleri ilgili fazlarda izlenir. Güncel kanıt: [Faz 9 incelemesi](./PHASE-9-REVIEW.md). |
| R09 | P1 / Uygulandı, onay bekliyor | Hesap motoru tamsayı küçük birim ve baz puan kullanır ([ADR-0014](./adr/0014-bill-money-and-payment-model.md)). Eski `decimal` `PricingService` yalnızca testlerde kalır; ADR kabul edilince kaldırılmalı. İki ondalıklı olmayan para birimleri desteklenmiyor. |
| R10 | P2 / Geliştirici deneyimi açığı | Yerel kurulum özel başlatma/proxy yardımcılarına ihtiyaç duydu. Ön uç ayarları `VITE_API_URL` değerini beklendiği gibi kullanmıyor; `.env` kopyalama gizli değer denetimiyle çakışıyor; entegrasyon testleri geliştirme anahtarı varsayıyor ve Docker sağlık kontrolleri yükte zaman aşımına uğrayabiliyor. Git dışında gizli değerler ve bağımsız test yapılandırmasıyla tekrarlanabilir kurulum sağlanmalı. |
| R11 | P1 / Uygulandı, onay bekliyor | Değiştirilemez ödeme ve iade kayıtları, iade üst sınırı ve kapalı hesaba etkisi Faz 13'te uygulandı ([ADR-0014](./adr/0014-bill-money-and-payment-model.md)). |
| R12 | P2 / Görev dalına eklendi | Issue ile başlama ve kalıcı devir kaydı eksikti. CONTRIBUTING-WORKFLOW, CURRENT-STATE, görev şablonu ve PR devir alanları eklendi; AGENTS.md ile bağlandı. |
| R13 | P2 / Ortam doğrulaması bekliyor | Faz 9 SDK/worker/transport testleri eklendi. Gerçek FCM public web yapılandırması/VAPID, sunucu kimlik bilgileri ve izinli HTTPS cihazla fiziksel teslim ayrıca doğrulanmalı. HTTP sync SHARE kilidinin üretim yükünde bekleme süresi staging ölçümüne eklenmeli. Ayrıntı: [Faz 9 incelemesi](./PHASE-9-REVIEW.md). |
| R14 | P1 / Uygulandı, onay bekliyor | Oturum kapanınca açık servis çağrıları aynı işlemde tamamlanır (Faz 13). |
| R15 | P1 / Kapatıldı, Faz 11 | Sipariş yaşam döngüsü hiçbir HTTP ucuna bağlı değildi. KDS kabul/hazır/geri çağırma ve garson servis uçlarıyla giderildi; kullanılmayan `IOrderLifecycleService` kaldırıldı. Kanıt: [Faz 11 takibi](./PHASE-11-TRACKER.md). |
| R16 | P2 / Sertleştirme önerisi | `/api/v1/floor/branches/{branchId}` uç grubunda bildirimsel `RequireAuthorization` yok; yetki her uçta `GetActor` ve servis katmanıyla sağlanıyor. Kimliksiz istek artık 401 dönüyor (önceden 500). Grup düzeyinde yetkilendirme ve işletme yöneticisinin işletmede bulunmayan şube kimliği için 200/boş liste yerine 404 alması değerlendirilmeli. |
| R17 | P2 / Gözlemlenebilirlik | İstemcinin iptal ettiği istekler (`OperationCanceledException`) `Unhandled server error` olarak günlüğe yazılıyor ve yanıt başladıktan sonra durum kodu atanmaya çalışılıyor (`Program.cs` genel işleyici). Operasyon arayüzü yenilemelerde istek iptal ettiği için hata günlüğünde gürültü üretir; iptal ayrı ele alınmalı. |
| R18 | P2 / Veri modeli açığı | KDS-02 garson adını istiyor; sipariş siparişi veren personeli (yalnızca denetim kaydında var), kullanıcı kaydı da görünen adı taşımıyor. ADM-06 personel dizini (Faz 14) ile birlikte ele alınmalı. |
| R19 | P2 / Uygulandı, onay bekliyor | Servis edilmemiş kalemi veya borcu olan oturum kapatılamaz; kalem teslim veya iptal edilmelidir (Faz 13). |
| R20 | P1 / Üretim öncesi | `deploy/migrations/latest_bundle.sql` Faz 6'daki `20261005205206` migrasyonunda kalmış; sonraki migrasyonları içermiyor. Dağıtımda bu dosya kullanılırsa şema eksik kurulur. Yeniden üretilmeli ve güncelliği CI'da denetlenmeli. |

## Korunacak Temel

Modüler monolit, mevcut teknoloji yığını, PostgreSQL RLS ve işletme kısıtları, ayrıcalıksız çalışma zamanı, merkezi RBAC, iyimser eşzamanlılık, işlemsel outbox ve otomatik test temeli korunmalı. Dağıtım karmaşıklığını artırmadan iş sözleşmeleri ve eksiksiz restoran akışı iyileştirilmeli.

## Önerilen Sonraki Karar

Tek şubeli pilot seçilip R02, R03, R05, R09 ve R11 Faz 6 öncesinde odaklı şartname/ADR ile çözülmeli. Bu liste tamamlanmış fazların yeniden yazılması talimatı değildir.
