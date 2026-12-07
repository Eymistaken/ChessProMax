/**
 * Caption banks for cinematic text. Each key has Turkish and English lines.
 * Lines may contain {n} (a number) or {piece} (a piece name).
 */

export type CaptionKey =
  | 'fork'
  | 'royalFork'
  | 'familyFork'
  | 'pin'
  | 'skewer'
  | 'discovered'
  | 'discoveredCheck'
  | 'doubleCheck'
  | 'check'
  | 'checkmate'
  | 'smothered'
  | 'backRank'
  | 'stalemate'
  | 'capture'
  | 'bigCapture'
  | 'queenCapture'
  | 'trade'
  | 'sacrifice'
  | 'queenSac'
  | 'promotion'
  | 'underpromotion'
  | 'castle'
  | 'enPassant'
  | 'mateThreat'
  | 'passedPawn'
  | 'kingWalk'
  | 'firstBlood'
  | 'desperado'
  | 'attackQueen'
  | 'brilliant'
  | 'great'
  | 'best'
  | 'blunder'
  | 'mistake'
  | 'inaccuracy'
  | 'miss'
  | 'mateFound'
  | 'missedMate'
  | 'comeback'
  | 'lowTime'
  | 'timeout'
  | 'resign'
  | 'draw'
  | 'victory'
  | 'gameStart'
  | 'hype'
  | 'tension'
  | 'forced';

type Bank = Record<CaptionKey, { tr: string[]; en: string[] }>;

export const CAPTIONS: Bank = {
  fork: {
    tr: ['ÇATAL!', 'İKİSİ BİRDEN', 'SEÇ BAKALIM', 'BİRİ GİDECEK', 'ÇİFT TEHDİT', 'HANGİSİNİ KURTARACAKSIN?', 'ÇATALLANDI', 'TUZAK KURULDU'],
    en: ['FORK!', 'PICK ONE.', 'DOUBLE TROUBLE', 'CHOOSE WISELY', 'TWO FOR ONE', 'SOMETHING HAS TO GO', 'FORKED.', 'CALCULATED.'],
  },
  royalFork: {
    tr: ['KRALİYET ÇATALI', 'ŞAH VE VEZİR!', 'VEZİRE VEDA ET', 'BU AT BAŞKA', 'KRAL VE KRALİÇE AYNI ANDA', 'TAÇ GİYEN ÇATAL'],
    en: ['ROYAL FORK', 'KING AND QUEEN.', 'SAY GOODBYE TO THE QUEEN', 'THE KNIGHT HAS SPOKEN', 'ROYALTY, FORKED', 'NO ESCAPE'],
  },
  familyFork: {
    tr: ['AİLE ÇATALI', 'BÜTÜN AİLE TOPLANDI', 'HEPSİNE BİRDEN', 'AİLE BOYU TEHDİT'],
    en: ['FAMILY FORK', 'THE WHOLE FAMILY', 'EVERYONE IS INVITED', 'FAMILY REUNION'],
  },
  pin: {
    tr: ['AÇMAZ', 'KIPIRDAYAMAZ', 'ÇİVİLENDİ', 'YERİNE MIHLANDI', 'HAREKET YOK'],
    en: ['PINNED.', 'CAN\'T MOVE.', 'NAILED DOWN', 'FROZEN IN PLACE', 'STUCK.'],
  },
  skewer: {
    tr: ['ŞİŞ!', 'ARKADAKİNİ DE GÖR', 'DELİP GEÇTİ', 'İÇİNDEN GEÇTİ'],
    en: ['SKEWER!', 'RIGHT THROUGH', 'X-RAY VISION', 'LOOK BEHIND YOU'],
  },
  discovered: {
    tr: ['AÇARAK SALDIRI', 'PERDE AÇILDI', 'GİZLİ SALDIRI', 'SÜRPRİZ!'],
    en: ['DISCOVERED ATTACK', 'THE CURTAIN RISES', 'HIDDEN THREAT', 'SURPRISE.'],
  },
  discoveredCheck: {
    tr: ['AÇARAK ŞAH', 'GÖLGEDEN ŞAH', 'ARKADAN GELDİ'],
    en: ['DISCOVERED CHECK', 'FROM THE SHADOWS', 'DIDN\'T SEE THAT COMING'],
  },
  doubleCheck: {
    tr: ['ÇİFTE ŞAH!', 'İKİ YERDEN ŞAH', 'KAÇACAK YER YOK'],
    en: ['DOUBLE CHECK!', 'TWICE.', 'NOWHERE TO HIDE'],
  },
  check: {
    tr: ['ŞAH!', 'ŞAH.', 'KRAL TEHLİKEDE', 'KAÇ!', 'BASKI ARTIYOR'],
    en: ['CHECK!', 'CHECK.', 'RUN.', 'THE KING TREMBLES', 'PRESSURE.'],
  },
  checkmate: {
    tr: ['ŞAH MAT', 'BİTTİ.', 'OYUN BİTTİ', 'MAT.', 'SON SÖZ'],
    en: ['CHECKMATE', 'IT\'S OVER.', 'GAME OVER', 'MATE.', 'THE END'],
  },
  smothered: {
    tr: ['BOĞMA MAT', 'KENDİ ADAMLARINDA BOĞULDU', 'NEFES ALAMADI'],
    en: ['SMOTHERED MATE', 'TRAPPED BY HIS OWN', 'NO AIR LEFT'],
  },
  backRank: {
    tr: ['SON SIRA MATI', 'ARKA KAPI AÇIKTI', 'KALEDE DELİK VAR'],
    en: ['BACK RANK MATE', 'THE BACK DOOR WAS OPEN', 'SHOULD HAVE MADE LUFT'],
  },
  stalemate: {
    tr: ['PAT', 'PAT?!', 'HAYIR, HAYIR, HAYIR', 'KAZANIRKEN BERABERE'],
    en: ['STALEMATE', 'STALEMATE?!', 'NO NO NO NO', 'SO CLOSE.'],
  },
  capture: {
    tr: ['ALDI', 'GİTTİ', 'YENDİ', 'TAŞ DÜŞTÜ'],
    en: ['TAKEN', 'GONE.', 'EATEN', 'DOWN IT GOES'],
  },
  bigCapture: {
    tr: ['BÜYÜK KAYIP', 'AĞIR DARBE', 'O TAŞ GİTTİ', 'ACI VERİCİ'],
    en: ['HEAVY LOSS', 'THAT HURT.', 'MASSIVE.', 'BIG MATERIAL'],
  },
  queenCapture: {
    tr: ['VEZİR DÜŞTÜ', 'KRALİÇE GİTTİ', 'TAHTIN SAHİBİ YOK ARTIK', 'VEZİRSİZ KALDI'],
    en: ['THE QUEEN FALLS', 'QUEEN DOWN', 'LONG LIVE THE QUEEN', 'HER MAJESTY IS GONE'],
  },
  trade: {
    tr: ['DEĞİŞ TOKUŞ', 'KARŞILIKLI', 'ADİL TAKAS'],
    en: ['TRADE', 'EVEN EXCHANGE', 'FAIR DEAL'],
  },
  sacrifice: {
    tr: ['FEDA!', 'TAŞI VERDİ', 'BİLEREK Mİ?', 'CESARET', 'BU NE CESARET', 'BEDELİ ÖDENDİ'],
    en: ['SACRIFICE!', 'THE AUDACITY', 'ON PURPOSE?', 'NO FEAR', 'HE GAVE IT AWAY', 'A PRICE PAID'],
  },
  queenSac: {
    tr: ['VEZİR FEDASI', 'VEZİRİ VERDİ!', 'DELİLİK Mİ DAHİLİK Mİ?'],
    en: ['QUEEN SACRIFICE', 'HE GAVE THE QUEEN', 'MADNESS OR GENIUS?'],
  },
  promotion: {
    tr: ['TERFİ!', 'BİR VEZİR DOĞDU', 'PİYON YÜKSELDİ', 'SIFIRDAN ZİRVEYE', 'YENİ KRALİÇE'],
    en: ['PROMOTION!', 'A QUEEN IS BORN', 'FROM PAWN TO POWER', 'ASCENSION', 'RISE.'],
  },
  underpromotion: {
    tr: ['ALT TERFİ?!', 'VEZİR YERİNE BU MU?', 'BİLEREK YAPTI'],
    en: ['UNDERPROMOTION?!', 'NOT A QUEEN?!', 'HE KNEW.'],
  },
  castle: {
    tr: ['ROK', 'KALEYE ÇEKİLDİ', 'GÜVENDE'],
    en: ['CASTLED', 'SAFE HOUSE', 'KING TUCKED IN'],
  },
  enPassant: {
    tr: ['GEÇERKEN ALMA', 'EN PASSANT!', 'KURAL BUDUR'],
    en: ['EN PASSANT', 'HOLY HELL', 'GOOGLE EN PASSANT'],
  },
  mateThreat: {
    tr: ['MAT TEHDİDİ', 'SON UYARI', 'BİR HAMLE KALDI', 'DİKKAT ET'],
    en: ['MATE THREAT', 'FINAL WARNING', 'ONE MOVE AWAY', 'WATCH OUT'],
  },
  passedPawn: {
    tr: ['DURDURULAMAZ?', 'PİYON KOŞUYOR', 'SON SIRAYA AZ KALDI'],
    en: ['UNSTOPPABLE?', 'THE PAWN MARCHES', 'ALMOST THERE'],
  },
  kingWalk: {
    tr: ['KRAL YÜRÜYOR', 'KRAL SAHADA', 'CESUR KRAL'],
    en: ['THE KING WALKS', 'KING ON THE MOVE', 'BRAVE KING'],
  },
  firstBlood: {
    tr: ['İLK KAN', 'İLK DARBE', 'SAVAŞ BAŞLADI'],
    en: ['FIRST BLOOD', 'IT BEGINS', 'THE WAR STARTS'],
  },
  desperado: {
    tr: ['ÇARESİZ HAMLE', 'GİDERKEN GÖTÜRDÜ', 'SON NEFES'],
    en: ['DESPERADO', 'TAKING ONE WITH HIM', 'LAST BREATH'],
  },
  attackQueen: {
    tr: ['VEZİR HEDEFTE', 'KRALİÇE KAÇMALI'],
    en: ['QUEEN UNDER FIRE', 'THE QUEEN MUST RUN'],
  },
  brilliant: {
    tr: ['MUHTEŞEM!!', 'DAHİYANE', 'BUNU GÖRDÜ', 'İNANILMAZ', 'EFSANE HAMLE', 'SATRANÇ SANATI'],
    en: ['BRILLIANT!!', 'GENIUS.', 'HE SAW IT.', 'INSANE.', 'LEGENDARY', 'PURE ART'],
  },
  great: {
    tr: ['HARİKA!', 'TEK HAMLE BUYDU', 'BULDU!', 'KESKİN'],
    en: ['GREAT MOVE!', 'ONLY MOVE.', 'FOUND IT!', 'SHARP.'],
  },
  best: {
    tr: ['EN İYİ HAMLE', 'MOTOR ONAYLADI', 'KUSURSUZ'],
    en: ['BEST MOVE', 'ENGINE APPROVED', 'FLAWLESS'],
  },
  blunder: {
    tr: ['BÜYÜK HATA??', 'OLAMAZ', 'NEDEN?', 'EYVAH', 'BUNU GERİ ALAMAZSIN', 'FELAKET', 'GÖREMEDİ'],
    en: ['BLUNDER??', 'OH NO.', 'WHY?!', 'NO TAKEBACKS', 'DISASTER', 'HE DIDN\'T SEE IT'],
  },
  mistake: {
    tr: ['HATA?', 'HMM...', 'BU İYİ DEĞİL', 'KÜÇÜK BİR KAYMA'],
    en: ['MISTAKE?', 'HMM...', 'NOT GOOD', 'A SLIP.'],
  },
  inaccuracy: {
    tr: ['TAM DEĞİL', 'DAHA İYİSİ VARDI'],
    en: ['INACCURATE', 'THERE WAS BETTER'],
  },
  miss: {
    tr: ['KAÇIRDI', 'FIRSAT GİTTİ', 'ORADAYDI...'],
    en: ['MISSED IT', 'CHANCE GONE', 'IT WAS RIGHT THERE'],
  },
  mateFound: {
    tr: ['{n} HAMLEDE MAT', 'MAT GÖRÜNDÜ', 'GERİ SAYIM BAŞLADI'],
    en: ['MATE IN {n}', 'MATE IS COMING', 'THE COUNTDOWN BEGINS'],
  },
  missedMate: {
    tr: ['MATI KAÇIRDI', 'MAT VARDI!', 'AH O MAT...'],
    en: ['MISSED MATE', 'THERE WAS MATE!', 'SO CLOSE TO MATE'],
  },
  comeback: {
    tr: ['GERİ DÖNÜŞ', 'OYUN DÖNDÜ', 'KİMSE BEKLEMİYORDU', 'HİKAYE DEĞİŞTİ'],
    en: ['THE COMEBACK', 'TABLES TURNED', 'NOBODY EXPECTED THIS', 'PLOT TWIST'],
  },
  lowTime: {
    tr: ['ZAMAN AZALIYOR', 'SANİYELER', 'ACELE ET', 'SAAT TIKLIYOR'],
    en: ['TIME IS RUNNING OUT', 'SECONDS LEFT', 'HURRY.', 'TICK TOCK'],
  },
  timeout: {
    tr: ['SÜRE BİTTİ', 'BAYRAK DÜŞTÜ', 'ZAMANA YENİLDİ'],
    en: ['TIME\'S UP', 'FLAGGED.', 'BEATEN BY THE CLOCK'],
  },
  resign: {
    tr: ['TERK ETTİ', 'PES ETTİ', 'BEYAZ BAYRAK'],
    en: ['RESIGNED', 'HE GAVE UP', 'WHITE FLAG'],
  },
  draw: {
    tr: ['BERABERE', 'KAZANAN YOK', 'DENGE'],
    en: ['DRAW', 'NO WINNER', 'BALANCE'],
  },
  victory: {
    tr: ['ZAFER', 'KAZANAN', 'ŞAMPİYON'],
    en: ['VICTORY', 'WINNER', 'CHAMPION'],
  },
  gameStart: {
    tr: ['BAŞLASIN', 'SAVAŞ BAŞLIYOR', 'HAMLE SENDE'],
    en: ['LET\'S GO', 'THE BATTLE BEGINS', 'YOUR MOVE'],
  },
  hype: {
    tr: ['OLAMAZ', 'BU NEYDİ?', 'İZLE', 'TARİHİ AN', 'AKILLARA ZARAR', 'SAHNE ONUN'],
    en: ['NO WAY.', 'WHAT WAS THAT?', 'WATCH THIS', 'HISTORIC.', 'MIND = BLOWN', 'MAIN CHARACTER'],
  },
  tension: {
    tr: ['sessizlik...', 'gerilim artıyor', 'bir şeyler olacak', 'nefesler tutuldu'],
    en: ['silence...', 'tension rising', 'something is coming', 'hold your breath'],
  },
  forced: {
    tr: ['TEK HAMLE', 'ZORUNLU'],
    en: ['ONLY MOVE', 'FORCED'],
  },
};

export const PIECE_NAMES: Record<'tr' | 'en', Record<string, string>> = {
  tr: { p: 'PİYON', n: 'AT', b: 'FİL', r: 'KALE', q: 'VEZİR', k: 'ŞAH' },
  en: { p: 'PAWN', n: 'KNIGHT', b: 'BISHOP', r: 'ROOK', q: 'QUEEN', k: 'KING' },
};

const recent: string[] = [];

/** Pick a caption line avoiding recent repeats. */
/**
 * New Year lines, mixed into a key's bank while the season runs (see
 * core/season.ts): about one caption in three comes from here.
 */
export const XMAS_CAPTIONS: Partial<Bank> = {
  fork: { tr: ['İKİ HEDİYE BİRDEN', 'ÇİFTE SÜRPRİZ', 'HANGİ PAKETİ AÇACAKSIN?'], en: ['TWO GIFTS AT ONCE', 'DOUBLE DELIVERY', 'PICK A PRESENT'] },
  royalFork: { tr: ['KRALİYET HEDİYESİ', 'NOEL BABA UĞRADI'], en: ['A ROYAL PRESENT', 'SANTA CAME EARLY'] },
  check: { tr: ['HO HO HO', 'ŞAH! (VE MUTLU YILLAR)', 'BACADAN GELDİ'], en: ['HO HO HO', 'CHECK, MERRY CHECK', 'DOWN THE CHIMNEY'] },
  checkmate: { tr: ['MUTLU YILLAR, ŞAHIM', 'YILIN SON HAMLESİ', 'KAR ALTINDA MAT'], en: ['MERRY CHECKMATE', 'HAPPY NEW YEAR, KING', 'SNOWED IN', 'SILENT NIGHT'] },
  capture: { tr: ['PAKETLENDİ', 'HEDİYE GİBİ'], en: ['GIFT WRAPPED', 'UNWRAPPED'] },
  bigCapture: { tr: ['YARAMAZLAR LİSTESİ', 'KÖMÜR SANA'], en: ['NAUGHTY LIST', 'COAL FOR YOU', 'SPECIAL DELIVERY'] },
  queenCapture: { tr: ['VEZİR BACADAN DÜŞTÜ', 'YILIN HEDİYESİ'], en: ['GIFT OF THE YEAR', 'THE QUEEN IS UNWRAPPED'] },
  sacrifice: { tr: ['VERMEK, ALMAKTAN GÜZELDİR', 'YILBAŞI CÖMERTLİĞİ'], en: ['TIS THE SEASON OF GIVING', 'A GIFT FOR YOU'] },
  promotion: { tr: ['AĞACIN TEPESİNDEKİ YILDIZ', 'YENİ YIL, YENİ VEZİR'], en: ['THE STAR ON TOP', 'NEW YEAR, NEW QUEEN'] },
  castle: { tr: ['ŞÖMİNE BAŞINDA', 'SICACIK EV'], en: ['HOME FOR THE HOLIDAYS', 'BY THE FIREPLACE'] },
  blunder: { tr: ['DONDU KALDI', 'SOĞUK DUŞ', 'KÖMÜR!'], en: ['FROZEN', 'COLD AS ICE', 'COAL!'] },
  brilliant: { tr: ['YILIN HAMLESİ', 'NOEL MUCİZESİ'], en: ['MOVE OF THE YEAR', 'A CHRISTMAS MIRACLE'] },
  comeback: { tr: ['YENİ YIL, YENİ UMUT', 'KARDAN ADAM DİRENİYOR'], en: ['NEW YEAR, NEW HOPE', 'NOT FROZEN YET'] },
  victory: { tr: ['MUTLU YILLAR!', 'YILI ŞAMPİYON KAPATTI'], en: ['HAPPY NEW YEAR!', 'CHAMPION OF THE YEAR'] },
  gameStart: { tr: ['YILBAŞI MAÇI', 'KAR YAĞARKEN'], en: ['THE NEW YEAR MATCH', 'LET IT SNOW'] },
  hype: { tr: ['HO HO HO', 'KAR FIRTINASI'], en: ['LET IT SNOW', 'JINGLE ALL THE WAY', 'SLEIGH'] },
};

/** Set by the app while the New Year season runs. */
export const captionSeason = { xmas: false };

export function caption(key: CaptionKey, mode: 'tr' | 'en' | 'mix', vars: { n?: number; piece?: string } = {}): string {
  const lang: 'tr' | 'en' = mode === 'mix' ? (Math.random() < 0.5 ? 'tr' : 'en') : mode;
  const festive = captionSeason.xmas ? XMAS_CAPTIONS[key]?.[lang] : undefined;
  const lines = festive && Math.random() < 0.34 ? festive : CAPTIONS[key][lang];
  const fresh = lines.filter((l) => !recent.includes(l));
  const pool = fresh.length ? fresh : lines;
  let line = pool[Math.floor(Math.random() * pool.length)];
  recent.unshift(line);
  if (recent.length > 24) recent.pop();
  if (vars.n !== undefined) line = line.replace('{n}', String(vars.n));
  if (vars.piece) line = line.replace('{piece}', vars.piece);
  return line;
}
