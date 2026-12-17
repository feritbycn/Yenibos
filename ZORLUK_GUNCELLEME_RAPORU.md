# Bus Puzzle Deluxe — Zorluk dengesi ve VIP 5
## Değişiklikler
- 1–3 öğretici bölüm içeriği korunmuştur. 4. seviyeden itibaren araç sayısı ve otobüslerin çıkış bağımlılığı artar.
- 21. seviyeden itibaren toplam araç sayısı 2/3 aşamaya bölünür; her aşamaya en fazla 22 araç yerleştirilir. 101+ deterministik olarak üretilir ve oynanabilir sıra motorla kontrol edilir.
- Her 5. bölüm meydan okuma. 11+ normalde iki, 25+ beşin katlarında bir yolcu penceresi; park yerleri seçilen kademe ve meydan okumaya göre 2–4 açık yer.
- VIP, 5. seviyede açılır. İlk stok hakkı, reklam, jeton fiyatı (100), özel park ve mevcut VIP hareketleri korunmuştur. Önceden 5. seviyeden önce kayıp penceresinde görünebilen VIP kurtarma seçeneği kilide uyar.
- Ödüllü ek park ve geri alma mevcut üç kurtarma hakkına birlikte sayılır; başarıyla gösterilmeyen geçiş reklamı sayaç sıfırlamaz. VIP ücret/reklam kodu, Android paket kimliği ve kayıt anahtarı değişmedi.
- Mevcut oyuncu kayıtları, kalıcı park hakları ve sahip olunan ürünleri değiştiren bir göç/reset yapılmadı.

## Örnek bölüm yapısı
| Bölüm | Toplam araç | Aşama | Temel park | Yolcu penceresi |
|---:|---:|---:|---:|---:|
| 4 | 10 | 1 | 4 | 3 |
| 5 | 11 | 1 | 3 | 3 |
| 10 | 16 | 1 | 3 | 3 |
| 20 | 22 | 1 | 3 | 2 |
| 40 | 30 | 2 | 3 | 1 |
| 60 | 36 | 2 | 3 | 1 |
| 80 | 39 | 2 | 2 | 1 |
| 100 | 45 | 3 | 2 | 1 |

## Kontroller
- npm test: orijinal motor paketi 50/50 başarılı.
- Ek geometri/denge testi: 100 hazır bölüm + 101, 105, 110, 130, 500, 100000; 196 aşamanın tümünde geçerli araç sayısı, çakışmasız konum, park kapasitesi, kuyruk penceresi ve reklamsız çözüm doğrulandı. 100 hazır bölüm toplam 181 aşamadır.
- npm run build: başarılı, www/dist/main.js güncel.
- Başsız Chromium/WebGL, 432×960: 4, 5, 20, 80, 100 seviyelerinde açılış/3B tahta, temel park ve VIP kilidi kontrol edildi; JavaScript sayfa hatası bulunmadı. Reklam SDK'sı ve satın alma canlı Android cihazda sınanmadı.
- APK/AAB derlenmedi; GitHub Actions iş akışı mevcut. Play güncellemesinde mevcut imzayı ve yayınlanmış sürümden büyük versionCode kullanın.

## Bağımsız basit strateji simülasyonu
Aşama başına 60 deneme; anlık binen yolcuyu ve park yerini boşaltan hamleyi tercih eder; yardımcı hak, ek park, reklam ve VIP kullanmaz. Çok aşamalı seviye tahmini aşama başarılarının çarpımıdır. Bunlar insan oyuncu telemetrisi değildir.
| Bölüm | Tahmini başarı |
|---:|---:|
| 4 | %72 |
| 5 | %50 |
| 6 | %88 |
| 8 | %98 |
| 10 | %60 |
| 15 | %52 |
| 20 | %37 |
| 25 | %27 |
| 30 | %37 |
| 50 | %14 |
| 75 | %29 |
| 100 | %12 |
Gerçek oyuncu deneme ve elde tutma istatistiğine göre denge yeniden ayarlanabilir. Bazı normal seviyeler kasıtlı olarak daha rahat nefes alma bölümleridir. Tüm çözümler kesinlikle reklamsız mümkündür; gerçek kazanma oranları garanti edilmez.
