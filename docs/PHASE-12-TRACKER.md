# Faz 12 Takip Belgesi: ESC/POS Yazdırma (`docs/PHASE-12-TRACKER.md`)

[Issue #33](https://github.com/yusuf-ulgen/restaurant-order/issues/33), dal `feat/phase-12-printing`, taban `main` `dca8c0a`. Mimari: [ADR-0005](./adr/0005-branch-print-bridge.md) (`ACCEPTED`). Kurulum: [köprü kılavuzu](./runbooks/print-bridge.md).

## 1. Davranış

- **Yönlendirme:** Yazıcı bir veya daha çok istasyona, istasyonsuz ürünlere ve/veya hesap dökümüne bağlanır. Aynı istasyona bağlı her yazıcı fişin bir kopyasını basar. Yazıcı tanımlanmayan şubede hiçbir iş oluşmaz.
- **Otomatik fişler:** Sipariş fişi siparişle aynı veritabanı işleminde kuyruğa girer. Hazırlanmakta olan ürün iptal edilirse ilgili yazıcıya "İPTAL" fişi basılır.
- **Elle baskı:** Hazırlık fişini yeniden yazdırma, hesap dökümü ve test baskısı. Yeniden baskılar fiş üzerinde işaretlidir. İstekler `Idempotency-Key` ister.
- **Yeniden deneme:** Yazıcıya hiç veri gitmediyse (ulaşılamıyor, kâğıt yok, kapak açık) 5 ve 20 saniye arayla toplam üç deneme yapılır. Sonra varsa yedek yazıcıya bir kez geçilir; o da basamazsa personel uyarılır.
- **Belirsiz sonuç (R07):** Baskı yarıda koparsa veya köprü 60 saniyede sonuç bildirmezse iş kendiliğinden yinelenmez. Personel yazıcıya bakıp "Yeniden Bas" veya "Fiş çıktı, kapat" seçer.
- **Eski fişler:** 30 dakika basılamayan fiş, köprü geri geldiğinde toplu basılmaz; sorun listesine düşer.
- **KDS'siz kuyruk:** `KitchenDisplay` veya `BarDisplay` bayrağı kapalıysa garson o kuyruğun ürünlerini hazır işaretlenmesini beklemeden servis edebilir. Böylece yalnızca yazıcıyla çalışan şube masa kapatabilir.
- **Güvenlik:** Ürün adı ve notlardaki denetim karakterleri atılır; metin yazıcıya komut gönderemez.

## 2. API

| Uç | Yetki |
| :--- | :--- |
| `GET` / `POST /api/v1/printing/branches/{branchId}/printers`, `PUT .../printers/{id}`, `POST .../printers/{id}/test` | `branch.printers.manage` |
| `GET` / `POST .../bridges`, `POST .../bridges/{id}/revoke` | `branch.printers.manage` |
| `GET .../status`, `GET .../jobs?problemsOnly=`, `POST .../jobs/{id}/reprint`, `.../resolve` | `floor.sessions.manage` (personel) |
| `POST .../orders/{orderId}/reprint`, `POST .../sessions/{sessionId}/bill` | `floor.sessions.manage` (personel) |
| `POST /api/v1/print-bridge/claim`, `.../jobs/{id}/result` | Köprü anahtarı (`Authorization: PrintBridge …`) |
| `GET /api/v1/floor/branches/{branchId}/sessions/{sessionId}/orders/servable-items` | Personel; `orders.items.serve` yoksa boş liste |

## 3. Kabul Ölçütleri ve Kanıt

| Ölçüt | Kanıt |
| :--- | :--- |
| Arıza siparişi ve KDS'i engellemez | `PrintingIntegrationTests` |
| Fiş doğru yazıcıya bir kez gider; üç köprü aynı işi almaz | `PrintingIntegrationTests` (TCP yazıcı, gerçek PostgreSQL) |
| Üç deneme, yedeğe geçiş, uyarı, yeniden baskı | `PrintingIntegrationTests`, `PrintingDomainTests` |
| Belirsiz iş yinelenmez, personele canlı gösterilir | `PrintingIntegrationTests`, E2E |
| Anahtar iptali, işletme/şube yalıtımı, RLS, silme yasağı | `PrintingIntegrationTests` (çalışma zamanı rolü) |
| Türkçe karakter, satır kaydırma, komut enjeksiyonu | `PrintingDomainTests` |
| Köprü ayrı süreç olarak uçtan uca | `tests/e2e/tests/printing-operations.spec.ts` |
| Yönetim ve personel ekranları | `printers-view.test.tsx`, `printing.test.tsx` |

## 4. Bu Fazda Düzeltilen Mevcut Hatalar

- **API imajında saat dilimi verisi yoktu.** Şube kaydı `Europe/Istanbul` saat dilimini doğruladığı için üretim imajı hiçbir şubeyi okuyamazdı. API ve worker imajlarına `tzdata` eklendi; konteyner smoke testi artık denetliyor.
- Dar ekranda garson başlığındaki düğmeler (kilitleme dahil) ekran dışında kalıyordu; artık başlığın altına iniyor.

## 5. Bilinen Sınırlar

- **Gerçek termal yazıcıyla denenmedi.** Karakter tablosu numaraları (PC857 = 13, Windows-1254 = 48) Epson uyumludur; başka markada test baskısıyla doğrulanmalıdır.
- "Basıldı", verinin yazıcıya eksiksiz iletildiği anlamına gelir. Yazıcı durum sorgusunu desteklemiyorsa baskı sırasında biten kâğıt fark edilmez.
- Hesap dökümü mali belge değildir; yazarkasa entegrasyonu yoktur.
- Fişte sipariş QR kodu yoktur; QR'ı okuyacak bir ekran bulunmuyor. Garson adı Faz 14'te eklendi.
- Masa taşınınca mutfağa yeni fiş basılmaz.
- Tamamlanan yazdırma işleri silinmez; saklama süresi ve temizlik işi tanımlanmalıdır.
