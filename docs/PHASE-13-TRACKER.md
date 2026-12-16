# Faz 13 Takip Belgesi: Hesap Motoru (`docs/PHASE-13-TRACKER.md`)

[Issue #31](https://github.com/yusuf-ulgen/restaurant-order/issues/31), dal `feat/phase-13-billing`, taban `main` `f88c57b`. Para ve kayıt modeli: [ADR-0014](./adr/0014-bill-money-and-payment-model.md) (`PROPOSED`).

## 1. Davranış

- **Akış:** Hesap istenir → indirim ve ödemeler kaydedilir → borç sıfırlanır → masa kapatılır → gün sonu alınır. Tahsilat, yeni sipariş alımı durduktan sonra (`BillRequested`) başlar.
- **Ödeme:** Nakit ve harici POS'un elle kaydı. Kart numarası tutulmaz; 13 ve daha fazla rakam içeren slip numarası reddedilir. Nakitte para üstü hesaplanır.
- **Bölüşme (`SplitBilling`):** Eşit, ürüne göre veya özel tutar. Bayrak kapalıyken yalnızca kalanın tamamı ödenebilir.
- **Bahşiş (`Tips`):** Masanın garsonuna veya ortak havuza yazılır. Havuz, gün sonunda müdürün girdiği çalışma saatlerine göre dağıtılır.
- **Masa sorumlusu:** Garsonun açtığı masa kendisine atanır. QR ile açılmış masayı garson üstlenir; atanmış masa başkasına geçmez.
- **İndirim ve iade:** Müdür ve işletme yöneticisi kendi oturumuyla, kasiyer ve garson şube müdürünün PIN onayıyla yapar.
- **Eşzamanlılık:** Ödeme, iade, iptal, sipariş ve kapanış aynı oturum kilidini kullanır. Ödeme, iade ve gün sonu `Idempotency-Key` ister; aynı anahtarın farklı içerikle kullanımı 409 döner.
- **Migrasyon:** `AddBilling` yalnızca ekler. Geçiş sırasında eski yuva, borç denetimi olmadan masa kapatabilir; o oturumlar için hesap kaydı oluşmaz.

## 2. API

| Uç | Yetki |
| :--- | :--- |
| `GET /api/v1/floor/branches/{branchId}/sessions/{sessionId}/bill` | `floor.status.view` |
| `POST .../bill/discount` | `billing.discount.apply` veya müdür PIN'i |
| `POST .../bill/payments` | `billing.payment.cash` / `billing.payment.pos_card` (garson yalnızca kendi masası) |
| `POST .../bill/payments/{paymentId}/refunds` | `billing.refund.authorize` veya müdür PIN'i |
| `POST /api/v1/floor/branches/{branchId}/sessions/{sessionId}/claim` | Garson |
| `GET /api/v1/customer/bill` | Müşterinin kendi oturumu |
| `GET /api/v1/billing/branches/{branchId}/day-closings/preview`, `GET` / `POST .../day-closings` | `reports.branch.revenue` (Müdür, işletme yöneticisi) |

İş kuralı çakışmaları 409 ve `errorCode` ile döner (`BillingConflictException`).

## 3. Kabul Ölçütleri ve Kanıt

| Ölçüt | Kanıt |
| :--- | :--- |
| Toplam, vergi, servis ve indirim kuruşu kuruşuna tutar (rastgele 1000 sipariş) | `BillingDomainTests` |
| Tekrarlanan ve eşzamanlı ödeme/iade bakiyeyi aşamaz | `BillingIntegrationTests` (gerçek PostgreSQL) |
| Rol, masa sahipliği, PIN onayı, işletme/şube yalıtımı | `BillingIntegrationTests` |
| RLS; para kayıtları silinemez ve değiştirilemez | `BillingIntegrationTests` (çalışma zamanı rolü) |
| Borçlu veya servis edilmemiş masa kapanmaz | `BillingIntegrationTests`, E2E |
| Her kayıt tek Z raporuna girer; sonraki iade yeni rapora yazılır | `BillingIntegrationTests` |
| Bağlantı kopmasında aynı anahtarla yeniden deneme, PIN temizliği | `apps/operations-web/src/billing/__tests__/billing.test.tsx` |
| Garson, kasa, müşteri ve müdür birlikte; 320 px | `tests/e2e/tests/billing-operations.spec.ts` |

## 4. Bu Fazda Düzeltilen Mevcut Hata

`ITenantContext` istek başına bir kez çözülüp saklanıyordu. Gerçek token denetimi onu kiracı belirlenmeden önce çözdüğü için `GET /api/v1/staff`, personel daveti, PIN belirleme ve terminal eşleştirme uçları gerçek ortamda 400 dönüyordu. Testler denetimi taklit ettiğinden hata görünmüyordu. Kayıt artık her çözümlemede güncel bağlamı okur; regresyon testi `FullSettlement_UnderTheRuntimeRole_EndsInABalancedDayReport` içindedir.

## 5. Bilinen Sınırlar ve Onay Bekleyenler

- **Onay gerekli:** [ADR-0014](./adr/0014-bill-money-and-payment-model.md); özellikle borçlu ve servis edilmemiş masanın kapatılamaması ile açık servis çağrılarının kapanışta tamamlanması (R14, R19).
- **Onay gerekli:** Müdürün indirim ve iadeyi ayrıca PIN girmeden kendi oturumuyla yapabilmesi. Kural hazırlıktaki ürün iptaliyle aynıdır.
- **KDS kullanmayan şube:** Kalem yalnızca KDS'te hazırlandıktan sonra servis edilebilir. KDS kullanılmıyorsa kalemler servis edilmiş sayılmaz ve masa kapatılamaz. Bu şubeler için ayrı bir kural kararı gerekir.
- Kapanmış masanın ödemesi API ile iade edilebilir; arayüzde kapanmış hesap araması yoktur.
- Vardiya/puantaj kaydı yoktur; havuz için çalışma saatleri elle girilir.
- Ödeme yapmadan ayrılan müşteri için ayrı "tahsil edilemedi" kaydı yoktur.
- Kasiyerin kendi vardiya raporu (`reports.branch.revenue` kendi kapsamı) sunulmaz.
- Yönetim panelinde rapor ekranı (ADM-08) Faz 14'tedir. Fiş yazdırma Faz 12'ye, çevrim içi ödeme ve komisyon Faz 16'ya aittir.
- Yönetici onayında kullanıcı kimliği elle yazılır; personel adı seçimi R18 ve ADM-06'ya bağlıdır.
