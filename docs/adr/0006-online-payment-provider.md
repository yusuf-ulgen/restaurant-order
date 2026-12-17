# ADR-0006: Çevrim İçi Ödeme Sağlayıcısı ve Para Akışı

- **Durum:** Sağlayıcı ve para akışı `ACCEPTED` (proje sahibi, 2026-12-17). Bölüm 4.3 `PROPOSED`.
- **Karar verenler:** Proje sahibi
- **Tarih:** 2026-12-17
- **Teknik görev:** [Issue #40](https://github.com/yusuf-ulgen/restaurant-order/issues/40)

## 1. Bağlam ve Sorun

Müşteri hesabını telefondan kartla ödeyebilmelidir. Kart verisi sisteme girmemeli, aynı para iki kez çekilmemeli veya iki kez iade edilmemelidir. Paranın kimin hesabına gideceği veri modelini ve sözleşmeleri belirler.

## 2. Değerlendirilen Seçenekler

**Para akışı:** (a) her restoranın kendi iyzico hesabı, (b) platform hesabı ve iyzico Pazaryeri ile otomatik bölüşüm.

**Entegrasyon:** (a) iyzico'nun barındırdığı ödeme sayfasına yönlendirme, (b) kart alanlarını kendi sayfamızda göstermek.

## 3. Karar

### 3.1. iyzico, restoranın kendi hesabıyla

Para doğrudan restorana gider; platform müşterinin parasını hiç tutmaz. Komisyon hesaplanır ve raporlanır, tahsilatı platformun faturasıyla yapılır.

### 3.2. Barındırılan sayfa

Müşteri kartını iyzico'nun sayfasında girer. Kart numarası sunucuya, günlüğe veya veritabanına hiç gelmez.

## 4. Kurallar

### 4.1. Sonuca güvenme

- Müşterinin geri dönüşü yalnızca "sor" işaretidir. Sonuç iyzico'dan ayrıca okunur; imza, tutar, para birimi ve ödeme kimliği eşleşmezse hesaba yazılmaz ve yönetici listesinde “İncelenmeli” görünür.
- Müşteri geri dönmese de bekleyen her ödeme 90 dakika boyunca düzenli sorulur. Reddedilen veya vazgeçilen ödeme de izlenir, çünkü açık kalan sayfadan yeniden denenebilir.
- iyzico bildirimi (webhook) kullanılmaz: hesapta ayrıca açtırılması gerekir ve düzenli sorgu aynı sonucu verir.

### 4.2. Yinelenmeyen para hareketi

- Niyet önce kaydedilir, istek sonra gönderilir. Yanıt gelmezse işlem yeniden gönderilmez; iyzico'nun raporundan sorulur.
- Personel bu arada nakit almışsa geç gelen ödeme hesaba yazılmaz, karta otomatik geri gönderilir.
- Aynı ödemenin iki iadesi birlikte bekleyemez.
- Deneme ve canlı ortam sunucu ortamından gelir: Production canlıyı, diğerleri deneme ortamını kullanır. Deneme kartıyla gerçek hesap kapatılamaz.

- Çevrim içi ödeme veritabanında kart yöntemiyle ve `is_online` işaretiyle saklanır. Blue/Green geçişinde aynı anda çalışan eski sürüm kaydı tanır ve gün sonu toplamı bozulmaz.

### 4.3. Komisyon

`Komisyon = tutar × oran + ödeme başına sabit ücret`. Bahşişten alınmaz, tutarı aşamaz. Koşullar ödeme anındaki plandan donar. Kısmi iadede kalan tutara göre yeniden hesaplanır; tam iadede sıfırlanır.

## 5. Sonuçlar

**Olumlu:** Para tutma ve dağıtma yükümlülüğü doğmaz. PCI kapsamı en dar düzeydedir.

**Olumsuz:** Her restoran kendi iyzico sözleşmesini yapar. Komisyon otomatik kesilmez. Taksit yoktur.

## 6. Açık Konular

- iyzico T.C. kimlik numarası alanını zorunlu tutar; misafirden istenmediği için `11111111111` gönderilir. Canlıya çıkmadan önce iyzico ile doğrulanmalıdır.
- Henüz ödenmemiş bir sayfanın sorgu yanıtı belgelenmemiştir. Kod, açıkça `SUCCESS` dönmeyen hiçbir yanıtı ödeme saymaz.
