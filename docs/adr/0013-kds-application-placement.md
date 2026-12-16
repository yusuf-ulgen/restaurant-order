# ADR-0013: Mutfak/Bar KDS Arayüzünün Yerleşimi

- **Durum:** `PROPOSED`
- **Karar verenler:** Proje sahibi (onay bekliyor)
- **Tarih:** 2026-12-16
- **Teknik görev:** [Issue #29](https://github.com/yusuf-ulgen/restaurant-order/issues/29)

## 1. Bağlam ve Sorun

Faz 11 KDS ekranı ayrı bir web uygulaması (`apps/kitchen-kds`) mı yoksa mevcut `apps/operations-web` içinde role göre açılan bir görünüm mü olmalı?

## 2. Kararı Belirleyen Etkenler

- KDS, garson uygulamasıyla aynı güvenilir terminal, PIN, çerez/CSRF ve SignalR altyapısını kullanır.
- Kardeş uygulamalar birbirinden kod içe aktaramaz; ayrı uygulama bu altyapının `packages/*` altına taşınmasını gerektirir.
- Her yeni uygulama imaj, compose, ingress, Blue/Green manifesti ve CI yüzeyi ekler.

## 3. Değerlendirilen Seçenekler

1. **`operations-web` içinde rol tabanlı görünüm** (`src/kds/`).
2. **Ayrı `apps/kitchen-kds` uygulaması.**

## 4. Karar Sonucu

**Önerilen ve Faz 11'de uygulanan:** Seçenek 1. Mutfak/Bar rolü PIN girişinden sonra doğrudan KDS'i, yönetici rolleri salon ekranından geçişle KDS'i görür; garson ve kasaya sunulmaz. Yetki sınırı arayüzde değil API'dedir.

### Olumlu Sonuçlar

- Yeni dağıtım birimi ve kopyalanmış kimlik doğrulama kodu yoktur.

### Olumsuz Sonuçlar ve Ödünleşimler

- Mutfak cihazı garson kodunu da indirir ve iki ekran birlikte yayınlanır.
- Kod `src/kds/` altında ayrıdır; `floor/` ile paylaştığı tek şey API hata yardımcısı ve terminal bağlamıdır. Seçenek 2'ye geçiş bu klasörün taşınmasıyla yapılabilir; API değişmez.

## 5. Doğrulama

`tests/e2e/tests/kds-operations.spec.ts` ve `apps/operations-web/src/kds/__tests__/`.
