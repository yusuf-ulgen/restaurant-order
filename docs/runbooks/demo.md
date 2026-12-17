# Sunucusuz Demo

Dört ekran, API, veritabanı ve sunucu olmadan Vercel'de çalışır. `/api` ve `/hubs` istekleri ağa çıkmaz; `packages/demo` onları tarayıcıdaki örnek verilerle yanıtlar.

> **Gerçek sistem değildir.** Güvenlik, çok kullanıcılı çalışma ve ödeme burada sınanamaz. Gerçek müşteri bilgisi, parola veya iyzico anahtarı girmeyin.

## Kullanım

| Adres | Giriş |
| :--- | :--- |
| `order.<alan adı>` | “Demo” düğmesinden masa seçin veya yönetim ekranındaki QR kodu okutun |
| `ops.<alan adı>` | PIN: Müdür 1111, Garson 2222, Kasa 3333, Mutfak 4444, Bar 5555 |
| `admin.<alan adı>` | “Demo” düğmesindeki giriş seçenekleri |
| `platform.<alan adı>` | “Süper Admin olarak gir” |

- Yüzen **“Demo”** düğmesi girişleri ve diğer ekranların bağlantılarını açar. Sürükleyerek (veya ok tuşlarıyla) taşınır; yeri o ekran için hatırlanır.
- **Aynı tarayıcıda** dört ekran ortak veriyi kullanır: müşteri sekmesindeki sipariş, mutfak sekmesine yenilemeden düşer.
- **Başka cihaz** kendi örnek verisini görür. Telefondan verilen sipariş bilgisayardaki mutfak ekranına düşmez.
- “Verileri sıfırla” başlangıç durumuna döner. Gizli pencere kapanınca veriler silinir.
- E-posta, yazıcı, telefon bildirimi ve kart ödemesi gerçek değildir. Çevrim içi ödeme açılırsa kart istenmeden başarılı sayılır.

## Nasıl açılır

Demo yalnızca `VITE_DEMO_MODE=1` ile derlenir. Bunu `apps/*/vercel.json` içindeki derleme komutu yapar; Docker imajları ve `pnpm build` demo kodunu içermez (`scripts/tests/production-config.test.mjs` denetler).

Vercel'de her ekran ayrı projedir: kök klasör `apps/customer-web`, `apps/operations-web`, `apps/admin-web` veya `apps/platform-web`; ortam değişkeni `ENABLE_EXPERIMENTAL_COREPACK=1`. `main` değişince dördü de kendiliğinden yayımlanır.

## Ortak veri

Tarayıcı her alt adın verisini ayrı tutar. Ortak veri `order.` adresinin deposundadır; diğer ekranlar ona gizli bir çerçeveyle (`demo-store.html`) ulaşır. Çerçeve yalnızca `ops.`, `admin.` ve `platform.` kardeş adreslerine yanıt verir. Adresler bu adlarla başlamıyorsa (örneğin `*.vercel.app`) her ekran kendi verisiyle çalışır.

## Yeni bir uç eklenince

Ekran yeni bir API ucu kullanıyorsa `packages/demo/src/api` altına karşılığını ekleyin; yoksa demo 404 döner. Veri biçimi değişirse `STATE_VERSION` değerini artırın.

## Gerçek sisteme geçiş

`yayina-hazir` dalı, demo eklenmeden önceki `main` hâlidir (`c508337`). `main` de yayına uygundur: [üretim kurulumu](./production-setup.md) demo kodunu kullanmaz. Geçişte alt alan adlarının DNS kayıtları Vercel'den sunucuya çevrilir.
