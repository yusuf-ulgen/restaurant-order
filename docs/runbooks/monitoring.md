# İzleme ve Alarm

```bash
node --env-file=.env.production scripts/ops/monitor.mjs
```

Betik tek ölçüm yapar ve biter. Sorun varsa çıkış kodu 1'dir. Her dakika çalıştırmak için (`crontab -e`):

```text
* * * * * cd /opt/restaurant-order && node --env-file=.env.production scripts/ops/monitor.mjs >> /var/log/restaurant-order-monitor.log 2>&1
```

`ALERT_WEBHOOK_URL` doluysa yeni sorun ve düzelme bildirilir: `{"text": "…"}`. Biçim Slack ile uyumludur. Süren sorun yinelenmez; gönderilemeyen bildirim sonraki dakikada yeniden denenir.

| Denetim | Sınır `PROPOSED` | İlk adım |
| :--- | :--- | :--- |
| Konteynerler ve beş adres | Biri bile yanıt vermiyorsa | `docker ps -a`, ardından ilgili konteynerin günlüğü |
| Sunucu hatası oranı | 5 dakikada %1 (en az 50 istek) | Yeni yayından sonraysa [geri alın](./production-setup.md#5-geri-alma) |
| Yanıt süresi (p95) | 1 saniye | PostgreSQL günlüğünde 1 saniyeyi aşan sorgular |
| Bildirim kuyrukları | 10 dakikadır bekleyen kayıt | Worker günlüğü, SMTP bilgileri |
| Sınanmış yedek | 26 saat | [Yedekleme](./backup-and-restore.md) günlüğü |
| Disk | %10 boş | Eski yedekler ve `docker image prune` |
| HTTPS sertifikası | 14 gün | `docker logs restaurant-order-edge` |

Betik sunucunun üzerinde çalışır. **Sunucunun tamamen kapandığını söyleyemez**; bunun için `https://api.<alan adı>/health/ready` adresini dışarıdan izleyen bir hizmet ekleyin.

Sorun müşterileri etkiliyorsa [olay müdahalesini](../INCIDENT-RESPONSE.md) başlatın.
