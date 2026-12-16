# ADR-0014: Hesap Para Modeli ve Ödeme/İade Kayıtları

- **Durum:** `PROPOSED`
- **Karar verenler:** Proje sahibi (onay bekliyor)
- **Tarih:** 2026-12-16
- **Teknik görev:** [Issue #31](https://github.com/yusuf-ulgen/restaurant-order/issues/31); [R09, R11, R14, R19](../REVIEW-BACKLOG.md)

## 1. Bağlam ve Sorun

Hesap motoru hangi para birimiyle hesaplamalı, ödeme ve iade nasıl saklanmalı, masa hangi koşulda kapanmalı? Eski `PricingService` `decimal`, sipariş çekirdeği tamsayı küçük birim kullanıyor. Sipariş toplamı da iptal edilen kalemi içermeye devam ediyor.

## 2. Kararı Belirleyen Etkenler

- Kuruş kaybı veya fazlası oluşmamalı; toplam her bölüşmede korunmalı.
- Alınmış paranın kaydı sonradan değiştirilememeli veya silinememeli.
- Aynı ödeme iki kez kaydedilememeli; iki kasa aynı borcu birlikte aşamamalı.

## 3. Değerlendirilen Seçenekler

1. **Tamsayı küçük birim + değiştirilemez ödeme ve iade kayıtları.**
2. **Eski `decimal` yardımcıyı genişletmek ve hesapta tek `REFUNDED` durumu tutmak.**

## 4. Karar Sonucu

**Önerilen ve Faz 13'te uygulanan:** Seçenek 1.

- **Para:** Tutarlar `long` küçük birim, oranlar baz puandır. Yuvarlama artığı en büyük kalan yöntemiyle dağıtılır; pay toplamı her zaman bütüne eşittir.
- **Hesap:** İptal edilmemiş kalemlerden hesaplanır. Vergi dahil/hariç bilgisi siparişin donmuş toplamından çıkarılır; şube ayarı sonradan değişse de hesap değişmez. İndirim her satırın matrahını, vergisini ve servis payını aynı oranda azaltır.
- **Ödeme ve iade:** Ayrı ve değiştirilemez kayıtlardır. Çalışma zamanı veritabanı rolü bunları silemez; yalnızca gün sonu damgasını yazabilir. İade tek ödemeye bağlıdır ve kalanını aşamaz. Ayrı `REFUNDED` durumu yoktur: açık hesapta iade borcu yeniden doğurur, kapanmış hesapta yalnızca kayda geçer.
- **Kapanış:** Servis edilmemiş kalem veya borç varken oturum kapanmaz. Kapanış hesabı dondurur ve açık servis çağrılarını tamamlar.
- **Gün sonu:** Dönem takvim gününe değil kayıtlara dayanır. Her hesap, ödeme ve iade tam olarak bir kapanışla damgalanır.

### Olumlu Sonuçlar

- Hesap, kasa ve Z raporu aynı kayıtlardan türetilir ve kuruşu kuruşuna tutar.
- Faz 16 sağlayıcı ödemeleri aynı kayıt modeline yeni bir yöntem olarak eklenebilir.

### Olumsuz Sonuçlar ve Ödünleşimler

- Müşteri ödemeden giderse masa, yönetici kalemleri iptal etmeden veya indirim uygulamadan kapatılamaz. Ayrı bir "tahsil edilemedi" kaydı yoktur.
- Para birimi iki ondalıklı kabul edilir; `JPY` gibi birimler arayüzde yanlış gösterilir.
- Eski `PricingService` hâlâ depodadır, ürün akışında kullanılmaz. Bu karar kabul edilirse kaldırılmalıdır.

## 5. Doğrulama

`tests/unit/Billing/`, `tests/integration/BillingIntegrationTests.cs` ve `tests/e2e/tests/billing-operations.spec.ts`.
