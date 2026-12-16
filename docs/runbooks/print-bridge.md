# Yazdırma Köprüsü Kurulumu (`docs/runbooks/print-bridge.md`)

Köprü, fiş yazıcılarıyla aynı yerel ağda sürekli açık duran bir bilgisayarda çalışır. Gelen bağlantı veya port yönlendirme gerektirmez.

## 1. Hazırlık

1. Her yazıcıya modemden sabit (rezerve) bir yerel IP verin.
2. Yönetim panelinde **Yazıcılar > Köprü Ekle** ile köprüyü oluşturun ve gösterilen anahtarı kopyalayın. Anahtar bir daha gösterilmez.
3. Yazıcıları ekleyin ve hangi fişleri basacaklarını seçin.

## 2. Çalıştırma

Anahtarı komut satırına, betiğe veya Git'e yazmayın. Yalnızca yöneticinin okuyabildiği bir ortam dosyasında tutun:

```text
PRINT_BRIDGE_API_URL=https://<api-adresi>
PRINT_BRIDGE_TOKEN=<panelden-alınan-anahtar>
```

Docker ile:

```bash
docker build -f deploy/docker/Dockerfile.print-bridge -t restaurant-order-print-bridge .
docker run -d --name print-bridge --restart unless-stopped --env-file print-bridge.env restaurant-order-print-bridge
```

Docker olmadan, .NET 10 çalışma zamanıyla:

```bash
dotnet publish apps/print-bridge/RestaurantOrder.PrintBridge.csproj -c Release -o print-bridge
dotnet print-bridge/RestaurantOrder.PrintBridge.dll
```

## 3. Doğrulama

Panelde köprünün **Bağlı** göründüğünü doğrulayın ve her yazıcı için **Test Baskısı** alın. Türkçe harfler bozuksa yazıcının karakter tablosunu değiştirin.

## 4. Sorun Giderme

| Belirti | Yapılacak |
| :--- | :--- |
| Köprü "Bağlı değil" | Bilgisayarın açık ve internete bağlı olduğunu, programın çalıştığını denetleyin. |
| Günlükte "anahtarı geçersiz" | Köprü panelden kaldırılmış. Yeni köprü ekleyip anahtarı değiştirin. |
| "Yazıcıya ulaşılamıyor" | Yazıcının açık ve IP adresinin panelde yazanla aynı olduğunu denetleyin. |
| Bilgisayar çalındı veya değişti | Panelden köprüyü kaldırın; anahtarı anında geçersiz olur. |

## 5. Geri Alma

Yeni sürüm sorun çıkarırsa önceki imajı aynı anahtarla yeniden başlatın; kuyruk sunucuda olduğu için iş kaybolmaz. Yazdırmayı tamamen kapatmak için yazıcıları panelden devre dışı bırakın; siparişler ve KDS çalışmaya devam eder.
