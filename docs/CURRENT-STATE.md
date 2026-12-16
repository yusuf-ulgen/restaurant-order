# Güncel Durum ve Devir Notu

Güncelleme: 2026-12-16 (Faz 13 hesap motoru). Devam ederken Git/GitHub üzerinden yenileyin; eski faz takiplerini silmeyin veya yeniden yazmayın.

## Ürün Tabanı ve Birleşen Çalışmalar

- Faz 0–11 `main` dalındadır; tümü PR ile birleşti (son: [PR #30](https://github.com/yusuf-ulgen/restaurant-order/pull/30), `f88c57b`). Takip belgeleri: [Faz 6](./PHASE-6-TRACKER.md), [Faz 7](./PHASE-7-TRACKER.md), [Faz 8](./PHASE-8-TRACKER.md), [Faz 9](./PHASE-9-TRACKER.md), [Faz 10](./PHASE-10-TRACKER.md), [Faz 11](./PHASE-11-TRACKER.md).
- Faz 13 (Hesap motoru): [Issue #31](https://github.com/yusuf-ulgen/restaurant-order/issues/31), dal `feat/phase-13-billing`, [takip belgesi](./PHASE-13-TRACKER.md). Faz 12'den önce yapıldı.
- Bu belge Faz 13 PR'ı ile birlikte birleşir. `main` üzerinde okunuyorsa Faz 13 tam yeşil CI ile birleşmiştir; dal üzerinde okunuyorsa birleştirme henüz yapılmamış olabilir.
- Faz 12 ve 15–17 için uygulama kodu yoktur (Faz 14'ün 14 ekranından 10'u önceki fazlarda teslim edildi). Sıralı plan: [yol haritası Bölüm 3](./ROADMAP.md#3-doğrulanmış-durum-ve-sıralı-plan-2026-12-16).

## Ortam ve Doğrulama Kanıtları (yerel, 2026-12-16, Faz 13)

Windows 11; entegrasyon için Testcontainers, E2E için geçici PostgreSQL 16 ve Redis 7 kapsayıcıları.

- `pnpm test:unit:backend`: 1913 / 1913. `pnpm test:integration`: 442 / 442. `pnpm test:architecture`: 10 / 10.
- `pnpm test:unit:frontend`: 732 / 732 (UI 206, operations-web 119, customer-web 256, admin-web 151).
- `pnpm test:e2e`: 36 / 36 (`--workers=1`, sistemdeki Edge kanalı).
- `pnpm test:coverage`: `RestaurantOrder.Api` satır %89,95 / dal %80,88 / metot %93,14; frontend dört paket eşiklerin üstünde.
- `pnpm lint`: 0 hata, 16 uyarı. `pnpm typecheck` ve `pnpm build:frontend`: başarılı. Migrasyon, dosya boyutu, belge ve gizli bilgi denetimleri geçti.
- İlk coverage koşusunda testler geçti, ancak entegrasyon ölçümü rapora eklenmediği için kapı düştü (oran birim testinkiyle aynıydı); değişiklik yapılmadan tekrarlanan koşu geçti.
- **Yerelde çalıştırılmayanlar:** Docker smoke, Blue/Green Docker testi ve compose doğrulaması; CI'da doğrulanır.

## Açık Kalan Maddeler

- **Faz 9:** Fiziksel FCM teslimi ([Issue #11](https://github.com/yusuf-ulgen/restaurant-order/issues/11): sağlayıcı kimlik bilgileri ve izinli HTTPS cihaz) ile üretim yükünde `SHARE` kilidi ölçümü açıktır; tamamlandı sayılmamıştır (R13).
- **Faz 10'dan devreden:** kat planı uç grubunda bildirimsel yetkilendirme (R16), iptal edilen isteklerin günlük gürültüsü (R17).
- **Faz 11'den devreden:** fiş kartında garson adı (R18), ADR-0013 ve `orders.items.serve` rol dağılımının onayı.
- **Faz 13'ten devreden:** ADR-0014 onayı (para modeli, iade, kapanış kuralları), KDS kullanmayan şubede masa kapatma kuralı, vardiya kaydı.
- **Karar gerektirenler:** ADR-0003 kaydının kapatılması, ADR-0005 (yazdırma), ADR-0006 (ödeme), Süper Admin uygulama yerleşimi.
- **Diğer:** [PR #27](https://github.com/yusuf-ulgen/restaurant-order/pull/27) / Issue #26 (MIT lisansı) açık; bu çalışmada dokunulmadı.

## Sonraki Somut Adım

[Yol haritası Bölüm 3.3](./ROADMAP.md#33-sıralı-plan-öneri) izlenir: önce ADR-0013 ve ADR-0014 onayı, ardından Faz 12 yazdırma. Faz 12, ADR-0005 (yazdırma modeli) kararını gerektirir.
