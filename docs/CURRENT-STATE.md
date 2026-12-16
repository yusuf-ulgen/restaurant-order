# Güncel Durum ve Devir Notu

Güncelleme: 2026-12-16 (Faz 11 KDS). Devam ederken Git/GitHub üzerinden yenileyin; eski faz takiplerini silmeyin veya yeniden yazmayın.

## Ürün Tabanı ve Birleşen Çalışmalar

- Faz 0–10 `main` dalındadır; tümü PR ile birleşti (son: [PR #28](https://github.com/yusuf-ulgen/restaurant-order/pull/28), `fab915c`). Takip belgeleri: [Faz 6](./PHASE-6-TRACKER.md), [Faz 7](./PHASE-7-TRACKER.md), [Faz 8](./PHASE-8-TRACKER.md), [Faz 9](./PHASE-9-TRACKER.md), [Faz 10](./PHASE-10-TRACKER.md).
- Faz 11 (Mutfak/Bar KDS): [Issue #29](https://github.com/yusuf-ulgen/restaurant-order/issues/29), dal `feat/phase-11-kds`, [takip belgesi](./PHASE-11-TRACKER.md).
- Bu belge Faz 11 PR'ı ile birlikte birleşir. `main` üzerinde okunuyorsa Faz 11 tam yeşil CI ile birleşmiştir; dal üzerinde okunuyorsa birleştirme henüz yapılmamış olabilir.
- Faz 12–13 ve 15–17 için uygulama kodu yoktur (Faz 14'ün 14 ekranından 10'u önceki fazlarda teslim edildi). Sıralı plan: [yol haritası Bölüm 3](./ROADMAP.md#3-doğrulanmış-durum-ve-sıralı-plan-2026-12-16).

## Ortam ve Doğrulama Kanıtları (yerel, 2026-12-16, Faz 11)

Windows 11; entegrasyon için Testcontainers, E2E için geçici PostgreSQL 16 ve Redis 7 kapsayıcıları.

- `pnpm test:unit:backend`: 1900 / 1900. `pnpm test:integration`: 433 / 433.
- `pnpm test:unit:frontend`: 714 / 714 (UI 206, operations-web 104, customer-web 253, admin-web 151).
- `pnpm test:e2e`: 34 / 34 (`--workers=1`, sistemdeki Edge kanalı).
- `pnpm test:coverage`: `RestaurantOrder.Api` satır %89,48 / dal %80,81 / metot %92,92; frontend dört paket eşiklerin üstünde.
- `pnpm lint`: 0 hata, 16 uyarı. `pnpm typecheck` ve `pnpm build:frontend`: başarılı. Migrasyon, dosya boyutu, belge ve gizli bilgi denetimleri geçti.
- İlk tam entegrasyon koşusunda `LatencyBenchmark_CrossInstancePropagation_MeetsUnder500msP95Budget` 571 ms ile düştü; makine aynı anda derleme ve frontend testleri çalıştırıyordu. Tek başına 3 / 3 ve sonraki tam koşuda geçti.
- **Yerelde çalıştırılmayanlar:** Docker smoke, Blue/Green Docker testi ve compose doğrulaması; CI'da doğrulanır.

## Açık Kalan Maddeler

- **Faz 9:** Fiziksel FCM teslimi ([Issue #11](https://github.com/yusuf-ulgen/restaurant-order/issues/11): sağlayıcı kimlik bilgileri ve izinli HTTPS cihaz) ile üretim yükünde `SHARE` kilidi ölçümü açıktır; tamamlandı sayılmamıştır (R13).
- **Faz 10'dan devreden:** kapanan oturumun açık servis çağrıları (R14), kat planı uç grubunda bildirimsel yetkilendirme (R16), iptal edilen isteklerin günlük gürültüsü (R17).
- **Faz 11'den devreden:** fiş kartında garson adı (R18), hazırlığı bitmemiş siparişle oturum kapatma (R19), ADR-0013 ve `orders.items.serve` rol dağılımının onayı.
- **Karar gerektirenler:** ADR-0003 kaydının kapatılması, ADR-0005 (yazdırma), ADR-0006 (ödeme), para modeli (R09), ödeme/iade kayıt modeli (R11), Süper Admin uygulama yerleşimi.
- **Diğer:** [PR #27](https://github.com/yusuf-ulgen/restaurant-order/pull/27) / Issue #26 (MIT lisansı) açık; bu çalışmada dokunulmadı.

## Sonraki Somut Adım

[Yol haritası Bölüm 3.3](./ROADMAP.md#33-sıralı-plan-öneri) izlenir: önce karar turu (ADR-0003, 0005, 0006, 0013; R09, R11), ardından Faz 13 hesap motoru veya Faz 12 yazdırma. Sıra ve ADR-0005/0006 proje sahibinin kararını gerektirir.
