# Çevrim İçi Ödeme (`docs/runbooks/online-payments.md`)

Karar ve kurallar: [ADR-0006](../adr/0006-online-payment-provider.md).

## 1. Sunucu kurulumu

| Değişken | Açıklama |
| :--- | :--- |
| `PAYMENT_ENCRYPTION_KEY` | Restoranların iyzico anahtarlarını şifreleyen 32 baytlık anahtar (64 onaltılık karakter veya Base64). Üretmek için: `openssl rand -hex 32` |
| `CUSTOMER_WEB_URL` | Müşteri uygulamasının `https` adresi. Müşteri ödemeden sonra buraya döner |

İkisinden biri yoksa çevrim içi ödeme kapalı kalır, diğer her şey çalışır. `PAYMENT_ENCRYPTION_KEY` değiştirilirse kayıtlı iyzico anahtarları okunamaz; restoranlar yeniden girmelidir. Anahtarı yedekleyin.

Sunucu `https://api.iyzipay.com` adresine çıkabilmelidir. Production dışındaki ortamlar deneme adresini (`sandbox-api.iyzipay.com`) kullanır.

## 2. Restoranın açması

1. Yönetim panelinde **Çevrim İçi Ödeme** ekranında iyzico API anahtarı, gizli anahtar ve işletme adresi girilir. Anahtarlar kaydedilmeden önce iyzico'ya sorulur.
2. **Özellik Yönetimi** ekranında şube için “Online / Sanal POS Ödemeleri” açılır.
3. Müşteri, hesap istendikten sonra “Hesabım” ekranından öder.

## 3. “İncelenmeli” görünen ödemeler

Para çekilmiş olabilir ama işlem tamamlanamamıştır. Sistem kendiliğinden denemeyi sürdürür.

| Kod | Anlamı | Yapılacak |
| :--- | :--- | :--- |
| `SIGNATURE_INVALID` | iyzico yanıtı doğrulanamadı | Gizli anahtarı denetleyin |
| `RESULT_MISMATCH` | Tutar veya para birimi beklenenden farklı | iyzico panelinde ödeme numarasına bakın |
| `FRAUD_REVIEW` | iyzico ödemeyi inceliyor; para bloke edilmiş olabilir | Bekleyin; onaylanınca hesaba yazılır, reddedilince kapanır. Masa kapandıysa tutar karta geri gönderilir |
| `UNAVAILABLE` | iyzico yanıt vermedi | Bekleyin; saatte en az bir kez denenir |
| Sayısal kod | iyzico geri göndermeyi reddetti | iyzico panelinden elle iade edin |

Bekleyen işlem varken iyzico anahtarı değiştirilemez. Eski anahtar iyzico'da iptal edilmişse veya yalnızca 90 dakikadan eski “İncelenmeli” ödemeler kaldıysa değiştirilebilir. Yeni anahtar aynı iyzico hesabına ait olmalıdır; başka hesaba geçilecekse önce bu ödemeleri iyzico panelinden sonuçlandırın.

iyzico panelinden elle yapılan tam iade otomatik algılanır. Hesaba yazılmış bir ödeme panelden iade edilirse bu sisteme **yansımaz**; iadeyi masanın hesap ekranından yapın.

## 4. İade “gönderildi ama yanıt gelmedi” diyorsa

Yeniden iade yapmayın. Sonuç birkaç dakika içinde iyzico'dan okunur ve hesapta görünür. 30 dakika sonunda iyzico'da kaydı yoksa iade yapılmamış sayılır ve yeniden denenebilir.

## 5. Eski sürüme dönüş

Faz 16 öncesi sürüm çevrim içi ödemeyi “Kart (POS)” olarak sayar, toplamlar doğru kalır. Ancak bekleyen ödemeleri izlemez ve o sürümden yapılan iade karta gitmez. Dönmeden önce şubelerde özelliği kapatın, listede “Bekliyor” veya “Karta geri gönderiliyor” kaydı kalmadığını denetleyin.
