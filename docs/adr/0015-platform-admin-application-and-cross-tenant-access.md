# ADR-0015: Süper Admin Uygulaması ve İşletmeler Arası Erişim

- **Durum:** Yerleşim `ACCEPTED` (proje sahibi, 2026-12-17). Bölüm 4.2 ve 4.3 `PROPOSED`.
- **Karar verenler:** Proje sahibi
- **Tarih:** 2026-12-17
- **Teknik görev:** [Issue #38](https://github.com/yusuf-ulgen/restaurant-order/issues/38)

## 1. Bağlam ve Sorun

Platform işletmecisi bütün restoranları görmeli ve yönetmelidir. Sistemin geri kalanı ise tek işletmeye kapalıdır: her sorgu RLS ile o işletmenin satırlarına sınırlanır. İki soru var: ekranlar nerede olacak ve işletmeler arası okuma bu sınırı nasıl delmeden yapılacak?

## 2. Değerlendirilen Seçenekler

**Yerleşim:** (a) `admin-web` içinde bölüm, (b) ayrı `platform-web` uygulaması.

**İşletmeler arası okuma:** (a) RLS'i aşan ayrı bağlantı, (b) çalışma zamanı rolüne koşullu ek RLS politikası, (c) yalnızca belirli sonuçları döndüren veritabanı işlevleri.

## 3. Kararı Belirleyen Etkenler

- Süper Admin ekranları restoran kullanıcısının tarayıcısına hiç gönderilmemeli ve ağ düzeyinde ayrıca kapatılabilmelidir.
- Restoran tarafındaki bir hata veya SQL enjeksiyonu diğer işletmelerin verisini açmamalıdır.
- Sık okunan tablolara (`bills`, `tenants`) her sorguda değerlendirilen ek politika eklenmemelidir.

## 4. Karar Sonucu

### 4.1. Ayrı uygulama

`apps/platform-web`: ayrı imaj, ayrı adres (`platform.*`), ayrı Nginx sunucusu. Ortak arayüz bileşenleri `packages/ui` üzerinden kullanılır.

### 4.2. Dar veritabanı işlevleri

İşletmeler arası okuma `platform` şemasındaki işlevlerle yapılır. İşlevlerin sahibi `restaurant_platform_gateway` rolüdür: giriş yapamaz, `NOBYPASSRLS` taşır ve yalnızca gereken sütunları okuyabilir. Her işlev, çağıranın verdiği platform oturumunun etkin olduğunu kendisi denetler. Uygulama rolünün `platform` tablolarına doğrudan erişimi yoktur.

Tek işletmeyi değiştiren işlemler (açma, askıya alma) o işletmenin normal RLS bağlamında çalışır.

### 4.3. Komisyon yalnızca kaydedilir

Plan; aylık ücret, komisyon oranı ve ödeme başına sabit ücret taşır. [Ödeme kuralları](../PAYMENTS-TIPS-COMMISSIONS.md) komisyonu yalnızca çevrim içi ödemeye uyguladığı için Faz 16'ya kadar komisyon hesaplanmaz. Aylık ücret toplamı bilgi amaçlıdır; fatura veya tahsilat yoktur.

### Olumlu Sonuçlar

- Uygulama katmanındaki yetki denetimi atlansa bile veritabanı, platform oturumu olmadan veri vermez.
- Restoran paneli Süper Admin kodu taşımaz.

### Olumsuz Sonuçlar

- Altıncı imaj: manifest, compose, ingress ve Blue/Green betikleri büyür.
- Yeni bir işletmeler arası sorgu, yeni bir migrasyon ister.

## 5. Açık Konular

- Süper Admin girişi yalnızca parolayladır; ikinci doğrulama adımı yoktur. Üretimde `platform.*` adresi yönetim ağıyla sınırlandırılmalıdır.
