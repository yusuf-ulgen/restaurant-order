# Faz 14 Takip Belgesi: Yönetim Paneli ve Raporlar (`docs/PHASE-14-TRACKER.md`)

[Issue #36](https://github.com/yusuf-ulgen/restaurant-order/issues/36), dal `feat/phase-14-admin-analytics`, taban `main` `5c2beee`.

## 1. Davranış

- **Personel dizini (ADM-06):** Davet, yeniden davet, görünen ad, rol, durum ve PIN. Kimse kendi düzeyindeki veya üstündeki personeli yönetemez: müdür yalnızca garson, kasa, mutfak ve barı; işletme yöneticisi bunlara ek olarak müdürleri yönetir. Rol değişince kişinin o şubedeki oturumları kapanır.
- **Davet ve parola:** Yönetim panelinin `#/accept-invitation`, `#/reset-password` ve `#/forgot-password` ekranları. Yeniden davet önceki bağlantıyı geçersiz kılar.
- **Görünen ad (R18):** Üyelikte saklanır, işletmeye özeldir. KDS kartında ve hazırlık fişinde masadan sorumlu garson, gün sonu ekranında personel, yönetici onayında müdür bu adla görünür. Onay için artık kullanıcı kimliği yazılmaz; PIN'i tanımlı müdür listeden seçilir.
- **Kontrol paneli (ADM-01):** Bugünün satışı, ortalama hesap, açık masalar, mutfak/bar kuyruğu (bekleyen fiş, en eski bekleme, ortalama hazırlık), tükenen ürün, saatlik satış ve en çok satanlar. 30 saniyede bir yenilenir.
- **Raporlar (ADM-08):** En çok 92 günlük dönem için satış, vergi, ödeme, indirim, gün ve saat dağılımı, en çok satan 10 ürün; CSV; son 30 Z raporu; işletme yöneticisine şube karşılaştırması.
- **Hesaplama:** Raporlar doğrudan kesinleşmiş hesaplardan üretilir, ayrı özet tablosu yoktur. Satış masanın kapandığı, tahsilat ödemenin alındığı güne yazılır. Günler şubenin saat dilimindedir. Şubenin güncel para biriminde olmayan hesaplar toplanmaz, sayısı ayrıca gösterilir.

## 2. API

| Uç | Yetki |
| :--- | :--- |
| `PUT /api/v1/staff/{id}`, `POST .../{id}/resend-invitation` | `branch.staff.manage` ve rol düzeyi |
| `GET /api/v1/staff/branches/{branchId}/supervisors` | Müdür, kasa, garson, işletme yöneticisi |
| `GET /api/v1/reports/branches/{branchId}/dashboard`, `.../sales?from=&to=` | `reports.branch.revenue` (kasa hariç) |
| `GET /api/v1/reports/branches?from=&to=` | `reports.tenant.multi_branch` |

## 3. Kabul Ölçütleri ve Kanıt

| Ölçüt | Kanıt |
| :--- | :--- |
| Rol düzeyi, oturum kapatma, eşzamanlı değişiklik, işletme sınırı | `StaffDirectoryIntegrationTests` (çalışma zamanı rolü) |
| Tek kullanımlık davet, eski bağlantının iptali | `StaffDirectoryIntegrationTests` |
| Garson adı KDS ve fişte | `StaffDirectoryIntegrationTests` |
| Rapor hesapla tutar; gün sınırı, para birimi, yetki | `ReportingIntegrationTests` |
| Ekranlar, CSV formül koruması, grafik tablosu | `phase14-views.test.tsx` |
| Davet edilen müdürün PIN'iyle onay; panel ve raporun gerçek satışı göstermesi; 375 px | `tests/e2e/tests/admin-panel.spec.ts` |

## 4. Bu Fazda Düzeltilen Mevcut Hatalar

- **Müdür PIN'i ele geçirilebiliyordu.** PIN belirleme ucu rol düzeyini ve üyeliği denetlemiyordu; bir müdür başka bir müdürün PIN'ini değiştirip onun adına iptal, indirim ve iade onaylayabilirdi.
- **Askıya alınan personel geri dönebiliyordu.** Eski davet bağlantısı, kapatılmış üyeliği yeniden etkinleştiriyordu. Artık üyelik bu yolla etkinleşmez ve askıya alma bekleyen davetleri iptal eder.
- Davet edilen personelin hesabını açabileceği bir ekran yoktu.

## 5. Bilinen Sınırlar

- **E-posta iletimi dış sisteme bağlıdır.** Uygulama daveti `WEBHOOK_NOTIFICATION_URL` adresine `invitationToken` / `resetToken` ile gönderir; e-postayı yazan sistem bağlantıyı `https://<yönetim-adresi>/#/accept-invitation?token=…` veya `/#/reset-password?token=…` biçiminde kurmalıdır. Bu alıcı olmadan davet ulaşmaz.
- Personel başka şubeye taşınmaz; yeni şubeye davet edilir.
- Vardiya/puantaj kaydı ve personel performans raporu yoktur. Kasiyerin kendi vardiya raporu sunulmaz.
- Menü kataloğunda sıralama düğmelerle yapılır; sürükle-bırak eklenmedi.
- Para birimleri iki ondalıklı kabul edilir ([ADR-0014](./adr/0014-bill-money-and-payment-model.md)).
