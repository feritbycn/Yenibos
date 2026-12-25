# 3D Bus Puzzle Deluxe

Özgün bir 3D otobüs/yolcu bulmaca oyunu. **Three.js** (3D) + **Capacitor** (Android sarmalayıcı).
Referans görsellerdeki oyun türünden esinlenilmiştir; modeller, arayüz, seviyeler ve sesler sıfırdan, özgün yazılmıştır.

## Zorluk ve VIP (v9)
- **Bölümler:** 1–5 ısınma, 6'dan itibaren strateji. 10, 15, 20… özel zor bölüm (ek jeton ödülü, gizli "?" araçlar, 2–3 tünel); 20, 40, 60… iki aşamalı. Ölçümler: `ZORLUK_RAPORU.md`.
- **Hedefler:** `targetFor(n)`; **yerleşim/bant/senaryo:** `levelParams(n)` ve `SCENARIOS` (`src/levelgen.js`). Değiştirince `npm run levels`. Hedef dışında kalan, çözülemeyen ya da çözücü bütçesi dolan bölüm asla kabul edilmez.
- **Bant kapasitesi:** `stage.cap` (176 → 132 → 126 → 120 → 108 → 96). Motor, çözücü ve sahne aynı değeri kullanır.
- **120'den sonrası:** aynı üretici `src/levelworker.js` içinde arka planda çalışır; hazır değilse 50–120 arası doğrulanmış bir bölümün ayna/renk eşdeğeri oynanır.
- **VIP:** pist 1. seviyeden itibaren görünür, 6'da açılır. İki kullanım: aracı kurtar / ekstra VIP araç (bölüm başına 1, `VIP_EXTRA_PER_LEVEL`). Ekstra araç, aynı renkten bir aracın kalan koltuklarını devralır; o araç sistemden çıkar. İlk hak 6. seviyede bir kez verilir (`gifts.vip6`).
- **Geri Al:** son 12 hamle; VIP, Çağır, Karıştır veya kurtarma kullanılınca geçmiş silinir.
- **Reklam:** ilk 5 bölümde hiç yok (`ADS_START_LEVEL`). Geçiş reklamı yalnızca 6+ bölüm sonlarında.
- Rapor: `node tools/report.mjs eski-levels.json > ZORLUK_RAPORU.md`

## Oynanış (v8: dönen bant)
- **Dönen bant:** Yüzlerce yolcu kapalı bir bantta (44 sıra × 4 şerit) koşar. Kapının önünden geçerken, rengi park etmiş bir araçla eşleşen yolcu iner ve araca atlar.
- **Kuyruklar:** Bantta açılan boşluklar önce soldaki, o bitince sağdaki kuyruktan dolar.
- **Araçlar:** Otomobil 32, minibüs 48, otobüs 64 koltuk. Önü açık araca dokun; park yerine gelir, dolunca gider ve yer açılır.
- **Tüneller:** Üstündeki sayı kadar araç saklar; kenarının rengi sıradaki aracın rengidir.
- **Park yeri:** 4 açık + 3 kilitli. Hepsi dolu ve kimse binemiyorsa kaybedilir. "Devam Et" (reklam/200 jeton) 2 aracı kalan yolcularıyla doldurup gönderir.
- **Güçler:** İpucu (baştan açık), Çağır (Sv 4), Geri Al (Sv 6), Karıştır (Sv 6: yolcuları yeniden dizer), VIP (Sv 6: araç bandın ortasındaki piste iner, rengini her yerden toplar). **x1/x3** hız düğmesi ücretsizdir.
- **Tepkiler:** bekleyen/dolan/çarpan araçlarda emoji balonları, art arda dolumda "Güzel!…Efsane!", konfeti, titreşim, dolduça tizleşen biniş sesi, müzik. Müzik ve ekran sarsıntısı Ayarlar'dan kapatılır.
- 120 hazır seviye (hepsi motorda oynatılarak doğrulanır), sonrası cihazda üretilir. Her 5. seviye zordur. Eski kayıtlar korunur; oyuncu kaldığı seviye numarasından yeni oynanışla devam eder.

Ayarlar: araç koltukları `VEHICLES`, bant boyu `RING_ROWS`, güç açılışları `UNLOCKS` (`src/config.js`); bant hızı `BELT_V` (`src/scene.js`); zorluk `levelParams` (`src/levelgen.js`, sonra `npm run levels`).

## Geçici / kalıcı park yeri
- **Reklamla ek park yeri = yalnızca o seviye için geçici.** Her bölüm başlangıcında sıfırlanır (oyun kapatılıp açılınca, menüye dönünce, yeniden başlatınca, bölüm geçince).
- **Kalıcı park yeri = jetonla satın alınır** (`perm.slots`, en fazla 3), kayıt dosyasında kalıcıdır.
- Reklam ödülü yalnızca reklam **gerçekten tamamlanınca** verilir; ödül jetonu bir kez kullanılır.

## Komutlar
```bash
npm install
npm test            # motor + seviye testleri (tarayıcısız)
npm run build       # src/ → www/dist/main.js
npm run serve       # http://localhost:8080 (önce build)
npm run levels      # seviyeleri yeniden üret + çözücüyle doğrula (src/levels.json)
```
Tarayıcı testi (Playwright gerekir): `npm run build && npm run e2e` (yol için `PLAYWRIGHT`, `CHROME` ortam değişkenleri).
Test kısayolu: `index.html?start=18` doğrudan 18. seviyeyi açar.

## Android APK üretme
Gereksinimler: Node 18+, JDK 17, Android Studio (veya Android SDK + `ANDROID_HOME`).
```bash
npm install
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug        # → android/app/build/outputs/apk/debug/app-debug.apk
# ya da: npx cap open android   (Android Studio'da Build > Build APK)
```
Yayın (release) için Android Studio'da **Build > Generate Signed Bundle / APK** ile kendi keystore'unla imzala. Uygulama kimliği: `capacitor.config.json` → `appId` (kendi paketinle değiştir). Dikey yönelim `AndroidManifest.xml`'de kilitlidir.

### GitHub ile APK (bilgisayarında Android kurmadan)
1. Projeyi GitHub'a yükle (`main` dalı). 2. Repo → **Actions → Android APK → Run workflow** (push'ta da otomatik çalışır).
3. İş bitince sayfanın altındaki **Artifacts → bus-puzzle-deluxe-debug-apk** dosyasını indir, zip'ten `app-debug.apk` çıkar, telefona kur. Debug imzalıdır; Play Store için release imzası gerekir.
Workflow üç dosya üretir: `app-debug.apk`, `app-release.apk` ve `app-release.aab`. Repo **Settings → Secrets → Actions** içine `KEYSTORE_BASE64`, `KEYSTORE_PASSWORD`, `KEY_ALIAS`, `KEY_PASSWORD` eklersen kendi anahtarınla imzalar. Eklemezsen her çalıştırmada rastgele bir TEST anahtarı üretilir: APK telefona kurulur ama **Play Store'a yüklenecek AAB için kendi kalıcı anahtarın şart** (aynı anahtarla güncelleme yapılır).
Not: bu workflow burada çalıştırılamadı; ilk çalıştırmada hata verirse Actions log'unu paylaş.

## Gerçek parayla jeton (Google Play Faturalandırma)
Mağaza → **Jeton** sekmesinde 4 paket vardır (`src/config.js` → `IAP`). **Varsayılan `IAP.mode = 'off'`: satın alma kapalıdır, hiçbir şekilde jeton verilmez.** Açmak için:
1. Play Console'da uygulamayı oluştur, 4 adet **tüketilebilir (managed) ürün** ekle: `coins_500`, `coins_1300`, `coins_3500`, `coins_9000`.
2. `npm i @capgo/native-purchases && npx cap sync android` (ya da başka bir Capacitor faturalandırma eklentisi; `src/iap.js` içindeki çağrıyı eklentine göre uyarla).
3. `IAP.mode = 'play'` yap, yeniden derle, Play Console'dan **iç test** kanalıyla dene.
`src/iap.js` bu eklenti için yazıldı fakat **hiç denenmedi**; üründe tüketme (consume) ve sunucu tarafı makbuz doğrulaması eklenmelidir. Fiyatlar Play'den gelir; oyun fiyat uydurmaz.

## Reklam (AdMob) entegrasyonu
Varsayılan mod `test`: ekranda "TEST REKLAMI" yazan, 3 sn'lik sahte bir geliştirme reklamı gösterilir; **gerçek reklam değildir**.
Gerçek reklam için:
1. `npm i @capacitor-community/admob` ve `npx cap sync android`.
2. `android/app/src/main/AndroidManifest.xml` içine AdMob `APPLICATION_ID` meta-data ekle (eklentinin README'sine bak).
3. `src/config.js` → `ADS.mode = 'admob'`, `ADS.admob.rewardedUnitAndroid` değerine kendi ödüllü reklam birimi kimliğini yaz (varsayılan Google test kimliğidir).
4. Yeniden `npm run build && npx cap sync android`.
`src/ads.js` bu eklenti arayüzüne göre yazıldı ama **gerçek cihazda test edilemedi**; ilk denemede cihazda doğrula. Eklenti yoksa ödül **verilmez** (sahte ödül yok). `ADS.mode = 'off'` reklamsız kurulumdur.

## Proje yapısı
```
src/engine.js     saf oyun motoru (bant, kuyruk, park, tünel)
src/solver.js     çözücü + oyuncu benzetimi (doğrulama, zorluk)
src/levelgen.js   ters-inşa seviye üretici   | src/levels.json: 120 doğrulanmış seviye
src/scene.js      3D sahne, bant, araç hareketleri, emoji balonları, dokunma
src/vehicles.js   araç ve tünel modelleri    | src/crowd.js: tek çizimle yüzlerce yolcu
src/audio.js      sentezlenen sesler + müzik
src/game.js       akış, HUD, güçler, ekonomi, reklam
src/ui.js, tutorial.js, economy.js, save.js, ads.js, fx.js, preview.js
tools/            build, serve, level üretimi, testler
android/          Capacitor Android projesi
```
> Aşağıdaki v3–v7 notları **tarihçedir**; oynanışla ilgili maddelerin yerini yukarıdaki v8 aldı. Sunucu, reklam, bildirim ve satın alma bölümleri geçerlidir.

## Yeni özellikler (v3)
- Bekleme alanı: cam korkuluklu platform, yeşil animasyonlu "ÇIKIŞ" kapısı. Taksi (4 koltuk). Kesin kapasite: her renkte koltuk = yolcu, boş otobüs yok.
- VIP: reklamla ya da 800 altınla. Kayıpta geri alma yalnızca ödüllü reklamla, seviye başına en çok 3 kez, sonra yeniden başlama.
- Açılış (splash) animasyonu, biniş/dolu otobüs efektleri, son park yerinde kırmızı alarm, hamleye göre 3/2/1 yıldız.
- Haftalık giriş sandığı, haftalık sıralama (altyapı), saat hilesine karşı korumalı zaman (Clock).

## Sunucu altyapısı
`src/config.js` içinde `BACKEND.mode`: `'local'` (varsayılan, sunucusuz) | `'http'` | `'off'`.
Referans sunucu (bağımlılıksız Node): `ADMIN_KEY=gizli PORT=8787 DATA_FILE=server/data.json node server/server.mjs`
Admin paneli: `/admin` (`x-admin-key`): kullanıcı listesi, altın/güçlendirici/eşya ekleme, yasaklama, haftayı kapatma.
API: `/v1/auth/guest`, `/v1/time`, `/v1/me`, `/v1/daily/claim`, `/v1/scores`, `/v1/leaderboard/weekly`, `/v1/inbox`, `/v1/inbox/:id/claim`.
Haftalık ödüller 1./2./3. için 500/300/150 altın (config'den değişir), gelen kutusuna düşer.
Saat hilesi: http modunda gün/hafta sunucu saatine göredir (gerçek koruma). Çevrimdışıda geri saat alma algılanır; ileri atlama çevrimdışı algılanamaz.

Testler: `npm test`, `node tools/test-server.mjs`, `node tools/e2e.mjs`.

## v4 değişiklikleri
- **VIP artık bir haktır**: VIP düğmesine dokun, tahtadaki istediğin otobüsü seç; yolu açıksa sürerek, kapalıysa kanatlanıp uçarak VIP alanına gelir ve kendi rengindeki yolcuları kuyruğun her yerinden alır (önce öndekiler, dolmazsa arkadakiler). İlk hak hediye; sonrası reklamla ya da 100 jetonla (`VIP_CALL_PRICE`). Jeton yetmezse jeton mağazasına yönlendirir. Seviyelerde altın VIP otobüs yoktur; kapasite birebir kalır (boş bekleyen otobüs olmaz).
- **Karıştır** hakkı: kalan otobüslerin yerlerini yeniden dizer, sonuç çözülebilirlik için çözücüyle doğrulanır.
- **Paketler** (mağaza → Paketler): jetonla alınan güç paketleri (`PACKS`, `src/config.js`). Gerçek para satın alma kapalıdır.
- **Hata düzeltmesi**: reklamla/geri alma ile konum yüklendiğinde park etmiş otobüsler "varmamış" sayılıp yolcu almıyordu; düzeltildi (e2e4 testi bu hatayı yeniden üretir ve doğrular).
- Otobüs tasarım çeşitliliği: varsayılan stilde boyuna göre minibüs, van, şehir otobüsü, konfor otobüsü ve taksi karışık gelir. Satın alınabilir yeni stiller: Ekspres, Panoramik Turist, Yarış (kart görselleri `www/img/`).
- Yeni logo ve açılış görseli (`www/splash.jpg`, Android ikonları), gerçek ilerleyen yükleme çubuğu.

## v5: Beklemeden biniş, reklam akışı, bildirimler

- **Biniş:** Sırası gelen yolcu, rengi uyan park etmiş otobüs varsa; başka yolcunun binişini, ya da bir otobüsün kalkışını beklemez (`scene.director`). Kalkış da yürüyen yolcuları beklemez.
- **Seviye sonu:** "Video izle: 2x kazan" birincil/önerilen düğmedir; ödül yalnızca reklam gerçekten bitince verilir.
- **Zorunlu reklam:** 4. seviyeden sonra her 4–5 seviyede bir (ödülsüz, `INTERSTITIAL` ayarı), en az 2 dk arayla; 2x video izlenen seviyede ve reklamsız alınmışsa atlanır. Test modunda açıkça "TEST REKLAMI" etiketlidir; AdMob modunda Google test interstitial kimliği kullanılır (yayında kendi kimliğini yaz).
- **Reklamsız teklifi:** Yalnızca gerçek satın alma (Play Faturalandırma) hazırsa, en erken 8. seviyeden sonra, en az 10 seviye ve 1 gün arayla, en çok 5 kez gösterilir. `remove_ads` ürünü Play Console'da tek seferlik ürün olarak tanımlanmalıdır. Satın alma sonucu gelmeden reklam kapanmaz.
- **Bildirimler:** `@capacitor/local-notifications`. 2. seviyeden sonra bir kez nazik izin sorusu; Ayarlar'dan açılıp kapanır. Uygulama arka plana gidince plan yenilenir: günlük ödül hatırlatması (ödül alınmadıysa bugün, yoksa yarın 19:30) ve 3/7/14 gün sonra 12:00'de davet bildirimleri. Oyuna girince eski plan yenilenir.

**Gerçek cihazda test edilmedi:** bildirimlerin gelmesi, gerçek AdMob geçiş reklamı, gerçek reklamsız satın alma. Bunlar sahte eklentilerle mantık düzeyinde test edildi (`tools/e2e5.mjs`, `tools/test-notifyplan.mjs`).


## v7: Sınırsız hamle, renk karıştırma, ikmal, çark, zor seviye teklifi, premium
- **Hamle sınırı kaldırıldı** (tüm seviyelerde; süre sınırı da yok). 0 hamle penceresi ve "ek hamle" satışı kaldırıldı. Engelli otobüse dokunmak artık hamle yemez; hamle sayısı yalnızca yıldız hesabında istatistik olarak kullanılır. Premium hamle satmaz.
- **Karıştır = renk karıştırma**: menü başlığı "Araçların Renklerini Karıştır". Hak varsa hak, yoksa 100 jeton (`PRICES.shuffle`) ya da ödüllü reklam (reklam başarılıysa 1 hak verilir ve kullanılır; iptal/hata → hiçbir şey olmaz). Kalan otobüslerin ve kalan yolcuların renkleri **aynı birebir eşlemeyle** değişir (aynı eski renk hep aynı yeni renge gider, iki renk birleşmez, hiçbir renk kendisine eşlenmez). Konum, yön, boyut, koltuk değişmez; eşleme eşyapı olduğu için çözülebilirlik değişmez (testte çözücüyle doğrulandı).
  - **Dürüst not**: eşleme eşyapılı olduğundan bu özellik bulmacayı kolaylaştırmaz, yalnızca görünümü/renk ayırt etmeyi değiştirir. Eski "otobüs yerlerini karıştır" davranışı kaldırıldı (belirtim konum değişmesin diyor).
- **Günlük ikmal** (Günlük ekranı → İkmal sekmesi): 15 (ücretsiz) / 20 / 50 / 70 / 100 jeton (`SUPPLY`), sırayla açılır, her ödül günde bir kez, aralarında 10 dk gerçek zamanlı bekleme; reklamlılar 🎬 ile işaretli. Zaman güvenilir saatten (`Clock`) gelir.
- **Şanslı çark** (Günlük → Çark): ödül tablosu `WHEEL` (30/60/150/500 jeton, VIP, Karıştır, Çağır hakkı; ağırlıklar yapılandırılabilir). Günde 1 ücretsiz + reklamla en çok 3 çevirme. Sonuç çevirmeden önce `crypto.getRandomValues` ile belirlenir, ödül verilir ve kaydedilir; çark o sonuca durur. **Sunucu kontrollü DEĞİL** (sunucu yok); yerel güvenilir mantık.
- **Zor seviye teklifi**: puan = 2×başarısız deneme + süre/2 (en çok 5) + 2×kurtarma + zor kademe(1). Puan ≥ 4 ve en az 1 kayıp varsa "Zorluğu aşmaya hazır mısın?" (2 renk karıştırma + 2 VIP + 2 çağırma, 300 jeton; ya da reklamla 1 VIP; "Şimdilik geç"). Sıklık sınırı: aynı seviyede bir kez, 20 dk bekleme, günde en çok 3. Teklif jetonla alınır (gerçek para değil).
- **Premium** (Mağaza → Premium): Reklamsız, Özel VIP Tasarımları, Günlük Ek Ödül (+25), Premium Güç Paketi. Fiyatı koda yazılmaz (mağaza gösterir). Mağaza bağlı değilken düğmeler kapalıdır ve hiçbir şey verilmez; işlem kimliği tekrarı çift ödül vermez; "Satın alımları geri yükle" vardır. **Gerçek Google Play ile test EDİLMEDİ** (sahte mağaza eklentisiyle test edildi).
- **Hata düzeltmesi**: 76–100. seviyelerde oyunda bulunmayan 8. bir renk üretiliyordu; 7 renge indirildi ve bu seviyeler yeniden üretildi (1–75 değişmedi).


## v7.1: Gerçek AdMob bağlantısı
- Eklenti: `@capacitor-community/admob` (^6.2). Uygulama kimliği `AndroidManifest.xml` içinde, reklam birimleri `src/config.js` içinde (ödüllü + geçiş).
- Telefonda (yerel uygulama + eklenti) gerçek AdMob, tarayıcıda/testlerde etiketli sahte reklam kullanılır.
- **debug APK** Google'ın test reklam birimlerini kullanır (`android/app/src/debug/assets/public/adenv.json`); **release APK/AAB** gerçek birimleri kullanır. Kendi release reklamına tıklama: hesabın kapanmasına yol açabilir.
- Ödül yalnızca AdMob "ödül kazanıldı" olayı gelirse verilir; kapatma/yükleme hatasında verilmez.
- **Gerçek cihazda test EDİLMEDİ.** Yeni AdMob hesabında ilk saatlerde/günlerde reklam dolmayabilir (hata → ödül yok).
