# Canlı Öncesi Denetim (2026-12-17)

`main` `bc2e38e` üzerinde yapıldı, dal `fix/pre-launch-security`. Her uç 12 farklı kullanıcıyla denendi; ayrıca roller, işletme yalıtımı, para akışı, ön yüz ve kurulum ayrı ayrı incelendi. **Bağımsız sızma testinin yerini tutmaz.**

## 1. Giderilenler

| Sorun | Çözüm | Test |
| :--- | :--- | :--- |
| Oturumlar 10 dakikada düşüyordu | Personelde kendiliğinden yenileme, müşteride 4 saatlik belirteç | `sessionRefresh.test.ts`, `useRealtimeEvents.cursor.test.ts`, üretim provası |
| Müdür, başka şubenin müdürü olabiliyordu | Yenileme oturumun kendi üyeliğine bağlı; üst düzeydeki kişi davet edilemez, PIN'i belirlenemez | `AccountSecurityIntegrationTests` |
| Porsiyonlu ürün taban fiyattan satılıyordu | Porsiyon zorunlu | `OrderPricingEngineValidationTests` |
| İncelenen kart ödemesi 90 dakika sonra izlenmez oluyordu | Para izi olan ödeme kesin sonuca kadar izlenir | `OnlinePaymentIntegrationTests` |
| Yanlış parola açık oturumları düşürüyor, sıfırlama çalışmıyordu | Kilit yalnızca parolayla girişi durdurur | `AccountSecurityIntegrationTests` |
| Başka bir belirteçle gelen giriş isteği sayacı atlatıyordu | Giriş uçları kimliksiz işlenir | `AccountSecurityIntegrationTests` |
| Süper Admin adres kısıtı başka adresten aşılıyordu | `PLATFORM_HOST` denetimi API'de | `AccountSecurityIntegrationTests`, üretim provası |
| Yeniden davet edilen kişi kapatılınca etkin kalabiliyordu | Etkin kayıt seçilir; veritabanı ikincisini kabul etmez | `AccountSecurityIntegrationTests` |
| Müşteri masanın kalıcı QR anahtarını okuyabiliyordu | Yalnızca masaları yönetenler okur | `AccountSecurityIntegrationTests` |
| Yeni masanın QR'ı eski masayı açıyordu | Okutulan kod önceliklidir | `App.test.tsx` |
| Sipariş ve bahşişte üst sınır yoktu | 50 satır, 300 adet, 10 milyon TL; bahşiş ödeme tutarını aşamaz | `OrderPricingEngineValidationTests`, `BillingDomainTests` |
| Garson sepeti bağlantı kopunca veya fiyat değişince takılıyordu | Belirsiz gönderim aynen yinelenir; sepet yeniden fiyatlanır | `staff-order-idempotency.test.tsx` |
| Takılan ödeme iyzico anahtarının değişmesini engelliyordu | Eski anahtar geçersizse değiştirilebilir | `OnlinePaymentIntegrationTests` |
| Bir müşterinin eşitlemesi bütün restoranların sipariş kaydını bekletiyordu | Bekleme işletme içinde ve anlıktır | `PostgreSqlOutboxSafeWatermarkIntegrationTests` |
| Müdür başka şubenin cihazını iptal edebiliyordu | Şube denetimi | `AccountSecurityIntegrationTests` |

Ayrıca: parola değişince bütün işletmelerdeki oturumlar kapanır, cihaz PIN sayacı başarılı girişte sıfırlanır, sunucu hatası cihazı kayıtsız göstermez, “Test QR Kodu” alanı kaldırıldı.

## 2. Açık Kalan Düşük Önemli Maddeler

- Garson, kasa, mutfak ve müşteri, kimliğini bildiği başka şubenin ayarlarını (saat, alan, istasyon) okuyabilir; değiştiremez.
- Masa açılırken garson ataması, kişinin o şubede çalıştığını denetlemez; bahşiş yanlış kişiye yazılabilir.
- Aynı cihazdan aynı anda gönderilen PIN denemeleri sınırı birkaç deneme aşabilir.
- İlk baskısı bekleyen fişin iptal fişi ondan önce çıkabilir.
- Bir günden eski, hiç iletilemeyen bildirim izlemede “düzeldi” görünür.
- Redis kesintisinde worker eski bağlantıları kapatmaz.
- Birden çok şubede çalışan kişi parolayla girince en yetkili üyeliği açılır; şube seçimi yoktur.
- Terminal listesi ekranı ve Süper Admin için ikinci doğrulama adımı yoktur.

## 3. Sağlam Bulunanlar

İşletmeler arası veri yalıtımı ve RLS, SQL enjeksiyonu, hesap/bölüşme/iade matematiği, sayfa güvenliği (XSS), vekil başlıkları, konteyner sertleştirme, yedek ve geri yükleme betikleri.
