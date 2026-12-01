# ChessProMax

**Sinematik iki kişilik satranç.** Aynı ekranda (dokunmatik akıllı tahta, dizüstü, masaüstü) iki kişi klasik satranç oynar; her hamle bir *chess edit* gibi oynatılır: kamera dalışları, ağır çekim, ışık huzmeleri, şok dalgaları, glitch, dev yazılar, bas düşüşleri ve müzik. Arkada çalışan hafif bir Stockfish modeli her hamlenin ne kadar ciddi olduğunu ölçer; efektlerin dozu buna göre ayarlanır.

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
- Maçın ortasında çıkarsan, uygulamayı açtığında maç kaldığı yerden devam eder (saat sen dokunana kadar durur). Kayıtlar Linux'ta `~/.local/share/app.chesspromax.game/`, Windows'ta `%APPDATA%\app.chesspromax.game\`, web sürümünde tarayıcının yerel depolamasında tutulur.

## Neler var

- **Satrancın tüm kuralları:** rok, geçerken alma, terfi (seçici ile), şah mat, pat, üç kez tekrar, 50 hamle, yetersiz taş; süre bitince rakibin mat edecek taşı yoksa berabere.
- **Süreli ve süresiz modlar:** 1+0, 2+1, 3+0, 3+2, 5+0, 5+3, 10+0, 10+5, 15+10, 30+0, 30+20, özel süre ve süresiz. Fischer artışı, düşük süre uyarısı (kalp atışı, kırmızı titreşim).
- **Üst üste tahta, dönmeyen yön:** beyaz altta, siyah üstte; iki oyuncu yan yana aynı ekrana bakar.
- **Dokunmatik:** dokun-dokun ya da sürükle-bırak; parmak altında taş biraz yukarı kalkar.
- **Hamle yargıcı (Stockfish 19 lite, WASM):** kitap, muhteşem (!!), harika (!), en iyi, mükemmel, iyi, kusurlu (?!), hata (?), büyük hata (??), kaçırılan, zorunlu. Yanlış "muhteşem" ya da yanlış "büyük hata" vermemek için tutucu eşikler kullanılır.
- **Motif tespiti:** çatal, kraliyet ve aile çatalı, açmaz, şiş, açarak saldırı, açarak ve çifte şah, fedalar, boğma ve son sıra matı, terfi ve alt terfi, geçer piyon, kral yürüyüşü, ilk kan...
- **Efekt yönetmeni:** her hamleye 0–100 arası bir "drama" puanı verir. Sessiz hamleler temiz kalır, büyük anlar patlar. Her sahne kamera hareketi, renk derecelendirmesi, yazı stili, parçacık türü, ses ve taşın yok oluş biçimi (parçalanma, toz olma, yanma, fırlatma, kesilme...) havuzlarından rastgele kurulur; aynı motif nadiren iki kez aynı görünür.
- **Sinematik ara çekimler:** Büyük anlarda oyun tahtadan kopar: karanlıkta kenar ışığıyla dev taş yakın çekimi, yıldızlı uzayda gözleri parlayan at, kan kırmızısı ay önünde siyah siluet, beyaz manga sayfasında hız çizgileri ve taşın hareket sembolü (vezir için 8 yönlü kaos yıldızı), mor ışık huzmeleri altında neon sembol.
- **Eğik 3B tahta:** Tahta perspektifle geriye yatar: kırmızı ışıkta devrilen şah, sisli noir, siyah-beyaz tahtada camgöbeği neon hamle yolu, mor aura, mürekkep poster görünümü.
- **Her taşın bir hikâyesi var:** Taşlar oyun boyunca biyografi tutar (nereden geldi, kaç hamle yaptı, kimleri aldı, ne kadar bekledi). Büyük anlarda "CHAPTER IV" kartları bu hikâyeyi anlatır; intikam, ilk kan, son direniş, uyanış gibi anlar tanınır. Bir taşın ilk büyük anında oyun durur ve dövüş oyunu tarzında tanıtılır: "THE KNIGHT — THE DARK RIDER". Her taşın kendi personası, sembolü ve iniş imzası vardır.
- **Edit klasikleri:** kale fedasında "he.. SACRIFICED. THE ROOOOK!!!!!", siyaha kesip tek kelime ("BUT..."), patlamadan önce nefes tutma, üç sert zoom, el çizimi analiz okları ve daireleri, şaha kilitlenen nişangâh, "CHECKMATE" uyarı şeritleri, kelime kelime altyazılar, sarsılan değerlendirme çubuğu. Sinematik yazılar İngilizcedir.
- **Sesler ve müzik:** 159 CC0 ses efekti ve Kevin MacLeod'un 10 parçası (CC BY 4.0). Müzik maçın gerilimine göre sakin, gergin, yoğun ve epik arasında geçiş yapar. Büyük hatalarda plak durması, büyük anlarda bas düşüşü duyulur.
- **Maç sonu:** isabet yüzdeleri, sınıflandırma sayıları, değerlendirme grafiği, en dramatik anlardan otomatik **highlight** filmi, rövanş, PGN kopyalama.
- **Ayarlar:** efekt modu (Sade / Sinematik / Edit modu / Özel), yoğunluk ve sıklık kaydırıcıları, her efekt türü için ayrı anahtar, ışığa duyarlı mod, ses seviyeleri, 7 tahta teması, 8 taş seti, Türkçe/İngilizce arayüz ve sinematik yazı dili, grafik kalitesi (otomatik kalite, akıllı tahtalarda FPS düşerse kendini kısar).
- **Menü arkasında:** Morphy'nin Opera Maçı, Ölümsüz Oyun, Evergreen gibi klasik maçlar efektlerle kendi kendine oynar.

### Kısayollar

| Tuş | İşlev |
|---|---|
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

## Mimari

| Katman | Dosyalar |
|---|---|
| Kurallar, saat, kayıt | `src/core/` (chess.js, atomik dosya kaydı Tauri tarafında) |
| Analiz | `src/analysis/` (Stockfish worker, motifler, SEE, sınıflandırma, drama puanı, açılış kitabı) |
| Çizim | `src/render/` (PixiJS 8, WebGL; sahne, kamera, tahta, dokunmatik giriş) |
| Efektler | `src/fx/` (araç takımı, 22 post-process filtresi, parçacıklar, sekanslar, yönetmen, altyazı bankası) |
| Ses | `src/audio/` (WebAudio, iki desteli müzik çalar, sentez yedekleri) |
| Arayüz | `src/ui/` (menü, HUD, ayarlar, maç özeti) |
| Masaüstü kabuğu | `src-tauri/` (Tauri 2, WebKitGTK ayarları) |

## Lisanslar ve emeği geçenler

- Kod: **GPL-3.0-or-later** (Stockfish GPL-3.0 olduğu için). Bkz. [LICENSE](LICENSE).
- Satranç motoru: [Stockfish](https://stockfishchess.org) 19 lite, [stockfish.js](https://github.com/nmrugg/stockfish.js) (GPL-3.0).
- Taş setleri, ses efektleri ve müzik: tüm kaynaklar ve lisanslar [public/assets/CREDITS.md](public/assets/CREDITS.md) dosyasında, ayrıca oyun içindeki **Künye** ekranında.
- Müzik: Kevin MacLeod ([incompetech.com](https://incompetech.com)), Creative Commons: By Attribution 4.0.
- Açılış isimleri: [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0).
- Yazı tipleri: Anton, Bebas Neue, Cinzel, Oswald, Inter Tight, JetBrains Mono (SIL OFL 1.1).

---

## English

**ChessProMax** is cinematic two-player chess for one shared screen (touch smart boards included). Every move plays out like a chess edit: camera punch-ins, slow motion, light rays, shockwaves, glitch, huge captions, bass drops and adaptive music. A lightweight Stockfish 19 (WASM) judge rates each move (book, brilliant, great, best, ... blunder) and detects tactics such as forks, pins, skewers, sacrifices and discovered checks; an effects director turns that into a 0–100 drama score and builds each scene from randomized pools of camera moves, color grades, typography, particles, sounds and capture styles.

On big moments the game cuts away from the board to full-screen cinematic shots (rim-lit close-ups in darkness, a knight with glowing eyes in a starfield, a silhouette against a blood-red moon, manga speed-line panels with the piece's movement sigil, neon sigils), or leans the whole board back in 3D (a red-lit board with the king toppling, foggy noir, a neon move path). Every piece keeps a biography through the game and gets its own persona, chapter cards, a fighting-game style intro on its first big moment and a signature landing. Cinematic text is in English.

Full chess rules, timed and untimed modes, resume after quitting, game review with accuracy and an automatic highlight reel, adjustable effect intensity and frequency, a photosensitive mode, and a Turkish or English interface.

Play it in the browser at https://chesspromaxx.netlify.app, or download a build from [Releases](../../releases): a Linux AppImage (built on Debian 12, so it runs on Pardus 23/25, Debian 12+ and Ubuntu 22.04+), a portable Windows exe or a Windows installer, and a signed Android APK. Phones and tablets get their own layouts. Licensed under GPL-3.0-or-later; asset credits are in [public/assets/CREDITS.md](public/assets/CREDITS.md).
