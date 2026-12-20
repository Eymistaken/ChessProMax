# ChessProMax

**Sinematik satranç.** Aynı ekranda (dokunmatik akıllı tahta, telefon, tablet, dizüstü, masaüstü) iki kişi karşılıklı ya da Stockfish'e karşı klasik satranç oynanır; her hamle bir *chess edit* gibi oynatılır: kamera dalışları, ağır çekim, ışık huzmeleri, şok dalgaları, glitch, dev yazılar, bas düşüşleri ve müzik. Arkada çalışan hafif bir Stockfish modeli her hamlenin ne kadar ciddi olduğunu ölçer; efektlerin dozu buna göre ayarlanır.

![Ana menü](docs/screenshots/menu.jpg)

| | |
|---|---|
| ![Şah mat anı](docs/screenshots/checkmate.jpg) | ![Çatal](docs/screenshots/fork.jpg) |
| ![Terfi](docs/screenshots/promotion.jpg) | ![Maç özeti](docs/screenshots/review.jpg) |

## Oyna ve indir

**Tarayıcıda oyna:** https://chesspromaxx.netlify.app (kurulum yok; telefon, tablet ve bilgisayarda çalışır).

[Releases](../../releases) sayfasındaki dosyalar:

| Platform | Dosya | Not |
|---|---|---|
| Linux (Pardus, Debian, Ubuntu…) | `ChessProMax-<sürüm>-x86_64.AppImage` | `chmod +x` verip çalıştır |
| Windows 10/11 | `ChessProMax-<sürüm>-windows-x64-portable.exe` | Kurulum gerektirmeyen tek dosya |
| Windows (kurulum) | `ChessProMax-<sürüm>-windows-x64-setup.exe` | Eksikse WebView2'yi de kurar |
| Android 7+ | `ChessProMax-<sürüm>-android.apk` | "Bilinmeyen kaynaklar"a izin verip yükle |

```bash
chmod +x ChessProMax-*-x86_64.AppImage
./ChessProMax-*-x86_64.AppImage
```

- AppImage Debian 12 (glibc 2.36) üzerinde derlenir: **Pardus 23 / 25**, Debian 12+, Ubuntu 22.04+ ve daha yeni dağıtımlarda çalışır. Sistemde FUSE yoksa `--appimage-extract-and-run` ile aç.
- Android sürümü hep aynı anahtarla imzalanır, yeni sürümler eskisinin üzerine güncelleme olarak kurulur.
- **Güncellemeler kendiliğinden gelir (1.7.0'dan itibaren).** Linux ve Windows uygulaması yeni sürümü arka planda indirip kurar; oyun bir sonraki açılışta güncel sürümle başlar (Ayarlar → Güncellemeler'den kapatılabilir). Android uygulaması ana menüde yeni sürümü haber verir, **Güncelle**'ye bir dokunuş APK'yı indirip kurar. Masaüstü dosyaları imzalanır; imzası tutmayan bir indirme kurulmaz.
- Maçın ortasında çıkarsan, uygulamayı açtığında maç kaldığı yerden devam eder (saat sen dokunana kadar durur). Kayıtlar Linux'ta `~/.local/share/app.chesspromax.game/`, Windows'ta `%APPDATA%\app.chesspromax.game\`, web sürümünde tarayıcının yerel depolamasında tutulur.

## Neler var

- **Satrancın tüm kuralları:** rok, geçerken alma, terfi (seçici ile), şah mat, pat, üç kez tekrar, 50 hamle, yetersiz taş; süre bitince rakibin mat edecek taşı yoksa berabere.
- **Süreli ve süresiz modlar:** 1+0, 2+1, 3+0, 3+2, 5+0, 5+3, 10+0, 10+5, 15+10, 30+0, 30+20, özel süre ve süresiz. Fischer artışı, düşük süre uyarısı (kalp atışı, kırmızı titreşim).
- **Bilgisayara karşı:** cihazın içinde çalışan Stockfish 19, lichess'teki gibi 8 seviye (yaklaşık 800'den 2700'e). Beyaz, siyah ya da rastgele renk; siyahla oynarken tahta sana göre döner. Geri alma senin önceki hamlene döner, beraberlik teklifini Stockfish konuma bakarak kabul eder ya da reddeder.
- **ChatGPT modu (1.12.0, tamamen eğlence için):** Yeni maçta **ChatGPT** rakibi seçilir. Bu bir parodidir: gerçek ChatGPT değildir ve internete bağlanmaz; cihazdaki Stockfish, tahtayı yanlış hatırlayan bir dil modeli gibi oynamaya zorlanır. Maç düzgün bir açılışla başlar, birkaç hamle sonra kötüleşir (veziri erkenden "geliştirir", bedava taşları almaz, yasal hamlelerine itiraz eder), sonra kuralları unutur: atlar ışınlanır, piyonlar önündeki taşın üstünden atlar, alınan vezir geri gelir, olmayan kaleler köşeden gelir, kendi taşını alır, senin yerine hamle yapar, olmayan şahı ve matı ilan eder. Bu hamleler ezber numaralar değildir: rakibin kafasındaki tahta gerçeğinden giderek ayrılır, Stockfish o yanlış tahtadaki en iyi hamleyi bulur ve hamle gerçek tahtada oynanır. Her türün kendi animasyonu vardır (şimşekli ışınlanma, kanguru zıplaması, mor yarıktan düşen taş, ışık huzmesiyle dirilen vezir, senin taşını sürükleyen fare imleci). Sağ paneldeki sohbette (telefonda tahtanın altında) hamlelerini açıklar; itiraz ettiğinde **Bu hamle yasal** ya da **Geri alayım** diye cevap verilir. **Bağlam** göstergesi doldukça oyunu yanlış özetler ve tahtayı daha çok karıştırır. Her maçın açılışı, alışkanlıkları, ne zaman bozulduğu ve saçmalık karışımı farklıdır. Kural dışı hamleler hamle listesinde kırmızı dalgalı çizgiyle işaretlenir, maç özetinde sayılır ve highlight filminde kendi animasyonlarıyla oynar; geri alma, kaldığı yerden devam, analiz ve PGN çalışmaya devam eder.
- **Yüz yüze oyun:** telefon ya da tablet iki oyuncunun arasında masada dururken taşlar, yazılar, sinematik çekimler ve 3B tahta çekimleri sırası gelen oyuncuya döner. Dönüş, hamlenin bütün animasyonları ve değerlendirmesi bittikten sonra olur; bu sırada saat işlemez. Siyahın saat şeridi her zaman siyaha dönüktür. Android'de kendiliğinden açıktır, diğer cihazlarda Ayarlar'dan açılır. Yan yana oturulan akıllı tahtada kapalı kalır.
- **Dokunmatik:** dokun-dokun ya da sürükle-bırak; parmak altında taş biraz yukarı kalkar. Pardus ETAP gibi akıllı tahtalarda ve Linux uygulamasında da sürükleme taşı taşır, tahtayı kaydırmaz; dokunulan taş, gideceği kareye dokunana kadar seçili kalır.
- **Önceden hamle (premove):** bilgisayara karşı, rakip düşünürken ya da hamlesi daha oynanırken bir sonraki hamleni hazırlarsın; kareleri mavi yanar ve sıra sana geldiği anda oynanır. Rakibin hamlesinden sonra kurala uymuyorsa sessizce düşer. Sağ tık, boş kareye tıklamak ya da geri almak iptal eder; terfide otomatik vezir seçilir. Ayarlar'dan kapatılabilir.
- **Hamle geçmişinde gezinme:** ◀ ▶ düğmeleri, ← → tuşları, tahta üzerinde fare tekerleği ya da hamle listesinde bir hamleye tıklayarak eski konumlara bakılır. Yalnızca görüntü değişir, maç sürer: taşlar adım adım kayar, alınan taş geri gelir, oyuncu şeritlerindeki alınan taşlar ve hamlenin değerlendirme rozeti o ana göre gösterilir. Tahtaya tıklamak, ⏭ ya da yeni bir hamle canlı konuma döndürür. Maç bitince **Analiz** ile bütün maç tahtada gezilir.
- **Ok ve daire çizme (fare):** sağ tıkla bir kareye basıp bırakınca daire, başka kareye sürükleyince ok çizilir; at hamlesi okları L şeklinde kıvrılır. Shift ya da Ctrl kırmızı, Alt mavi, Shift+Alt sarı çizer. Aynı oku tekrar çizmek siler, başka renkle çizmek rengini değiştirir, tahtaya sol tıklamak hepsini temizler.
- **Hamle yargıcı (Stockfish 19 lite, WASM), ayarlanabilir güç:** Hafif, Dengeli, Güçlü ve Derin arasından seçilir; efektleri ve cümleleri seçen motorun ne kadar düşüneceğini belirler. kitap, muhteşem (!!), harika (!), en iyi, mükemmel, iyi, kusurlu (?!), hata (?), büyük hata (??), kaçırılan, zorunlu. Yanlış "muhteşem" ya da yanlış "büyük hata" vermemek için tutucu eşikler kullanılır.
- **Motif tespiti:** çatal, kraliyet ve aile çatalı, açmaz, şiş, açarak saldırı, açarak ve çifte şah, fedalar, boğma ve son sıra matı, terfi ve alt terfi, geçer piyon, kral yürüyüşü, ilk kan...
- **Efekt yönetmeni:** her hamleye 0–100 arası bir "drama" puanı verir. Sessiz hamleler temiz kalır, büyük anlar patlar. Her sahne kamera hareketi, renk derecelendirmesi, yazı stili, parçacık türü, ses ve taşın yok oluş biçimi (parçalanma, toz olma, yanma, fırlatma, kesilme...) havuzlarından rastgele kurulur; aynı motif nadiren iki kez aynı görünür.
- **Sinematik ara çekimler:** Büyük anlarda oyun tahtadan kopar: karanlıkta kenar ışığıyla dev taş yakın çekimi, yıldızlı uzayda gözleri parlayan at, kan kırmızısı ay önünde siyah siluet, beyaz manga sayfasında hız çizgileri ve taşın hareket sembolü (vezir için 8 yönlü kaos yıldızı), mor ışık huzmeleri altında neon sembol.
- **Eğik 3B tahta:** Tahta perspektifle geriye yatar: kırmızı ışıkta devrilen şah, sisli noir, siyah-beyaz tahtada camgöbeği neon hamle yolu, mor aura, mürekkep poster görünümü.
- **Her taşın bir hikâyesi var:** Taşlar oyun boyunca biyografi tutar (nereden geldi, kaç hamle yaptı, kimleri aldı, ne kadar bekledi). Büyük anlarda "CHAPTER IV" kartları bu hikâyeyi anlatır; intikam, ilk kan, son direniş, uyanış gibi anlar tanınır. Bir taşın ilk büyük anında oyun durur ve dövüş oyunu tarzında tanıtılır: "THE KNIGHT — THE DARK RIDER". Her taşın kendi personası, sembolü ve iniş imzası vardır.
- **İmza sahneler ve "flourish"ler:** 33 imza sahne: kırmızıya kesen ve şahı gördüğü çizgi boyunca içinden geçip ikiye bölen kale, sevdiği vezir için tahtayı aşan at, dolunay önünde gözleri yanan siluet, açan çiçeğin içinden çıkan taş, mor şimşek aurası, tahtanın etrafında dönen 3B kamera, kırmızı LED alarm tahtası, ekranı kırıp uzaya çıkan at, gün doğumunda düşen şah, kalp monitörü, VHS geri sarma, taç giyme ve daha fazlası. Orta büyüklükteki anlar kamera, ışık, renk, geçiş, kelime, yazı stili ve ses kitinden kurulan bir saniyelik "flourish"lerle oynanır (bir buçuk milyonu aşkın kombinasyon). Aynı efekt art arda gelmez: son oynananlar yasaklanır, eskiler yavaşça geri döner ve imza sahneler maçlar arasında da hatırlanır.
- **Gözler ve ışık:** Her taşın, taş setine göre ölçülmüş "gözleri" vardır (atın gözü, şahın taç lobları, kalenin pencereleri...). Gözler yandığında ışık gözlerden taşın yüzeyine düşer; parlayan kare de bir lamba gibi tahtaya yayılır ve taşı alttan aydınlatır.
- **Edit klasikleri:** kale fedasında "he.. SACRIFICED. THE ROOOOK!!!!!", siyaha kesip tek kelime ("BUT..."), patlamadan önce nefes tutma, üç sert zoom, el çizimi analiz okları ve daireleri, şaha kilitlenen nişangâh, "CHECKMATE" uyarı şeritleri, kelime kelime altyazılar, sarsılan değerlendirme çubuğu. Sinematik yazılar İngilizcedir.
- **Sesler ve müzik:** 159 CC0 ses efekti, imza sahneler için WebAudio ile üretilen 20 yeni ses (kılıç kesiği, kından çekilen bıçak, alt bas düşüşü, phonk inek zili, örs, lazer, EKG, VHS geri sarma, çan...) ve Kevin MacLeod'un 10 parçası (CC BY 4.0). Müzik maçın gerilimine göre sakin, gergin, yoğun ve epik arasında geçiş yapar. Büyük hatalarda plak durması, büyük anlarda bas düşüşü duyulur.
- **Maç sonu:** isabet yüzdeleri, sınıflandırma sayıları, değerlendirme grafiği, en dramatik anlardan otomatik **highlight** filmi, Stockfish analizi, rövanş, PGN kopyalama.
- **Maç sonu analizi (Stockfish'in 2 varyantı):** maç özetindeki **Analiz** düğmesi bitmiş maçı tahtada açar. Hangi hamleye gidilirse gidilsin Stockfish o konumdaki en iyi iki devamı değerlendirmeleriyle (beyazın gözünden, lichess gibi: +1.25, -0.40, #3) ve hamle numaralarıyla yazar, derinlik arttıkça günceller; iki devamın ilk hamleleri tahtada mavi oklarla gösterilir, değerlendirme çubuğu o konumu gösterir. Altında oyunda gerçekte oynanan hamle ve hamle yargıcının notu durur; Stockfish'in ilk tercihiyle aynıysa "en iyi hamle" yazar. Gezinme her zamanki gibidir (◀ ▶, ← →, fare tekerleği, hamle listesi). Analiz, hamle yargıcından ayrı kendi motorunda çalışır; telefonda dikey tutarken tahtanın altındaki alanda, yatayda sol sütunda, masaüstünde yan panelde, ayrıca telefonun **Menü** sayfasında görünür.
- **Şampiyonlar modu:** Dünya Şampiyonası maçlarından 30 kazanç konumu, Steinitz–Zukertort 1886'dan Carlsen–Nepomniachtchi 2021'e. Her konumda kazanan tarafın yerine geçip oyunu Stockfish'e karşı (1–8 seviye, süresiz ya da 3+2…15+10) kazanmaya çalışırsın. Konumlar, oyunu kazanan şampiyonun hamle sırasının geldiği ve sonuna kadar açıkça (Stockfish'e göre +3 ya da daha fazla) önde kaldığı ilk an olarak seçildi ve hepsi Stockfish ile derinlik 24'te yeniden doğrulandı. Liste kartlarında konumun küçük tahtası, kimle oynadığın, zorluk ve kazandıysan hangi seviyede kazandığın görünür. Maç sonunda şampiyonun gerçek oyunda nasıl kazandığı (hamleleriyle) gösterilir; **Tekrar dene** aynı konumu, **Sonraki konum** listedeki bir sonrakini açar.
- **Ayarlar:** efekt modu (Sade / Sinematik / Edit modu / Özel), yoğunluk ve sıklık kaydırıcıları, her efekt türü için ayrı anahtar, ışığa duyarlı mod, ses seviyeleri, 7 tahta teması, 8 taş seti (yılbaşında bir de Noel seti), Türkçe/İngilizce arayüz ve sinematik yazı dili, grafik kalitesi (otomatik kalite, akıllı tahtalarda FPS düşerse kendini kısar).
- **Yılbaşı modu (1 Aralık – 6 Ocak):** Bu tarihler arasında oyun kendiliğinden kışa girer, sezon bitince de kendiliğinden eski haline döner. Kar derinliği olan katmanlar halinde yağar: bir kısmı tahtanın arkasında, bir kısmı efektlerin önünde düşer; patlamalar ve şok dalgaları karı iter. Tahtada ince, yer yer kümelenmiş bir kar tabakası vardır. Kayan taş arkasında iz bırakıp karı kenarlara yığar, zıplayan taş indiği yerde karı savurur, büyük efektler karı tahtadan süpürür, yeni yağan kar izleri yavaş yavaş kapatır. Tutulup sürüklenen taş da karda iz açar; hızlı sürüklenince kar önüne ve yanlarına saçılır. Kar yağdıkça tahtadaki kar on dakika kadar kalınlaşmaya devam eder (en çok kenarlarda ve çerçevede), yeni oyunda da aynı kalınlıkta kalır. Patlamalar, kıvılcımlar, ışık sütunları, lazerler, yıldırımlar ve yanan kareler çevrelerindeki karı eritir; eriyen yer birkaç saniye ıslak görünür, sonra yavaşça yeniden karla kaplanır. Duran taşların tepesinde kar birikir, taş yürüyünce silkelenip düşer. Tahtanın çerçevesinde cam yılbaşı ampulleri ve çobanpüskülü, arkasında bir kış gecesi var; başlık ekranında çam dalından bir girlanda, başlığın altında bir ışık dizisi ve logoda kadife bir Noel Baba şapkası görünür. Menüdeki kar harflerin ve düğmelerin gerçek şekline oturur ve tepki verir: fare ya da parmak üzerinden geçince kar silinir (yavaş geçince önüne yığılır, hızlı geçince savrulur), tıklanan öğenin karı silkelenir, kaydırınca ya da tekerleği çevirince kar dökülür; düşen kar alttaki karın üstüne konar, sonra yeni yağan kar boşlukları yavaş yavaş kapatır. Sezon boyunca Noel taş seti (beyazlar Buz Krallığı, siyahlar Noel Baba ve arkadaşları) kendiliğinden seçilir, sezon bitince önceki taş setine dönülür; arada elle seçilen set olduğu gibi bırakılır. Altı yılbaşı imza sahnesi (hediye paketinden çıkan taş, ayın önünden geçen kızak, kar küresi, terfi eden taşın tepesine yıldız olduğu çam ağacı, buz kalıbına donan taş, gece yarısı geri sayımı ve havai fişekler), Kevin MacLeod'un üç Noel parçası, yılbaşı sesleri ve altyazıları da sezonla gelir. Grafik kalitesi kar tanesi sayısını, tahtadaki karın ayrıntısını ve ışıkları ayarlar; ışığa duyarlı mod ışıkları ve parıltıları sakinleştirir; parçacıklar kapalıyken kar yağmaz ama tahta karlı kalır. Sezon boyunca Ayarlar'ın en üstündeki **Yılbaşı modu** anahtarıyla tamamen kapatılıp yeniden açılabilir.
- **Şifresiz giriş (1.13.0)** Lichess hesabına bağlı Gmail veya diğer e-posta adresin için bağlantı iste. Bağlantıyı aynı tarayıcıda açtıktan sonra oyuna dönüp **Giriş yaptım, hesabımı bağla** seçeneğine dokun.
- **Lichess ile online (1.10.0):** menüdeki **Lichess** girişinden Lichess hesabınla giriş yapılır (şifre Lichess'in kendi sayfasına yazılır; Linux ve Windows uygulaması tarayıcıyı açar, Android ve site sayfayı yerinde açar; olmazsa Lichess'te oluşturulan kişisel anahtar yapıştırılır).
  - **Arkadaşını davet et:** kullanıcı adı yazarken öneri gelir, takip ettiklerin çevrimiçi işaretiyle listelenir. Süre (blitz, hızlı, klasik, süresiz ya da hamle başına 1/3/7 gün), renk ve puanlı/puansız seçilir. Davet bağlantısı kopyalanıp gönderilebilir. Reddedilirse Lichess'in verdiği sebep gösterilir.
  - **Rakip bul:** hızlı ya da klasik sürede (10+0 – 30+20) Lichess eşleştirir.
  - **Gelen davetler:** nerede olursan ol ekranın üstünde **Kabul / Reddet** kartı olarak, ayrıca **Davetler** sekmesinde görünür.
  - **Maçlarım:** Lichess'te süren maçların küçük tahtalarıyla listelenir, sıranın sende olduğu işaretlenir, dokununca açılır.
  - **Online maç:** saat Lichess sunucusunda işler, hamleler anında gider, önceden hamle rakibin hamlesi gelince oynanır, bağlantı koparsa kendiliğinden yeniden bağlanır. Geri alma ve beraberlik rakibe istek olarak gider, rakibin istekleri tahtanın üstünde çıkar; ikinci hamleden önce **Terk et** yerine **Maçı iptal et** görünür. Sohbet, üç kez tekrar/50 hamlede **Beraberlik iste**, rakip ayrılınca geri sayım ve **Galibiyeti al** vardır.
  - **Adil oyun:** maç sürerken motor kapalıdır. Hamle yorumu ve değerlendirme çubuğu yoktur; çatal, açmaz, şiş, asılı taş, tehdit ve feda gibi ileriyi gösteren taktik efektleri kapanır. Alma, şah, rok, terfi, mat ve taşların hikâyesi oynar; saatli maçta efektler kısa tutulur.
  - **Maç sonu:** sonuç Lichess'teki gibi yazılır; rövanş (renkler değişir, süre aynı), **Lichess'te aç**, highlight filmi ve PGN vardır. **Analiz**'de her şey açılır: bütün maç değerlendirilir ve ▶ / → ile bir hamle ileri gidince o hamle tüm sinematiği ve taktikleriyle oynar.
  - **Lichess TV:** En iyiler, Blitz, Hızlı, Klasik, Bullet, Ultrabullet ve Botlar kanalları izlenir. **Sinematik** görünümde her şey açıktır: hamle yorumları, değerlendirme çubuğu, taktikler, final sahnesi. **Sade** görünümde hiç animasyon yoktur; taşlar Lichess'teki gibi yalnızca yer değiştirir, maç sonucu yazıyla söylenir. Görünüm TV sekmesinde seçilir ve hatırlanır; izlerken üstteki TV şeridinden de değiştirilebilir. Maçın ortasından geçmişiyle katılınır, maç bitince kanal bir sonrakine geçer. Ekrandaki maç senin maçınsa motor yine kapanır.
- **Menü arkasında:** Morphy'nin Opera Maçı, Ölümsüz Oyun, Evergreen gibi klasik maçlar efektlerle kendi kendine oynar.

### Kısayollar

| Tuş | İşlev |
|---|---|
| ← / → | Önceki / sonraki hamleye bak (fare tekerleği de olur) |
| ↑ / Home, ↓ / End | İlk konum, canlı konum |
| Sağ tık (tahtada) | Daire; sürükleyince ok. Shift/Ctrl kırmızı, Alt mavi, Shift+Alt sarı |
| F11 | Tam ekran |
| Boşluk / Esc | Sinematik sahneyi hızlandır (ekrana dokunmak da hızlandırır) |
| Shift+D (ana menüde) | Demo: Morphy'nin Opera Maçı tüm efektlerle oynanır (kaydedilmez) |
| F3 | FPS göstergesi |

## Kaynaktan derleme

Gerekenler: Node.js 20.19+, Rust (stable), Tauri 2'nin Linux bağımlılıkları (`libwebkit2gtk-4.1-dev` vb.) ve AppImage için podman veya docker.

```bash
npm install
npm run dev          # tarayıcıda geliştirme sunucusu (http://127.0.0.1:5173)
npm run tauri:dev    # masaüstü penceresinde
npm test             # analiz katmanı testleri (gerçek Stockfish ile)
npm run dist         # Debian 12 konteynerinde AppImage -> release/
```

Sürüm yayınlamak için `v<sürüm>` etiketi gönderilir; GitHub Actions bütün platformları derler ve sürümü yayınlar. Ardından web sürümünü derleyip `site/` klasöründeki `netlify.toml` ile birlikte `site` dalına gönderir; Netlify bu repoya bağlıdır ve o dalı olduğu gibi yayınlar (`.github/workflows/site.yml`; aynı iş Actions sekmesinden bir etiketle elle de çalıştırılabilir). Masaüstü dosyaları güncelleme anahtarıyla imzalanır (`TAURI_SIGNING_PRIVATE_KEY` ve `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` sırları; açık anahtar `src-tauri/tauri.conf.json` içinde) ve sürüme kurulu uygulamaların okuduğu `latest.json` eklenir. Bu anahtar kaybolursa kurulu masaüstü uygulamaları yeni sürümleri kabul etmez, bu yüzden yedeği saklanmalıdır.

## Mimari

| Katman | Dosyalar |
|---|---|
| Kurallar, saat, kayıt | `src/core/` (chess.js, atomik dosya kaydı Tauri tarafında) |
| Analiz | `src/analysis/` (Stockfish worker, motifler, SEE, sınıflandırma, drama puanı, açılış kitabı) |
| Çizim | `src/render/` (PixiJS 8, WebGL; sahne, kamera, tahta, dokunmatik giriş) |
| Efektler | `src/fx/` (araç takımı, 22 post-process filtresi, parçacıklar, sekanslar, yönetmen, altyazı bankası, göz ve ışık sistemi) |
| Edit kütüphanesi | `src/fx/edits/` (imza sahneler, flourish parçaları, tekrar önleyici) |
| Yılbaşı modu | `src/core/season.ts` (tarih aralığı), `src/fx/winter/` (kar yağışı, tahtadaki kar, süsler), `src/fx/edits/signaturesXmas.ts` (yılbaşı imza sahneleri), `src/ui/uiSnow.ts` (menülerdeki kar), `src/ui/xmasDecor.ts` ve `src/styles/xmas.css` (arayüz süsleri) |
| Rakip | `src/analysis/bot.ts` (8 seviyeli Stockfish, ayrı worker) |
| Maç sonu analizi | `src/analysis/lines.ts` (MultiPV 2, ayrı worker), `src/ui/analysisView.ts` |
| Şampiyonlar | `src/core/championship.ts` (30 konum ve ilerleme), `src/ui/champions.ts` (seçim sayfası) |
| Lichess | `src/online/` (OAuth PKCE, API ve NDJSON akışları, oturum, maç bağlantısı, hamle eşitleme, adil oyun filtresi), `src/ui/lichessLobby.ts`, `lichessBanner.ts`, `onlineBar.ts`, `chatPanel.ts`, `src/styles/lichess.css`, `src-tauri/src/links.rs` (tarayıcı açma ve giriş dönüşü) |
| Ses | `src/audio/` (WebAudio, iki desteli müzik çalar, sentez yedekleri) |
| Arayüz | `src/ui/` (menü, HUD, ayarlar, maç özeti) |
| Masaüstü kabuğu | `src-tauri/` (Tauri 2, WebKitGTK ayarları) |

## Lisanslar ve emeği geçenler

- Kod: **GPL-3.0-or-later** (Stockfish GPL-3.0 olduğu için). Bkz. [LICENSE](LICENSE).
- Satranç motoru: [Stockfish](https://stockfishchess.org) 19 lite, [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0).
- Şampiyonlar modundaki konumlar Dünya Şampiyonası oyunlarının kamuya açık hamle kayıtlarından alınmıştır.
- Taş setleri, ses efektleri ve müzik: tüm kaynaklar ve lisanslar [public/assets/CREDITS.md](public/assets/CREDITS.md) dosyasında, ayrıca oyun içindeki **Künye** ekranında.
- Müzik: Kevin MacLeod ([incompetech.com](https://incompetech.com)), Creative Commons: By Attribution 4.0.
- Açılış isimleri: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
- Yazı tipleri: Anton, Bebas Neue, Cinzel, Oswald, Inter Tight, JetBrains Mono (SIL OFL 1.1).

---

## English

**ChessProMax** is cinematic chess for one shared screen (touch smart boards, phones and tablets included), for two players or against Stockfish. Every move plays out like a chess edit: camera punch-ins, slow motion, light rays, shockwaves, glitch, huge captions, bass drops and adaptive music. A lightweight Stockfish 19 (WASM) judge rates each move (book, brilliant, great, best, ... blunder) and detects tactics such as forks, pins, skewers, sacrifices and discovered checks; an effects director turns that into a 0–100 drama score and builds each scene from randomized pools of camera moves, color grades, typography, particles, sounds and capture styles.

On big moments the game cuts away from the board to full-screen cinematic shots (rim-lit close-ups in darkness, a knight with glowing eyes in a starfield, a silhouette against a blood-red moon, manga speed-line panels with the piece's movement sigil, neon sigils), or leans the whole board back in 3D (a red-lit board with the king toppling, foggy noir, a neon move path). Every piece keeps a biography through the game and gets its own persona, chapter cards, a fighting-game style intro on its first big moment and a signature landing. Cinematic text is in English.

A local Stockfish 19 opponent offers eight levels, from about 800 to 2700. In face-to-face play on a phone or tablet lying between two players, the pieces, captions and cinematics turn to the player to move once the previous move has finished playing out, and the clock waits meanwhile. Thirty-three signature set pieces (among them a rook that turns red, sees the king and cuts straight through it) and composable one-second flourishes keep the edits varied, and a freshness memory makes sure the same effect never plays twice in a row. Pieces have glowing eyes whose light falls onto their bodies, and highlighted squares light the pieces from below.

Against the computer you can premove: queue your next move while it thinks and it is played the instant your turn comes. The move history can be browsed at any time with the arrow buttons, the arrow keys, the mouse wheel over the board or by clicking a move; only the view changes, so you can see who took what while the game goes on. With a mouse, right-click draws circles and arrows on the board the way lichess does (Shift/Ctrl red, Alt blue, Shift+Alt yellow; knight arrows bend like on chess.com).

From December 1 to January 6 the game turns to winter by itself and goes back to normal when the season is over. Snow falls in layers of depth, some behind the board and some in front of the effects, and explosions and shockwaves push it around. A thin, drifting layer of snow lies on the board: sliding pieces plow furrows and pile the snow up at the sides, landing pieces kick it up, big effects blow it off the board, and fresh snow slowly fills the tracks again. A piece held and dragged plows through it too, and a fast drag sprays the snow ahead and to the sides. While it snows, the snow on the board keeps getting deeper for about ten minutes, most of all along the edges and on the frame, and a new game keeps that depth. Explosions, sparks, light pillars, lasers, lightning and lit squares melt the snow around them, leaving wet slush for a few seconds before it slowly fills in again. Snow gathers on pieces that stand still and falls off when they move. Glass Christmas bulbs and holly frame the board, a winter night glows behind it, and the title screen gets a fir garland, a string of lights and a velvet Santa hat. The snow on the menus lies on the real shapes of the letters and buttons and reacts: the pointer or a finger wipes it away (pushing it along slowly, throwing it quickly), a press knocks it off, scrolling and the mouse wheel shake it loose, falling clumps settle on the snow below, and fresh flakes fill the gaps again. During the season the Christmas piece set (white is the Ice Kingdom, black is Santa and friends) is picked automatically, and the set used before comes back when the season ends; a set chosen by hand in between is left alone. Six holiday set pieces (a capture wrapped as a present, a sleigh across the moon, a snow globe, a Christmas tree crowned by a promoted piece, a piece frozen in ice, a midnight countdown with fireworks), three Christmas tracks by Kevin MacLeod and festive sounds and captions come with it. The graphics quality setting scales the snow and the lights, the photosensitive mode calms them, and the New Year mode switch at the top of Settings turns the whole mode off and back on.

Version 1.13 adds Galactic Fork, Knightmare and Last Petal. A queen can dash straight through the king on checkmate. The flowers unfold petal by petal.

For passwordless Lichess sign-in, choose **Passwordless sign-in**, request a link for the email on your Lichess account, open it in the same browser, then return to ChessProMax and choose **I’m signed in, connect my account**. This works with Gmail and other email providers.

Since 1.10.0 the game plays online through Lichess. Sign in with your Lichess account (on Lichess's own page; a personal token can be pasted instead), then invite a friend by name with any clock from blitz to correspondence, find an opponent in a rapid or classical seek, answer invites that pop up wherever you are, and continue your games in progress. The clock runs on the Lichess server, moves and premoves go out instantly, takeback and draw requests, chat, draw claims and claiming the win against an opponent who left are all there. During a game the engine is off for fair play: no verdicts, no eval bar and no tactic effects that hint at what is coming (forks, pins, hanging pieces, threats), while captures, checks, mates and the pieces' stories still play. After the game, analysis turns everything back on and replays each move with its full cinematic as you step through it. Lichess TV channels can be watched with every effect, the eval bar and verdicts on, or in a plain view without any animation, where the pieces just move as on Lichess.

Since 1.12.0 there is a ChatGPT mode, purely for fun and chaos. It is a parody: not the real ChatGPT, and nothing goes online. The local Stockfish is made to play like a language model that slowly loses track of the board. A game opens properly, then gets worse (it develops its queen early, ignores free material and objects to your legal moves), and then it breaks the rules: knights teleport, pawns hop over pieces, captured queens come back, rooks appear from empty corners, it captures its own pieces, moves for you, and announces checks and mates that are not there. None of this is scripted: the opponent keeps a picture of the board in its head that drifts away from the real one, Stockfish finds the best move on that imagined board, and the move is played on the real one, each kind with its own animation. It explains itself in a chat beside the board, you answer its objections with **It's legal** or **I'll take it back**, and a **Context** meter shows how close it is to forgetting where everything is. Every game picks its own opening, habits and mix of nonsense. Illegal moves are marked in the move list, counted in the review and replayed in the highlight reel, and takebacks, resuming, analysis and PGN export keep working.

Full chess rules, timed and untimed modes, resume after quitting, game review with accuracy and an automatic highlight reel, adjustable effect intensity and frequency, a photosensitive mode, and a Turkish or English interface.

Play it in the browser at https://chesspromaxx.netlify.app, or download a build from [Releases](../../releases): a Linux AppImage (built on Debian 12, so it runs on Pardus 23/25, Debian 12+ and Ubuntu 22.04+), a portable Windows exe or a Windows installer, and a signed Android APK. From 1.7.0 on, the apps update themselves: the Linux and Windows apps download and install new releases in the background (signed, and checked before they are installed), and the Android app announces a new release on the title screen and installs it with one tap. Phones and tablets get their own layouts. Licensed under GPL-3.0-or-later; asset credits are in [public/assets/CREDITS.md](public/assets/CREDITS.md).
