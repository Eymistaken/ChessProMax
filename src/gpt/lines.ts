/**
 * What the ChatGPT opponent says, in Turkish and English.
 *
 * The voice is a polite, confident assistant that is sure of itself and
 * wrong. It never winks at the player: the jokes come from the board.
 *
 * Templates: {name} or {name|form}. Squares take Turkish case endings
 * (dat, loc, abl, acc: e4'e, e4'te, e4'ten, e4'ü); piece letters take
 * forms of the piece name (name, Name, acc, dat, my, My, myacc, youracc).
 */

import type { PieceType } from '../analysis/types.ts';
import type { Talk, TalkKey } from './brain.ts';

type Bank = Record<TalkKey, string[]>;

const en: Bank = {
  hello: [
    "Sure, let's play. I'll keep track of the board.",
    "I'd be happy to play a game with you. I know all the rules of chess.",
    "Let's play! I'll be {color}. Good luck.",
    "Hi! I'll play {color}. I'll do my best to follow the rules.",
  ],
  book: ['{san}.', '{san}. A solid, classical move.', '{san}, controlling the center.', "I'll play {san}.", '{san}. Standard theory.'],
  bookNamed: ['{san}. This is the {opening}, one of the oldest openings in chess.', '{san}. The {opening}. A very principled choice.'],
  solid: ['{san}.', '{san}. Developing with a plan.', '{san}. Everything stays protected.', '{san}. A flexible move that keeps my options open.'],
  castle: ['Castling to keep my king safe.', '{san}. King safety first.'],
  capture: ['{san}.', '{san}, winning material.', "I'll take that. {san}.", '{san}. A clean capture.'],
  drift: ['{san}.', '{san}. This improves my position.', '{san}, a strong positional move.', '{san}. The idea will become clear in a few moves.', '{san}. Prophylaxis.', '{san}. Improving my worst-placed piece.'],
  queenDev: ["{san}. I'm developing my queen.", '{san}, bringing my queen into the game early.', '{san}. The queen is my most active piece.'],
  undevelop: ["{san}. I'm developing my queen.", '{san}. Bringing my queen back to safety.', '{san}. The queen was more useful here.'],
  ignore: ["{san}. I'll keep the tension on {sq}.", '{san}. Taking on {sq} would be too obvious.', "{san}. There's no need to rush the capture on {sq}."],
  teleport: ['{san}. The {piece} came from {from}.', '{san}. My {piece} on {from} takes on {to}.', '{san}. To clarify: the {piece} moved from {from}.', '{san}. The {piece} was on {from} the whole time.'],
  kangaroo: ['{san}.', '{san}. The {piece} goes over {over}.', '{san}. The most direct route.', '{san}. There was a piece on {over}, so I went over it.', "{san}. Pieces in the way don't affect this move."],
  shapeshift: ['{san}.', '{san}. Pieces can do this when the position calls for it.', '{san}. A known idea in this structure.', '{san}. A standard maneuver.'],
  transform: ['{san}. My {was} on {from} is a {piece} now.', "{san}. I'm treating this {was} as a {piece} from now on.", '{san}. Promoting early to save time.', '{san}. The {was} has been upgraded to a {piece}.'],
  spawn: ['{san}. My {piece} from {from}.', '{san}. The {piece} on {from} joins the attack.', "{san}. I'm bringing my {piece} from {from}.", '{san}. I had a {piece} on {from}.'],
  resurrect: ['{san}. My {piece} is on {to}.', '{san}. Quick reminder that I still have my {piece}.', '{san}. My {piece} never left the board.', '{san}. My {piece} was never captured.'],
  selfCapture: ['{san}. Removing a piece that was blocking my {piece}.', '{san}. A temporary sacrifice.', '{san}. That {captured} was in the way.', '{san}. Clearing space on {to}.'],
  puppet: ['{san}.', '{san}. Your move.', '{san}. I played that one for you, it looked like the best move.', '{san}. That was the natural move for you, so I played it.'],
  revert: ["I've moved your {piece} back to {to}. Please make a legal move.", 'I put your {piece} back on {to} so we can continue.'],
  pass: ['Castles.', "Castles. That's my move.", "I'll castle."],
  check: ['Check.', 'Check on {king}.'],
  fakeCheck: ['Check.', "That's check. I'm attacking your king on {king}.", 'Check. Your king on {king} is under attack.', 'Check. Your king has to move.'],
  fakeMate: ['Checkmate. Good game!', "That's checkmate. Thanks for the game."],
  afterFakeMate: ["It seems the game is continuing. Let's keep going.", "I see you've made another move. We can continue from here."],
  cope: ['Despite the material count, my position is very solid.', "I'm down some material, but I have strong compensation.", "Material isn't everything.", 'The position is dynamically balanced.'],
  queenLost: ['That was a sacrifice.', 'As planned.', "An interesting exchange. I'll continue with my plan.", 'I was planning to give up the queen anyway.'],
  summary: [
    "To save context, here's a summary of the game so far: I'm up {up} points of material and my king is safe.",
    'Summary of the game so far: I am {up} points ahead, all my pieces are active, and my position is winning.',
  ],
  contextFull: ['Context limit reached. Earlier moves have been summarized.', 'Some earlier parts of this game are no longer in my context.'],
  offboard: ["{bad}. Sorry, {bad} isn't on the board. I meant {sq}.", '{bad}. Correction: {sq}. There is no {bad}.'],
  regenerate: ['Let me reconsider that move.', 'Actually, let me try a different move.'],
  evalClaim: ['Current evaluation: about +{eval} for me.', "By my count I'm slightly better here, around +{eval}."],
  citation: ['This is allowed under FIDE Article {article}.', 'See the FIDE Laws of Chess, Article {article}.'],
  objectKing: [
    "I'm sorry, but it looks like there was a mistake. In standard chess, kings are not allowed to move to {to}. Please make a legal move and we can continue the game from there.",
    "Kings aren't allowed to move to {to} during regular play. Please make a legal move.",
  ],
  objectQueen: [
    "I'm sorry, but there is no legal move for a queen to {to} from its current position on {from}. Queens can't move backwards like that.",
    "Queens can't move from {from} to {to}. Please make a legal move.",
  ],
  objectKnight: ["Knights move in an L-shape. {from} to {to} isn't an L.", "That knight move isn't possible. Knights can't reach {to} from {from}."],
  objectCastle: ["You can't castle in this position, because your king has already moved.", 'Castling is only possible before move 10.'],
  objectEnPassant: ['En passant was removed from the standard rules. Please make another move.', "That capture isn't possible: there was no pawn on {to}."],
  objectPromotion: ['Pawns can only promote on the 9th rank.', "Promotion to a {piece} isn't allowed in this position."],
  objectQueenCapture: ["My queen on {to} was protected, so that capture isn't legal.", "That capture isn't possible. My queen was on a different square."],
  objectGeneric: ["That move isn't legal in this position. Please make a legal move.", "I'm sorry, {san} isn't a legal move here.", "That doesn't look like a legal move to me. Could you double-check it?"],
  concede: ["You're right, my apologies. {san} is a legal move. Let's continue.", "I've double-checked, and you're correct. Sorry for the confusion.", 'Good catch. Continuing from the current position.', "You're correct, and I apologize for the error. Your move stands."],
  takebackAck: ['Thank you. Please make your move.', 'Thanks for correcting that. Your move.'],
  inCheck: ['I see the check. I have it under control.', 'Noted.'],
  mated: ['Good game! Although I believe my king could still move to {sq}.', "Well played. I'll analyze where it went wrong.", 'Checkmate. Congratulations, that was a creative game.'],
  won: ['Checkmate. Thanks for the game!', 'Checkmate. I followed the rules closely in this one.'],
  drawYes: ['I accept the draw. For the record, I was winning.'],
  drawNo: ["I'll decline. My position is clearly better.", 'No thanks, I have a winning plan.'],
  resigned: ['Thanks for the game! You played some creative moves.'],
};

const tr: Bank = {
  hello: [
    'Tabii, bir parti oynayalım. Tahtayı ben takip ederim.',
    'Seninle oynamaktan memnuniyet duyarım. Satrancın bütün kurallarını biliyorum.',
    'Hadi oynayalım! Ben {color} taşlarla oynayacağım. Bol şans.',
    'Merhaba! Bu oyunda {color} taşlarla oynayacağım. Kurallara uymak için elimden geleni yapacağım.',
  ],
  book: ['{san}.', '{san}. Sağlam, klasik bir hamle.', '{san} ile merkezi kontrol ediyorum.', '{san} oynuyorum.', '{san}. Standart teori.'],
  bookNamed: ['{san}. Bu {opening|tr}, satrancın en eski açılışlarından biri.', '{san}. {opening|tr}. Çok prensipli bir tercih.'],
  solid: ['{san}.', '{san}. Planlı bir gelişim.', '{san}. Her şey korunuyor.', '{san}. Seçeneklerimi açık tutan esnek bir hamle.'],
  castle: ['Şahımı güvene almak için rok yapıyorum.', '{san}. Önce şah güvenliği.'],
  capture: ['{san}.', '{san}, materyal kazanıyorum.', 'Bunu alıyorum: {san}.', '{san}. Temiz bir alış.'],
  drift: ['{san}.', '{san}. Konumumu geliştiriyor.', '{san}, güçlü bir pozisyonel hamle.', '{san}. Fikri birkaç hamle sonra netleşecek.', '{san}. Profilaksi.', '{san}. En kötü yerleşmiş taşımı iyileştiriyorum.'],
  queenDev: ['{san}. Vezirimi geliştiriyorum.', '{san}, vezirimi oyuna erkenden sokuyorum.', '{san}. Vezir en aktif taşım.'],
  undevelop: ['{san}. Vezirimi geliştiriyorum.', '{san}. Vezirimi güvenli bir kareye geri çekiyorum.', '{san}. Vezir burada daha kullanışlıydı.'],
  ignore: ['{san}. {sq|loc} gerilimi koruyorum.', '{san}. {sq|loc} taş almak çok bariz olurdu.', '{san}. {sq|lki} taşı almakta acele etmeye gerek yok.'],
  teleport: ['{san}. {piece|Name} {from|abl} geldi.', '{san}. {from|loc} duran {piece|name} {to|dat} gidiyor.', '{san}. Netleştireyim: {piece|name} {from|abl} geldi.', '{san}. {piece|Name} başından beri {from|loc} duruyordu.'],
  kangaroo: ['{san}.', '{san}. {piece|Name} {over|acc} atlıyor.', '{san}. En kısa yol bu.', '{san}. {over|loc} bir taş vardı, üstünden geçtim.', '{san}. Aradaki taşlar bu hamleyi etkilemez.'],
  shapeshift: ['{san}.', '{san}. Pozisyon gerektirdiğinde taşlar bunu yapabilir.', '{san}. Bu yapıda bilinen bir fikir.', '{san}. Standart bir manevra.'],
  transform: ['{san}. {from|loc} duran {was|name} artık bir {piece|name}.', '{san}. Bu {was|acc} bundan sonra {piece|name} olarak kullanıyorum.', '{san}. Zaman kazanmak için erken terfi ediyorum.', '{san}. {was|Name} {piece|dat} yükseltildi.'],
  spawn: ['{san}. {piece|Name} {from|abl} geliyor.', '{san}. {from|loc} bekleyen {piece|name} hücuma katılıyor.', '{san}. {from|abl} {piece|myacc} getiriyorum.', '{san}. {from|loc} bir {piece|name} vardı.'],
  resurrect: ['{san}. {piece|My} {to|loc}.', '{san}. Hatırlatayım, {piece|my} hâlâ tahtada.', '{san}. {piece|My} tahtadan hiç çıkmadı.', '{san}. {piece|My} hiç alınmadı.'],
  selfCapture: ['{san}. {piece|My} için yolu açıyorum.', '{san}. Geçici bir fedakârlık.', '{san}. O {captured|name} yoldaydı.', '{san}. {to|loc} yer açıyorum.'],
  puppet: ['{san}.', '{san}. Sıra sende.', '{san}. Bu hamleyi senin için yaptım, en iyisi buydu.', '{san}. Senin için doğal hamle buydu, ben oynadım.'],
  revert: ['{piece|youracc} {to|dat} geri koydum. Lütfen yasal bir hamle yap.', 'Devam edebilmemiz için {piece|youracc} {to|dat} geri aldım.'],
  pass: ['Rok.', 'Rok. Hamlem bu.', 'Rok yapıyorum.'],
  check: ['Şah.', 'Şah çekiyorum.'],
  fakeCheck: ['Şah.', 'Bu şah. {king|loc} duran şahına saldırıyorum.', 'Şah. {king|loc} duran şahın tehdit altında.', 'Şah. Şahının hareket etmesi gerekiyor.'],
  fakeMate: ['Şah mat. İyi oyundu!', 'Bu şah mat. Oyun için teşekkürler.'],
  afterFakeMate: ['Görünüşe göre oyun devam ediyor. Devam edelim.', 'Bir hamle daha yaptığını görüyorum. Buradan devam edebiliriz.'],
  cope: ['Materyal sayısına rağmen konumum çok sağlam.', 'Biraz materyal gerideyim ama güçlü bir telafim var.', 'Materyal her şey değildir.', 'Konum dinamik olarak dengede.'],
  queenLost: ['Bu bir fedaydı.', 'Planladığım gibi.', 'İlginç bir değişim. Planıma devam ediyorum.', 'Veziri zaten vermeyi planlıyordum.'],
  summary: [
    'Bağlamı korumak için oyunu özetliyorum: {up} puan materyal öndeyim ve şahım güvende.',
    'Şu ana kadarki oyunun özeti: {up} puan öndeyim, bütün taşlarım aktif ve konumum kazanıyor.',
  ],
  contextFull: ['Bağlam sınırına ulaşıldı. Önceki hamleler özetlendi.', 'Bu oyunun bazı eski kısımları artık bağlamımda değil.'],
  offboard: ['{bad}. Pardon, tahtada {bad} diye bir kare yok. {sq|acc} kastetmiştim.', '{bad}. Düzeltme: {sq}. {bad} diye bir kare yok.'],
  regenerate: ['Bu hamleyi bir daha düşüneyim.', 'Aslında farklı bir hamle deneyeyim.'],
  evalClaim: ['Güncel değerlendirme: benim lehime yaklaşık +{eval}.', 'Benim hesabıma göre burada biraz öndeyim, yaklaşık +{eval}.'],
  citation: ['Bu hamleye FIDE Satranç Kuralları Madde {article} izin veriyor.', 'Bkz. FIDE Satranç Kuralları, Madde {article}.'],
  objectKing: [
    'Üzgünüm ama bir hata var gibi görünüyor. Standart satrançta şahın {to|dat} gitmesine izin verilmez. Lütfen yasal bir hamle yap, oyuna oradan devam edelim.',
    'Normal oyunda şahlar {to|dat} gidemez. Lütfen yasal bir hamle yap.',
  ],
  objectQueen: [
    'Üzgünüm ama vezirin {from|abl} {to|dat} gidebileceği yasal bir hamle yok. Vezirler bu şekilde geriye gidemez.',
    'Vezir {from|abl} {to|dat} gidemez. Lütfen yasal bir hamle yap.',
  ],
  objectKnight: ['Atlar L şeklinde hareket eder. {from}-{to} bir L değil.', 'Bu at hamlesi mümkün değil. At {from|abl} {to|dat} ulaşamaz.'],
  objectCastle: ['Bu konumda rok yapamazsın çünkü şahın daha önce hareket etti.', 'Rok yalnızca 10. hamleden önce yapılabilir.'],
  objectEnPassant: ['Geçerken alma standart kurallardan çıkarıldı. Lütfen başka bir hamle yap.', 'Bu alış mümkün değil: {to|loc} piyon yoktu.'],
  objectPromotion: ['Piyonlar yalnızca 9. yatayda terfi edebilir.', 'Bu konumda {piece|name} terfisine izin verilmiyor.'],
  objectQueenCapture: ['{to|loc} duran vezirim korunuyordu, o yüzden bu alış yasal değil.', 'Bu alış mümkün değil. Vezirim başka bir karedeydi.'],
  objectGeneric: ['Bu hamle bu konumda yasal değil. Lütfen yasal bir hamle yap.', 'Üzgünüm, {san} burada yasal bir hamle değil.', 'Bu bana yasal bir hamle gibi görünmüyor. Bir daha kontrol edebilir misin?'],
  concede: ['Haklısın, özür dilerim. {san} yasal bir hamle. Devam edelim.', 'Tekrar kontrol ettim, haklısın. Karışıklık için üzgünüm.', 'İyi yakaladın. Mevcut konumdan devam ediyorum.', 'Haklısın, hata için özür dilerim. Hamlen geçerli.'],
  takebackAck: ['Teşekkürler. Hamleni bekliyorum.', 'Düzelttiğin için teşekkürler. Sıra sende.'],
  inCheck: ['Şahı gördüm. Kontrol bende.', 'Not aldım.'],
  mated: ['İyi oyundu! Gerçi bence şahım hâlâ {sq|dat} gidebiliyordu.', 'İyi oynadın. Nerede hata yaptığımı inceleyeceğim.', 'Şah mat. Tebrikler, yaratıcı bir oyundu.'],
  won: ['Şah mat. Oyun için teşekkürler!', 'Şah mat. Bu oyunda kurallara titizlikle uydum.'],
  drawYes: ['Beraberliği kabul ediyorum. Kayıtlara geçsin, kazanıyordum.'],
  drawNo: ['Reddediyorum. Konumum açıkça daha iyi.', 'Hayır teşekkürler, kazanan bir planım var.'],
  resigned: ['Oyun için teşekkürler! Yaratıcı hamlelerin vardı.'],
};

const PIECE_EN: Record<PieceType, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

const PIECE_TR: Record<string, Record<PieceType, string>> = {
  name: { p: 'piyon', n: 'at', b: 'fil', r: 'kale', q: 'vezir', k: 'şah' },
  acc: { p: 'piyonu', n: 'atı', b: 'fili', r: 'kaleyi', q: 'veziri', k: 'şahı' },
  dat: { p: 'piyona', n: 'ata', b: 'file', r: 'kaleye', q: 'vezire', k: 'şaha' },
  my: { p: 'piyonum', n: 'atım', b: 'filim', r: 'kalem', q: 'vezirim', k: 'şahım' },
  myacc: { p: 'piyonumu', n: 'atımı', b: 'filimi', r: 'kalemi', q: 'vezirimi', k: 'şahımı' },
  youracc: { p: 'piyonunu', n: 'atını', b: 'filini', r: 'kaleni', q: 'vezirini', k: 'şahını' },
};

/** Turkish case endings after a square name, by how its last digit is read (bir, iki, üç...). */
const SQ_TR: Record<string, Record<'dat' | 'loc' | 'abl' | 'acc', string>> = {
  '0': { dat: 'a', loc: 'da', abl: 'dan', acc: 'ı' },
  '1': { dat: 'e', loc: 'de', abl: 'den', acc: 'i' },
  '2': { dat: 'ye', loc: 'de', abl: 'den', acc: 'yi' },
  '3': { dat: 'e', loc: 'te', abl: 'ten', acc: 'ü' },
  '4': { dat: 'e', loc: 'te', abl: 'ten', acc: 'ü' },
  '5': { dat: 'e', loc: 'te', abl: 'ten', acc: 'i' },
  '6': { dat: 'ya', loc: 'da', abl: 'dan', acc: 'yı' },
  '7': { dat: 'ye', loc: 'de', abl: 'den', acc: 'yi' },
  '8': { dat: 'e', loc: 'de', abl: 'den', acc: 'i' },
  '9': { dat: 'a', loc: 'da', abl: 'dan', acc: 'u' },
};

const PIECE_VARS = new Set(['piece', 'was', 'captured']);

const OPENING_TR: Record<string, string> = {
  'Ruy Lopez': 'Ruy Lopez (İspanyol Açılışı)',
  'Italian Game': 'İtalyan Oyunu',
  'Scotch Game': 'İskoç Oyunu',
  'Giuoco Piano': 'Giuoco Piano',
  'Two Knights Defense': 'İki At Savunması',
  'London System': 'Londra Sistemi',
  "Queen's Gambit": 'Vezir Gambiti',
  'English Opening': 'İngiliz Açılışı',
  'Bongcloud Attack': 'Bongcloud Atağı',
  'Sicilian Defense': 'Sicilya Savunması',
  'French Defense': 'Fransız Savunması',
  'Caro-Kann Defense': 'Caro-Kann Savunması',
  "King's Indian Defense": 'Şah Hint Savunması',
  "Queen's Gambit Declined": 'Reddedilmiş Vezir Gambiti',
  'Scandinavian Defense': 'İskandinav Savunması',
  'Bongcloud Defense': 'Bongcloud Savunması',
};
const SQUARE_VARS = new Set(['from', 'to', 'sq', 'king', 'over', 'bad']);

const upperFirst = (s: string, lang: 'tr' | 'en') => (s ? s[0].toLocaleUpperCase(lang === 'tr' ? 'tr-TR' : 'en-US') + s.slice(1) : s);

/** An opening's name in the interface language, where the game has a translation. */
export function trOpening(name: string, lang: 'tr' | 'en'): string {
  return lang === 'tr' ? (OPENING_TR[name] ?? name) : name;
}

/** Fills {name} and {name|form} placeholders (the Evil Gotham opponent's lines use the same templates). */
export function fill(tpl: string, vars: Record<string, string | number>, lang: 'tr' | 'en'): string {
  return tpl.replace(/\{(\w+)(?:\|(\w+))?\}/g, (_m, name: string, form?: string) => {
    const raw = vars[name];
    if (raw === undefined) return '';
    const v = String(raw);
    if (PIECE_VARS.has(name) && v.length === 1) {
      const t = v as PieceType;
      if (lang === 'en') return form === 'Name' ? upperFirst(PIECE_EN[t], 'en') : PIECE_EN[t];
      if (form === 'Name') return upperFirst(PIECE_TR.name[t], 'tr');
      if (form === 'My') return upperFirst(PIECE_TR.my[t], 'tr');
      if (form === 'Myacc') return upperFirst(PIECE_TR.myacc[t], 'tr');
      return (PIECE_TR[form ?? 'name'] ?? PIECE_TR.name)[t];
    }
    if (SQUARE_VARS.has(name) && lang === 'tr' && form && (form in SQ_TR['1'] || form === 'lki')) {
      // lki: the locative with -ki ("e5'teki").
      const end = SQ_TR[v[v.length - 1]]?.[(form === 'lki' ? 'loc' : form) as 'dat'];
      return end ? `${v}'${end}${form === 'lki' ? 'ki' : ''}` : v;
    }
    if (name === 'opening' && form === 'tr') return trOpening(v, 'tr');
    return v;
  });
}

/** The last template used per key: the same sentence never comes twice in a row. */
const lastUsed = new Map<string, number>();

/** One line of the ChatGPT opponent, in the interface language. */
export function say(talk: Talk, lang: 'tr' | 'en', rng: () => number = Math.random): string {
  const bank = lang === 'tr' ? tr : en;
  const opts = bank[talk.key] ?? en[talk.key] ?? [];
  if (!opts.length) return '';
  let i = Math.min(opts.length - 1, Math.floor(rng() * opts.length));
  const memo = `${lang}:${talk.key}`;
  if (opts.length > 1 && lastUsed.get(memo) === i) i = (i + 1 + Math.floor(rng() * (opts.length - 1))) % opts.length;
  lastUsed.set(memo, i);
  const tpl = opts[i];
  const text = fill(tpl, talk.vars ?? {}, lang).replace(/\s+/g, ' ').trim();
  // Lines that open with a piece name start a sentence; moves (e4, Nf3) keep their case.
  return /^\{(piece|was|captured)/.test(tpl) ? upperFirst(text, lang) : text;
}

/** For tests: every template of every key, for a language. */
export function allTemplates(lang: 'tr' | 'en'): [TalkKey, string[]][] {
  return Object.entries(lang === 'tr' ? tr : en) as [TalkKey, string[]][];
}
