# Mimari Karar Kayıtları (ADR) Dizin (`docs/adr/README.md`)

## 1. Genel Bakış ve Amaç

Mimari Karar Kayıtları (ADR'ler), mimaride yapılan önemli teknik ve mimari seçimleri kaydeder. `restaurant-order`bağlamları, değiş tokuşları ve sonuçlarıyla birlikte.

Kararlar `PROPOSED` durumunda başlar. `ACCEPTED` olarak işaretlenmeden önce kullanıcı veya ekibin onayı gerekir.

---

## 2. ADR Yaşam Döngüsü

```
[ PROPOSED ] ──► [ ACCEPTED ] ──► [ SUPERSEDED (by ADR-XXX) ]
     │
     └──► [ REJECTED ]
```

- **PROPOSED:** Göz önünde bulundurulmakta ve incelenmekte olan bir mimari değişiklik.
- **ACCEPTED:** Karar, mevcut tüm uygulamalar için onaylanmış ve bağlayıcıdır.
- **SUPERSEDED:** Daha önceki bir kararın yerini daha yeni bir karar aldı ADR.
- **REJECTED:** Önerilen bir karar değerlendirildi ve aleyhine karar verildi.

---

## 3. Karar Kayıtları

| ADR kimlik | Başlık | Durum | Birincil Odak |
| :--- | :--- | :--- | :--- |
| [ADR-0001](./0001-technology-stack.md) | Çekirdek Teknoloji Yığını ve Monorepo Temeli | `ACCEPTED` | React 19, .NET 10, Modüler Monolit, SignalR, Redis, Postgres |
| [ADR-0002](./0002-persistence-selection.md) | Veri Kalıcılığı Kitaplığı Seçimi | `ACCEPTED` | EF Core, Dapper ve Marten'in karşılaştırmalı değerlendirmesi |
| `ADR-0003` | Çok İşletmeli Veri Yalıtım Stratejisi | `PROPOSED` | PostgreSQL Satır Düzeyinde Güvenlik ve İşletme Başına Şema Karşılaştırması |
| [ADR-0004](./0004-realtime-event-transmission-architecture.md) | Gerçek Zamanlı Olay Aktarım Mimarisi | `ACCEPTED` | SignalR Hub'ları, Redis Arka Panel, Transactional Outbox ve Sürekli Yetkilendirme |
| [ADR-0005](./0005-branch-print-bridge.md) | ESC/POS Yazdırma için Şube Köprüsü | `ACCEPTED` | Yerel ağda çalışan, işleri sunucudan çeken köprü; kalıcı kuyruk ve belirsiz sonuç kuralı |
| [ADR-0006](./0006-online-payment-provider.md) | Çevrim İçi Ödeme Sağlayıcısı ve Para Akışı | Sağlayıcı `ACCEPTED`, komisyon kuralı `PROPOSED` | iyzico barındırılan sayfa, restoranın kendi hesabı, belirsiz sonuçta mutabakat |
| [ADR-0007](./0007-health-checks-and-dependency-verification.md) | Altyapı Durum Denetimleri ve Bağımlılık Doğrulaması | `ACCEPTED` | Arıza kapalı canlılık/hazırlık ayrımı, sıfır sızıntılı durum kontrolleri |
| [ADR-0008](./0008-blue-green-compose-project-isolation-and-container-dns-ingress.md) | Blue/Green Compose Projesi İzolasyon ve Konteyner DNS Giriş Yönlendirme | `ACCEPTED` | Ayrı `-p` yuva başına proje, paylaşılan harici ağ, konteyner içinden trafik geçişi |
| [ADR-0009](./0009-authentication-and-session-strategy.md) | Kimlik Doğrulama, Oturum ve Çok İşletmeli Yetkilendirme Stratejisi | `ACCEPTED` | Personel ve Müşteri QR ayrımı, güvenilir terminaller, JWT/çerez rotasyonu, RBAC matris |
| [ADR-0011](./0011-background-push-provider.md) | Personel ve müşteri için arka plan push sağlayıcısı | `ACCEPTED` | Kullanıcı FCM ile devam etmeyi onayladı; SignalR + Redis korunur |
| [ADR-0012](./0012-qr-security-and-customer-session-exchange.md) | Statik/Dinamik QR Güvenliği ve Müşteri Oturum Takası | `ACCEPTED` | Kurcalamaya karşı korumalı imzalı QR, anahtar rotasyonu, SVG çıktısı, fail-closed doğrulama |
| [ADR-0013](./0013-kds-application-placement.md) | Mutfak/Bar KDS Arayüzünün Yerleşimi | `PROPOSED` | KDS'in `operations-web` içinde rol tabanlı görünüm olması |
| [ADR-0014](./0014-bill-money-and-payment-model.md) | Hesap Para Modeli ve Ödeme/İade Kayıtları | `PROPOSED` | Tamsayı küçük birim, değiştirilemez ödeme/iade, kapanış ve gün sonu kuralları |
| [ADR-0015](./0015-platform-admin-application-and-cross-tenant-access.md) | Süper Admin Uygulaması ve İşletmeler Arası Erişim | Yerleşim `ACCEPTED`, erişim modeli `PROPOSED` | Ayrı `platform-web`, oturum denetleyen dar veritabanı işlevleri |
| [ADR-0016](./0016-production-topology-and-release-pipeline.md) | Üretim Yerleşimi ve Yayın Hattı | `PROPOSED` | Tek sunucuda Compose, Caddy ile HTTPS, imajla geçiş, SMTP, sürekli prova |

---

## 4. Yeni ADR Oluşturma

Yeni bir mimari karar önermek için:
1. Şablonu [ADR şablonunu kopyalayın](../templates/ADR-TEMPLATE.md).
2. Farklı kaydet `docs/adr/ADR-XXX-<decision-title>.md`.
3. Başlangıç durumunu şu şekilde ayarla: `PROPOSED` ve PR yoluyla gönderin.

ADR-0004 ayrıntılı hub/grup tasarımı için öneridir; SignalR + Redis taşıma kararı ADR-0001 ile zaten kabul edilmiştir.
