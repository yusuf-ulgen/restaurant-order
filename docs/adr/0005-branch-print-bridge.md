# ADR-0005: ESC/POS Yazdırma için Şube Köprüsü

- **Durum:** `ACCEPTED`
- **Karar verenler:** Proje sahibi
- **Tarih:** 2026-12-16
- **Teknik görev:** [Issue #33](https://github.com/yusuf-ulgen/restaurant-order/issues/33)

## 1. Bağlam ve Sorun

Uygulama bulutta, fiş yazıcıları restoranın yerel ağında çalışır. Bulut yazıcıya nasıl ulaşmalı?

## 2. Kararı Belirleyen Etkenler

- Yazıcılar internete açılmamalı; şubede port yönlendirme veya sabit IP gerekmemeli.
- Yazıcı veya bağlantı arızası siparişi engellememeli.
- Sonucu bilinmeyen baskı kendiliğinden yinelenmemeli ([R07](../REVIEW-BACKLOG.md)).

## 3. Değerlendirilen Seçenekler

1. **Şubede yazdırma köprüsü:** Yerel ağdaki bir bilgisayar işleri sunucudan çeker ve yazıcıya basar.
2. **Buluttan doğrudan TCP:** Şube başına VPN veya sabit IP gerekir, yazıcı saldırıya açık hale gelir.
3. **Tarayıcıdan yazdırma:** Sessiz mutfak baskısı yapamaz.

## 4. Karar Sonucu

**Seçilen:** Seçenek 1.

- Köprü (`apps/print-bridge`) yalnızca dışarıya HTTPS bağlantısı açar ve iki saniyede bir iş sorar. Yerelde iş saklamaz; kuyruk PostgreSQL'dedir.
- Köprü personel oturumu değil, kendi cihaz anahtarını kullanır. Anahtar bir kez gösterilir, sunucuda özeti saklanır, tek tıkla iptal edilir ve yalnızca kendi şubesinin işlerini verir.
- Fişi sunucu ESC/POS'a çevirir; köprü baytları olduğu gibi iletir. Fiş tasarımı değişince şubelerde güncelleme gerekmez.
- Hedef yalnızca özel IPv4 adresi veya köprünün kendi makinesi olabilir. Bunu hem sunucu hem köprü denetler.

### Olumlu Sonuçlar

- Şube ağında ayar gerekmez; yazıcılar internetten erişilemez kalır.

### Olumsuz Sonuçlar ve Ödünleşimler

- Her şubede sürekli açık bir cihaz gerekir. Cihaz kapalıyken fiş basılmaz; personel ekranda uyarılır.
- Fiş en çok yaklaşık iki saniye gecikmeyle basılır.
- Köprü kendini güncellemez; yeni sürüm elle kurulur.

## 5. Doğrulama

`tests/integration/PrintingIntegrationTests.cs` ve `tests/e2e/tests/printing-operations.spec.ts`. Gerçek bir termal yazıcıyla henüz denenmedi.
