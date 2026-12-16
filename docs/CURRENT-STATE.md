# Güncel Durum ve Devir Notu

Güncelleme: 2026-12-16 (depo denetimi ve Faz 10 kapanışı). Devam ederken Git/GitHub üzerinden yenileyin; eski faz takiplerini silmeyin veya yeniden yazmayın.

## Ürün Tabanı ve Birleşen Çalışmalar

- Faz 0–9 `main` dalındadır; tümü PR ile birleşti (son: [PR #24](https://github.com/yusuf-ulgen/restaurant-order/pull/24), `d74092a`). Tamamlanan kapsam: [Faz 6](./PHASE-6-TRACKER.md), [Faz 7](./PHASE-7-TRACKER.md), [Faz 8](./PHASE-8-TRACKER.md), [Faz 9](./PHASE-9-TRACKER.md) takip belgeleri.
- Faz 10 (Garson ve Operasyon Uygulaması, WAIT-01–WAIT-07): [Issue #25](https://github.com/yusuf-ulgen/restaurant-order/issues/25), dal `feat/phase-10-waiter-operations`, kapanış [PR #28](https://github.com/yusuf-ulgen/restaurant-order/pull/28), [takip belgesi](./PHASE-10-TRACKER.md).
- Bu belge PR #28 ile birlikte birleşir. `main` üzerinde okunuyorsa PR #28 tam yeşil CI ile birleşmiş, Faz 10 tamamlanmıştır; dal üzerinde okunuyorsa birleştirme henüz yapılmamış olabilir. Birleştirme yalnızca CI'ın tüm adımları yeşil olduğunda yapılır.
- Faz 11–17 için uygulama kodu yoktur (Faz 14'ün 14 ekranından 10'u önceki fazlarda teslim edildi). Mevcut temel, ön koşullar ve sıralı plan: [yol haritası Bölüm 3](./ROADMAP.md#3-doğrulanmış-durum-ve-sıralı-plan-2026-12-16).

## 2026-12-16 Denetimi ve Faz 10 Kapanışı

Denetimde Faz 10 dalının uzak CI'da hiç yeşil olmadığı görüldü: `0172cb3` koşusu 3 entegrasyon testinde, `7dc81e4` koşusu Gitleaks adımında durmuş; entegrasyon, E2E, coverage, build ve Docker adımları Faz 10 kodu için hiç çalışmamıştı. Önceki "tüm kalite kapıları geçti" notu yalnızca yerel birim/bileşen koşularına aitti.

Testler ilk kez gerçek PostgreSQL, Redis ve tarayıcıya karşı çalıştırıldığında ortaya çıkan ve giderilenler (ayrıntı: [takip belgesi Bölüm 9](./PHASE-10-TRACKER.md)):

- **Ürün hataları (4):** `ready-items` ucu gerçek veritabanında 500 dönüyordu; canlı bağlantı kurulurken kat planındaki masa kartları kalıcı olarak devre dışı kalıyordu; kat planı uçları kimliksiz isteklere 500 dönüyordu (artık 401); kalem iptalinde boş özel gerekçe denetim kaydına `other` olarak gidiyordu.
- **Test hataları:** 3 + 2 entegrasyon testi, 9 garson E2E testinden 8'i, backend ve frontend coverage kapıları, Gitleaks yanlış pozitifi ve E2E tohumundaki masa numarası çakışması.
- **Kayıtlı kısıtlar:** E2E'de terminal eşleştirme ve PIN giriş/çıkış uçları tarayıcı sınırında taklit edilir; offline/reconnect ve continuous-auth kriterlerinin operasyon arayüzünde tarayıcı doğrulaması yoktur.
- **Ertelenen bulgular:** [inceleme listesi](./REVIEW-BACKLOG.md) R14–R17.

## Ortam ve Doğrulama Kanıtları (yerel, 2026-12-16)

Windows 11; entegrasyon için Testcontainers, E2E için geçici PostgreSQL 16 ve Redis 7 kapsayıcıları.

- `dotnet build RestaurantOrder.sln -c Release`: 0 uyarı, 0 hata.
- `pnpm test:unit:backend`: 1880 / 1880. `pnpm test:architecture`: 10 / 10.
- `pnpm test:integration`: 420 / 420.
- `pnpm test:unit:frontend`: 693 / 693 (UI 205, operations-web 84, customer-web 253, admin-web 151).
- `pnpm test:e2e`: 30 / 30 (`--workers=1`, sistemdeki Edge kanalı).
- `pnpm test:coverage`: `RestaurantOrder.Api` satır %89,66 / dal %80,65 / metot %93,01; `RestaurantOrder.Worker` %85,88 / %86,17 / %98,07; frontend dört paket eşiklerin üstünde (operations-web %93,91 / %84,84 / %85,35).
- `pnpm lint`: 0 hata, 16 uyarı. `pnpm typecheck`: hatasız. `pnpm build:frontend`: başarılı.
- Dosya boyutu (1224 dosya, 600 satır tavanını aşan yok), belge bağlantıları ve gizli bilgi denetimleri geçti.
- **Yerelde çalıştırılmayanlar:** `scripts/tests/container-smoke.test.mjs`, `scripts/tests/blue-green-docker.test.mjs`, Docker compose yapılandırma doğrulaması. Bunlar CI'da doğrulanır.

## Açık Kalan Maddeler

- **Faz 9:** Fiziksel FCM teslimi ([Issue #11](https://github.com/yusuf-ulgen/restaurant-order/issues/11): sağlayıcı kimlik bilgileri ve izinli HTTPS cihaz) ile üretim yükünde `SHARE` kilidi ölçümü açıktır; tamamlandı sayılmamıştır (R13).
- **Faz 10'dan devreden:** Sipariş yaşam döngüsü uçları ve garsonun "servis edildi" aksiyonu (R15), kapanan oturumun açık servis çağrıları (R14), kat planı uç grubunda bildirimsel yetkilendirme (R16), iptal edilen isteklerin günlük gürültüsü (R17).
- **Karar gerektirenler:** ADR-0003 kaydının kapatılması, ADR-0005 (yazdırma), ADR-0006 (ödeme), para modeli (R09), ödeme/iade kayıt modeli (R11), KDS ve Süper Admin uygulama yerleşimi.
- **Diğer:** [PR #27](https://github.com/yusuf-ulgen/restaurant-order/pull/27) / Issue #26 (MIT lisansı) açık; bu çalışmada dokunulmadı.

## Sonraki Somut Adım

PR #28 birleştikten sonra [yol haritası Bölüm 3.3](./ROADMAP.md#33-sıralı-plan-öneri) izlenir: önce karar turu (ADR'ler ve R09/R11), ardından Faz 11 (KDS) için issue ve dal açılır. Faz 11'in ilk işi sipariş yaşam döngüsü uçlarıdır (R15).
