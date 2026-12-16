# Süper Admin Hesabı ve Platform Uygulaması (`docs/runbooks/super-admin.md`)

## 1. Kimler Süper Admin olabilir?

`SUPER_ADMIN_EMAILS` değişkeninde virgülle ayrılarak yazılan adresler. Varsayılanı boştur; kodda gömülü hesap yoktur. Değişiklik API yeniden başlatılınca geçerli olur.

## 2. Hesap açma ve parola yenileme

Hesap yalnızca sunucuda açılır; bunun için bir HTTP ucu yoktur. Adres önce `SUPER_ADMIN_EMAILS` içine eklenmelidir. Parola en az 14 karakterdir ve komut satırına değil standart girdiye yazılır:

```bash
docker exec -i restaurant-order-api-<renk> dotnet RestaurantOrder.Api.dll provision-super-admin yonetici@ornek.com
```

Komut parolayı bekler. Yazıp Enter'a basın; yazarken ekranda görünür. Parolayı `echo` ile vermeyin, kabuk geçmişine kaydedilir.

Hesap zaten varsa aynı komut parolayı yeniler ve kişinin bütün oturumlarını kapatır. Parolasını unutan Süper Admin için tek yol budur; “Parolamı unuttum” restoran personeli içindir.

| Çıkış kodu | Anlamı |
| :--- | :--- |
| 0 | Hesap açıldı veya parola yenilendi |
| 1 | Adres listede yok veya parola kısa |
| 2 | Komut yanlış yazıldı |

## 3. Yetkiyi kaldırma

1. Adresi `SUPER_ADMIN_EMAILS` içinden çıkarın ve API'yi yeniden başlatın. Kişi yeni giriş yapamaz, oturumunu yenileyemez.
2. Açık erişim jetonu süresi dolana kadar (varsayılan 15 dakika) geçerli kalır. Hemen kesmek gerekiyorsa adresi listeden çıkarmadan **önce** Bölüm 2'deki komutla parolayı değiştirin.

## 4. Adres ve ağ

Uygulama `platform.*` adresinden açılır. Bütün işletmelere eriştiği için bu adı yalnızca yönetim ağına veya VPN'e açın. Nginx tanımı, Blue/Green geçişinde üretilen `deploy/nginx/conf.d/upstream.conf` dosyasındadır.

## 5. İşletmeyi askıya alma

Personel oturumları hemen kapanır; parola ve PIN ile giriş, QR kodu ve müşteri oturumları durur. Veriler silinmez. Açık masaların hesabı, işletme yeniden açılana kadar kapatılamaz. Yeniden açılınca personel tekrar giriş yapar.
