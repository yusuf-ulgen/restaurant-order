# Sipariş Yönlendirme ve ESC/POS Ağ Yazdırma (`docs/ORDER-ROUTING-AND-PRINTING.md`)

## 1. İstasyon Yönlendirme Mimarisi

Hem yiyecek hem de içecekleri içeren bir sipariş verildiğinde sistem, menü öğesine atanmış hazırlık istasyonuna (`MenuItem.PreparationStationId`) göre siparişi otomatik olarak istasyon hazırlık fişlerine böler. İstasyonu atanmamış kalemler mutfak kuyruğuna düşer:

```text
Müşteri / Garson Siparişi: 2 burger, 1 makarna, 2 kokteyl
                ↓                         ↓
         Mutfak İstasyonu             Bar İstasyonu
         2 burger, 1 makarna          2 kokteyl
                ↓                         ↓
       Mutfak KDS + ESC/POS         Bar KDS + ESC/POS
       ekranı ve yazıcısı           ekranı ve yazıcısı
```

---

## 2. ESC/POS Termal Yazdırma Protokolü

Ağ termal yazıcıları genellikle `9100` portunda ham TCP soketleri üzerinden iletişim kurar.

### 2.1. Standart ESC/POS Komut Dizileri
- **Yazıcıyı Başlat:** `ESC @` (`\x1B\x40`)
- **Metin Hizalaması:** `ESC a n` (`\x1B\x61\x00` sol, `\x01` merkez, `\x02` sağ)
- **Metin Vurgusu (Kalın):** `ESC E n` (`\x1B\x45\x01` açık, `\x00` kapalı)
- **Karakter Boyutlandırması (Çift Genişlik/Yükseklik):** `GS ! n` (`\x1D\x21\x11`)
- **Satır Besleme ve Kesme Kağıdı:** `GS V m` (`\x1D\x56\x41\x03` ile tam kesim 3-satır beslemesi)

### 2.2. Basılı Hazırlık Fişinin Yapısı
Standart bir mutfak hazırlık fişi şunları içerir:
1. **Başlık:** Şube Adı, İstasyon Adı (KITCHEN / BAR), Sipariş Numarası, Masa Numarası.
2. **Meta:** Zaman damgası ve sipariş turu (örneğin Tur 2). Masaya atanmış garsonun görünen adı girilmişse o da basılır.
3. **Ürün Satırları:** Miktar, Öğe Adı (Kalın), Değiştiriciler girintili (örneğin *Soğan Yok*, *Orta Az Pişmiş*).
4. **Özel Notlar:** Vurgulanan kenarlıklarla basılmış Müşteri/Garson notları.
5. **Altbilgi:** Kâğıt kesme. Sipariş QR kodu, onu okuyacak bir ekran olmadığı için basılmaz.

---

## 3. Yazdırma Mimarisi Seçenekleri

| Mimari Modeli | Açıklama | Artıları | Eksileri | Durum |
| :--- | :--- | :--- | :--- | :--- |
| **Modeli 1: Doğrudan Buluttan Yazıcıya TCP** | Bulut arka ucu, yazıcının dış IP veya VPN adresine doğrudan TCP bağlantısı açar. | Yerel yazılıma gerek yok. | Statik genel IP'ler gerektirir veya VPN şube başına tüneller; güvenlik duvarı engelleri. | Reddedildi (ADR-0005) |
| **Modeli 2: Yerel Şube Baskı Köprüsü** | Şube içi yerel bir mini PC/Raspberry Pi üzerinde çalışan hafif arka plan programı LAN. | Güvenli, genel IP'ye gerek yok; yerel websocket komutlarını yoklar veya alır. | Her şubede yerel bir ana makine gerektirir. | `[ACCEPTED / ADR-0005]` |
| **Modeli 3: Tarayıcı Web Baskısı API** | İstemci uygulaması, tarayıcı yazdırma iletişim kutusu aracılığıyla yazdırılır. | Sıfır kurulum. | Verimsiz; mutfak yazıcılarını müşteri telefonlarından sessizce tetikleyemez. | Atıldı |

---

## 4. Yazdırma Kuyruğunun Dayanıklılığı ve Hata İşleme

1. **Engellenmeyen Yürütme:** Termal yazıcı arızaları siparişin veritabanına kaydedilmesini veya KDS fişinin gösterilmesini asla geciktirmemelidir.
2. **Yazdırma Kuyruğu Durum Makinesi** (`PrintJobStatus`):
   - `Pending` -> `Sending` -> `Succeeded`.
   - Yazıcıya hiç veri gitmediyse `Retrying`: 5 ve 20 saniye arayla toplam üç deneme, ardından bir kez yedek yazıcı, sonra `Failed`.
   - Baskı yarıda kesildiyse veya köprü 60 saniyede sonuç bildirmediyse `Uncertain`: kendiliğinden yinelenmez, personel karar verir.
   - 30 dakika basılamayan iş `Failed` olur; eski fişler toplu basılmaz.
3. **Manuel Yeniden Yazdırma Eylemi:** Garson ve kasiyerler Masa Detay ekranındaki "Hazırlık Fişini Yeniden Yazdır" eylemiyle ESC/POS verisini yeniden kuyruğa alabilir.

Uygulama ayrıntısı: [Faz 12 takibi](./PHASE-12-TRACKER.md). Kurulum: [köprü kılavuzu](./runbooks/print-bridge.md).
