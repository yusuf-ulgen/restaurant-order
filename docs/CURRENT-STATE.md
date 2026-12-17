# Güncel Durum ve Devir Notu

Güncelleme: 2026-12-17 (Faz 16 çevrim içi ödeme). Devam ederken Git/GitHub üzerinden yenileyin; eski faz takiplerini silmeyin veya yeniden yazmayın.

## Ürün Tabanı ve Birleşen Çalışmalar

- Faz 0–15 `main` dalındadır; tümü PR ile birleşti (son: [PR #39](https://github.com/yusuf-ulgen/restaurant-order/pull/39), `ee2f092`). Takip belgeleri: [Faz 6](./PHASE-6-TRACKER.md), [Faz 7](./PHASE-7-TRACKER.md), [Faz 8](./PHASE-8-TRACKER.md), [Faz 9](./PHASE-9-TRACKER.md), [Faz 10](./PHASE-10-TRACKER.md), [Faz 11](./PHASE-11-TRACKER.md), [Faz 12](./PHASE-12-TRACKER.md), [Faz 13](./PHASE-13-TRACKER.md), [Faz 14](./PHASE-14-TRACKER.md), [Faz 15](./PHASE-15-TRACKER.md).
- Faz 16 (Çevrim içi ödeme): [Issue #40](https://github.com/yusuf-ulgen/restaurant-order/issues/40), dal `feat/phase-16-online-payments`, [takip belgesi](./PHASE-16-TRACKER.md).
- Bu belge Faz 16 PR'ı ile birlikte birleşir. `main` üzerinde okunuyorsa Faz 16 tam yeşil CI ile birleşmiştir; dal üzerinde okunuyorsa birleştirme henüz yapılmamış olabilir.
- Faz 17 (üretime çıkış) başlamadı. Sıralı plan: [yol haritası Bölüm 3](./ROADMAP.md#3-doğrulanmış-durum-ve-sıralı-plan-2026-12-16).

## Ortam ve Doğrulama Kanıtları (yerel, 2026-12-17, Faz 16)

Windows 11; entegrasyon için Testcontainers, E2E için geçici PostgreSQL 16 ve Redis 7 kapsayıcıları.

- `pnpm test:unit:backend`: 1939 / 1939. `pnpm test:integration`: 477 / 477. `pnpm test:architecture`: 10 / 10.
- `pnpm test:unit:frontend`: 796 / 796 (UI 209, operations-web 129, customer-web 264, admin-web 172, platform-web 22).
- `pnpm test:e2e`: 41 / 41 (`--workers=1`, sistemdeki Edge kanalı).
- `pnpm test:coverage`: `RestaurantOrder.Api` satır %90,25 / dal %81,39 / metot %93,45; frontend beş paket eşiklerin üstünde.
- `pnpm lint`: 0 hata, 16 uyarı. `pnpm typecheck` ve `pnpm build:frontend`: başarılı. Migrasyon, dosya boyutu, belge ve gizli bilgi denetimleri geçti.
- `RealHttpSync_ReverseXidSequenceOrder_WaitsForEarlierSequence(commit: True)` iki ayrı koşuda zaman aşımıyla düşmüştü. Ölçülen süreye API'nin ilk açılışı giriyordu; test artık API'yi önce ısıtır ve sonraki iki tam koşuda geçti.
- **Yerelde çalıştırılmayanlar:** konteyner smoke ve compose doğrulaması; CI'da doğrulanır. Gerçek iyzico, gerçek termal yazıcı ve gerçek e-posta iletimi denenmedi.

## Açık Kalan Maddeler

- **Faz 9:** Fiziksel FCM teslimi ([Issue #11](https://github.com/yusuf-ulgen/restaurant-order/issues/11): sağlayıcı kimlik bilgileri ve izinli HTTPS cihaz) ile üretim yükünde `SHARE` kilidi ölçümü açıktır; tamamlandı sayılmamıştır (R13).
- **Faz 10'dan devreden:** kat planı uç grubunda bildirimsel yetkilendirme (R16), iptal edilen isteklerin günlük gürültüsü (R17).
- **Faz 11'den devreden:** ADR-0013 ve `orders.items.serve` rol dağılımının onayı.
- **Faz 13'ten devreden:** ADR-0014 onayı (para modeli, iade, kapanış kuralları), vardiya kaydı.
- **Faz 12'den devreden:** gerçek yazıcıyla saha denemesi, yazdırma işlerinin saklama süresi (R21).
- **Faz 15'ten devreden:** ikinci doğrulama adımı (MFA), ADR-0015 erişim modelinin onayı, özel etki alanları.
- **Faz 16'dan devreden:** gerçek iyzico deneme ortamında doğrulama (restoran adına deneme hesabı gerekir), kimlik numarası yer tutucusunun iyzico ile teyidi, satış ve aydınlatma metinleri.
- **Karar gerektirenler:** ADR-0003 kaydının kapatılması.
- **Diğer:** [PR #27](https://github.com/yusuf-ulgen/restaurant-order/pull/27) / Issue #26 (MIT lisansı) açık; bu çalışmada dokunulmadı.

## Sonraki Somut Adım

[Yol haritası Bölüm 3.3](./ROADMAP.md#33-sıralı-plan-öneri) izlenir: Faz 17 üretime çıkış. Sunucu, alan adı, e-posta gönderen bildirim servisi ve iyzico deneme hesabı gerekir.
