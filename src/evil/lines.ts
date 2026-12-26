/**
 * What Evil Gotham says, in Turkish and English, and how he says it.
 *
 * He is a parody of the "Evil GothamChess" meme: a coach who never helps,
 * asks questions he already knows the answer to, and turns every answer
 * against the player. There is no voice in the game, so each line carries
 * its delivery instead: how fast it appears, where it pauses, how large it
 * is. The insults are about chess and nothing else.
 *
 * Markup: `~` is a pause, `*word*` is the word he leans on, {name} and
 * {name|form} are filled in as in gpt/lines.ts. The player's {name} may be
 * missing, so every key needs a line that also works without it.
 */

import { fill } from '../gpt/lines.ts';

export type Lang = 'tr' | 'en';
/**
 * His portraits, and he is never angry in them: that is what is wrong with him.
 * idle: the plain look (while he rests it is replaced by a worse one the darker
 * it gets, see panel.ts). stare: the same with pinprick pupils. smile: lips
 * closed. grin, beam: teeth, more and more of them. gape: the mouth wide open,
 * for shouts. lamps: the eyes are lit, before a shot. broken: he lost.
 */
export type Face = 'idle' | 'stare' | 'smile' | 'grin' | 'beam' | 'gape' | 'lamps' | 'broken';

/**
 * calm: slow and cold. question: quick and sharp. shout: all of it at once,
 * large, in capitals. disgust: uneven, with a long pause. sarcasm: deadpan.
 */
export type Delivery = 'calm' | 'question' | 'shout' | 'disgust' | 'sarcasm';

interface Entry {
  d: Delivery;
  f: Face;
  tr: string[];
  en: string[];
}

const L = (d: Delivery, f: Face, tr: string | string[], en: string | string[]): Entry => ({
  d,
  f,
  tr: Array.isArray(tr) ? tr : [tr],
  en: Array.isArray(en) ? en : [en],
});

const bank = {
  // --- He appears -------------------------------------------------------
  intro: L('calm', 'idle', ['Otur. ~ {name}, değil mi? ~ Göreceğiz.', 'Otur, {name}. ~ Ders başladı.'], ['Sit down. ~ {name}, is it? ~ We will see.', 'Sit down, {name}. ~ The lesson has started.']),
  introAgain: L('calm', 'smile', ['Geri geldin. ~ Cesaret mi bu, ~ hafıza kaybı mı?', 'Yine sen. ~ Derslerini yapmadın, değil mi?', 'Kapıyı kilitlemiştim. ~ Yine de girdin.'], ['You came back. ~ Is that courage, ~ or memory loss?', "You again. ~ You didn't do your lessons, did you?", 'I locked the door. ~ You came in anyway.']),
  introResume: L('calm', 'idle', ['Gittin. ~ Ben bekledim. ~ Kaldığımız yerden.', 'Kapatınca biteceğini mi sandın?'], ['You left. ~ I waited. ~ Where were we.', 'Did you think closing it would end it?']),
  askElo: L('question', 'idle', 'Kaç elon var?', "What's your rating?"),
  eloLow: L('sarcasm', 'idle', '800. ~ Piyonların bile senden utanıyor.', '800. ~ Even your pawns are ashamed of you.'),
  eloMid: L('calm', 'idle', '1500. ~ En tehlikelisi. ~ Bildiğini *sanan.*', '1500. ~ The dangerous kind. ~ The kind that *thinks* it knows.'),
  eloHigh: L('sarcasm', 'stare', "2000'in üstü. ~ Yalan söylerken bile tempon bozuk.", '2000 plus. ~ You even lie out of tempo.'),
  eloDunno: L('calm', 'smile', 'Ben biliyorum. ~ Sana söylemeyeceğim.', 'I know it. ~ I am not going to tell you.'),

  // --- Good move or bad move -------------------------------------------
  askGoodBad: L('question', 'stare', ['İyi hamle mi, ~ kötü hamle mi?', '{san}. ~ İyi hamle mi, kötü hamle mi?', 'Az önceki hamlen. ~ İyi miydi, ~ kötü müydü?'], ['Good move ~ or bad move?', '{san}. ~ Good move or bad move?', 'Your last move. ~ Was it good ~ or was it bad?']),
  askGoodBadAgain: L('question', 'stare', 'İyi mi, ~ kötü mü?', 'Good ~ or bad?'),
  askMoves: L('question', 'stare', 'İyi miydiler, ~ kötü müydüler?', 'Were they good ~ or were they bad?'),
  knowDifference: L('shout', 'gape', 'Demek farkı biliyorsun!', 'So you do know the difference!'),
  sabotage: L('calm', 'smile', 'Oyunumu bilerek sabote edersen ~ seni *balık* gibi mat ederim.', 'If you deliberately sabotage my game ~ I will checkmate you like a *fish.*'),
  martin: L('disgust', 'stare', ["Aman Tanrım. ~ Buraya *Martin'i* aldıklarını bilmiyordum."], ['Dear God. ~ I did not know they let *Martin* in here.']),
  separate: L('disgust', 'stare', '*Brilliant* ile *blunder* arasındaki farkı göremiyor musun sen?', 'Am I to understand that you cannot separate *brilliant* from *blunder?*'),
  sureYouDo: L('sarcasm', 'idle', 'Bal gibi biliyorsun.', 'Sure you do.'),
  iAnswered: L('calm', 'idle', 'Kötüydü. ~ Cevabı da ben verdim.', 'It was bad. ~ There. I answered for you.'),
  answerNow: L('shout', 'gape', 'Cevap ver!', 'Answer!'),
  silent: L('calm', 'stare', ['Sessizlik. ~ Verdiğin en iyi cevap bu.', 'Susuyorsun. ~ Taşların da.'], ['Silence. ~ The best answer you have given.', 'Nothing to say. ~ Neither do your pieces.']),
  ignored: L('sarcasm', 'stare', ['Sana bir soru sordum.', 'Ben soru soruyorum. ~ Sen taş oynatıyorsun.'], ['I asked you a question.', 'I ask you a question. ~ You move a piece.']),
  askWhyBad: L('question', 'stare', 'Bunun neden kötü hamle olduğunu göster.', 'Show me why this is a bad move.'),
  tedTalk: L('shout', 'gape', 'Ne bu, TED konuşması mı? ~ Tahtada oyna!', 'What is this, a TED Talk? ~ Play on the board!'),
  whyWeak: L('disgust', 'smile', 'Doğru cevap. ~ Ama kendin bile inanmıyorsun.', 'The right answer. ~ And even you do not believe it.'),
  askRush: L('question', 'idle', 'Acele mi ediyordun, ~ oyalanıyor muydun?', 'Were you rushing ~ or were you dragging?'),
  dragging: L('disgust', 'stare', 'Oyalanıyordun. ~ Üç saniyede kötü hamle bulmak için mi?', 'Dragging. ~ To find a bad move?'),

  // --- He takes a move back --------------------------------------------
  takeBack: L('calm', 'lamps', ['Hayır. ~ Baştan.', 'Tam benim hamlem değil. ~ Baştan.', 'Bu hamleyi görmedim. ~ Sen de oynamadın.', 'Yerine koydum. ~ Bir daha.'], ['No. ~ Again.', 'Not quite my move. ~ Again.', 'I did not see that move. ~ You did not play it.', 'I put it back. ~ Again.']),
  takeBackAngry: L('shout', 'gape', ['Hayır! ~ Baştan!', 'Yine mi? ~ Baştan!'], ['No! ~ Again!', 'Again? ~ From the top!']),
  sameMove: L('shout', 'gape', 'Aynı hamle mi?', 'The same move?'),
  liveWithIt: L('calm', 'smile', 'Peki. ~ Bununla yaşa.', 'Fine. ~ Live with it.'),
  retryFine: L('sarcasm', 'idle', ['Buna düzeltmek mi diyorsun?', 'Bunu ilk seferde oynayamıyor muydun?'], ['Is that what you call fixing it?', 'You could not play that the first time?']),

  // --- The laser as a move ---------------------------------------------
  askErase: L('calm', 'idle', 'Sence {piece|youracc} neden yok ettim, ~ {name}?', 'Why do you suppose I just obliterated your {piece}, ~ {name}?'),
  myBoard: L('calm', 'grin', 'Benim tahtam. ~ Benim kurallarım.', 'My board. ~ My rules.'),
  wasAhead: L('calm', 'beam', 'Öndeydin. ~ Artık değilsin.', 'You were ahead. ~ Not anymore.'),
  noCheck: L('calm', 'lamps', 'Şah mı? ~ Hayır.', 'Check? ~ No.'),
  placed: L('calm', 'grin', ['{piece|Myacc} aldığını mı sandın?', 'Onu alabileceğini sana kim söyledi?'], ['You thought you took my {piece}?', 'Who told you that you could take that?']),

  // --- The player plays well -------------------------------------------
  askWho: L('calm', 'stare', 'Bu hamleyi sana kim söyledi?', 'Who told you that move?'),
  whoMe: L('sarcasm', 'idle', 'Sen buldun. ~ Tabii. ~ Bir tane daha bul o zaman.', 'You found it. ~ Of course. ~ Then find another one.'),
  whoNobody: L('calm', 'stare', 'Kimse. ~ Ben de odada yalnızız sanıyordum.', 'Nobody. ~ And I thought we were alone in this room.'),
  whoEngine: L('calm', 'smile', 'Dürüstsün. ~ Cezanı yarıya indirdim. ~ İnandın mı?', 'Honest. ~ I will halve your punishment. ~ Did you believe that?'),
  luck: L('sarcasm', 'idle', ['Şans.', 'Elin kaydı, değil mi?', 'Bozuk saat bile günde iki kez doğruyu gösterir.'], ['Luck.', 'Your hand slipped, did it not?', 'Even a stopped clock is right twice a day.']),
  noBang: L('disgust', 'idle', 'İki ünlem işareti bekliyorsun, değil mi? ~ *Yok.*', 'You want two exclamation marks. ~ You get *none.*'),

  // --- Remarks on what the player does ---------------------------------
  castle: L('sarcasm', 'idle', ['Rok. ~ Saklanıyorsun.', 'Korkak.'], ['Castling. ~ You are hiding.', 'Coward.']),
  askCastle: L('question', 'idle', 'Kim korkuyor? ~ Şahın mı, ~ sen mi?', 'Who is scared? ~ Your king, ~ or you?'),
  castleKing: L('sarcasm', 'grin', 'Haklı. ~ Hamlelerini görüyor.', 'He should be. ~ He sees your moves.'),
  castleMe: L('calm', 'smile', 'Güzel. ~ İşe yarıyor.', 'Good. ~ It is working.'),
  gotCheck: L('sarcasm', 'idle', ['Şah çektin. ~ Aferin. ~ Şimdi ne olacak?', 'Sevimli.'], ['A check. ~ Adorable. ~ Now what?', 'Cute.']),
  gotTaken: L('calm', 'idle', ['Al. ~ Yolumdaydı.', 'Onu sana bıraktım.'], ['Take it. ~ It was in my way.', 'I left that there for you.']),
  earlyQueen: L('sarcasm', 'idle', 'Vezir bu kadar erken mi çıkar? ~ Dört hamlede mat mı arıyorsun?', 'The queen, already? ~ Looking for the four-move mate?'),
  doorOff: L('sarcasm', 'idle', 'Şahının kapısını söktün. ~ Kendi elinle.', 'You took the door off your own king. ~ By hand.'),
  samePiece: L('disgust', 'idle', 'Yine aynı {piece}. ~ Diğerleri *süs* mü?', 'The same {piece} again. ~ Are the others *decoration?*'),
  askOpening: L('question', 'idle', 'Bu açılışın adı ne?', 'What is this opening called?'),
  openingRight: L('sarcasm', 'idle', 'Adını biliyorsun. ~ Oynamasını bilmiyorsun.', 'You know its name. ~ You do not know how to play it.'),
  openingWrong: L('disgust', 'stare', '{opening|tr}. ~ Adını bilmediğin bir şeyi oynuyorsun.', '{opening}. ~ You are playing something you cannot even name.'),

  // --- Mistakes, without a question ------------------------------------
  poor: L('disgust', 'stare', ['{san}. ~ Bilerek mi yaptın?', 'O kareyi sana kim önerdi?', '*Martin* bile bunu oynamazdı.', 'Satranç takımıma üzülüyorum.'], ['{san}. ~ On purpose?', 'Who recommended that square to you?', 'Not even *Martin* would play that.', 'I feel sorry for my chess set.']),
  missed: L('calm', 'smile', 'Orada bir şey vardı. ~ Sen görmedin. ~ Ben gördüm.', 'There was something there. ~ You did not see it. ~ I did.'),
  hungQueen: L('disgust', 'stare', 'Vezirin bedava. ~ *İndirim* mi var?', 'Your queen is free. ~ Is there a *sale?*'),
  whatWasThat: L('shout', 'gape', ['Ne yaptın sen?', 'Bu ne?'], ['What did you just do?', 'What is that?']),
  willPay: L('calm', 'smile', 'Bunun bedelini ~ taşların ödeyecek.', 'Your pieces ~ will pay for that.'),
  tirade: L('shout', 'gape', ['Vezirini bedava dağıtıp ~ satranç takımımın üstüne ağlayan sen misin?', 'Satranç oynamayı biliyor musun sen?'], ['You hand out queens for free ~ and then weep all over my chess set?', 'Can you even play chess?']),

  // --- The drill --------------------------------------------------------
  askPiece: L('question', 'stare', 'Bu hangi taş?', 'What piece is this?'),
  pieceRight: L('shout', 'gape', 'O zaman neden orada duruyor?', 'Then why is it standing there?'),
  pieceWrong: L('disgust', 'stare', 'O bir {piece}. ~ Satranç oynamayı *biliyor* musun sen?', 'That is a {piece}. ~ Can you *even* play chess?'),
  askSquare: L('question', 'idle', 'Bu ne?', 'What is that?'),
  askSquare2: L('question', 'idle', 'Evet. ~ Peki *bu* ne?', 'Yes. ~ And what is *that?*'),
  squareRight: L('calm', 'idle', 'Demek tahtayı görüyorsun. ~ O zaman mazeretin kalmadı.', 'So you can see the board. ~ Then you have no excuse.'),
  squareWrong: L('disgust', 'stare', '{sq}. ~ Kenardaki harfler *süs* değil.', '{sq}. ~ The letters on the edge are not *decoration.*'),
  askThreat: L('question', 'idle', 'Şimdi hangi taşını alacağım?', 'Which piece am I going to take now?'),
  threatRight: L('calm', 'smile', 'Evet. ~ Biliyordun ~ ve izin verdin.', 'Yes. ~ You knew ~ and you let me.'),
  threatWrong: L('calm', 'lamps', 'Hayır. ~ *Bu.*', 'No. ~ *That one.*'),

  // --- His own moves ----------------------------------------------------
  tookQueen: L('calm', 'beam', ['Bir vezirin vardı.', 'Vezirin. ~ Artık benim.'], ['You had a queen.', 'Your queen. ~ Mine now.']),
  tookPiece: L('calm', 'idle', ['Teşekkür etmeyeceğim.', 'Bir tane daha.'], ['I am not going to thank you.', 'One more.']),
  giveCheck: L('calm', 'smile', ['Şah. ~ Kaç.', 'Şah. ~ İstediğin kadar koş.'], ['Check. ~ Run.', 'Check. ~ Run as far as you like.']),
  cold: L('calm', 'stare', ['Bunu beş hamle önce gördüm.', 'Acele etme. ~ Sonu değişmiyor.', 'Sessizliği duyuyor musun? ~ Taşların nefesini tutuyor.'], ['I saw this five moves ago.', 'Take your time. ~ The ending does not change.', 'Do you hear that? ~ Your pieces are holding their breath.']),
  spare: L('calm', 'beam', ['Mat vardı. ~ Oynamadım. ~ Daha bitmedik.', 'Seni şimdi bitirebilirdim. ~ İstemedim.'], ['There was a mate. ~ I did not play it. ~ We are not finished.', 'I could have ended it just now. ~ I did not feel like it.']),
  askMateIn: L('calm', 'smile', 'Kaç hamle sonra mat oluyorsun?', 'How many moves until you are mated?'),
  mateInRight: L('calm', 'beam', 'Doğru. ~ Saymayı biliyorsun. ~ Geri sayımı sen yap.', 'Correct. ~ You can count. ~ Then count down for me.'),
  mateInWrong: L('calm', 'beam', '{n}. ~ Saymaya başla.', '{n}. ~ Start counting.'),

  // --- The game slips away ---------------------------------------------
  slipping: L('calm', 'stare', 'Hissediyor musun? ~ Tahta eğiliyor.', 'Do you feel it? ~ The board is tilting.'),
  losing: L('calm', 'smile', 'Kaybediyorsun, {name}. ~ Yavaş yavaş. ~ Böylesini severim.', 'You are losing, {name}. ~ Slowly. ~ I like it slow.'),
  lost: L('calm', 'beam', 'Artık kazanamazsın. ~ Ama ben henüz bitirmedim.', 'You cannot win anymore. ~ But I am not finished.'),
  singleTear: L('disgust', 'idle', 'Aman Tanrım. ~ Tek damla gözyaşı dökenlerden misin sen?', 'Oh my dear God. ~ Are you one of those *single-tear* people?'),
  rainbow: L('sarcasm', 'idle', 'Sana çift *gökkuşağı* gibi mi görünüyorum?', 'Do I look like a double *rainbow* to you?'),
  askUpset: L('calm', 'idle', 'Keyfin kaçmış olmalı. ~ Üzgün müsün?', 'You must be upset. ~ Are you upset?'),
  upsetNo: L('question', 'stare', 'Yani bunların hiçbiri umurunda değil mi?', 'So you just do not care about any of this?'),
  upsetUltimatum: L('shout', 'gape', 'Üzgün müsün? ~ Evet mi, hayır mı?', 'Are you upset? ~ Yes or no?'),
  upsetIcy: L('calm', 'smile', 'Evet. ~ Üzgünsün.', 'Yes. ~ You are upset.'),
  upsetSay: L('calm', 'stare', 'Söyle.', 'Say it.'),
  upsetAll: L('calm', 'smile', 'Bütün taşlar duysun diye söyle.', 'Say it so all the pieces can hear you.'),
  upsetLouder: L('question', 'stare', 'Daha yüksek.', 'Louder.'),
  upsetLoudest: L('shout', 'gape', 'Daha yüksek!', 'Louder!'),
  upsetEnd: L('calm', 'smile', 'Güzel. ~ Oynamaya devam et.', 'Good. ~ Keep playing.'),
  askContinue: L('calm', 'smile', 'Devam edelim mi?', 'Shall we continue?'),
  continueYes: L('calm', 'beam', 'Güzel.', 'Good.'),
  continueNo: L('calm', 'stare', 'Sormuyordum.', 'I was not asking.'),
  askCloser: L('calm', 'smile', 'Ekrana biraz yaklaş.', 'Come a little closer to the screen.'),
  closerNo: L('calm', 'beam', 'Fark etmez. ~ Ben gelirim.', 'It does not matter. ~ I will come to you.'),
  afterScare: L('calm', 'smile', ['Dikkatini topla. ~ Sıra sende.', 'Taş oynamadı. ~ Sen oynadın.'], ['Concentrate. ~ It is your move.', 'The pieces did not flinch. ~ You did.']),

  // --- The player thinks too long --------------------------------------
  waiting: L('calm', 'stare', ['Bakınca taşlar kıpırdamıyor.', 'Bekliyorum.'], ['Staring does not move the pieces.', 'I am waiting.']),
  clockRuns: L('calm', 'idle', 'Saat çalışıyor. ~ Sen çalışmıyorsun.', 'The clock is working. ~ You are not.'),
  askStare: L('question', 'idle', 'Düşünüyor musun, ~ dua mı ediyorsun?', 'Are you thinking ~ or praying?'),
  stareThink: L('sarcasm', 'idle', 'Stockfish de düşündü. ~ Çoktan bitirdi.', 'Stockfish was thinking too. ~ It finished long ago.'),
  starePray: L('calm', 'beam', 'Seni duyan yok.', 'Nobody is listening.'),
  behindYou: L('calm', 'stare', 'Arkana bakma.', 'Do not look behind you.'),

  // --- Requests ---------------------------------------------------------
  noTakeback: L('sarcasm', 'idle', ['Burada hamleleri yalnız ben geri alırım.', 'Geri mi almak istiyorsun? ~ Hayır.'], ['I am the only one who takes moves back here.', 'You want to take it back? ~ No.']),
  noDraw: L('disgust', 'stare', ['Sana *beraberlik* gibi mi görünüyorum?', 'Beraberlik mi? ~ Kiminle?'], ['Do I look like a *draw* to you?', 'A draw? ~ With whom?']),

  // --- The end ----------------------------------------------------------
  endMate: L('calm', 'beam', 'Derslerini çalışmaya başla, ~ {name}.', 'Start doing your lessons, ~ {name}.'),
  endTime: L('calm', 'smile', 'Süre doldu. ~ Tam benim tempom değil.', 'Time. ~ Not quite my tempo.'),
  endResign: L('disgust', 'smile', ['Kaçıyorsun. ~ Biliyordum.', 'Taşların hâlâ ayaktaydı. ~ Sen değildin.'], ['You are running. ~ I knew it.', 'Your pieces were still standing. ~ You were not.']),
  endRook: L('shout', 'broken', 'Kale kale kale kale kale!', 'Rook rook rook rook rook!'),
  endStalemate: L('disgust', 'broken', 'Pat mı? ~ *Pat* mı?', 'Stalemate? ~ *Stalemate?*'),
  endDraw: L('disgust', 'broken', 'Beraberlik. ~ Buna yarım puan diyorlar. ~ Ben *utanç* diyorum.', 'A draw. ~ They call it half a point. ~ I call it a *disgrace.*'),
  askWin: L('calm', 'stare', 'Şimdi soruma cevap ver. ~ İyi hamle miydi, ~ kötü hamle mi?', 'Now answer my question. ~ Was that a good move ~ or a bad move?'),
  winBad: L('calm', 'broken', 'Kötü hamleydi. ~ ... ~ Bir daha gelme.', 'It was a bad move. ~ ... ~ Do not come back.'),
} satisfies Record<string, Entry>;

export type LineKey = keyof typeof bank;

/** Answers on the buttons (also what the player is shown saying). */
const answers = {
  elo800: ['800 civarı', 'Around 800'],
  elo1500: ['1500 civarı', 'Around 1500'],
  elo2000: ['2000 üstü', 'Over 2000'],
  dunno: ['Bilmiyorum', "I don't know"],
  good: ['İyi hamle', 'Good move'],
  bad: ['Kötü hamle', 'Bad move'],
  goodMany: ['İyiydiler', 'They were good'],
  badMany: ['Kötüydüler', 'They were bad'],
  myMoves: ['Hamlelerim yüzünden mi?', 'My moves?'],
  cheater: ['Hile yapıyorsun!', "You're cheating!"],
  whyKing: ['Şahımı açık bıraktığı için mi?', 'It leaves my king exposed?'],
  whyWell: ['Şimdi, öncelikle...', 'Well, first of all...'],
  whyRush: ['Acele ettim', 'I moved too fast'],
  rushing: ['Acele ediyordum', 'I was rushing'],
  dragging: ['Oyalanıyordum', 'I was dragging'],
  foundIt: ['Ben buldum', 'I found it'],
  nobody: ['Kimse', 'Nobody'],
  engine: ['Stockfish', 'Stockfish'],
  king: ['Şahım', 'My king'],
  me: ['Ben', 'Me'],
  yes: ['Evet', 'Yes'],
  no: ['Hayır', 'No'],
  noQuiet: ['Hayır...', 'No...'],
  iCare: ['Umurumda...', 'I do care...'],
  upset1: ['Üzgünüm...', "I'm upset..."],
  upset2: ['Üzgünüm.', "I'm upset."],
  upset3: ['Üzgünüm!', "I'm upset!"],
  upset4: ['ÜZGÜNÜM!!', "I'M UPSET!!"],
  closer: ['Yaklaştım', "I'm closer"],
  thinking: ['Düşünüyorum', 'Thinking'],
  praying: ['Dua ediyorum', 'Praying'],
  dots: ['...', '...'],
  badQuiet: ['Kötü hamle...', 'Bad move...'],
} satisfies Record<string, [string, string]>;

export type AnswerKey = keyof typeof answers;

export function answerLabel(key: AnswerKey, lang: Lang): string {
  return answers[key][lang === 'tr' ? 0 : 1];
}

const PIECES: Record<string, [string, string]> = {
  p: ['Piyon', 'A pawn'],
  n: ['At', 'A knight'],
  b: ['Fil', 'A bishop'],
  r: ['Kale', 'A rook'],
  q: ['Vezir', 'A queen'],
  k: ['Şah', 'A king'],
};

export function pieceLabel(type: string, lang: Lang): string {
  return PIECES[type]?.[lang === 'tr' ? 0 : 1] ?? type;
}

export interface Line {
  key: LineKey;
  vars?: Record<string, string | number>;
}

export interface Spoken {
  key: LineKey;
  text: string;
  delivery: Delivery;
  face: Face;
}

/** The last template used per key: the same sentence never comes twice in a row. */
const lastUsed = new Map<string, number>();

const locale = (lang: Lang) => (lang === 'tr' ? 'tr-TR' : 'en-US');

/** For a player without a name: "Sit down, {name}." is "Sit down.", and sentences about the name are left out. */
function nameless(opts: string[]): string[] {
  return opts.map((o) => o.replace(/,\s*(?:~\s*)?\{name\}/g, '')).filter((o) => !o.includes('{name}'));
}

/** One of his lines, in the interface language, with its delivery. Shouts come out in capitals. */
export function speak(line: Line, lang: Lang, rng: () => number = Math.random): Spoken {
  const e: Entry = bank[line.key];
  const opts = line.vars?.name ? e[lang] : nameless(e[lang]);
  let i = Math.min(opts.length - 1, Math.floor(rng() * opts.length));
  const memo = `${lang}:${line.key}`;
  if (opts.length > 1 && lastUsed.get(memo) === i) i = (i + 1) % opts.length;
  lastUsed.set(memo, i);
  let text = fill(opts[i], line.vars ?? {}, lang).replace(/\s+/g, ' ').trim();
  if (e.d === 'shout') text = text.toLocaleUpperCase(locale(lang));
  return { key: line.key, text, delivery: e.d, face: e.f };
}

/** For tests: every template with its key and delivery. */
export function allLines(lang: Lang): [LineKey, Delivery, string[]][] {
  return (Object.entries(bank) as [LineKey, Entry][]).map(([k, e]) => [k, e.d, e[lang]]);
}

export function allAnswers(): [AnswerKey, [string, string]][] {
  return Object.entries(answers) as [AnswerKey, [string, string]][];
}
