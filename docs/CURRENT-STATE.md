# Güncel Durum ve Devir Notu

Güncelleme: 2026-12-17 (Faz 14 yönetim paneli ve raporlar). Devam ederken Git/GitHub üzerinden yenileyin; eski faz takiplerini silmeyin veya yeniden yazmayın.

## Ürün Tabanı ve Birleşen Çalışmalar

- Faz 0–13 `main` dalındadır; tümü PR ile birleşti (son faz: [PR #34](https://github.com/yusuf-ulgen/restaurant-order/pull/34); ardından güvenlik ve CI düzeltmeleri [PR #35](https://github.com/yusuf-ulgen/restaurant-order/pull/35), `5c2beee`). Takip belgeleri: [Faz 6](./PHASE-6-TRACKER.md), [Faz 7](./PHASE-7-TRACKER.md), [Faz 8](./PHASE-8-TRACKER.md), [Faz 9](./PHASE-9-TRACKER.md), [Faz 10](./PHASE-10-TRACKER.md), [Faz 11](./PHASE-11-TRACKER.md), [Faz 12](./PHASE-12-TRACKER.md), [Faz 13](./PHASE-13-TRACKER.md).
- Faz 14 (Yönetim paneli ve raporlar): [Issue #36](https://github.com/yusuf-ulgen/restaurant-order/issues/36), dal `feat/phase-14-admin-analytics`, [takip belgesi](./PHASE-14-TRACKER.md).
- Bu belge Faz 14 PR'ı ile birlikte birleşir. `main` üzerinde okunuyorsa Faz 14 tam yeşil CI ile birleşmiştir; dal üzerinde okunuyorsa birleştirme henüz yapılmamış olabilir.
- Faz 15–17 için uygulama kodu yoktur. Sıralı plan: [yol haritası Bölüm 3](./ROADMAP.md#3-doğrulanmış-durum-ve-sıralı-plan-2026-12-16).

## Ortam ve Doğrulama Kanıtları (yerel, 2026-12-17, Faz 14)

Windows 11; entegrasyon için Testcontainers, E2E için geçici PostgreSQL 16 ve Redis 7 kapsayıcıları.

- `pnpm test:unit:backend`: 1938 / 1938. `pnpm test:integration`: 460 / 460. `pnpm test:architecture`: 10 / 10.
- `pnpm test:unit:frontend`: 760 / 760 (UI 206, operations-web 129, customer-web 256, admin-web 169).
- `pnpm test:e2e`: 39 / 39 (`--workers=1`, sistemdeki Edge kanalı).
- `pnpm test:coverage`: `RestaurantOrder.Api` satır %90,2 / dal %81,11 / metot %93,33; frontend dört paket eşiklerin üstünde.
- `pnpm lint`: 0 hata, 16 uyarı. `pnpm typecheck` ve `pnpm build:frontend`: başarılı. Migrasyon, dosya boyutu, belge ve gizli bilgi denetimleri geçti.
- Bir ara koşuda `RealHttpSync_ReverseXidSequenceOrder_WaitsForEarlierSequence(commit: True)` bir kez düştü; nedeni yakalanamadı. Tek başına 4 / 4 ve sonraki tam koşuda geçti.
- **Yerelde çalıştırılmayanlar:** konteyner smoke ve compose doğrulaması; CI'da doğrulanır. Gerçek termal yazıcı ve gerçek e-posta iletimi denenmedi.

## Açık Kalan Maddeler

- **Faz 9:** Fiziksel FCM teslimi ([Issue #11](https://github.com/yusuf-ulgen/restaurant-order/issues/11): sağlayıcı kimlik bilgileri ve izinli HTTPS cihaz) ile üretim yükünde `SHARE` kilidi ölçümü açıktır; tamamlandı sayılmamıştır (R13).
- **Faz 10'dan devreden:** kat planı uç grubunda bildirimsel yetkilendirme (R16), iptal edilen isteklerin günlük gürültüsü (R17).
- **Faz 11'den devreden:** ADR-0013 ve `orders.items.serve` rol dağılımının onayı.
- **Faz 13'ten devreden:** ADR-0014 onayı (para modeli, iade, kapanış kuralları), vardiya kaydı.
- **Faz 12'den devreden:** gerçek yazıcıyla saha denemesi, yazdırma işlerinin saklama süresi (R21).
- **Karar gerektirenler:** ADR-0003 kaydının kapatılması, ADR-0006 (ödeme), Süper Admin uygulama yerleşimi.
- **Diğer:** [PR #27](https://github.com/yusuf-ulgen/restaurant-order/pull/27) / Issue #26 (MIT lisansı) açık; bu çalışmada dokunulmadı.

## Sonraki Somut Adım

[Yol haritası Bölüm 3.3](./ROADMAP.md#33-sıralı-plan-öneri) izlenir: ADR-0013 ve ADR-0014 onayı, ardından Faz 15 Süper Admin. Faz 15, panelin ayrı uygulama mı `admin-web` içinde bölüm mü olacağı kararını gerektirir.
