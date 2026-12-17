# Faz 17 Takip Belgesi: Üretime Çıkış Hazırlığı (`docs/PHASE-17-TRACKER.md`)

[Issue #42](https://github.com/yusuf-ulgen/restaurant-order/issues/42), dal `feat/phase-17-production-readiness`, taban `main` `95ab677`. Karar önerisi: [ADR-0016](./adr/0016-production-topology-and-release-pipeline.md). Kurulum: [rehber](./runbooks/production-setup.md).

**Sistem henüz canlıda değildir.** Bu faz, sistemi kurulabilir ve işletilebilir hâle getirir ve bunu prova ile kanıtlar. Canlıya çıkış [bölüm 5](#5-canlıya-çıkış-listesi)'teki maddelere bağlıdır.

## 1. Bulunan ve Giderilen Engeller

| Engel | Çözüm |
| :--- | :--- |
| Üretim dosyaları zorunlu ayarları iletmiyordu; API ve worker açılmıyordu | Ayar listesi tamamlandı; iki yuvanın aynı kaldığını test denetler |
| Yayın hattı duman testi ve gözlemde hep duruyordu | 11 gerçek denetim ve `/health/metrics` ölçümü |
| Geçiş uygulayan adım ve ilk kurulum yoktu | `migrate` komutu, `bootstrap.mjs`, `init-env.mjs` |
| HTTPS yoktu | Caddy ucu; sertifika kendiliğinden yenilenir |
| Nginx sağlık denetimi hiç geçmiyordu | IPv4 adresiyle sorgu |
| Durdurulmuş yuvaya geri alma çalışmazdı | Yuva önce yeniden başlatılır ve sağlıklı olması beklenir |
| Yeniden başlayan konteynerin adresi değişince 502 dönüyordu | Yuvalara sabit iç adres |
| Davet e-postası ayrı bir sistem istiyordu | Doğrudan SMTP |
| Worker, yetkisi olmayan bildirim kuyruğunu tarıyordu | Bildirimleri yalnızca API gönderir; worker'a gereksiz sır verilmez |
| Bir dakikada en çok 15 müşteri aynı Wi-Fi'dan masaya girebiliyordu | Sınır 120'ye çıkarıldı; QR anahtarı zaten imzalıdır |
| QR okutmamış müşteriye “Masa 04 • Giriş Salonu” yazıyordu | “Masa seçilmedi” |

## 2. Üretim Provası

`pnpm rehearsal`, boş bir makineyi üretim betikleriyle kurar ve her CI koşusunda çalışır. Yerel sonuç (2026-12-17, Windows 11, Docker Desktop, 7,6 GB):

| Adım | Sonuç |
| :--- | :--- |
| İlk kurulum, HTTPS, güvenlik başlıkları | Geçti (38 sn) |
| Süper Admin → işletme → davet e-postası (STARTTLS) → menü → QR siparişi | Geçti |
| Trafik altında blue → green | 5336 istek, **0 hata** |
| Durdurulmuş yuvaya geri alma | 15 sn, 1290 istek, **0 hata** |
| Bütün işletmeler silinip yedekten dönüş | Hizmet 7 sn sonra geri geldi, veri tam |
| İzleme duran worker'ı fark eder, sağlıklı sistemde susar | Geçti |
| Günlüklerde sır, e-posta adresi ve beklenmeyen hata | Yok |

Bu ölçüler küçük bir veritabanına aittir; geri yükleme süresi veriyle birlikte artar.

## 3. Yük Ölçümü

Aynı provada 5 şube, 200 dolu masa; her masa menü açar, sipariş verir, hesabını izler. Bütün sistem ve yük üreticisi aynı bilgisayardadır.

| Ölçüm | Sonuç |
| :--- | :--- |
| 120 sn kesintisiz servis | 261 istek/sn, dakikada 3767 sipariş, 0 hata, p95 36 ms, p99 97 ms |
| Aynı şubede 40 eş zamanlı sipariş | p95 88 ms (tek başına 28 ms) |
| 200 ekran durmadan yeniden eşitlerken sipariş | p95 24 → 33 ms, en uzun 120 ms |

Son satır Faz 9'dan devreden `SHARE` kilidi sorusunu bu yük için yanıtlar: kilit siparişi belirgin biçimde bekletmez. Gerçek sunucuda ve aylarca birikmiş veriyle ölçüm yapılmadı.

## 4. Güvenlik Denetimi

Depo içi denetimdir; **bağımsız sızma testi yapılmadı**.

- Uygulamanın bütün uçlarına oturumsuz istek gönderen test eklendi (`AnonymousEndpointTests`). Yalnızca gerekçesi yazılı uçlar açıktır.
- Parola yenileme ucu sınırsız çağrılabiliyordu; hesap başına 15 dakikada 3 istekle sınırlandı.
- Boş giriş isteği sunucu hatası sayılıyordu; artık 400 döner.
- API, satır düzeyi güvenliği aşan bir veritabanı hesabıyla çalıştırılırsa trafik almaz.
- Web uygulamalarına içerik güvenliği politikası eklendi; dört uygulama gerçek tarayıcıda ihlalsiz açıldı.
- .NET paketlerinde ve canlıya giden npm paketlerinde bilinen açık yok. Geliştirme araçlarında 9 uyarı kaldı (2 kritik, Vitest 3'ün `tinypool` bağımlılığı); çözümü Vitest ana sürüm yükseltmesidir.

Faz 17'den sonra yapılan geniş denetim ve düzeltmeleri: [canlı öncesi denetim](./PRE-LAUNCH-AUDIT.md).

## 5. Canlıya Çıkış Listesi

Proje sahibinin sağlaması veya karar vermesi gerekenler:

- [ ] Sunucu ve alan adı
- [ ] E-posta gönderim hesabı (SMTP)
- [ ] Yedeklerin şifreli dış kopyası ve saklama süresi
- [ ] Dışarıdan erişilebilirlik izlemesi
- [ ] Gerçek iyzico hesabıyla deneme ([Faz 16](./PHASE-16-TRACKER.md#4-açık-gerçek-iyzico-ile-deneme))
- [ ] Kullanılacaksa gerçek yazıcı ve FCM denemesi ([Issue #11](https://github.com/yusuf-ulgen/restaurant-order/issues/11))
- [ ] Satış, aydınlatma ve gizlilik metinleri (hukuki onay)
- [ ] Bağımsız sızma testi
- [ ] Süper Admin için ikinci doğrulama adımı veya adres kısıtının yeterli olduğu kararı
- [ ] [ADR-0016](./adr/0016-production-topology-and-release-pipeline.md) ve canlıya çıkış onayı

## 6. Bilinen Sınırlar

- Tek sunucu tek arıza noktasıdır; %99,99 hedefi bu yerleşimle karşılanamaz.
- `Release Images` iş akışı henüz hiç çalıştırılmadı; ilk sürüm etiketiyle denenecektir.
- Let's Encrypt sertifikası provada alınmaz, yerel sertifika kullanılır.
- İzleme betiği sunucunun kendisi kapanırsa haber veremez.
- `compose.staging.yml` yalnızca ayar doğrulamasından geçer; sahneleme için üretim kurulumunun ayrı sunucuda tekrarı önerilir.
