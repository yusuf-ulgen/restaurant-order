# Sır Yenileme

Sırlar `.env.production` dosyasındadır. Değiştirdikten sonra yeni değerin yuvalara geçmesi için [yayın komutunu](./production-setup.md#4-yeni-sürüm-yayınlama) aynı sürüm bildirimiyle çalıştırın; kesinti olmaz. Parola kasasındaki kopyayı da güncelleyin.

| Sır | Değişince ne olur | Nasıl |
| :--- | :--- | :--- |
| `JWT_SECRET` | Bütün oturumlar kapanır; müşteriler QR'ı yeniden okutur | `openssl rand -hex 48` |
| `SMTP_*` | Etkisi yok | Sağlayıcıdan yeni parola alın |
| `QR_SIGNING_KEY_K1` | Kaldırılırsa basılı QR kodları çalışmaz | Önce `QR_SIGNING_KEY_K2` ekleyip `QR_SIGNING_KEY_ID=k2` yapın; yeni kodlar basılınca `K1`i değiştirin |
| `APP_RUNTIME_PASSWORD`, `WORKER_RUNTIME_PASSWORD` | Eski yuvanın yeni bağlantıları reddedilir | Yoğun olmayan saatte; aşağıya bakın |
| `REDIS_PASSWORD` | Redis yeniden başlar, kısa kesinti olur | `REDIS_URL` ve `DEPLOY_REDIS_URL` ile birlikte |
| `NOTIFICATION_ENCRYPTION_KEY` | Kuyrukta bekleyen davetler açılamaz | Kuyruk boşken; gerekirse davet yeniden gönderilir |
| `PIN_PEPPER_SECRET` | Bütün personel PIN'leri geçersizleşir | Yalnızca sızıntıda; PIN'ler yeniden verilir |
| `PAYMENT_ENCRYPTION_KEY` | Kayıtlı iyzico anahtarları okunamaz | Yalnızca sızıntıda; işletmeler anahtarlarını yeniden girer |

Veritabanı hesabının parolası: yeni değeri `APP_RUNTIME_PASSWORD` ve `DATABASE_URL` içine yazın (worker için `WORKER_…` karşılıkları), hesabı güncelleyin ve hemen yayınlayın:

```bash
export APP_RUNTIME_PASSWORD="$(grep '^APP_RUNTIME_PASSWORD=' .env.production | cut -d= -f2-)"
docker exec -i -e APP_RUNTIME_PASSWORD restaurant-order-postgres psql -U postgres -d restaurant_order_prod -v ON_ERROR_STOP=1 < deploy/bootstrap/001_create_runtime_login_role.sql
unset APP_RUNTIME_PASSWORD
```

Bir sır sızdıysa önce onu yenileyin, sonra [olay müdahalesini](../INCIDENT-RESPONSE.md) başlatın.
