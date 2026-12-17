# ADR-0016: Üretim Yerleşimi ve Yayın Hattı

- **Durum:** `PROPOSED`
- **Karar verenler:** Proje sahibi
- **Tarih:** 2026-12-17
- **Teknik görev:** [Issue #42](https://github.com/yusuf-ulgen/restaurant-order/issues/42)

## 1. Bağlam ve Sorun

Blue/Green betikleri hazırdı ama sistem gerçek bir sunucuya kurulamıyordu: zorunlu ayarlar konteynerlere geçmiyor, HTTPS yok, veritabanı geçişi ve ilk kurulum için adım yoktu. Küçük bir ekibin kurup işletebileceği bir yerleşim gerekiyor.

## 2. Değerlendirilen Seçenekler

- **Barındırma:** (a) tek sunucuda Docker Compose, (b) Kubernetes, (c) yönetilen konteyner hizmeti.
- **HTTPS:** (a) Nginx ve certbot, (b) Nginx'in önünde Caddy, (c) bulut yük dengeleyici.
- **Veritabanı geçişi:** (a) sunucuda .NET SDK ile `dotnet ef`, (b) API imajının `migrate` komutu, (c) API açılışında otomatik.
- **E-posta:** (a) yalnızca imzalı webhook, (b) ek olarak doğrudan SMTP.

## 3. Kararı Belirleyen Etkenler

- Ayrı bir altyapı ekibi yok; kurulum tek komut, geri alma bir dakikadan kısa olmalı.
- Var olan ingress ve yuva ayrımı ([ADR-0008](./0008-blue-green-compose-project-isolation-and-container-dns-ingress.md)) korunmalı.
- Her adım geliştirici makinesinde ve CI'da aynı betiklerle denenebilmeli.

## 4. Karar Sonucu

1. Tek sunucu; veri, giriş ve iki yuva ayrı Compose projeleri. Veri ağı dışarıya kapalıdır.
2. HTTPS'i Caddy sonlandırır ve sertifikayı kendisi yeniler. Nginx yalnızca yuva yönlendirir ve dışarıya açılmaz.
3. Yuva konteynerlerinin iç adresi sabittir; yeniden başlayan konteynere giden trafik kesilmez.
4. Geçişleri yeni API imajı, sınanmış yedekten sonra ve trafik geçmeden önce uygular.
5. SMTP doğrudan desteklenir; webhook seçeneği kalır.
6. İmajlar yalnızca yeşil `main` commit'ine verilen sürüm etiketiyle üretilir. Yayını operatör başlatır.
7. Kurulum, yayın, geri alma ve geri yükleme her CI koşusunda prova edilir.

### Olumlu Sonuçlar

- Kurulum ve yayın, kanıtlanmış aynı betiklerle yapılır.
- Yönetilen veritabanına geçiş yalnızca bağlantı ayarını değiştirir.

### Olumsuz Sonuçlar

- **Tek sunucu tek arıza noktasıdır.** [Blue/Green kılavuzundaki](../BLUE-GREEN-RUNBOOK.md) %99,99 hedefi bu yerleşimle güvence altına alınamaz; sunucu kaybında yedekten dönülür.
- Yayın sırasında iki sürüm birlikte çalıştığı için bellek ihtiyacı artar.

## 5. Açık Konular

- Barındırma sağlayıcısı, yedeklerin dış kopyası ve saklama süresi.
- Yüksek erişilebilirlik gerekirse: yönetilen PostgreSQL ve Redis, ikinci sunucu ve dış yük dengeleyici.
