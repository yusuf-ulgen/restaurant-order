# Beş Arayüz İçin Ekran Envanteri (`docs/SCREEN-INVENTORY.md`)

## 1. Arayüz 1: QR Müşteri Web Uygulaması (Mobil Öncelikli Misafir Uygulaması)

| Ekran Kimliği | Ekran Adı | Erişim Rolü | Birincil Eylemler | Görüntülenen Temel Veriler | Durum |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `CUST-01` | **Masa Karşılama Ekranı** | Müşteri | QR'yi tarayın, şube ve masa bilgilerini görüntüleyin, menüye girin. | Şube adı, masa numarası, karşılama notu, aktif dil seçici. | Tamamlandı (Faz 6) |
| `CUST-02` | **Dijital Menü ve Kategoriler** | Müşteri | Kategorilere göz atın, öğeleri arayın, diyete/alerjenlere göre filtreleyin. | Kategori çubuğu, ürün kartları (fotoğraf, başlık, fiyat, 86 Rozet). | Tamamlandı (Faz 7.1) |
| `CUST-03` | **Ürün Özelleştirme Penceresi** | Müşteri | Çeşitleri seçin, gerekli/isteğe bağlı değiştiricileri seçin, not ekleyin. | Baz fiyat, değiştirici gruplar, dinamik toplam fiyat, "Sepete Ekle" CTA. | Tamamlandı (Faz 7.2) |
| `CUST-04` | **Sepet ve Sipariş İncelemesi** | Müşteri | Miktarları ayarlayın, değiştiricileri gözden geçirin, sipariş onay bottom sheet ile backend'e sipariş gönderin. | Satır öğeleri, seçilen değiştiriciler, alt toplam, yetkili vergi/fiyat önizlemesi, çift tıklama korumalı onay butonu. | Tamamlandı (Faz 7.3 & Faz 8.4) |
| `CUST-05` | **Canlı Sipariş Takibi ve Geçmişi** | Müşteri | Oturumdaki geçmiş siparişleri ve tur numaralarını (`RoundNumber`) inceleyin, durumları takip edin. | Tur numarası, durum rozeti (Submitted, InPreparation vb.), satır öğeleri, toplam tutar. | Tamamlandı (Faz 8.4; Canlı SignalR Faz 9) |
| `CUST-06` | **Hizmet Talebi Modu** | Müşteri | Garson isteyin, su/peçete isteyin, yardım isteyin veya fatura isteyin. | İşlem düğmeleri ("Garson Çağır", "Fatura İste"), onay isteği, açık talep durumu. | Tamamlandı (Faz 7.4) |
| `CUST-07` | **Hesabım** | Müşteri | Masanın güncel hesabını görün. | Kalemler, vergi, ödenen ve kalan tutar; ödemelerle canlı güncellenir. | Tamamlandı (Faz 13) |
| `CUST-08` | **Telefondan Ödeme** | Müşteri | Hesabın tamamını veya bir kısmını kartla ödeyin, bahşiş ekleyin, yarım kalan ödemeye dönün. | Tutar, bahşiş, kişi bilgisi, ödeme sonucu. Kart iyzico sayfasında girilir. | Tamamlandı (Faz 16) |

> **Faz Sınırları Notu:** CUST-01, CUST-02, CUST-03, CUST-04, CUST-05 (sipariş geçmişi listeleme) ve CUST-06 tamamlanmıştır. Gerçek sipariş oluşturma, yetkili fiyatlandırma ve sipariş yaşam döngüsü (`Submitted`, `InPreparation`, `Ready`, `Served`, `Cancelled`) Faz 8 kapsamında sunucu tarafında kalıcılaştırılmıştır. KDS istasyon fişi kabulü (`StationTicket.Acknowledged`) Faz 11'e, CUST-05 SignalR canlı anlık bildirimleri Faz 9'a, faturanın ödenmesi (`Paid`) ve kapanması (`Closed`) ise Faz 13/16'ya aittir.

---

## 2. Arayüz 2: Garson & Operasyon Mobil Uygulaması (El Tipi Web Uygulaması)

| Ekran Kimliği | Ekran Adı | Erişim Rolü | Birincil Eylemler | Görüntülenen Temel Veriler | Durum |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `WAIT-01` | **Hızlı PIN Kilit ekranı** | Garson, Kasa, Müdür | Güvenilir terminalde dört haneli PIN ile giriş yapın, kullanıcıyı değiştirin, şube/vardiya seçin. | Sayısal tuş takımı, personel adı, şube seçici. | Tamamlandı (Faz 10) |
| `WAIT-02` | **Kat Planı ve Masa Izgarası** | Garson, Kasa, Müdür | Masa seçin, alana göre filtreleyin (Teras, Salon), masa durumunu görüntüleyin. | Renk kodlu masalar (Boş, Oturmalı, Sipariş Bekleniyor, Fatura İsteniyor). | Tamamlandı (Faz 10) |
| `WAIT-03` | **Masa Oturumu Detayı** | Garson, Kasa, Müdür | Verilen siparişleri görüntüleyin, ürün ekleyin, fatura isteyin, masayı taşıyın. | Masa numarası, oturma süresi, ayrıntılı sipariş listesi, sipariş toplamı. | Tamamlandı (Faz 10) |
| `WAIT-04` | **Hızlı Sipariş Girişi** | Garson, Kasa | Hızlı kategoriye dokunma, değiştirici seçimi, özel not, siparişi gönderme. | Kompakt menü ızgarası, hızlı değiştirme açılır penceresi, sipariş hazırlama çekmecesi. | Tamamlandı (Faz 10) |
| `WAIT-05` | **Masa Taşıma / Birleştirme** | Garson, Müdür | Siparişi başka bir masaya aktarın, iki masayı birleştirin. | Kaynak masa, hedef masa seçici, birleştirme onayı. | Tamamlandı (Faz 10) |
| `WAIT-06` | **Mobil Fatura ve Ödeme** | Garson, Kasa, Müdür | Hesabı görün, indirim uygulayın, bölerek ödeme alın, bahşiş ve iade kaydedin, masayı kapatın. | Kalemler, vergi dökümü, kalan borç, ödeme formu, para üstü, yönetici onayı. | Tamamlandı (Faz 13; çevrim içi ödeme Faz 16) |
| `WAIT-08` | **Gün Sonu** | Müdür, Restoran Admini | Dönem raporunu inceleyin, kasayı sayın, bahşiş havuzunu dağıtın, günü kapatın. | Satış/vergi/bahşiş dökümü, kasa farkı, geçmiş Z raporları. | Tamamlandı (Faz 13) |
| `WAIT-09` | **Yazdırma Sorunları** | Garson, Kasa, Müdür | Basılamayan veya belirsiz fişleri görün, yeniden basın veya kapatın. | Köprü durumu, bekleyen fiş sayısı, sorun nedeni. | Tamamlandı (Faz 12) |
| `WAIT-07` | **Bildirim Çekmecesi** | Garson | Müşteri çağrılarını kabul edin, hazır yemek bildirimlerini görüntüleyin. | Servis çağrısı uyarıları (Masa 12: Garson Çağrısı), KDS hazır uyarılar. | Tamamlandı (Faz 10) |

> **Faz 10 Sınırları Notu:** WAIT-01, WAIT-02, WAIT-03, WAIT-04, WAIT-05 ve WAIT-07 `apps/operations-web` içinde tam olarak uygulanmış ve test edilmiştir. WAIT-06 kapsamında yalnızca sipariş ara toplamı, vergi, servis bedeli, genel toplam (minor-unit) önizlemesi ve `request-bill` tetikleyicisi çalışır. Fatura bölme motoru, nakit/kart tahsilat, ödeme kaydı ve POS cihazı entegrasyonu Faz 13 ve Faz 16 kapsamındadır; bu fazda sahte ödeme veya borç kapatma simülasyonu kesinlikle yapılmamıştır.
>
> **Faz 13 Notu:** WAIT-06'nın tahsilat kısmı ve WAIT-08, `apps/operations-web/src/billing` altında uygulandı.

---

## 3. Arayüz 3: Mutfak & Bar KDS (İstasyon Görüntüleme Sistemi)

| Ekran Kimliği | Ekran Adı | Erişim Rolü | Birincil Eylemler | Görüntülenen Temel Veriler |
| :--- | :--- | :--- | :--- | :--- |
| `KDS-01` | **İstasyon Hazırlık Fişi Sırası** | Mutfak, Bar, Müdür | İstasyona göre filtreleyin (Mutfak / Bar), fişi ilerletin (Hazırlanıyor -> Hazır). | Geçen zamanlayıcıları (yeşil/sarı/kırmızı) içeren sipariş kartları tablosu. |
| `KDS-02` | **Hazırlık Fişi Detay Kartı** | Mutfak, Bar | Tek tek öğeleri tamamlandı olarak işaretleyin, özel alerji notlarını görüntüleyin. | Sipariş #, Masa #, öğe adları, vurgulanan değiştiriciler, garson adı. |
| `KDS-03` | **Hazırlık Fişini Geri Çağırma Penceresi** | Mutfak, Bar, Müdür | Son tamamlanan 20 fişi inceleyin, yanlışlıkla tamamlanan fişi geri açın.| Zaman damgası ve artış geçmişiyle birlikte tamamlanan hazırlık fişlerin listesi. |
| `KDS-04` | **Hızlı 86 Stok Tükenme Modu** | Mutfak, Bar, Müdür | Öğeyi arayın, stokta yok (86) tek dokunuşla durum. | Aktif geçiş anahtarlarına sahip menü öğesi listesi. |

> **Faz 11 Notu:** KDS-01–KDS-04, `apps/operations-web/src/kds` altında uygulanmıştır. Mutfak ve bar rolü girişten sonra doğrudan kendi kuyruğunu görür; Şube Müdürü iki kuyruğu yönetir, Restoran Admini salt okunur görür. KDS-02 ayrı ekran değil fiş kartının kendisidir; masadan sorumlu garsonun adı Faz 14'ten beri gösterilir.

---

## 4. Arayüz 4: Restoran Yönetim Paneli (Masaüstü / Tablet Web)

| Ekran Kimliği | Ekran Adı | Erişim Rolü | Birincil Eylemler | Görüntülenen Temel Veriler |
| :--- | :--- | :--- | :--- | :--- |
| `ADM-01` | **Operasyon Kontrol Paneli** | Restoran Yöneticisi, Müdür | Bugünün satışını, açık masaları ve istasyon gecikmesini izleyin. | KPI kartları, kuyruk durumu, saatlik satış, en çok satanlar. Faz 14'te tamamlandı. |
| `ADM-02` | **Menü Katalog Düzenleyici** | Restoran Yöneticisi, Şube Müdürü | Menüler, kategoriler, öğeler, çeşitler, değiştirici gruplar, diyet/alerjen meta verileri ve kullanılabilirlik oluşturun/düzenleyin. | Şube kapsamlı menü seçici, kategori ve öğe listeleri, editör sayfaları, güvenli katalog önizlemesi, Hızlı-86 ve stok yenileme kontrolleri. |
| `ADM-03` | **Değiştirici Gruplar Yöneticisi** | Restoran Yöneticisi, Müdür | Değiştirici gruplar oluşturun, min/maks seçimlerini ayarlayın, öğelere atayın. | Değiştirici grupları tablosu, bağlantılı öğeler, değiştirici fiyatlandırması. |
| `ADM-04` | **Zemin ve Masa Düzeni** | Restoran Yöneticisi, Müdür | Yemek alanları oluşturun, masa ekleyin/konumlandırın, masa numaraları atayın. | Görsel tuval veya ızgara, masa kapasitesi, alan sekmeleri. |
| `ADM-05` | **QR Kod Oluşturucu** | Restoran Yöneticisi, Müdür | Masa QR kodları oluşturun, baskıya hazır olarak indirin PDF/SVG olarak topluca. | Masa listesi, QR önizlemesi, toplu indirme CTA, özel markalama seçenekleri. |
| `ADM-06` | **Personel ve Roller Dizini** | Restoran Yöneticisi, Müdür | Personeli davet edin, adını ve rolünü düzenleyin, 4 haneli PIN belirleyin, erişimi kapatın. | Personel listesi, davet ve PIN durumu. Faz 14'te tamamlandı. |
| `ADM-15` | **Davet ve Parola Bağlantıları** | Davet edilen veya parolasını unutan personel | Daveti kabul edin, yeni parola belirleyin, sıfırlama bağlantısı isteyin. | Parola formu, geçersiz/süresi dolmuş bağlantı durumu. Faz 14'te tamamlandı. |
| `ADM-16` | **Çevrim İçi Ödeme** | Restoran Yöneticisi, Müdür | iyzico hesabını bağlayın, son ödemeleri ve incelenmesi gerekenleri görün. | Hesap durumu, ödeme listesi, komisyon. Faz 16'da tamamlandı. |
| `ADM-07` | **Yazıcılar ve Yönlendirme** | Restoran Yöneticisi, Müdür | Köprü ve ağ yazıcılarını ekleyin, istasyonları ve hesap dökümünü yazıcılara bağlayın, test baskısı alın. | Köprü bağlantı durumu, tek kullanımlık anahtar, yazıcı IP/portu, yedek yazıcı. Faz 12'de tamamlandı. |
| `ADM-08` | **Finansal ve Z Raporları** | Restoran Yöneticisi, Müdür | Dönem satışını, vergi ve tahsilatı inceleyin, CSV indirin, Z raporlarına bakın. | Gün/saat grafikleri, ödeme kırılımı, şube karşılaştırması. Faz 14'te tamamlandı. |
| `ADM-09` | **Marka ve Şube Teması** | Restoran Yöneticisi, Müdür | Renkleri, logoyu, kenarlık yarıçapını özelleştirin, kontrol edin WCAG kontrastını. | Palet girişleri, kontrast rozeti, belirteç önizlemesi, sıfırlama düğmesi. |
| `ADM-10` | **Gezinme Yapılandırması** | Restoran Yöneticisi | Yönetici gezinme öğelerini etkinleştirin/devre dışı bırakın, etiketleri özelleştirin. | Rota kontrol listesi, ekran etiketleri, sipariş kontrolleri. |
| `ADM-11` | **Şube Ayarları ve Saatleri**| Restoran Yöneticisi, Müdür | Para birimini, saat dilimini, temel vergi/hizmet oranlarını, haftalık saatleri yapılandırın. | Fiyat girişleri, vergi dahil etme anahtarı, çalışma saatleri programı. |
| `ADM-12` | **Yemek Alanları Yönetimi** | Restoran Yöneticisi, Müdür | Yemek alanları ekleyin/düzenleyin (İç Mekan, Teras, Bahçe), aktif durumu değiştirin. | Alan kodu, alan türü rozeti, sıralama düzeni, etkin geçiş. |
| `ADM-13` | **Hazırlama İstasyonları** | Restoran Yöneticisi, Müdür | İstasyon ekleyin/düzenleyin (Mutfak, Bar, Diğer), aktif durumu değiştirin. | İstasyon kodu, görünen ad, istasyon türü rozeti, etkin geçiş. |
| `ADM-14` | **Şube Özelliği Bayrakları** | Restoran Yöneticisi, Müdür | Operasyonel özellik bayraklarını şununla değiştirin: RBAC önceliğini koruyarak. | Bayrak anahtarı, etkin geçiş, açıklamalar, denetim durumu. |

---

## 5. Arayüz 5: Platform Süper Yönetici Paneli (Masaüstü Web)

| Ekran Kimliği | Ekran Adı | Erişim Rolü | Birincil Eylemler | Görüntülenen Temel Veriler |
| :--- | :--- | :--- | :--- | :--- |
| `SPAD-01`| **İşletme Dizini** | Süper Yönetici | Restoranları arayın, süzün, askıya alın, yeniden açın, planını değiştirin, yöneticisini davet edin. | İşletme listesi, durum, şube ve açık masa sayısı, plan. Faz 15'te tamamlandı. |
| `SPAD-02`| **İşletme Katılım Formu**| Süper Yönetici | İşletme, marka ve ilk şubeyi açın, ilk yöneticiyi davet edin. | İşletme kodu önerisi, saat dilimi, para birimi, plan seçici. Faz 15'te tamamlandı; özel etki alanı yok. |
| `SPAD-03`| **Planlar ve Gelir** | Süper Yönetici | Planları ve komisyon oranlarını yönetin, aylık hacme bakın. | Plan ücreti, etkin işletme sayısı, kapanan hesaplar. Faz 15'te tamamlandı; komisyon Faz 16'da hesaplanır. |
| `SPAD-04`| **Platform Denetim Günlükleri** | Süper Yönetici | Olayları işletmeye, kişiye veya türüne göre süzün. | Zaman, işletme, kişi, olay, IP adresi, ayrıntı. Faz 15'te tamamlandı. |
| `SPAD-05`| **Sistem Sağlığı Monitörü** | Süper Yönetici | Veritabanı, Redis, kuyruk ve canlı bağlantıları denetleyin. | Durum göstergeleri, hata grafiği, bağlantı sayıları. Faz 15'te tamamlandı. |
## Aşama 5 Yönetici Kataloğu

Yönetici menüsü ekranı şube menülerini, kategorileri, öğeleri, çeşitleri, değiştirici grupları/seçenekleri, diyet/alerjen meta verilerini ve hızlı86/yeniden stokla. Mevcut yönetici kabuğunu ve tasarım sistemini, duyarlı düzenleyici sayfalarını, güvenli metin önizlemesini ve izne duyarlı kontrolleri kullanır. Yalnızca katalog yönetimidir; müşteri siparişi daha sonraki bir aşama olarak kalır.

## Aşama 6 Kat Planı ve Masa Arayüzü Uygulaması

- **ADM-04 / ADM-05 (Kat Planı ve QR Yönetimi):** Mevcut tasarım sistemi ve yönetici kabuğu altında `apps/admin-web` içinde uygulanmıştır. Şube kapsamlı servis alanı sekmeleri, etkileşimli 2B kat planı tuval ızgarası, masa konumlandırma, şekil işleme (Yuvarlak, Kare, Dikdörtgen), duyarlı denetçi çekmecesi/modali, masa kodu/kapasite düzenleyicisi, yüksek çözünürlüklü SVG QR kod oluşturma, masa QR rotasyonu ve baskıya hazır kart düzenleri sunar.
- **CUST-01 (Masa Karşılama ve Karşılama Ekranı):** Mobil öncelikli duyarlı bir karşılama görünümü olarak `apps/customer-web` içinde uygulanmıştır. Kriptografik QR belirteçlerini doğrular, şube/masa meta verilerini ve servis alanı adını görüntüler, aktif oturum varlığını denetler ve müşteri oturum değişimini yürütür.
- **Kapsam Sınırları:** Garson mobil ekranları ve faturalandırma (WAIT-01 - WAIT-07) Aşama 10'a aittir (masa transferi ve birleştirme arka plan mekaniği Faz 6.4 kapsamında tamamlanmıştır). Gerçek zamanlı KDS (Aşama 9/11) ve ödeme mutabakatı (Aşama 13/16) sonraki fazlara aittir.

## Aşama 8 Müşteri Sipariş Gönderimi ve Sipariş Takip Arayüzü Uygulaması

- **CUST-04 (Sipariş Onay ve Gönderim Akışı):** `apps/customer-web` içerisinde sepet inceleme ekranına gerçek backend sipariş oluşturma entegrasyonu eklenmiştir. Kullanıcı "Siparişi Onayla" dediğinde bottom sheet onay modalı açılır; varyant ve modifier adları, ara toplam, vergi, servis ücreti ve genel toplam gösterilir. Kullanıcı son onayı verdiğinde `Idempotency-Key` başlığı ve CSRF çift gönderim koruması ile `POST /api/v1/customer/orders` çağrılır. Çift tıklama (`isSubmitting`) engellenmiştir. Yalnızca backend `201/200` döndükten sonra başarılı durum bildirilir ve sepet temizlenir.
- **CUST-05 (Sipariş Geçmişi ve Tur Takibi):** Aktif masa oturumundaki tüm siparişler ve bunlara ait artan tur numaraları (`RoundNumber`), durum rozetleri (`Submitted`, `InPreparation`, `Ready`, `Served`, `Cancelled`) ve kalem detayları listelenir. Sayfa yenilense dahi sipariş geçmişi API'den yeniden yüklenerek doğrulanır.
- **Kapsam Sınırları:** Gerçek zamanlı WebSocket/SignalR durum eşitlemesi Faz 9'a; KDS hazırlık fişleri Faz 11'e; adisyon/hesap kapatma Faz 13'e; ödeme tahsilatı Faz 16'ya aittir.
