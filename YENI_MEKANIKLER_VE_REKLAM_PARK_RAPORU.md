# Bus Puzzle Deluxe – 5 mekanik ve geçici reklamlı park güncellemesi

## Oynanış
- 6. seviyeden itibaren kilitli otobüs: AÇ ve kilit üzerindeki eşleşen numara bağlantıyı gösterir. Açıcı otobüs tahtadan ayrılmadan kilitli otobüse normal hamle yapılamaz.
- 10. seviyeden itibaren gizemli otobüs: gri gövde ve soru işareti. İşaretlenen engel çıkınca gerçek renk görünür.
- 15. seviyeden itibaren tünel: siyah/sarı tünel bölmesi, eşleşen T işaretli otobüs çıkınca yeni otobüsü ortaya çıkarır. Tünel hücreleri önceden rezerve edilir; çakışmalar önlenir.
- 20. seviyeden itibaren renkli park: rengi hem zeminde hem etikette gösterilir. Yalnızca aynı renk aracı kabul eder, uygun renkli yer önceliklidir.
- 25. seviyeden itibaren anahtar: anahtar işaretli otobüs çıktığında aynı numaralı kilit çözülür.
- Mekanikler bölümün düzenine göre birleştirilir. Renkli park yalnızca reklamsız çözümü doğrulanmış aşamalarda kullanılır.
- VIP 5. seviyede açılır; mevcut stok, 100 jeton fiyatı, ödüllü reklam ve özel VIP biniş kuralları değişmedi. Mevcut çağırma/VIP yardımları normal engelleri aşabilir. Renk karıştırma renkli parkı ve tünel araçlarını da birlikte dönüştürür; geri alma mekanikleri de geri alır.
- İlk 100 hazır seviyedeki 181 aşama ve ileride dinamik üretilen seviyeler gerçek motorla doğrulanır. Zorluk güncellemesindeki araç sayıları, yolcu pencereleri, park kapasitesi korunur. 20. seviyenin ilk aşamasının düzeni renkli parkın tanıtımı için yeniden üretildi.

## Ödüllü reklamla ek park yeri
- Doğrulanmış reklam karşılığında bir park yeri açılır; bölüm başına aynı oturumda en fazla 3 reklamlı park yeri. Yeterli kapalı yer yoksa daha az açılabilir.
- Aynı seviyenin çoklu aşamaları ve yeniden denemeleri boyunca açık kalır. Başka seviyeye geçildiğinde veya uygulama tamamen kapatılıp yeniden başlatıldığında silinir.
- Reklam tamamlanmadıysa ödül verilmez. Çoklu dokunuşla iki reklam açılması engellenir. Reklam sonucu başka bir seviyeye uygulanmaz.
- Reklamla açılan alanlar kayıt dosyasına yazılmaz. Jeton, envanter ve kalıcı premium park seçenekleri korunur.
- Eski kayıtlarda reklam/jeton/enkvanter ayrımı olmadığından eski sürümden geçişte yalnızca geçici park listesi bir defa temizlenir; kalıcı premium parklar ve oyuncu ilerlemesi sıfırlanmaz.

## Doğrulama
- Motorun 50 mevcut testi: 50 başarılı, 0 başarısız.
- 106 seviye / 196 aşama: reklamsız çözüm, geometri, park, yolcu binişi. Buna 100 hazır seviye ve 6 dinamik örnek dahildir.
- Yeni mekanik testleri: kilit, anahtar, gizem, tünel, renkli park; geri alma, renk karıştırma, VIP/Çağır etkileşimi ve kayıt dönüşümü.
- Mobil tarayıcıda 6/10/15/20/25/80 seviyeleri, tünel görünürlüğü, başarılı/iptal görev ödülü ve 3 park üst sınırı; uygulama oturumu yeniden başlatılınca parkların kapanması doğrulandı. Bu testte gerçek reklam yerine kontrollü ödül sonucu kullanıldı.
- Android APK/AAB ve gerçek AdMob reklamı bu ortamda çalıştırılıp test edilmedi; mevcut GitHub/Capacitor build iş akışı korunmuştur.
