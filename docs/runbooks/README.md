# Operasyon Runbook'ları Dizini (`docs/runbooks/README.md`)

## 1. Genel Bakış

Runbook'lar, işletim prosedürlerini, tanılama denetim listelerini ve kurtarma adımlarını sağlar. `restaurant-order` Sahneleme ve prodüksiyon ortamlarında platform.

---

## 2. Çekirdek Runbook'lar

| Runbook'u | Amaç | Hedef Kitle |
| :--- | :--- | :--- |
| [BLUE-GREEN-RUNBOOK.md](../BLUE-GREEN-RUNBOOK.md) | Sıfır kesinti süreli üretim dağıtımı, durum kontrolleri ve trafik aktarımı. | DevOps / Sürüm Sorumluları |
| [INCIDENT-RESPONSE.md](../INCIDENT-RESPONSE.md) | Olay ciddiyet sınıflandırması, üst kademeye iletme yolları ve olay sonrası iş akışları. | Nöbetçi Mühendisler / Yöneticiler |
| [database-migrations.md](./database-migrations.md) | Sıfır kesinti süreli Genişlet–Taşı–Daralt veritabanı geçişleri ve geri alma iş akışları. | DBA / Sürüm Sorumluları |
| [`production-setup.md`](./production-setup.md) | İlk kurulum, yeni sürüm yayınlama, geri alma ve prova. | DevOps / Platform Sahibi |
| [`backup-and-restore.md`](./backup-and-restore.md) | Sınanmış yedek, geri yükleme ve sunucu kaybı. | DevOps / Platform Sahibi |
| [`monitoring.md`](./monitoring.md) | İzleme betiği, sınırlar ve alarm. | Nöbetçi |
| [`secret-rotation.md`](./secret-rotation.md) | Her sırrın yenilenmesi ve etkisi. | DevOps / Platform Sahibi |
| [`print-bridge.md`](./print-bridge.md) | Şube yazdırma köprüsünün kurulumu, doğrulaması ve sorun giderme. | Şube Teknik Sorumlusu |
| [`demo.md`](./demo.md) | Vercel'deki sunucusuz demo: girişler, sınırlar ve derleme. | Platform Sahibi |
| [`super-admin.md`](./super-admin.md) | Süper Admin hesabı açma, yetki kaldırma, işletmeyi askıya alma. | Platform Sahibi |
| [`online-payments.md`](./online-payments.md) | iyzico kurulumu, incelenmesi gereken ödemeler ve iadeler. | Platform Sahibi / Restoran Yöneticisi |

---

## 3. Planlanan Runbook'lar

1. **Özel alan adı bağlama:** Restorana ait alan adları desteklendiğinde.
2. **Belirli bir ana dönme (PITR):** Yönetilen veritabanına geçilirse.

---

## 4. Runbook Yazma Standartları

Bu dizindeki tüm runbook'ların aşağıdaki yapıya uyması gerekir:
1. **Önkoşullar ve İzinler:** Gerekli kimlik bilgileri, araçlar ve erişim düzeyleri.
2. **Adım Adım Yürütme:** Beklenen çıktılara sahip, numaralandırılmış, kopyalanıp yapıştırılabilir komutlar.
3. **Doğrulama Adımı:** Başarılı bir şekilde tamamlandığını doğrulamak için açık komutlar.
4. **Arıza ve Geri Alma Prosedürü:** Herhangi bir adım başarısız olursa anında eylem.
