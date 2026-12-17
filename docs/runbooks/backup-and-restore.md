# Yedekleme ve Geri Yükleme

> Durum: Yedek alma ve yedekten dönüş her üretim provasında çalıştırılır. Aşağıdaki hedefler `PROPOSED`.

| Hedef | Değer |
| :--- | :--- |
| En çok veri kaybı (RPO) | Günlük yedekle 24 saat; saatlik yedekle 1 saat |
| Geri dönüş süresi (RTO) | 1 saat |

## Yedek Alma

```bash
node --env-file=.env.production scripts/ops/backup.mjs --execute
```

- Her yedek, geçici bir veritabanına geri yüklenerek sınanır. Geri yüklenemeyen yedek başarılı sayılmaz ve saklanmaz.
- Son 14 yedek tutulur (`BACKUP_KEEP`). Her dosyanın sağlama değeri yanında durur.
- Yayın hattı, geçişlerden önce kendi yedeğini alır.

Her gece 04:15'te çalıştırmak için (`crontab -e`):

```text
15 4 * * * cd /opt/restaurant-order && node --env-file=.env.production scripts/ops/backup.mjs --execute >> /var/log/restaurant-order-backup.log 2>&1
```

**Yedekleri sunucunun dışına kopyalayın.** Sunucu kaybolursa yanındaki yedek de kaybolur. Dosyalar müşteri adı ve telefonu içerebilir: kopyalayan araç şifrelemelidir (örneğin `restic`). Hedefi ve saklama süresini işletmeci seçer; kişisel veri saklama süresi hukuki danışmana sorulmalıdır.

Yönetilen bir veritabanı kullanılıyorsa bu betik çalıştırılmaz. Sağlayıcının anlık görüntüsü alınıp sınandıktan sonra yayın komutuna `BACKUP_VERIFIED=true` verilir.

## Geri Yükleme

1. Dosyayı denetleyin. Bu komut hiçbir şeyi değiştirmez:

   ```bash
   node --env-file=.env.production scripts/ops/restore.mjs --file backups/restaurant-order-….dump
   ```

2. Yazan servisleri durdurun. Bu andan itibaren hizmet kesilir:

   ```bash
   docker stop restaurant-order-api-blue restaurant-order-worker-blue restaurant-order-api-green restaurant-order-worker-green
   ```

3. Geri yükleyin:

   ```bash
   node --env-file=.env.production scripts/ops/restore.mjs --file backups/restaurant-order-….dump --execute --confirm-restore
   ```

4. Etkin yuvanın API ve worker konteynerlerini `docker start` ile başlatın, `https://api.<alan adı>/health/ready` yanıtını denetleyin.

Yedek önce yeni bir veritabanına yüklenir, sonra adlar değiştirilir. Eski veri silinmez: `<ad>_before_<zaman>` adıyla durur ve incelemeden sonra elle kaldırılır. Yükleme başarısız olursa canlı veritabanı değişmemiştir.

Yedekten sonra alınan iyzico ödemeleri geri yüklenen veride yoktur. iyzico panelindeki işlemlerle [ödeme rehberindeki](./online-payments.md) gibi karşılaştırın.

## Sunucu Tamamen Kaybolursa

Yeni sunucuda parola kasasındaki `.env.production` dosyasıyla [ilk kurulumu](./production-setup.md) yapın, sonra dış kopyadaki yedeği geri yükleyin. Yeni sırlar üretmeyin.
