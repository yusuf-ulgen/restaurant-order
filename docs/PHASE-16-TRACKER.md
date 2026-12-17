# Faz 16 Takip Belgesi: Çevrim İçi Ödeme (`docs/PHASE-16-TRACKER.md`)

[Issue #40](https://github.com/yusuf-ulgen/restaurant-order/issues/40), dal `feat/phase-16-online-payments`, taban `main` `ee2f092`. Karar: [ADR-0006](./adr/0006-online-payment-provider.md). İşletim: [rehber](./runbooks/online-payments.md).

## 1. Davranış

- **Müşteri (CUST-08):** Hesap istendikten sonra kalan tutarın tamamını veya bir kısmını, isterse bahşişle, iyzico sayfasında öder. Sonucu kendi ekranında görür; yarım kalan ödemeye devam edebilir veya vazgeçebilir.
- **Personel:** Ödeme hesaba canlı düşer. İade aynı ekrandan karta yapılır; yönetici yetkisi ister.
- **Yönetim (ADM-16):** Restoran yöneticisi iyzico hesabını bağlar. Müdür son 100 ödemeyi, komisyonu ve incelenmesi gerekenleri görür.
- **Raporlar:** Z raporu, satış raporu ve CSV'de “Çevrim içi kart” ayrı yöntemdir. Süper Admin restoran başına komisyonu görür.

## 2. API

| Uç | Yetki |
| :--- | :--- |
| `GET`, `POST /api/v1/customer/bill/online-payments`; `GET .../{id}`; `POST .../{id}/abandon` | Müşterinin kendi masası |
| `POST /api/v1/payments/iyzico/return/{tenantId}/{paymentId}` | Anonim; tek kullanımlık ödeme anahtarı ister, sonuca karar vermez |
| `GET`, `PUT /api/v1/payments/account` | Restoran yöneticisi |
| `GET /api/v1/payments/branches/{branchId}/online` | Restoran yöneticisi, müdür |

## 3. Kabul Ölçütleri ve Kanıt

| Ölçüt | Kanıt |
| :--- | :--- |
| Ödeme bir kez yazılır; bahşiş ve komisyon doğru | `Payment_IsRecordedOnce_WithTipAndPlanCommission` |
| Geç gelen para karta tam bir kez döner; iyzico yanıt vermese de | `LatePayment_…`, `FailedReversal_…` (üç hata türü) |
| Reddedilen, vazgeçilen ve unutulan ödemeler izlenir | `DeclinedAbandonedAndForgottenPayments_…`, `UnpaidPayment_Expires_…` |
| İmzası veya tutarı uymayan sonuç yazılmaz | `UnpaidPayment_Expires_AndAnUnverifiableResultNeverDoes` |
| Belirsiz iade yinelenmez | `Refund_GoesThroughTheProvider_AndIsNeverRepeatedWhileUncertain` |
| Anahtarlar şifreli ve doğrulanmış | `Account_IsVerifiedVersionedAndProtected` |
| Uçtan uca ödeme, ret, canlı görünüm ve iade, 375 px | `tests/e2e/tests/online-payment.spec.ts` |

Testlerde iyzico yerine, iyzico'nun yayımlanmış belgelerine göre yazılmış bir karşılık çalışır (`FakeIyzico.cs`, `fake-iyzico.mjs`).

## 4. Açık: Gerçek iyzico ile Deneme

**Gerçek iyzico deneme ortamına henüz hiç bağlanılmadı.** Restoran adına deneme hesabı açılması gerekir. Canlıya çıkmadan önce doğrulanacaklar:

1. Ödeme, ret, aynı gün iptal ve iade (iyzico deneme kartlarıyla).
2. Henüz ödenmemiş sayfanın sorgu yanıtı.
3. `11111111111` kimlik numarasının kabulü.
4. İade raporundaki durum kodları; kod yalnızca `1` değerini başarılı sayar, diğerlerinde bekler.

## 5. Bilinen Sınırlar

- Taksit, kayıtlı kart ve Stripe yoktur.
- Komisyon faturalanmaz ve otomatik kesilmez.
- Yazar kasa (ÖKC) ve banka POS cihazı entegrasyonu yoktur; POS ödemesi elle kaydedilir.
- Önceki ayın ödemesi sonradan iade edilirse o ayın komisyon toplamı azalır.
- Müşteri ürün seçerek ödeyemez; tutar girer.
- Mesafeli satış ve aydınlatma metinleri hazırlanmamıştır; hukuki onay gerekir.
