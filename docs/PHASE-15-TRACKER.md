# Faz 15 Takip Belgesi: Süper Admin Uygulaması (`docs/PHASE-15-TRACKER.md`)

[Issue #38](https://github.com/yusuf-ulgen/restaurant-order/issues/38), dal `feat/phase-15-super-admin`, taban `main` `5aac8aa`. Mimari karar: [ADR-0015](./adr/0015-platform-admin-application-and-cross-tenant-access.md). İşletim: [Süper Admin rehberi](./runbooks/super-admin.md).

## 1. Davranış

- **İşletmeler (SPAD-01):** Ad veya kodla arama, durum süzgeci, sayfalama. Askıya alma gerekçe ister ve açık masa varsa uyarır.
- **Yeni işletme (SPAD-02):** İşletme, marka, ilk şube, plan ve ilk yöneticinin daveti tek veritabanı işleminde oluşur; biri başarısızsa hiçbiri kalmaz. Süresi dolan davet yenilenebilir, sonradan başka yönetici de davet edilebilir.
- **Planlar ve gelir (SPAD-03):** Aylık ücret, komisyon oranı, ödeme başına sabit ücret. Kapalı plana yeni işletme bağlanmaz, mevcut olanlar kalır. Ay seçilerek işletmelerin kapanan hesapları görülür; ay sınırı İstanbul saatidir.
- **Denetim günlüğü (SPAD-04):** Bütün işletmelerin güvenlik kayıtları ile Süper Admin işlemleri birlikte; işletme, olay ve kişiye göre süzülür. Değiştirilemez.
- **Sistem sağlığı (SPAD-05):** Veritabanı ve Redis süresi, dört kuyruğun bekleyen, en eski ve başarısız kaydı, canlı bağlantılar, son bir saatin sunucu hataları.

## 2. API

Tümü `/api/v1/platform` altındadır ve yalnızca Süper Admin'e açıktır.

| Uç | Yetki |
| :--- | :--- |
| `GET`, `POST /tenants`; `PUT /tenants/{id}/status` (`If-Match`) | `platform.tenants.manage` |
| `POST /tenants/{id}/admin-invitation` | `platform.tenants.manage` |
| `PUT /tenants/{id}/plan` | `platform.tenants.manage` ve `platform.fees.manage` |
| `GET`, `POST /plans`; `PUT /plans/{id}` (`If-Match`); `GET /revenue?year=&month=` | `platform.fees.manage` |
| `GET /audit`, `GET /health` | `platform.audit.view` |

## 3. Kabul Ölçütleri ve Kanıt

| Ölçüt | Kanıt |
| :--- | :--- |
| Açılış, davet, giriş, askıya alma, yeniden açma ve denetim kaydı | `PlatformAdministrationIntegrationTests` (çalışma zamanı rolü, gerçek oturum denetimi) |
| Platform oturumu olmadan veri verilmemesi, veritabanı düzeyinde | `PlatformData_RequiresAnActivePlatformSession_EvenInTheDatabase` |
| Askıda misafir, QR ve PIN girişinin durması | `SuspendedTenant_ClosesGuestSessionsQrCodesAndPinLogin` |
| Hesabın yalnızca yapılandırma ve sunucu komutuyla açılması | `SuperAdminAccounts_ComeOnlyFromConfigurationAndTheServerCommand` |
| Ekranlar | `apps/platform-web/src/__tests__/platform.test.tsx` |
| Uçtan uca akış ve 375 px | `tests/e2e/tests/platform-admin.spec.ts` |
| `platform-web` içermeyen eski yuvaya geri dönüş | `blue-green-resilience.test.mjs` |

## 4. Bu Fazda Düzeltilen Mevcut Hatalar

- **Kodda gömülü Süper Admin adresi.** `superadmin@platform.local`, yapılandırmada başka adresler verilse de yetkili kalıyordu. Artık varsayılan boştur.
- **Askıya alma etkisizdi.** Yalnızca parolayla yeni giriş engelleniyordu; açık oturumlar, oturum yenileme, PIN girişi, QR kodu ve müşteri oturumları çalışmaya devam ediyordu.
- **Yetkisi kaldırılan Süper Admin** oturumunu yenileyerek içeride kalabiliyordu.
- Askıdaki şubenin QR kodu yeni masa oturumu açabiliyordu.
- `RealHttpSync_ReverseXidSequenceOrder…` testi ara sıra düşüyordu: ölçülen süreye API'nin ilk açılışı da giriyordu. Test artık API'yi önce ısıtır.

## 5. Yayına Alırken

1. `SUPER_ADMIN_EMAILS` tanımlanmadan hiçbir Süper Admin giriş yapamaz.
2. Sürüm manifesti artık altı imaj ister; `PLATFORM_WEB_IMAGE_DIGEST` ekleyin.
3. `AddPlatformAdministration` yeni bir veritabanı rolü oluşturur ve işlev sahipliğini devreder; migrasyon yetkili hesapla çalıştırılmalıdır.
4. `platform.*` için DNS kaydı açın ve erişimi yönetim ağıyla sınırlayın.

## 6. Bilinen Sınırlar

- İkinci doğrulama adımı (MFA) yoktur.
- Özel etki alanı yönlendirmesi yoktur; bütün işletmeler ortak adresleri kullanır.
- Plan ücreti için fatura veya tahsilat yoktur. Komisyon Faz 16'dan beri hesaplanır ([takip](./PHASE-16-TRACKER.md)).
- İşletme kalıcı olarak kapatılamaz veya silinemez; yalnızca askıya alınır.
- Bağlantı ve hata sayıları tek API örneğine aittir ve yeniden başlatmada sıfırlanır.
- İlk yöneticinin daveti, Faz 14'teki gibi dış bildirim servisine bağlıdır ([Faz 14](./PHASE-14-TRACKER.md), Bölüm 5).
