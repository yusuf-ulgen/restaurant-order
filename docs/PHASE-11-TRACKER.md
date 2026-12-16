# Faz 11 Takip Belgesi: Mutfak ve Bar KDS (`docs/PHASE-11-TRACKER.md`)

[Issue #29](https://github.com/yusuf-ulgen/restaurant-order/issues/29), dal `feat/phase-11-kds`, taban `main` `fab915c`.

## 1. Tasarım

- **Fiş bölme:** Müşteri ve personel siparişi oluşturulurken aynı veritabanı işleminde istasyon başına bir `StationTicket` yazılır. İstasyonu atanmamış kalemler ve `Other` türü istasyonlar **mutfak** kuyruğuna düşer; aksi halde hiçbir ekranda görünmezlerdi.
- **Tek durum kaynağı:** Kalem durumu `OrderItem.Status` değeridir; fiş durumu (`Queued → Acknowledged → Ready → Completed`, `Cancelled`) ondan türetilir. Ayrı bir `TicketItem` tablosu yoktur. Masa bilgisi siparişten okunur; taşıma ve birleştirme fişi bayatlatmaz.
- **Eşzamanlılık:** Her KDS ve servis geçişi sipariş satırını `FOR UPDATE` ile kilitler. `If-Match` fişin kendi belirtecidir ve yalnızca o fişin kalemleri değişince yenilenir; mutfak ve bar aynı siparişte birbirini çakışmaya düşürmez.
- **Servis teslimi:** Önkoşul, kalemin kilit altında hâlâ `Ready` olmasıdır (değilse 409). Sipariş belirteci isteğe bağlıdır; zorunlu olsaydı başka istasyonun ilerlemesi garsonu gereksiz yere reddederdi.
- **Migrasyon:** `AddStationTickets` yalnızca ekler (genişlet). Fiş tablosundan önce verilmiş açık siparişler için fişleri doldurur. Blue/Green geçişi sırasında eski yuvanın açtığı siparişler fişsiz kalır; migrasyondaki `INSERT ... ON CONFLICT DO NOTHING` ifadesi geçişten sonra bir kez daha çalıştırılmalıdır.

## 2. API

| Uç | Yetki |
| :--- | :--- |
| `GET /api/v1/kds/branches/{branchId}/tickets?queue=kitchen\|bar&view=active\|completed` | `kds.kitchen.view` / `kds.bar.view` |
| `POST .../tickets/{ticketId}/acknowledge`, `.../ready` (isteğe bağlı `itemId`) | `kds.ticket.update` (kendi kuyruğu) |
| `POST .../tickets/{ticketId}/recall` (isteğe bağlı `itemId`) | `kds.ticket.recall` (kendi kuyruğu) |
| `GET /api/v1/kds/branches/{branchId}/stock-items?queue=...` | Kuyruk görüntüleme; değişiklik mevcut `quick-86` / `restock` uçlarıyla |
| `POST /api/v1/floor/branches/{branchId}/sessions/{sessionId}/orders/{orderId}/items/{itemId}/serve` | `orders.items.serve` (yeni) |

Hiçbir uçtan çağrılmayan `IOrderLifecycleService` kaldırıldı; yerini yukarıdaki uçlar aldı (R15).

## 3. Kabul Ölçütleri ve Kanıt

| Ölçüt | Kanıt |
| :--- | :--- |
| Atomik fiş bölme, kalem kaybı yok, tekrar gönderimde çift fiş yok | `KdsIntegrationTests`, `StationTicketTests` |
| Kuyruk, şube, işletme ve rol yalıtımı; RLS | `KdsIntegrationTests` (401/403/404, çalışma zamanı rolü), E2E |
| Kabul, hazır, geri çağırma, servis ve denetim/outbox | `KdsIntegrationTests`, E2E |
| Yarışlar: mutfak–bar, iki ekran, iptal–kabul | `KdsIntegrationTests` (gerçek PostgreSQL) |
| İptal ve masa taşıma fişe yansır | `KdsIntegrationTests`, E2E (canlı iptal) |
| Geriye dönük doldurma | `StationTicketMigrationIntegrationTests` |
| Zamanlayıcı sınırları, çevrimdışı uyarı, 409 akışı, 86 | `apps/operations-web/src/kds/__tests__/kds-view.test.tsx` |
| Müşteri → mutfak/bar → garson tam akışı, 320 px | `tests/e2e/tests/kds-operations.spec.ts` |

## 4. Bu Fazda Düzeltilen Mevcut Hatalar

- Garson ekranındaki sessize alma düğmesi, sesi çalan ayrı kanca örneğini etkilemiyordu; ses artık ortak kayda bakar.
- Garsonda her canlı olay ses çalıyordu. Artık yalnızca yeni sipariş, servis çağrısı ve hazır fiş seslidir.
- Masa taşıma/birleştirme olayları istasyonlara iletilmiyordu.

## 5. Bilinen Sınırlar ve Onay Bekleyenler

- **Onay gerekli:** KDS'in `operations-web` içinde olması ([ADR-0013](./adr/0013-kds-application-placement.md), `PROPOSED`) ve `orders.items.serve` yetkisinin yalnızca **Garson** ile **Şube Müdürü** rollerine verilmesi.
- Kartta garson adı gösterilmez; sipariş kaydı siparişi veren personeli ve kullanıcı kaydı görünen adı taşımıyor (R18).
- Oturumu kapatılmış siparişlerin fişleri kuyrukta kalır. Bekleyen yemeği gizlemek yerine görünür bırakmak seçildi (R19).
- İstasyonu atanmamış ürün mutfakta görünür, ancak 86 listesinde yer almaz: katalog `quick-86` uçları mutfak/bar rolüne istasyonsuz ürünü yasaklar.
- E2E'de terminal eşleştirme ve PIN uçları taklit edilir (bkz. [Faz 10 takibi](./PHASE-10-TRACKER.md) 9.3).
