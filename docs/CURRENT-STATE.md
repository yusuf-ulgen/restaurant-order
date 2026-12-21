# Güncel Durum ve Devir Notu

Güncelleme: 2026-12-21 (arayüz yeniden tasarımı). Devam ederken Git/GitHub üzerinden yenileyin; eski faz takiplerini silmeyin veya yeniden yazmayın.

## Ürün Tabanı ve Birleşen Çalışmalar

- Faz 0–16 `main` dalındadır; tümü PR ile birleşti (son: [PR #41](https://github.com/yusuf-ulgen/restaurant-order/pull/41), `95ab677`). Takip belgeleri: [Faz 6](./PHASE-6-TRACKER.md), [Faz 7](./PHASE-7-TRACKER.md), [Faz 8](./PHASE-8-TRACKER.md), [Faz 9](./PHASE-9-TRACKER.md), [Faz 10](./PHASE-10-TRACKER.md), [Faz 11](./PHASE-11-TRACKER.md), [Faz 12](./PHASE-12-TRACKER.md), [Faz 13](./PHASE-13-TRACKER.md), [Faz 14](./PHASE-14-TRACKER.md), [Faz 15](./PHASE-15-TRACKER.md), [Faz 16](./PHASE-16-TRACKER.md).
- Faz 17 (Üretime çıkış hazırlığı): [PR #43](https://github.com/yusuf-ulgen/restaurant-order/pull/43) ile birleşti (`bc2e38e`), [takip belgesi](./PHASE-17-TRACKER.md).
- Canlı öncesi denetim düzeltmeleri: [PR #44](https://github.com/yusuf-ulgen/restaurant-order/pull/44) ile birleşti (`c508337`), [denetim kaydı](./PRE-LAUNCH-AUDIT.md). Bu hâl `yayina-hazir` dalında saklanır.
- Sunucusuz demo: dal `feat/browser-demo`, [rehber](./runbooks/demo.md). `main` üzerinde okunuyorsa birleşmiştir.
- Renkli restoran teması (dört uygulama): dal `feat/restaurant-theme`, [tasarım sistemi](./DESIGN-SYSTEM.md#21-uygulama-renkleri). `main` üzerinde okunuyorsa birleşmiştir.
- Patlıcan ve safran yeniden tasarımı (2026-12-21, dört uygulama, tüm ekranlar): dal `feat/redesign-patlican`, [tasarım sistemi](./DESIGN-SYSTEM.md#21-uygulama-renkleri). Önceki renkli tema (tente, pötikare, emoji) bununla değişti. Ön yüz testleri 865 / 865, backend birim 1955 / 1955; E2E seçicileri yeni arayüze uyarlandı; [PR #50](https://github.com/yusuf-ulgen/restaurant-order/pull/50) birleştikten sonra `main` CI hattında E2E, entegrasyon, kapsam ve üretim provası dahil tüm adımlar geçti (`b18bc0c`).
- **Sistem henüz canlıda değildir.** Planlı fazların kodu tamamdır; kalanlar [canlıya çıkış listesindedir](./PHASE-17-TRACKER.md#5-canlıya-çıkış-listesi).

## Ortam ve Doğrulama Kanıtları (yerel, 2026-12-17, canlı öncesi denetim)

Windows 11; entegrasyon için Testcontainers, E2E için geçici PostgreSQL 16 ve Redis 7 kapsayıcıları.

- `pnpm test:unit:backend`: 1955 / 1955. `pnpm test:integration`: 494 / 494. `pnpm test:architecture`: 10 / 10.
- `pnpm test:unit:frontend`: 821 / 821 (UI 217, demo 13, operations-web 131, customer-web 266, admin-web 172, platform-web 22).
- `pnpm test:e2e`: 42 / 42 (`--workers=1`, sistemdeki Edge kanalı).
- `pnpm test:coverage`: `RestaurantOrder.Api` satır %90,70 / dal %81,87 / metot %93,60; frontend altı paket eşiklerin üstünde.
- `pnpm lint`: 0 hata, 16 uyarı. `pnpm typecheck` ve `pnpm build:frontend`: başarılı. Migrasyon, dosya boyutu, belge ve gizli bilgi denetimleri geçti.
- `pnpm rehearsal`: üretim kurulumu, trafik altında yayın, geri alma, yedekten dönüş ve yük ölçümü geçti.
- **Denenmeyenler:** gerçek sunucu, gerçek alan adı ve Let's Encrypt, gerçek e-posta sağlayıcısı, imaj yayınlama iş akışı, gerçek iyzico, gerçek termal yazıcı.

## Açık Kalan Maddeler

- **Faz 9:** Fiziksel FCM teslimi ([Issue #11](https://github.com/yusuf-ulgen/restaurant-order/issues/11): sağlayıcı kimlik bilgileri ve izinli HTTPS cihaz).
- **Faz 10'dan devreden:** kat planı uç grubunda bildirimsel yetkilendirme (R16), iptal edilen isteklerin günlük gürültüsü (R17).
- **Faz 11'den devreden:** ADR-0013 ve `orders.items.serve` rol dağılımının onayı.
- **Faz 13'ten devreden:** ADR-0014 onayı (para modeli, iade, kapanış kuralları), vardiya kaydı.
- **Faz 12'den devreden:** gerçek yazıcıyla saha denemesi, yazdırma işlerinin saklama süresi (R21).
- **Faz 15'ten devreden:** ikinci doğrulama adımı (MFA), ADR-0015 erişim modelinin onayı, özel etki alanları.
- **Faz 16'dan devreden:** gerçek iyzico deneme ortamında doğrulama (restoran adına deneme hesabı gerekir), kimlik numarası yer tutucusunun iyzico ile teyidi, satış ve aydınlatma metinleri.
- **Faz 17'den devreden:** ADR-0016 onayı, Vitest ana sürüm yükseltmesi, [canlıya çıkış listesi](./PHASE-17-TRACKER.md#5-canlıya-çıkış-listesi).
- **Karar gerektirenler:** ADR-0003 kaydının kapatılması.
- **Diğer:** [PR #27](https://github.com/yusuf-ulgen/restaurant-order/pull/27) / Issue #26 (MIT lisansı) açık; bu çalışmada dokunulmadı.

## Sonraki Somut Adım

Proje sahibi sunucu, alan adı ve SMTP hesabını sağladığında [üretim kurulum rehberi](./runbooks/production-setup.md) önce sahneleme sunucusunda uygulanır.
