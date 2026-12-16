# Ürün ve Teknik Yol Haritası (`docs/ROADMAP.md`)

## 1. Yol Haritasına Genel Bakış ve Aşamalı Kilometre Taşları

`restaurant-order` için 18 aşamalı geliştirme planı tanımlanmıştır. Her aşama, önceki kilometre taşlarında oluşturulan doğrulanmış mimariye, alan değişmezlerine ve kalite kontrollerine dayanır.

```text
Faz 0: Temel ve katkı kuralları [Tamamlandı]
  AGENTS.md, araç yönergeleri, monorepo ve kalite kontrolleri;
  React 19 / ASP.NET Core 10 kabukları, Docker Compose;
  dağıtılmış worker kirası ve hata halinde erişimi reddeden Blue/Green motoru.
        ↓
Faz 1: Tasarım sistemi ve uygulama kabukları [Tamamlandı]
  Ortak renk, tipografi, aralık değişkenleri; 44px dokunma hedefleri;
  güvenli alanlar, azaltılmış hareket ve erişilebilir ortak bileşenler.
        ↓
Faz 2: Veri ve çok işletmeli yapı [Tamamlandı]
  PostgreSQL 16, RLS, işletme çözümleme, EF Core 10;
  Tenant / Brand / Branch ve çalışma zamanı/geçiş rolü ayrımı.
        ↓
Faz 3: Kimlik doğrulama ve RBAC [Tamamlandı]
  Sekiz rol, JWT, güvenli çerezler, yenileme;
  güvenilir terminalde dört haneli PIN ve merkezi yetkilendirme.
        ↓
Faz 4: Restoran yapılandırması [Tamamlandı]
  Marka/şube, çalışma saatleri, vergi ve hizmet ücreti;
  yemek alanları, istasyonlar ve yetki kontrollü özellik bayrakları.
        ↓
Faz 5: Menü ve katalog [Tamamlandı]
  Kategori, ürün, porsiyon fiyatları ve seçenek grupları;
  zorunlu/isteğe bağlı, tek/çoklu, ücretsiz/ücretli seçimler.
        ↓
Faz 6: Masalar, QR ve Oturumlar [Tamamlandı — CI Doğrulandı]
  Masa yerleşimi, kapasite, şekiller, ETag eşzamanlılığı ve denetim izi;
  HMAC-SHA256 statik ve dinamik QR oluşturma ve rotasyonu;
  yemek oturumu durum makinesi (Açık -> Etkin -> Fatura İstendi -> Kapalı);
  ADM-04 Kat Planı Yönetimi ve CUST-01 Masa Karşılama arayüzü.
        ↓
Faz 7: Müşteri Deneyimi [Tamamlandı — CI Doğrulandı]
  Dijital menü, arama, filtreler, ürün özelleştirme ve sepet;
  servis talepleri ve hesap isteme akışı; 15 adımlı E2E doğrulandı.
        ↓
Faz 8: Sipariş Çekirdeği [Tamamlandı — PR #19 Birleşti, CI Doğrulandı]
  Order aggregate ve persistence, yetkili sunucu fiyatlandırması;
  müşteri/personel sipariş API'si, advisory lock eşzamanlılığı.
        ↓
Faz 9: Canlı Olaylar ve Bildirimler [Tamamlandı — CI Doğrulandı]
  SignalR / Redis backplane, transactional outbox, sürekli yetkilendirme,
  HTTP sync, FCM push cihaz kaydı, sesli uyarı ve p95 < 500ms yayılım.
        ↓
Faz 10: Garson ve Operasyon [Tamamlandı — PR #28, birleştirme koşulu tam yeşil CI]
  WAIT-01–WAIT-07 operasyon arayüzü ve uçları; kapanışta gerçek ortam
  hataları giderildi (bkz. Bölüm 3 ve Faz 10 takip belgesi Bölüm 9).
        ↓
Faz 11: Mutfak/Bar KDS            [Planlandı — kod yok]
Faz 12: Yazıcı sistemi            [Planlandı — kod yok, ADR-0005 gerekli]
Faz 13: Hesap, bölüşme ve bahşiş  [Planlandı — kod yok]
Faz 14: Admin ve analitik         [Kısmen — ADM-02..05, 09..14 mevcut]
Faz 15: Süper Admin               [Planlandı — kod yok]
Faz 16: Ödeme entegrasyonları     [Planlandı — kod yok, ADR-0006 gerekli]
Faz 17: Production yayını         [Planlandı — Blue/Green motoru hazır]
```

> Güncel, kanıta dayalı durum ve sıralı plan için [Bölüm 3](#3-doğrulanmış-durum-ve-sıralı-plan-2026-12-16)'e bakın.

---

## 2. Ayrıntılı Kilometre Taşı Teslimatları

### Aşama 0: Temel ve Katkı Kuralları (Durum: Tamamlandı)
- [x] Tek bağlayıcı hakikat kaynağı oluşturun: `AGENTS.md` ve ince adaptörler (`.AGENT.md`, `CLAUDE.md`, `GEMINI.md`).
- [x] Kapsamlı alan, ürün, mimari ve operasyonel belgeler (`docs/*`).
- [x] Monorepo iskelesi (`pnpm` çalışma alanları, ASP.NET Core 10 API, .NET 10 İşçi, React 19 ağ kabukları).
- [x] Redis, merkezi aktif slot durumu ve idempotency deposu ile dağıtılmış çalışan kiralama koordinasyonu.
- [x] Arıza durumunda kapatılan Blue/Green dağıtım motoru ve otomatik doğrulama paketi.
- [x] Otomatik kalite kontrolleri: dosya boyutu sınırları (450/600 satır), gizli tarama, bağlantı bütünlüğü ve 67 doğrulanmış testler

### Aşama 1: Tasarım Sistemi ve Uygulama Kabukları (Durum: Tamamlandı)
- [x] Merkezi, işletme tarafından genişletilebilir tasarım belirteci sistemi `packages/ui` (renkler, tipografi, aralık, yarıçap, yükseklik).
- [x] Semantik durum göstergelerine sahip nötr, modern renk paleti (dekoratif degradeler yok).
- [x] Temel küresel stiller: tutarlı kutu boyutlandırma, yazı tipi yığınları, odak görünürlüğü, mobil taşma koruması.
- [x] Minimum dokunma hedefi uygulaması (44 piksel) WCAG / iOS standardı) ve iOS güvenli alan desteği.
- [x] Geçişler ve animasyonlar arasında azaltılmış hareket erişilebilirliği hazırlığı.
- [x] Token yardımcı programları ve kapsamlı birim testi kapsamı.
- [x] Erişilebilir katman temel öğeleri (Modal, BottomSheet, Drawer, ConfirmationDialog, Toast).
- [x] Müşteri, Operasyonlar ve Yönetici arayüzlerinde duyarlı uygulama kabuğu düzenleri.
- [x] Entegrasyon `apps/customer-web`, `apps/operations-web`ve `apps/admin-web`.

### Aşama 2: Veri ve Çok İşletmeli Yapı (Durum: Tamamlandı)
- [x] Çok işletmeli PostgreSQL 16 Satır Düzeyinde Güvenlik ile şema tasarımı (RLS).
- [x] Varlık Çerçevesi Çekirdeği 10 kalıcılık seçimi ([ADR-0002](./adr/0002-persistence-selection.md) ACCEPTED).
- [x] İşletme, Marka ve Şube alan adı modelleri, katı yaşam döngüsü kuralları ve güçlü kimliklerle bir araya getirilir.
- [x] PostgreSQL eşlemesi, bileşik yabancı anahtarlar ve ilk EF Core geçişi (`001_initial_tenancy_schema.sql`).
- [x] Veritabanı rolü ayrımı: `postgres` taşıma sahibi vs `restaurant_app_user` (NOSUPERUSER, NOBYPASSRLS) çalışma zamanı rolü.
- [x] arıza-kapalı RLS olan politikalar `tenancy.get_current_tenant_id()` oturum değişkeni.
- [x] İşletme bağlam çözümleme ara yazılımı, RFC 7807 ProblemDetails ve korelasyon kimliği yayılımı.
- [x] Arka plan çalışan işletme bağlam yayılımı (`ITenantWorkerJobRunner`) ve önbellek anahtarı ad alanı (`TenantCacheKeyFactory`).
- [x] Veritabanı geçiş araçları (`scripts/migration-ops.mjs`) ve sıfır kesinti süresi Blue/Green genişletme-sözleşme güvenliği.
- [x] Tekrar çalıştırılması güvenli yerel örnek veri oluşturucu (`DevDataSeeder`).
- [x] İki işletmeli gerçek PostgreSQL Testcontainers entegrasyon testleri, katı işletme izolasyonunu doğrular.

### Aşama 3: Kimlik Doğrulama ve RBAC (Durum: Tamamlandı)
- [x] Kimlik ve Erişim Yönetimi (IAM) modülü ile 8 desteklenen roller
- [x] JWT kimlik doğrulama, belirteç yenileme akışları ve güvenli çerez depolama.
- [x] Hızlı 4-hane PIN Garson ve operasyon mobil terminalleri için kimlik doğrulama.
- [x] Rol Tabanlı Erişim Kontrolü (RBAC) yetkilendirme ara yazılımı ve izin matrisi.

### Aşama 4: Restoran Yapılandırması (Durum: Tamamlandı)
- [x] Marka görünümü ve şube teması geçersiz kılınır CSS sterilizasyon ve sözleşme doğrulama (Aşama) 4.1 & 4.2).
- [x] Yönetici gezinme öğeleri ve marka gezinme yapılandırması API/UI (Faz 4.3).
- [x] Şube mali ayarları (saat dilimi, para birimi, yerel ayarlar, vergi oranları, hizmet ücretleri) ve temel nokta doğruluğuyla çalışma saatleri (Aşama) 4.4).
- [x] Tahribatsız yaşam döngüsüne (Faz) sahip yemek alanları (Kapalı, Teras, Bahçe, BarArea, Diğer) ve hazırlama istasyonları (Mutfak, Bar, Diğer) 4.5).
- [x] Şube özelliği bayrakları, motoru katı bir şekilde değiştirir RBAC öncelik (Faz 4.5).
- [x] İşletme ve şube izolasyonu, RLS politikalar, bileşik yabancı anahtarlar ve arızalı güvenlik (Aşama) 4.6).

### Aşama 5: Menü & Katalog (Durum: COMPLETED — CI doğrulandı)
- [x] İşletme ve şube kapsamını, tamsayı küçük birim fiyatlarını, yaşam döngüsü kontrollerini, ETag eşzamanlılığını ve denetim kayıtlarını içeren menü/kategori/öğe/varyant kataloğu.
- [x] Değiştirici gruplar/seçenekler, seçim değişmezleri, fiyat deltaları, diyet/alerjen meta verileri ve bulunabilirlik kontrolleri.
- [x] Çelişki doğrulamalı diyet, alerjen ve baharatlı meta veriler.
- [x] Yönetici kataloğu düzenleyicisi ve filtrelenmiş çalışma zamanı kataloğu okuma modeli, hızlı86/yeniden stok kontrolleri.
- [x] Nihai sertleşme ve kapatma; push ve pull_request CI yeşil (218/218 entegrasyon testleri).

### Aşama 6: Masalar, QR ve Oturumlar (Durum: COMPLETED — CI Doğrulandı)
- Aşama 6 masaları, fiziksel kat planını, QR kimliğini ve yemek oturumu altyapısını kurar. Müşteri menüleri/sipariş (Aşama 7), sipariş çekirdeği (Aşama 8), gerçek zamanlı olaylar (Aşama 9), faturalandırma (Aşama 13) ve ödemeler (Aşama 16) sonraki aşamalardır.
- [x] Masa numaralandırma, kapasite, şekiller, fiziksel kat planı tuval/ızgara konumlandırması ve ETag iyimser eşzamanlılık.
- [x] HMAC-SHA256 imzası, kanonik veri yükü, sürüm iptali ve sabit zamanlı doğrulama ile dinamik ve statik QR kod üretimi (v2 şeması, `iat` zaman damgası zorunluluğu).
- [x] Masa başına tek aktif oturum kısıtlaması, anında önbellek geçersiz kılma ve güvenli müşteri oturum çerezleri ile yemek oturumu yaşam döngüsü durum makinesi (`Open` -> `Active` -> `BillRequested` -> `Closed`).
- [x] Yönetici kat ve QR yönetim paneli (ADM-04) ve müşteri masa karşılama açılış arayüzü (CUST-01).
- [x] Masa taşıma ve oturum birleştirme mekanikleri (Faz 6.4): Değişmez hareket geçmişi (`DiningSessionMovement`), 64 karakter SHA-256 istek fingerprint'i (`RequestFingerprint`), sabit zamanlı replay karşılaştırması, 409 Conflict çakışma tespiti, deterministik artan GUID satır kilitleme (deadlock önleme), kapasite ve durum kontrolleri, zorunlu idempotency anahtarı desteği ve kaynak oturum önbellek geçersiz kılma tamamlandı.
- [x] Veritabanı kısıtları ve sertleştirme (Faz 6.6): Doğrusal yaşam döngüsü (`Open -> Active -> BillRequested -> Closed`) ve kronoloji kısıtları (`ck_dining_sessions_status_timestamps`, `ck_dining_sessions_chronology`), masa şekil ve tuval sınır kısıtları (`ck_restaurant_tables_shape`, `ck_restaurant_tables_canvas_bounds`), `ck_restaurant_tables_public_code` kısıtı ve eklemeli migrasyonlar (`20261011140000`, `20261011160000`, `20261011180000`, `20261011210000`, `20261012010000`).
- [x] Müşteri JWT Bearer boru hattı ve önbellek güvenliği: GUID formatında olmayan `sub`, eksik `sub`, oturum claim uyuşmazlığı, gelecek tarihli `iat`, 4096 bayttan uzun token ve kapalı/birleştirilmiş oturum reddi entegrasyon testleriyle doğrulandı. Redis önbelleğinde negatif-yalnızca TTL stratejisiyle stale pozitif "1" yetkilendirmesi imkansız kılındı.
- [x] Birim, mimari, entegrasyon ve E2E testleri: 1.422 backend birim testi, Testcontainers PostgreSQL & Redis entegrasyon testleri, 10 mimari testi, 359 frontend birim testi (0 konsol uyarısı), 0 derleme uyarısı. Playwright E2E disposable servisler üzerinde 3 passed, 0 skipped olarak tamamlandı.

> **Not:** Aşama 7 (Müşteri Deneyimi) tamamlandı ve GitHub CI üzerinde doğrulandı (Run 39038756673); bkz. [Faz 7 Takibi](./PHASE-7-TRACKER.md).

### Aşama 7: Müşteri Deneyimi (Durum: Tamamlandı — GitHub CI Doğrulandı)
- [x] Arayüz 1: QR Müşteri Web Uygulaması ve oturum kurtarma altyapısı (Faz 7.0).
- [x] Duyarlı menü taraması, alerjen filtreleme ve öğe arama CUST-02 (Faz 7.1).
- [x] Etkileşimli öğe değiştirici yapılandırma modalı CUST-03 (Faz 7.2).
- [x] Sepet yönetimi, güvenli draft persistence ve fiyat önizlemesi CUST-04 (Faz 7.3). Not: Gerçek sipariş oluşturma ve yetkili fiyatlandırma Faz 8'e aittir.
- [x] Hizmet çağrısı talepleri ("Garson Çağır", "Su İste", "Peçete İste", "Yardım İste", "Hesap İste") CUST-06 (Faz 7.4).
- [x] Sertleştirme, erişilebilirlik, 15 adımlı Playwright E2E ve negatif güvenlik denetimi (Faz 7.5).

> **Not:** Sipariş durum uyuşmazlığı giderilmiştir: `Order/OrderItem` yalnızca `Draft`, `Submitted`, `InPreparation`, `Ready`, `Served`, `Cancelled` durumlarını izler. İstasyon fişi kabulü (`Acknowledged`) `StationTicket`'a, `Paid` ve `Closed` ise `Bill` ve `DiningSession` yaşam döngülerine aittir. KDS, SignalR, yazdırma ve ödeme sonraki fazlara aittir. Bkz. [Faz 8 Takibi](./PHASE-8-TRACKER.md).

### Aşama 8: Sipariş Çekirdeği (Durum: COMPLETED — CI Doğrulandı)
- [x] Hazırlık, kapsam sınırları, durum makinesi hizalaması ve takip belgesi (Faz 8.0).
- [x] Sipariş varlığı yaşam döngüsü durum makinesi (`Draft` -> `Submitted` -> `InPreparation` -> `Ready` -> `Served`, `Cancelled`) ve persistence (Faz 8.1).
- [x] Otoriter sunucu fiyatlandırma motoru (Pricing Engine) ve Hızlı-86 katalog doğrulaması (Faz 8.2).
- [x] Müşteri sipariş API'si, PostgreSQL advisory lock eşzamanlılığı ve idempotency (Faz 8.3).
- [x] Müşteri sipariş gönderme ve sepet onaylama arayüzü (Faz 8.4).
- [x] Personel sipariş API'si ve yaşam döngüsü altyapısı (Faz 8.5).
- [x] Negatif akışlar, E2E browser doğrulaması ve güvenlik sertleştirmesi (Faz 8.6).

### Aşama 9: Canlı Olaylar ve Bildirimler (Durum: COMPLETED — PR #24 Birleşti, CI Doğrulandı)
- [x] ASP.NET Core SignalR hub'ı (`/hubs/events`) ve Redis backplane (`tenant_id`, `branch_id`, masa ve istasyon grupları).
- [x] Olay zarfı (`EventEnvelope`), C# ve TypeScript çift yönlü drift testleri.
- [x] Transactional Outbox (`tenancy.operational_outbox`), atomik mutasyon, distributed claim/lease ve Redis Pub/Sub köprüsü.
- [x] Sürekli yetkilendirme (continuous authorization), token/oturum iptalinde anında kesinti.
- [x] Kopma sonrası sequence tabanlı HTTP eşitleme (`/api/v1/events/sync`).
- [x] FCM cihaz kaydı (`DeviceRegistration`), aktif oturum ve üyelik bağı, güvenli bildirim gönderimi (ADR-0011).
- [x] Müşteri ve operasyon ekranlarında canlı güncellemeler, sesli uyarı (chime), offline sepet koruması.
- [x] Çoklu instance teslimi, Playwright E2E ve <500 ms p95 yayılım gecikmesi doğrulaması.
- [ ] Fiziksel FCM teslimi (VAPID/public web yapılandırması, sunucu kimlik bilgileri, izinli HTTPS cihaz) — [Issue #11](https://github.com/yusuf-ulgen/restaurant-order/issues/11), R13.
- [ ] HTTP sync `SHARE` kilidinin üretim yükünde bekleme süresi ölçümü (staging, Faz 17 ile birlikte) — R13.

### Aşama 10: Garson ve Operasyon (Durum: Tamamlandı — PR #28; birleştirme yalnızca tam yeşil CI ile yapılır)
- [x] Arayüz 2: Garson ve Operasyon Mobil Uygulamasının (WAIT-01–WAIT-07) tam uygulaması (`apps/operations-web`).
- [x] Renk ve metin/ikon kodlu türetilmiş masa durumlarına sahip aranabilir kat planı ve ızgara görünümü (WAIT-02).
- [x] Masa oturum detayı, sipariş turları, oturma süresi ve servis çağrısı yönetimi (WAIT-03).
- [x] Kompakt hızlı mobil sipariş girişi, varyant/modifier seçici, taslak ve Idempotency-Key koruması (WAIT-04).
- [x] Pre-prep gerekçeli iptal ve in-prep/ready/served için yönetici/supervisor PIN void akışı (`CancelItemModal`).
- [x] Çakışma korumalı, artan GUID satır kilitlemeli ve açık onaylı masa taşıma ve birleştirme (WAIT-05).
- [x] WAIT-06 Sınırı: Gerçek sipariş toplamı önizlemesi (minor-unit) ve `request-bill` tetikleyicisi (Fatura bölme ve tahsilat motoru Faz 13 ve Faz 16'ya aittir).
- [x] Otoriter sayaçlı, 3 sekmeli bildirim çekmecesi (`OperationsCallsDrawer`), KDS hazır yemek uyarıları ve realtime koordinatör (WAIT-07).
- [x] 13 kabul kriterinin tamamı, 1.862 .NET testi, 441 frontend testi ve Playwright E2E browser testleriyle doğrulandı.

> **2026-12-16 denetim notu:** Yukarıdaki son madde yerel birim/bileşen koşularına dayanıyordu; `7dc81e4` üzerinde uzak CI entegrasyon, E2E, coverage, build ve Docker adımlarına hiç ulaşmamıştı. Kapanış çalışması aşağıdadır; ayrıntı ve güncel kanıt tablosu [Faz 10 takip belgesi Bölüm 9](./PHASE-10-TRACKER.md).

- [x] Gitleaks yanlış pozitifi giderildi (sentetik `idempotencyKey` fixture'ı için commit parmak izi).
- [x] `StaffServiceRequestEndpointsIntegrationTests` (3) ve `FloorTableTransferAndMergeOrdersAndCallsIntegrationTests` (2) düzeltildi; yerelde 420 / 420 entegrasyon testi geçti.
- [x] Gerçek ortamda çıkan 4 ürün hatası giderildi: `ready-items` 500, kalıcı devre dışı masa kartları, kimliksiz isteklerde 500 yerine 401, boş özel iptal gerekçesi.
- [x] Garson E2E testleri gerçek çerez tabanlı oturumla yeniden yazıldı; yerelde 30 / 30 E2E geçti.
- [x] Backend (`RestaurantOrder.Api` dal %80,65) ve frontend (`operations-web` fonksiyon %85,35, dal %84,84) coverage kapıları eşiğin üstüne çıkarıldı.
- [x] Kapanış [PR #28](https://github.com/yusuf-ulgen/restaurant-order/pull/28) açıldı; birleştirme tam yeşil CI koşuluna bağlıdır ve [Issue #25](https://github.com/yusuf-ulgen/restaurant-order/issues/25) birleşmeyle kapanır.
- [ ] [Öneri, R15] Garsonun hazır kalemi "servis edildi" işaretlemesi: `IOrderLifecycleService.MarkServedAsync` uygulamada var ancak HTTP ucu ve arayüz aksiyonu yok. Faz 11 kapsamında ele alınır.
- [ ] [Öneri, R14] Oturum kapanınca açık servis çağrılarının akıbeti tanımlanmalı.

### Aşama 11: KDS ve Yönlendirme (Durum: Planlandı — kod yok)
- Mevcut temel: `PreparationStation` yapılandırması ve ADM-13 (Faz 4), `MenuItem.PreparationStationId` ve `OrderItem.PreparationStationId` anlık görüntüsü, `kds.kitchen.view` / `kds.bar.view` / `kds.ticket.update` / `kds.ticket.recall` yetki anahtarları, istasyon SignalR grupları (Faz 9), `Order.StartPreparation` / `MarkReady` alan metotları.
- Eksik: `StationTicket` aggregate'i ve migrasyonu, KDS API uçları, KDS arayüzü (ayrı uygulama mı `operations-web` içinde rota mı — [ADR Gerekli]).
- [ ] `IOrderLifecycleService` (`StartPreparationAsync`, `MarkReadyAsync`, `MarkServedAsync`) için HTTP uçları, yetki, eşzamanlılık, outbox ve testler. Şu an bu servis hiçbir uçtan çağrılmıyor ve kendi testi yok; siparişler API üzerinden `Submitted` sonrasına ilerletilemiyor.
- [ ] Arayüz 3: Mutfak & Bar KDS tam uygulama.
- [ ] İstasyona özel hazırlık fişi yönlendirme (Yiyecek -> Mutfak, İçecek -> Bar).
- [ ] Görsel hazırlık zamanlayıcı kartları (Yeşil <10 m, Sarı 10–20m, Kırmızı >20m).
- [ ] Tek dokunuşla hazırlık fişini ilerletme (Hazırlık Aşamasında -> Hazır) ve hazırlık fişi geri çağırma modu.
- [ ] Doğrudan tek dokunuşla öğe 86 işaretleme işlemi.

### Aşama 12: Yazdırma (Durum: Planlandı — kod yok)
- Mevcut temel: `branch.printers.manage` yetki anahtarı, yönetim gezinmesinde `printers` girdisi (görünümü yok), worker kira/fencing ve idempotency altyapısı, [yönlendirme ve yazdırma belgesi](./ORDER-ROUTING-AND-PRINTING.md).
- Ön koşul: ADR-0005 (yerel şube yazdırma aracısı mı bulut doğrudan soket mi) `PROPOSED` ve dosyası yok — [ADR Gerekli]. R07 (belirsiz yazdırma sonucu, kalıcı iş anahtarı, açık yeniden baskı) bu fazda çözülür.
- [ ] ESC/POS mutfak fişleri ve misafir faturaları için termal baskı motoru.
- [ ] Soket zaman aşımı yönetimi ve üstel yeniden deneme özelliklerine sahip ağ yazıcısı biriktiricisi.
- [ ] Kategoriden yazıcıya yönlendirme kuralları.
- [ ] Yük devretme yazdırma arabelleğe alma ve manuel yeniden yazdırma çekmecesi.

### Aşama 13: Hesap Motoru (Durum: Planlandı — kod yok)
- Mevcut temel: `billing.*` yetki anahtarları, `Tips` / `SplitBilling` özellik bayrakları (varsayılan kapalı), `DiningSession.BillRequested` durumu ve `request-bill` ucu, eşit bölme matematiği ve değişmez testleri (`apps/api/Domain/Pricing/PricingService`, `BillSplitInvariantTests`), [ödeme/bahşiş belgesi](./PAYMENTS-TIPS-COMMISSIONS.md).
- Eksik: `Bill` aggregate'i, ödeme/bahşiş kayıtları, migrasyon, API, WAIT-06 tahsilat arayüzü ve müşteri hesap görünümü.
- Ön koşul: R09 (eski `PricingService` `decimal`, sipariş çekirdeği tamsayı küçük birim kullanıyor — ortak para sınırı kararı) ve R11 (kısmi iade için değiştirilemez ödeme/iade kayıt modeli) — [ADR Gerekli].
- [ ] [Öneri, R04] Pilot için nakit ve harici POS ödemesinin elle kaydı ve oturum kapatma bu fazda; çevrim içi sağlayıcı Faz 16'da.
- [ ] Fatura oluşturma, ayrıntılı sipariş özetleri ve vergi dökümü.
- [ ] Fatura bölme matematiği (eşit olarak bölme, öğeye göre bölme, özel tutarları bölme).
- [ ] Bahşiş tahsis motoru ve personelin vardiya bazında bahşiş takibi.
- [ ] Gün Sonu Z raporu oluşturma ve denetim mutabakatı.

### Aşama 14: Yönetim ve Analiz (Durum: Kısmen Mevcut — kalan ekranlar planlandı)
- Mevcut (Faz 4–6'da teslim edildi): ADM-02 menü kataloğu, ADM-03 değiştirici gruplar, ADM-04/05 kat planı ve QR, ADM-09 tema, ADM-10 gezinme, ADM-11 şube ayarları/saatleri, ADM-12 yemek alanları, ADM-13 hazırlama istasyonları, ADM-14 özellik bayrakları.
- Eksik: ADM-01 kontrol paneli (şu an boş durum kartı), ADM-06 personel dizini arayüzü (davet/liste/durum API'si `StaffEndpoints` içinde hazır, ekran yok), ADM-07 yazıcılar (Faz 12'ye bağlı), ADM-08 finansal ve Z raporları (Faz 13'e bağlı). `reports.branch.revenue` / `reports.tenant.multi_branch` anahtarları tanımlı, raporlama okuma modeli yok.
- [ ] Arayüz 4: Restoran Yönetici Paneli tam uygulaması.
- [ ] Sürükle ve bırak özellikli menü kataloğu ve değiştirici grup düzenleyicisi.
- [ ] Personel dizini, rol ataması ve PIN yönetimi (ADM-06). [Öneri] Faz 13/12'ye bağımlı olmadığı için öne alınabilir.
- [ ] Operasyonlar kontrol paneli: canlı ciro, istasyon gecikmesi ve en çok satan ürünler.
- [ ] Termal yazıcı IP yapılandırması ve yönlendirme yönetimi.

### Aşama 15: Platform Süper Yönetici (Durum: Planlandı — kod yok)
- Mevcut temel: `SuperAdmin` rolü, `PlatformSession` / `PlatformRefreshToken`, `platform.tenants.manage` / `platform.fees.manage` / `platform.audit.view` yetki anahtarları, `SecurityAuditEvent`, komisyon hesabı yardımcısı. Bu anahtarları kullanan uç ve SPAD-01–SPAD-05 için uygulama yok.
- Ön koşul: Panelin ayrı uygulama mı `admin-web` içinde bölüm mü olacağı — [ADR Gerekli]. ADR-0003 (çok işletmeli yalıtım) hâlâ `PROPOSED` ve dosyası yok; RLS Faz 2'den beri uygulamada olduğundan kayıt kabul edilerek kapatılmalı.
- [ ] Arayüz 5: Platform Süper Yönetici Paneli'nin tam uygulaması.
- [ ] İşletme organizasyonu yaşam döngüsü (yerleşik, özel etki alanlarını yapılandırma, askıya alma).
- [ ] Abonelik katmanı yönetimi ve platform komisyon takibi.
- [ ] Küresel denetim günlüğü, durum izleme ve sistem ölçümleri.

### Aşama 16: Ödemeler (Durum: Planlandı — kod yok)
- Mevcut temel: `OnlinePayments` özellik bayrağı (varsayılan kapalı), `billing.payment.cash` / `billing.payment.pos_card` / `billing.refund.authorize` anahtarları, Idempotency-Key deseni (sipariş çekirdeği).
- Ön koşul: ADR-0006 `PROPOSED` ve dosyası yok — sağlayıcı seçimi (Stripe / Iyzico) ve PCI kapsamı [ADR Gerekli]. Faz 13 `Bill` modeli ve R07/R11 çözülmeden başlanamaz.
- [ ] Çoklu sağlayıcılı ödeme ağ geçidi entegrasyonu (Stripe, Iyzico) ([ADR-0006](./adr/README.md)).
- [ ] Tüm finansal ödeme uç noktalarında Idempotency anahtar uygulaması.
- [ ] POS kart okuyucu entegrasyonu ve yazar kasa mutabakatı.
- [ ] İade iş akışları ve kısmi ödeme mutabakatları.

### Aşama 17: Üretime Çıkış (Durum: Planlandı)
- Mevcut temel: Blue/Green orkestratörü ve testleri, `compose.staging.yml` / `compose.prod.blue.yml` / `compose.prod.green.yml`, ingress, migrasyon araçları, sürüm manifesti şeması, [Blue/Green kılavuzu](./BLUE-GREEN-RUNBOOK.md) ve [olay müdahalesi](./INCIDENT-RESPONSE.md).
- Eksik: Gerçek staging/production ortamı, gizli değer yönetimi, izleme/alarm, yedekleme ve geri yükleme provası.
- [ ] Uçtan uca çok arayüzli yemek yaşam döngüsü doğrulaması.
- [ ] Sahnelemede Blue/Green sıfır kesinti süreli yayın provası.
- [ ] En yüksek simüle edilmiş restoran hacmi altında performans ve yük testi.
- [ ] Üretim güvenliği denetimi, sızma testi ve canlı yayına geçiş onayı.
- [ ] Faz 9'dan devreden fiziksel FCM teslimi ve `SHARE` kilidi yük ölçümü kapatılsın.

---

## 3. Doğrulanmış Durum ve Sıralı Plan (2026-12-16)

Bu bölüm 2026-12-16 tarihli depo denetiminin sonucudur. Kaynaklar: Git/GitHub geçmişi, uzak CI kayıtları ve aynı gün `7dc81e4` üzerinde yerelde çalıştırılan komutlar. Sıralama önerileri kabul edilmiş karar değildir.

### 3.1. Faz Bazında Kanıt

| Faz | Durum | Kanıt |
| :--- | :--- | :--- |
| 0–1 | Tamamlandı, `main` | PR #1, #2, #3 birleşti. |
| 2 | Tamamlandı, `main` | PR #4 birleşti. |
| 3 | Tamamlandı, `main` | PR #5 birleşti. |
| 4 | Tamamlandı, `main` | PR #6 birleşti. |
| 5 | Tamamlandı, `main` | PR #7 birleşti. |
| 6 | Tamamlandı, `main` | PR #16 birleşti. |
| 7 | Tamamlandı, `main` | PR #17 birleşti. |
| 8 | Tamamlandı, `main` | PR #19 ve düzeltme PR #23 birleşti. |
| 9 | Tamamlandı, `main` (2 ortam açığıyla) | PR #24 birleşti; `d74092a` üzerinde `main` CI koşusu başarılı. Fiziksel FCM ve `SHARE` kilidi ölçümü açık. |
| 10 | Tamamlandı (kapanış PR #28) | Denetim anında PR yoktu ve iki CI koşusu da başarısızdı. Kapanışta engeller ve gerçek ortam hataları giderildi; PR #28 yalnızca tam yeşil CI ile birleşir. |
| 11–13, 15–16 | Başlanmadı | Yalnızca yetki anahtarları, özellik bayrakları, tasarım belgeleri ve yukarıda listelenen temel parçalar var. |
| 14 | Kısmen | 14 ekrandan 10'u önceki fazlarda teslim edildi; ADM-01, 06, 07, 08 eksik. |
| 17 | Başlanmadı | Dağıtım motoru ve compose dosyaları hazır; gerçek ortam yok. |

### 3.2. Yerel Doğrulama (2026-12-16, Faz 10 kapanışı sonrası)

| Kontrol | Sonuç |
| :--- | :--- |
| `dotnet build RestaurantOrder.sln -c Release` | Başarılı, 0 uyarı, 0 hata |
| `pnpm test:unit:backend` | 1880 / 1880 geçti |
| `pnpm test:architecture` | 10 / 10 geçti |
| `pnpm test:integration` | 420 / 420 geçti |
| `pnpm test:unit:frontend` | 693 / 693 geçti (UI 205, operations 84, customer 253, admin 151) |
| `pnpm test:e2e` | 30 / 30 geçti (`--workers=1`, sistemdeki Edge kanalı) |
| `pnpm test:coverage` | Backend ve frontend eşikleri geçti (`RestaurantOrder.Api` dal %80,65) |
| `pnpm typecheck` / `pnpm lint` | Hatasız / 0 hata, 16 uyarı |
| Dosya boyutu, belge bağlantıları, gizli bilgi denetimleri | Geçti (1 dosya 450 uyarı eşiğinin üstünde: 547 satırlık üretilmiş migrasyon) |
| Docker smoke, Blue/Green Docker testi, compose doğrulaması | **Yerelde çalıştırılmadı**; CI'da doğrulanır |

### 3.3. Sıralı Plan [Öneri]

1. **Faz 10 kapanışı:** Tamamlandı (PR #28).
2. **Karar turu:** ADR-0003 kaydının kapatılması; ADR-0005 (yazdırma), ADR-0006 (ödeme), para modeli (R09), ödeme/iade kayıt modeli (R11) ve KDS/Süper Admin uygulama yerleşimi.
3. **Faz 11 KDS:** Sipariş yaşam döngüsü uçları → `StationTicket` → KDS arayüzü → garson "servis edildi" akışı.
4. **Faz 13 hesap motoru** (pilot nakit/harici POS kaydı dahil), ardından **Faz 12 yazdırma**. [Öneri, R04] Uçtan uca tek restoran akışını önce kapatmak için sıra 13 → 12 olabilir; onay gerekir.
5. **Faz 14 kalan ekranlar** (ADM-06 erken; ADM-01/07/08 bağımlı fazlardan sonra).
6. **Faz 15 Süper Admin**, **Faz 16 ödeme entegrasyonları**, **Faz 17 production yayını**.

Fazlar arası devreden açıklar: R06 (TypeScript sözleşmelerinin OpenAPI'den üretimi ve CI sapma denetimi), R07, R09, R10, R11 ve R13 — ayrıntı [inceleme listesinde](./REVIEW-BACKLOG.md).
