# Üretim Kurulumu ve Yayın

> Durum: Adımlar, [üretim provasında](../PHASE-17-TRACKER.md) bu betiklerle baştan sona çalıştırılır. Gerçek sunucu, alan adı ve e-posta sağlayıcısıyla henüz denenmedi.

## 1. Gerekenler

| Gereken | Not |
| :--- | :--- |
| Linux sunucu | Docker Engine ve Docker Compose v2.24+, Node.js 22, Git. Yayın sırasında iki sürüm birlikte çalışır; ona göre bellek ayırın (başlangıç önerisi: 4 çekirdek, 8 GB RAM) `PROPOSED` |
| Alan adı | `order`, `ops`, `admin`, `api` ve `platform` alt adları sunucunun IP adresini göstermelidir |
| Açık portlar | Yalnızca 80, 443 ve SSH. Diğer hiçbir port dışarıya açılmaz |
| E-posta hesabı | STARTTLS destekleyen SMTP bilgileri (genellikle port 587). 465 desteklenmez |
| İmajlar | GitHub'da yeşil bir `main` commit'ine verilen `v1.2.3` etiketiyle üretilir ([bölüm 4](#4-yeni-sürüm-yayınlama)) |

## 2. İlk Kurulum

1. Depoyu sunucuya alın, `node`, `pnpm` bağımlılıklarını kurun:

   ```bash
   git clone https://github.com/yusuf-ulgen/restaurant-order.git && cd restaurant-order
   corepack enable && pnpm install --frozen-lockfile
   ```

2. Ayar dosyasını üretin. Bütün sırlar rastgele oluşturulur ve ekrana yazılmaz:

   ```bash
   node scripts/ops/init-env.mjs --domain ornek.com --acme-email teknik@ornek.com --super-admin yonetici@ornek.com
   ```

3. `.env.production` dosyasını açıp `SMTP_*` bilgilerini ve Süper Admin uygulamasını açabilecek adresleri (`PLATFORM_ALLOWED_IPS`) girin. Adres değişiyorsa VPN çıkış adresini kullanın; varsayılan değerle uygulama dışarıdan açılmaz.
4. **Dosyanın bir kopyasını parola kasasına koyun.** Kaybolursa yedekteki iyzico anahtarları açılamaz ve basılı QR kodları geçersizleşir.
5. GitHub sürümündeki `release-manifest.json` dosyasını depo klasörüne indirin. Kayıt deposu özelse önce `docker login ghcr.io` yapın.
6. Önce denetleyin, sonra kurun:

   ```bash
   node --env-file=.env.production scripts/ops/bootstrap.mjs
   node --env-file=.env.production scripts/ops/bootstrap.mjs --execute
   ```

   Betik; ağları, PostgreSQL ve Redis'i, kısıtlı veritabanı hesaplarını, geçişleri, `blue` yuvasını, duman testini ve HTTPS ucunu sırayla kurar. Yarıda kalırsa aynı komut yeniden çalıştırılır. Kurulu sistemde çalışmayı reddeder.

7. Süper Admin hesabını açın. Parola komut satırına yazılmaz ([ayrıntı](./super-admin.md)):

   ```bash
   read -rs PAROLA && printf '%s\n' "$PAROLA" | docker exec -i restaurant-order-api-blue dotnet RestaurantOrder.Api.dll provision-super-admin yonetici@ornek.com; unset PAROLA
   ```

8. `https://platform.ornek.com` adresinden ilk işletmeyi açın. Davet e-postası işletme yöneticisine gider.
9. [Yedekleme](./backup-and-restore.md) ve [izleme](./monitoring.md) zamanlanmış görevlerini kurun.

## 3. Sunucudaki Yerleşim

```text
internet → edge (Caddy: HTTPS, sertifika) → ingress (Nginx: etkin yuva) → blue | green (API, worker, dört web)
                                                                              ↓ dışarıya kapalı ağ
                                                                        PostgreSQL, Redis
```

- `compose.data.yml`, `compose.ingress.yml`, `compose.prod.blue.yml` ve `compose.prod.green.yml` ayrı projelerdir; yayın, veri ve giriş katmanına dokunmaz.
- API'nin portu yalnızca sunucunun kendisine açıktır (`127.0.0.1:5001` / `5002`).
- API, veritabanına satır düzeyi güvenliğe tabi kısıtlı hesapla bağlanır. Süper kullanıcı verilirse hazır duruma geçmez ve trafik almaz.

## 4. Yeni Sürüm Yayınlama

1. `main` üzerindeki CI yeşil olduktan sonra commit'e `v1.2.3` etiketi verin. `Release Images` iş akışı imajları gönderir ve `release-manifest.json` dosyasını GitHub sürümüne ekler.
2. Sunucuda depoyu o etikete alın, `pnpm install --frozen-lockfile` çalıştırın ve yeni bildirimi indirin.
3. Yayınlayın:

   ```bash
   node --env-file=.env.production scripts/blue-green/orchestrator.mjs --execute --confirm-cutover
   ```

Sıra: ön kontrol → sınanmış yedek → geçiş güvenliği → geçişler → boş yuva → sağlık → ısıtma → duman testi → trafik geçişi → gözlem → eski yuvayı boşaltma. Trafik geçişinden önceki her hata yayını durdurur ve müşteriler etkilenmez. Gözlemde hata oranı veya süre sınırı aşılırsa trafik kendiliğinden eski yuvaya döner.

## 5. Geri Alma

```bash
node --env-file=.env.production scripts/blue-green/rollback.mjs --execute --confirm-rollback
```

Durdurulmuş eski yuva yeniden başlatılır, sağlıklı olunca trafik ona döner. Veritabanı geçişleri yalnızca ekleme yaptığı için geri alınmaz. Veri bozulduysa [yedekten dönün](./backup-and-restore.md).

## 6. Sahneleme Ortamı

Aynı adımları ayrı bir sunucuda, ayrı bir alan adıyla ve kendi `.env.production` dosyasıyla uygulayın. Üretim verisi veya üretim sırları kopyalanmaz.

## 7. Prova

Kurulumun tamamı geliştirici makinesinde denenebilir. Prova kendi portlarını kullanır ve bu makinede gerçek bir kurulum varsa çalışmaz:

```bash
pnpm rehearsal
```
