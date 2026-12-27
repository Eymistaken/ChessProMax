/**
 * What Evil Gotham says, in Turkish and English, and how he says it.
 *
 * He is a parody of the "Evil GothamChess" meme: a coach who never helps,
 * asks questions he already knows the answer to, and turns every answer
 * against the player. There is no voice in the game, so each line carries
 * its delivery instead: how fast it appears, where it pauses, how large it
 * is. The insults are about chess and nothing else.
 *
 * Conversations of a few questions are in evil/talks.ts.
 *
 * Markup: `~` is a pause, `*word*` is the word he leans on, {name} and
 * {name|form} are filled in as in gpt/lines.ts. The player's {name} may be
 * missing, so every key needs a line that also works without it.
 */

import { fill } from '../gpt/lines.ts';
import { nextVersion } from './memory.ts';
import type { Said } from './talks.ts';

export type Lang = 'tr' | 'en';
/**
 * His portraits, and he is never angry in them: that is what is wrong with him.
 * idle: the plain look (while he rests it is replaced by a worse one the darker
 * it gets, see panel.ts). stare: the same with pinprick pupils. smile: lips
 * closed. grin, beam: teeth, more and more of them. gape: the mouth wide open,
 * for shouts. lamps: the eyes are lit, before a shot. mad and teacher: when he
 * wipes the board and asks what a pawn is. broken: he lost.
 */
export type Face = 'idle' | 'stare' | 'smile' | 'grin' | 'beam' | 'gape' | 'lamps' | 'mad' | 'teacher' | 'broken';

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
  intro: L('calm', 'idle', ['Otur. ~ {name}, değil mi? ~ Göreceğiz.', 'Otur, {name}. ~ Ders başladı.', 'Işığı ben söndürdüm. ~ Tahtayı görüyorsun. ~ Yeter.', 'Merhaba, {name}. ~ Öteki antrenörün gelmeyecek.'], ['Sit down. ~ {name}, is it? ~ We will see.', 'Sit down, {name}. ~ The lesson has started.', 'I turned off the light. ~ You can see the board. ~ That will do.', 'Hello, {name}. ~ Your other coach is not coming.']),
  introAgain: L('calm', 'smile', ['Geri geldin. ~ Cesaret mi bu ~ yoksa hafıza kaybı mı?', 'Yine sen. ~ Derslerini yapmadın, değil mi?', 'Kapıyı kilitlemiştim. ~ Yine de girdin.', 'Sandalyen hâlâ sıcak.', 'Taşları yeni dizmiştim. ~ Onlar da seni bekliyordu.', 'Geleceğini biliyordum. ~ Hep geliyorlar.', '{name}. ~ Tam da seni düşünüyordum.', 'Geçen seferden beri tek kelime konuşmadım.'], ['You came back. ~ Is that courage ~ or memory loss?', "You again. ~ You didn't do your lessons, did you?", 'I locked the door. ~ You came in anyway.', 'Your chair is still warm.', 'I had just set up the pieces. ~ They were waiting for you too.', 'I knew you would come. ~ They always do.', '{name}. ~ I was just thinking of you.', 'I have not said a word since last time.']),
  introResume: L('calm', 'idle', ['Gittin. ~ Ben bekledim. ~ Kaldığımız yerden.', 'Kapatınca biteceğini mi sandın?', 'Sen yokken tahtaya baktım. ~ Daha kötü görünüyor.', 'Hiçbir şeye dokunmadım. ~ Gerek yoktu.'], ['You left. ~ I waited. ~ Where were we.', 'Did you think closing it would end it?', 'I looked at the board while you were gone. ~ It looks worse.', 'I did not touch anything. ~ There was no need.']),
  askElo: L('question', 'idle', ['Kaç elon var?', 'Elon kaç? ~ Doğrusunu söyle.'], ["What's your rating?", 'Your rating? ~ The real one.']),
  eloLow: L('sarcasm', 'idle', ['800. ~ Piyonların bile senden utanıyor.', '800. ~ Bunu yüksek sesle söylemen cesaret ister.'], ['800. ~ Even your pawns are ashamed of you.', '800. ~ It takes courage to say that out loud.']),
  eloMid: L('calm', 'idle', ['1500. ~ En tehlikelisi. ~ Bildiğini *sanan.*', '1500. ~ Üç açılış ezberledin. ~ Üçünü de yanlış.'], ['1500. ~ The dangerous kind. ~ The kind that *thinks* it knows.', '1500. ~ You memorized three openings. ~ All three of them wrong.']),
  eloHigh: L('sarcasm', 'stare', ["2000'in üstü. ~ Yalan söylerken bile tempon bozuk.", "2000'in üstü. ~ Güzel. ~ Yüksekten düşenleri severim."], ['2000 plus. ~ You even lie out of tempo.', '2000 plus. ~ Good. ~ I like the ones who fall from high up.']),
  eloDunno: L('calm', 'smile', ['Ben biliyorum. ~ Sana söylemeyeceğim.', 'Bilmiyorsun. ~ Tahta biliyor.'], ['I know it. ~ I am not going to tell you.', 'You do not know. ~ The board does.']),

  // --- Good move or bad move -------------------------------------------
  askGoodBad: L('question', 'stare', ['İyi hamle mi, ~ kötü hamle mi?', '{san}. ~ İyi hamle mi, kötü hamle mi?', 'Az önceki hamlen. ~ İyi miydi, ~ kötü müydü?', 'Şimdi söyle. ~ Bu iyi bir hamle miydi, ~ kötü bir hamle mi?', '{san} oynadın. ~ İyi mi yaptın, ~ kötü mü?'], ['Good move ~ or bad move?', '{san}. ~ Good move or bad move?', 'Your last move. ~ Was it good ~ or was it bad?', 'Now tell me. ~ Was that a good move ~ or a bad move?', 'You played {san}. ~ Was that good ~ or was it bad?']),
  askGoodBadAgain: L('question', 'stare', ['İyi mi, ~ kötü mü?', 'İki seçenek var. ~ İyi. ~ Kötü.'], ['Good ~ or bad?', 'There are two options. ~ Good. ~ Bad.']),
  askMoves: L('question', 'stare', 'İyi miydiler, ~ kötü müydüler?', 'Were they good ~ or were they bad?'),
  knowDifference: L('shout', 'gape', 'Demek farkı biliyorsun!', 'So you do know the difference!'),
  sabotage: L('calm', 'smile', ['Oyunumu bilerek sabote edersen ~ seni *balık* gibi mat ederim.', 'O zaman bunu ~ bilerek yaptın.', 'Biliyorsun ~ ve yine de oynadın. ~ Bu daha kötü.'], ['If you deliberately sabotage my game ~ I will checkmate you like a *fish.*', 'Then you did it ~ on purpose.', 'You know ~ and you still played it. ~ That is worse.']),
  badAgain: L('calm', 'idle', ['Evet. ~ Kötüydü. ~ Elin yine de gitti.', 'İki şıktan birini tutturdun. ~ Tebrikler.', 'Kötü değil. ~ *Çok* kötü.', 'Öğreniyorsun. ~ Taşların için geç.', 'Bunu oynamadan önce bilmek ~ daha faydalı olurdu.', 'Doğru. ~ Sıradaki de kötü olacak.'], ['Yes. ~ It was bad. ~ And your hand went there anyway.', 'One out of two. ~ Congratulations.', 'Not bad. ~ *Terrible.*', 'You are learning. ~ Too late for your pieces.', 'It would have been more useful ~ to know that before you played it.', 'Correct. ~ The next one will be bad too.']),
  askWhyPlay: L('question', 'stare', ['Kötüydü. ~ O zaman neden oynadın?', 'Kötü olduğunu biliyordun. ~ Neden oynadın?'], ['It was bad. ~ Then why did you play it?', 'You knew it was bad. ~ Why did you play it?']),
  playUnseen: L('sarcasm', 'idle', ['Altmış dört kare. ~ Fazla mı geldi?', 'Görmedin. ~ Bakıyordun ama.'], ['Sixty-four squares. ~ Too many for you?', 'You did not see it. ~ You were looking right at it.']),
  playHope: L('calm', 'smile', ['Umut bir hamle değil.', 'Görmeyeceğimi umdun. ~ Ben hiç göz kırpmam.'], ['Hope is not a move.', 'You hoped I would not see it. ~ I never blink.']),
  martin: L('disgust', 'stare', ["Aman Tanrım. ~ Buraya *Martin'i* aldıklarını bilmiyordum.", 'Bunu *Martin* de söylemişti. ~ Kaybetti.'], ['Dear God. ~ I did not know they let *Martin* in here.', '*Martin* said that too. ~ He lost.']),
  separate: L('disgust', 'stare', ['*Brilliant* ile *blunder* arasındaki farkı göremiyor musun sen?', 'İyi mi? ~ O zaman kötüsünü *hiç* görmek istemem.', 'İyi. ~ Kimin için?', 'Buna iyi diyorsan ~ sorun hamlede değil, *sende.*', 'Tahtaya bak. ~ Şimdi bir daha söyle. ~ Yüzün kızarmadan.'], ['Am I to understand that you cannot separate *brilliant* from *blunder?*', 'Good? ~ Then I *never* want to see a bad one.', 'Good. ~ For whom?', 'If you call that good ~ the move is not the problem. ~ *You* are.', 'Look at the board. ~ Now say it again. ~ With a straight face.']),
  sureYouDo: L('sarcasm', 'idle', ['Bal gibi biliyorsun.', 'Biliyorsun. ~ Söylemek istemiyorsun.'], ['Sure you do.', 'You know. ~ You just do not want to say it.']),
  iAnswered: L('calm', 'idle', ['Kötüydü. ~ Cevabı da ben verdim.', 'Sustun. ~ Demek kötüydü.', 'Kötü. ~ O kadar zor değildi.'], ['It was bad. ~ There. I answered for you.', 'You said nothing. ~ So it was bad.', 'Bad. ~ That was not so hard.']),
  answerNow: L('shout', 'gape', ['Cevap ver!', 'Sana soruyorum!', 'Bana bak ~ ve cevap ver!'], ['Answer!', 'I am asking you!', 'Look at me ~ and answer!']),
  silent: L('calm', 'stare', ['Sessizlik. ~ Verdiğin en iyi cevap bu.', 'Susuyorsun. ~ Taşların da.', 'Cevap vermedin. ~ Not aldım.', 'Peki. ~ Sonra yine sorarım.', 'Duymadın mı, ~ duymak mı istemedin?'], ['Silence. ~ The best answer you have given.', 'Nothing to say. ~ Neither do your pieces.', 'No answer. ~ I made a note of that.', 'Fine. ~ I will ask again later.', 'You did not hear me, ~ or you did not want to?']),
  ignored: L('sarcasm', 'stare', ['Sana bir soru sordum.', 'Ben soru soruyorum. ~ Sen taş oynatıyorsun.', 'Soru sormuştum. ~ Cevabın bu mu?', 'Beni duymazdan geldin. ~ Bir kez.', 'Acelen mi var?'], ['I asked you a question.', 'I ask you a question. ~ You move a piece.', 'I asked something. ~ Is that your answer?', 'You ignored me. ~ Once.', 'Are you in a hurry?']),
  askWhyBad: L('question', 'stare', 'Bunun neden kötü hamle olduğunu göster.', 'Show me why this is a bad move.'),
  tedTalk: L('shout', 'gape', 'Ne bu, TED konuşması mı? ~ Tahtada oyna!', 'What is this, a TED Talk? ~ Play on the board!'),
  whyWeak: L('disgust', 'smile', ['Doğru cevap. ~ Ama kendin bile inanmıyorsun.', 'Şahın açıkta. ~ Şimdi mi fark ettin?'], ['The right answer. ~ And even you do not believe it.', 'Your king is out in the open. ~ You noticed that *now?*']),
  askRush: L('question', 'idle', 'Acele mi ediyordun, ~ oyalanıyor muydun?', 'Were you rushing ~ or were you dragging?'),
  dragging: L('disgust', 'stare', ['Oyalanıyordun. ~ Üç saniyede kötü hamle bulmak için mi?', 'Oyalanıyordun. ~ Tam benim tempom değil.'], ['Dragging. ~ To find a bad move?', 'Dragging. ~ Not quite my tempo.']),
  rushed: L('disgust', 'stare', ['Acele. ~ Nereye? ~ *Mata* mı?', 'Acele ettin. ~ Yanlış kareye tam vaktinde vardın.'], ['Rushing. ~ Where to? ~ *Checkmate?*', 'You rushed. ~ And got to the wrong square right on time.']),

  // --- He takes a move back --------------------------------------------
  takeBack: L('calm', 'lamps', ['Hayır. ~ Baştan.', 'Tam benim hamlem değil. ~ Baştan.', 'Bu hamleyi görmedim. ~ Sen de oynamadın.', 'Yerine koydum. ~ Bir daha.', 'Bu olmadı. ~ Tekrar.', 'Onu benim tahtamda oynayamazsın.'], ['No. ~ Again.', 'Not quite my move. ~ Again.', 'I did not see that move. ~ You did not play it.', 'I put it back. ~ Again.', 'That did not happen. ~ Again.', 'You do not play that on my board.']),
  takeBackAngry: L('shout', 'gape', ['Hayır! ~ Baştan!', 'Yine mi? ~ Baştan!', 'Kaldır şunu! ~ Tekrar!', 'Olmaz! ~ Bir daha!'], ['No! ~ Again!', 'Again? ~ From the top!', 'Get that off my board! ~ Again!', 'No! ~ Once more!']),
  sameMove: L('shout', 'gape', ['Aynı hamle mi?', 'Yine mi bu?'], ['The same move?', 'That again?']),
  liveWithIt: L('calm', 'smile', ['Peki. ~ Bununla yaşa.', 'Tamam. ~ Kalsın. ~ Pişman olacaksın.'], ['Fine. ~ Live with it.', 'All right. ~ It stays. ~ You will be sorry.']),
  retryFine: L('sarcasm', 'idle', ['Buna düzeltmek mi diyorsun?', 'Bunu ilk seferde oynayamıyor muydun?', 'Daha az kötü. ~ Kutlama yapma.', 'Demek istersen oluyormuş.'], ['Is that what you call fixing it?', 'You could not play that the first time?', 'Less bad. ~ Do not celebrate.', 'So you can do it when you have to.']),

  // --- The laser as a move ---------------------------------------------
  askErase: L('calm', 'idle', 'Sence {piece|youracc} neden yok ettim, ~ {name}?', 'Why do you suppose I just obliterated your {piece}, ~ {name}?'),
  myBoard: L('calm', 'grin', ['Benim tahtam. ~ Benim kurallarım.', 'Hile mi? ~ Kime şikâyet edeceksin?'], ['My board. ~ My rules.', 'Cheating? ~ Who are you going to tell?']),
  wasAhead: L('calm', 'beam', ['Öndeydin. ~ Artık değilsin.', 'Fazla geldi. ~ Eşitledim.', 'Öndeydin. ~ Kısa sürdü.'], ['You were ahead. ~ Not anymore.', 'You had one too many. ~ I evened it out.', 'You were ahead. ~ It was brief.']),
  noCheck: L('calm', 'lamps', ['Şah mı? ~ Hayır.', 'Bana şah çekilmez.'], ['Check? ~ No.', 'Nobody gives me check.']),
  placed: L('calm', 'grin', ['{piece|Myacc} aldığını mı sandın?', 'Onu alabileceğini sana kim söyledi?', 'Geri geldi. ~ Benimkiler hep geri gelir.'], ['You thought you took my {piece}?', 'Who told you that you could take that?', 'It came back. ~ Mine always do.']),

  // --- The player plays well -------------------------------------------
  askWho: L('calm', 'stare', ['Bu hamleyi sana kim söyledi?', 'Yanında biri mi var? ~ Bu hamle senin değil.'], ['Who told you that move?', 'Is somebody with you? ~ That move is not yours.']),
  whoMe: L('sarcasm', 'idle', 'Sen buldun. ~ Tabii. ~ Bir tane daha bul o zaman.', 'You found it. ~ Of course. ~ Then find another one.'),
  whoNobody: L('calm', 'stare', 'Kimse. ~ Ben de odada yalnızız sanıyordum.', 'Nobody. ~ And I thought we were alone in this room.'),
  whoEngine: L('calm', 'smile', 'Dürüstsün. ~ Cezanı yarıya indirdim. ~ İnandın mı?', 'Honest. ~ I will halve your punishment. ~ Did you believe that?'),
  luck: L('sarcasm', 'idle', ['Şans.', 'Elin kaydı, değil mi?', 'Bozuk saat bile günde iki kez doğruyu gösterir.', 'Bunu ben de görmüştüm. ~ Dün.', 'İyi hamle. ~ Bir daha olmasın.', 'Sevinme. ~ Bunu istiyordum.'], ['Luck.', 'Your hand slipped, did it not?', 'Even a stopped clock is right twice a day.', 'I saw that one too. ~ Yesterday.', 'Good move. ~ Do not let it happen again.', 'Do not be happy. ~ I wanted that.']),
  noBang: L('disgust', 'idle', ['İki ünlem işareti bekliyorsun, değil mi? ~ *Yok.*', 'Biri buna "brilliant" der. ~ Ben *demiyorum.*', 'Alkış mı bekliyorsun? ~ Ellerim meşgul.'], ['You want two exclamation marks. ~ You get *none.*', 'Somebody might call that brilliant. ~ I *do not.*', 'Waiting for applause? ~ My hands are busy.']),

  // --- Remarks on what the player does ---------------------------------
  castle: L('sarcasm', 'idle', ['Rok. ~ Saklanıyorsun.', 'Korkak.', 'Şahını köşeye götürdün. ~ Teşekkürler. ~ Aramam gerekmeyecek.', 'Üç piyonun arkası. ~ Güvende olduğunu mu sandın?'], ['Castling. ~ You are hiding.', 'Coward.', 'You put your king in the corner. ~ Thank you. ~ Now I do not have to look for it.', 'Behind three pawns. ~ And you feel safe?']),
  askCastle: L('question', 'idle', 'Kim korkuyor? ~ Şahın mı, ~ sen mi?', 'Who is scared? ~ Your king, ~ or you?'),
  castleKing: L('sarcasm', 'grin', 'Haklı. ~ Hamlelerini görüyor.', 'He should be. ~ He sees your moves.'),
  castleMe: L('calm', 'smile', 'Güzel. ~ İşe yarıyor.', 'Good. ~ It is working.'),
  gotCheck: L('sarcasm', 'idle', ['Şah çektin. ~ Aferin. ~ Şimdi ne olacak?', 'Sevimli.', 'Şah. ~ Kapıyı çaldın. ~ Evde kimse yok.', 'Şah çekmek plan değildir.'], ['A check. ~ Adorable. ~ Now what?', 'Cute.', 'Check. ~ You knocked. ~ Nobody is home.', 'A check is not a plan.']),
  gotTaken: L('calm', 'idle', ['Al. ~ Yolumdaydı.', 'Onu sana bıraktım.', 'Afiyet olsun. ~ Zehirliydi.', 'Birini aldın. ~ Ben sayıyorum.'], ['Take it. ~ It was in my way.', 'I left that there for you.', 'Enjoy it. ~ It was poisoned.', 'You took one. ~ I am counting.']),
  earlyQueen: L('sarcasm', 'idle', ['Vezir bu kadar erken mi çıkar? ~ Dört hamlede mat mı arıyorsun?', 'Vezirini dışarı saldın. ~ Hava karanlık.'], ['The queen, already? ~ Looking for the four-move mate?', 'You let your queen out. ~ It is dark outside.']),
  doorOff: L('sarcasm', 'idle', ['Şahının kapısını söktün. ~ Kendi elinle.', 'F piyonu. ~ Şahın bundan hoşlanmadı.'], ['You took the door off your own king. ~ By hand.', 'The f-pawn. ~ Your king did not like that.']),
  samePiece: L('disgust', 'idle', ['Yine aynı {piece}. ~ Diğerleri *süs* mü?', '{piece|Name} yoruldu. ~ Öbürleri uyuyor.'], ['The same {piece} again. ~ Are the others *decoration?*', 'Your {piece} is tired. ~ The others are asleep.']),
  askOpening: L('question', 'idle', 'Bu açılışın adı ne?', 'What is this opening called?'),
  openingRight: L('sarcasm', 'idle', 'Adını biliyorsun. ~ Oynamasını bilmiyorsun.', 'You know its name. ~ You do not know how to play it.'),
  openingWrong: L('disgust', 'stare', '{opening|tr}. ~ Adını bilmediğin bir şeyi oynuyorsun.', '{opening}. ~ You are playing something you cannot even name.'),

  // --- Mistakes, without a question ------------------------------------
  poor: L('disgust', 'stare', ['{san}. ~ Bilerek mi yaptın?', 'O kareyi sana kim önerdi?', '*Martin* bile bunu oynamazdı.', 'Satranç takımıma üzülüyorum.', 'Taşı bıraktığın an ~ ben gülümsedim.', '{san}. ~ Bunu bir yere yazacağım. ~ Unutma diye.', 'Dama mı oynuyorsun?', 'Altmış dört kareden ~ *onu* mu seçtin?'], ['{san}. ~ On purpose?', 'Who recommended that square to you?', 'Not even *Martin* would play that.', 'I feel sorry for my chess set.', 'The moment you let go of that piece ~ I smiled.', '{san}. ~ I am writing that down. ~ So you do not forget.', 'Are you playing checkers?', 'Out of sixty-four squares ~ you chose *that* one?']),
  missed: L('calm', 'smile', ['Orada bir şey vardı. ~ Sen görmedin. ~ Ben gördüm.', 'Sana bir hediye bırakmıştım. ~ Üstünden geçtin.', 'Yaklaşmıştın. ~ Sonra uzaklaştın.'], ['There was something there. ~ You did not see it. ~ I did.', 'I left you a gift. ~ You walked right over it.', 'You were close. ~ Then you walked away.']),
  hungQueen: L('disgust', 'stare', ['Vezirin bedava. ~ *İndirim* mi var?', 'Vezirini orada unuttun. ~ *Yine.*', 'Vezirin bana bakıyor. ~ Yardım istiyor.'], ['Your queen is free. ~ Is there a *sale?*', 'You forgot your queen there. ~ *Again.*', 'Your queen is looking at me. ~ She wants help.']),
  whatWasThat: L('shout', 'gape', ['Ne yaptın sen?', 'Bu ne?', 'Sen buna hamle mi diyorsun?', 'Elini tahtadan çek!'], ['What did you just do?', 'What is that?', 'You call that a move?', 'Get your hand off the board!']),
  willPay: L('calm', 'smile', ['Bunun bedelini ~ taşların ödeyecek.', 'Taşlarına söyle. ~ Birazdan geliyorum.', 'Sen oynadın. ~ Onlar ödeyecek.'], ['Your pieces ~ will pay for that.', 'Tell your pieces. ~ I am on my way.', 'You played it. ~ They will pay.']),
  tirade: L('shout', 'gape', ['Vezirini bedava dağıtıp ~ satranç takımımın üstüne ağlayan sen misin?', 'Satranç oynamayı biliyor musun sen?', 'Otuz iki taş var ~ ve hiçbiri seni istemiyor!', 'Tahtayı ters çevirsem ~ daha iyi oynarsın!'], ['You hand out queens for free ~ and then weep all over my chess set?', 'Can you even play chess?', 'There are thirty-two pieces ~ and not one of them wants you!', 'You would play better ~ if I turned the board over!']),

  // --- The drill --------------------------------------------------------
  askPiece: L('question', 'stare', 'Bu hangi taş?', 'What piece is this?'),
  pieceRight: L('shout', 'gape', ['O zaman neden orada duruyor?', 'O zaman neden ona öyle davranıyorsun?'], ['Then why is it standing there?', 'Then why do you treat it like that?']),
  pieceWrong: L('disgust', 'stare', ['O bir {piece}. ~ Satranç oynamayı *biliyor* musun sen?', '{piece|Name}. ~ Adını bile *bilmiyorsun.*'], ['That is a {piece}. ~ Can you *even* play chess?', 'A {piece}. ~ You do not *even* know its name.']),
  askSquare: L('question', 'idle', ['Bu hangi kare?', 'Bu ne?'], ['What square is this?', 'What is that?']),
  askSquare2: L('question', 'idle', 'Evet. ~ Peki *bu* ne?', 'Yes. ~ And what is *that?*'),
  squareRight: L('calm', 'idle', ['Demek tahtayı görüyorsun. ~ O zaman mazeretin kalmadı.', 'Doğru. ~ Şimdi oraya bakmadan oyna.'], ['So you can see the board. ~ Then you have no excuse.', 'Correct. ~ Now play without looking at it.']),
  squareWrong: L('disgust', 'stare', '{sq}. ~ Kenardaki harfler *süs* değil.', '{sq}. ~ The letters on the edge are not *decoration.*'),
  // --- He loses his mind: an empty board, a few easy questions, and everything is back ---
  madStart: L('shout', 'mad', ['Yeter! ~ Bu tahtayı hak etmiyorsun!', 'Dur! ~ En baştan öğreneceksin!', 'Ver şu taşları! ~ Hepsini!'], ['Enough! ~ You do not deserve this board!', 'Stop! ~ We start from nothing!', 'Give me those pieces! ~ All of them!']),
  madClean: L('calm', 'smile', ['Bak. ~ Ne kadar temiz.', 'Boş. ~ Planın gibi.', 'Böyle daha iyi. ~ Şimdi söyle.'], ['Look. ~ So clean.', 'Empty. ~ Like your plan.', 'Better. ~ Now tell me.']),
  madPiece: L('question', 'teacher', ['Bu hangi taş?', 'Bu ne?'], ['What piece is this?', 'What is this?']),
  madPiece2: L('question', 'teacher', ['Peki *bu?*', 'Ya *bu?*'], ['And *this?*', 'And what is *this?*']),
  madReach: L('question', 'teacher', ['Buradan nereye gidebilir?', 'Nereye gider? ~ Göster.'], ['Where can it go from here?', 'Where does it go? ~ Show me.']),
  madSquare: L('question', 'teacher', ['Bu hangi kare?', 'Peki bu kare?'], ['What square is this?', 'And this square?']),
  madCount: L('question', 'teacher', ['Bu tahtada kaç kare var?', 'Kaç kare var? ~ Say.'], ['How many squares are on this board?', 'How many squares? ~ Count.']),
  madWrong: L('disgust', 'stare', ['Hayır.', 'Yanlış.', '*Tabii* ki hayır.'], ['No.', 'Wrong.', 'Of *course* not.']),
  madKnows: L('shout', 'gape', ['Hepsini biliyorsun! ~ O zaman neden böyle oynuyorsun?', 'Hepsi doğru! ~ Neden tahtada yapamıyorsun?'], ['You know all of it! ~ Then why do you play like that?', 'All correct! ~ So why not on the board?']),
  madFails: L('disgust', 'stare', ['Önce bunu öğren. ~ *Sonra* hamle yap.', 'Bunu bilmeden ~ karşıma mı oturdun?'], ['Learn this first. ~ *Then* make a move.', 'You did not know that ~ and you sat down across from me?']),
  madSilent: L('calm', 'smile', ['Boş tahtada bile ~ hamlen yok.', 'Sustun. ~ Taşlar geri dönsün o zaman.'], ['Even on an empty board ~ you have no move.', 'Nothing. ~ Then the pieces can come back.']),
  madBack: L('calm', 'idle', ['Nerede kalmıştık?', 'Hiçbir şey olmadı. ~ Devam.', 'Evet. ~ Sıra bendeydi.'], ['Where were we?', 'Nothing happened. ~ Go on.', 'Yes. ~ It was my move.']),
  askShade: L('question', 'idle', 'Bakmadan söyle. ~ {sq} açık mı, ~ koyu mu?', 'Without looking. ~ Is {sq} light ~ or dark?'),
  shadeRight: L('calm', 'idle', ['Doğru. ~ Baktın.', 'Doğru. ~ İşine yaramayacak.'], ['Correct. ~ You looked.', 'Correct. ~ It will not help you.']),
  shadeWrong: L('disgust', 'stare', ['Yanlış. ~ Üstünde *oynuyorsun.*', 'Kareye bak. ~ Şimdi bana bak. ~ *Utan.*'], ['Wrong. ~ You are *playing* on it.', 'Look at the square. ~ Now look at me. ~ *Be ashamed.*']),
  askLeft: L('calm', 'stare', ['Kaç taşın kaldı? ~ Bakmadan.', 'Kaç taşın kaldı, ~ farkında mısın?'], ['How many pieces do you have left? ~ Without looking.', 'Do you know ~ how many pieces you have left?']),
  leftRight: L('calm', 'smile', ['{left}. ~ Saydın. ~ Demek sen de korkuyorsun.', '{left}. ~ Doğru. ~ Şimdilik.'], ['{left}. ~ You counted. ~ So you are afraid too.', '{left}. ~ Correct. ~ For now.']),
  leftWrong: L('calm', 'grin', ['{left}. ~ Birazdan {less}.', '{left}. ~ Ben senden iyi biliyorum.'], ['{left}. ~ Soon {less}.', '{left}. ~ I know better than you do.']),
  askFavorite: L('calm', 'smile', 'En sevdiğin taş hangisi?', 'Which piece is your favorite?'),
  favoriteOn: L('calm', 'beam', ['Güzel seçim. ~ Önce onu alacağım.', 'Bunu bana söylememeliydin.'], ['Good choice. ~ I will take that one first.', 'You should not have told me that.']),
  favoriteGone: L('calm', 'smile', 'O artık burada yaşamıyor.', 'That one does not live here anymore.'),
  tookFavorite: L('calm', 'beam', ['Bu senin en sevdiğindi.', '{piece|Name}. ~ En sevdiğin. ~ Hatırladım.'], ['That was your favorite.', 'The {piece}. ~ Your favorite. ~ I remembered.']),
  askChoose: L('calm', 'grin', 'Hangisinden vazgeçersin? ~ Seç.', 'Which one would you give up? ~ Choose.'),
  chooseBoth: L('calm', 'beam', ['Peki. ~ İkisini de alacağım.', 'Bak. ~ Onu nasıl da kolay sattın.'], ['Fine. ~ I will take both.', 'Look at that. ~ How easily you sold it.']),
  askThreat: L('question', 'idle', 'Şimdi hangi taşını alacağım?', 'Which piece am I going to take now?'),
  threatRight: L('calm', 'smile', ['Evet. ~ Biliyordun ~ ve izin verdin.', 'Evet. ~ Kurtar onu. ~ Kurtarabilirsen.'], ['Yes. ~ You knew ~ and you let me.', 'Yes. ~ Save it. ~ If you can.']),
  threatWrong: L('calm', 'lamps', 'Hayır. ~ *Bu.*', 'No. ~ *That one.*'),

  // --- His own moves ----------------------------------------------------
  tookQueen: L('calm', 'beam', ['Bir vezirin vardı.', 'Vezirin. ~ Artık benim.', 'Vedalaşmana izin vermedim.', 'Vezirin gitti. ~ Şahın bunu gördü.'], ['You had a queen.', 'Your queen. ~ Mine now.', 'I did not let you say goodbye.', 'Your queen is gone. ~ Your king saw it.']),
  tookPiece: L('calm', 'idle', ['Teşekkür etmeyeceğim.', 'Bir tane daha.', 'Orada durmamalıydı.', 'Ses bile çıkarmadı.', 'Sıradaki kim?'], ['I am not going to thank you.', 'One more.', 'It should not have stood there.', 'It did not even make a sound.', 'Who is next?']),
  giveCheck: L('calm', 'smile', ['Şah. ~ Kaç.', 'Şah. ~ İstediğin kadar koş.', 'Şah. ~ Seni görüyorum.', 'Şah. ~ Kare kalmadı. ~ Şaka. ~ Henüz var.'], ['Check. ~ Run.', 'Check. ~ Run as far as you like.', 'Check. ~ I can see you.', 'Check. ~ No squares left. ~ I am joking. ~ There are still some.']),
  cold: L('calm', 'stare', ['Bunu beş hamle önce gördüm.', 'Acele etme. ~ Sonu değişmiyor.', 'Sessizliği duyuyor musun? ~ Taşların nefesini tutuyor.', 'Sıradaki hamleni biliyorum. ~ O da kötü.', 'Bir oyuncu bana bakıp gülümsemişti. ~ Bir kez.', 'Ben kimseyi çağırmam. ~ Kendileri gelirler.', 'Taşlarını yerinden oynatmadan önce ~ onlara sor.', 'Şu köşedeki kareyi görüyor musun? ~ Şahın orada bitecek.', 'Hiç kıpırdamadım. ~ Fark ettin mi?', 'Gözünü tahtadan ayırma. ~ Bana da bakma.'], ['I saw this five moves ago.', 'Take your time. ~ The ending does not change.', 'Do you hear that? ~ Your pieces are holding their breath.', 'I know your next move. ~ It is bad too.', 'A player smiled at me. ~ Once.', 'I never invite anybody. ~ They come by themselves.', 'Before you move your pieces ~ ask them.', 'Do you see that square in the corner? ~ Your king ends there.', 'I have not moved at all. ~ Did you notice?', 'Keep your eyes on the board. ~ And do not look at me.']),
  spare: L('calm', 'beam', ['Mat vardı. ~ Oynamadım. ~ Daha bitmedik.', 'Seni şimdi bitirebilirdim. ~ İstemedim.', 'Kapı açıktı. ~ Ben kapattım. ~ Kal.'], ['There was a mate. ~ I did not play it. ~ We are not finished.', 'I could have ended it just now. ~ I did not feel like it.', 'The door was open. ~ I closed it. ~ Stay.']),
  askMateIn: L('calm', 'smile', 'Kaç hamle sonra mat oluyorsun?', 'How many moves until you are mated?'),
  mateInRight: L('calm', 'beam', 'Doğru. ~ Saymayı biliyorsun. ~ Geri sayımı sen yap.', 'Correct. ~ You can count. ~ Then count down for me.'),
  mateInWrong: L('calm', 'beam', ['{n}. ~ Saymaya başla.', '{n}. ~ O kadar uzun değil.'], ['{n}. ~ Start counting.', '{n}. ~ It is not that long.']),

  // --- The game slips away ---------------------------------------------
  slipping: L('calm', 'stare', ['Hissediyor musun? ~ Tahta eğiliyor.', 'Bir şey değişti. ~ Hangi hamleydi, ~ biliyor musun?', 'Buradan sonrası aşağı.'], ['Do you feel it? ~ The board is tilting.', 'Something changed. ~ Do you know ~ which move it was?', 'From here on ~ it goes down.']),
  losing: L('calm', 'smile', ['Kaybediyorsun, {name}. ~ Yavaş yavaş. ~ Böylesini severim.', 'Kaybediyorsun. ~ Taşların bunu senden önce anladı.', 'Işık azalıyor, {name}. ~ Fark ettin mi?'], ['You are losing, {name}. ~ Slowly. ~ I like it slow.', 'You are losing. ~ Your pieces knew before you did.', 'The light is going, {name}. ~ Did you notice?']),
  lost: L('calm', 'beam', ['Artık kazanamazsın. ~ Ama ben henüz bitirmedim.', 'Bitti. ~ Ama oyun sürüyor. ~ En sevdiğim kısım.', 'Çıkış yok, {name}. ~ Baktım.'], ['You cannot win anymore. ~ But I am not finished.', 'It is over. ~ But the game goes on. ~ My favorite part.', 'There is no way out, {name}. ~ I checked.']),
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
  continueYes: L('calm', 'beam', ['Güzel.', 'Başka cevap beklemiyordum.'], ['Good.', 'I did not expect another answer.']),
  continueNo: L('calm', 'stare', ['Sormuyordum.', 'Yanlış cevap. ~ Devam ediyoruz.'], ['I was not asking.', 'Wrong answer. ~ We continue.']),
  askCloser: L('calm', 'smile', 'Ekrana biraz yaklaş.', 'Come a little closer to the screen.'),
  closerNo: L('calm', 'beam', 'Fark etmez. ~ Ben gelirim.', 'It does not matter. ~ I will come to you.'),
  askBlink: L('calm', 'stare', 'Göz kırpma.', 'Do not blink.'),
  blinked: L('calm', 'smile', 'Gördüm.', 'I saw it.'),
  noBlink: L('calm', 'stare', 'Hâlâ kırpma.', 'Still do not blink.'),
  askTiny: L('calm', 'stare', 'Bu karenin ortasında küçük bir çizik var. ~ Görüyor musun?', 'There is a tiny scratch in the middle of this square. ~ Can you see it?'),
  tinyLook: L('calm', 'smile', 'Daha yakından bak.', 'Look closer.'),
  countUp: L('calm', 'smile', 'Üçe kadar sayacağım. ~ Bir. ~ İki.', 'I am going to count to three. ~ One. ~ Two.'),
  askScared: L('calm', 'idle', 'Işık gitti geldi. ~ Korktun mu?', 'The light went out for a moment. ~ Did that scare you?'),
  notScared: L('calm', 'smile', 'Güzel.', 'Good.'),
  wasScared: L('sarcasm', 'smile', 'Bir şey yok. ~ Geçti.', 'It was nothing. ~ It is over.'),
  afterScare: L('calm', 'smile', ['Dikkatini topla. ~ Sıra sende.', 'Taş oynamadı. ~ Sen oynadın.', 'Neredeydik?', 'Ben bir şey görmedim. ~ Sen gördün mü?', 'Kalbin hızlı atıyor. ~ Hamlelerin de öyle olsaydı.', 'Geç otur.'], ['Concentrate. ~ It is your move.', 'The pieces did not flinch. ~ You did.', 'Where were we?', 'I did not see anything. ~ Did you?', 'Your heart is fast. ~ If only your moves were.', 'Sit back down.']),

  // --- The player thinks too long --------------------------------------
  waiting: L('calm', 'stare', ['Bakınca taşlar kıpırdamıyor.', 'Bekliyorum.', 'Ben yorulmam.', 'Hâlâ aynı tahta. ~ Hâlâ kötü.', 'Uzun uzun düşünüyorsun. ~ Sonra yine o hamleyi oynayacaksın.'], ['Staring does not move the pieces.', 'I am waiting.', 'I do not get tired.', 'Still the same board. ~ Still bad.', 'You think for a long time. ~ And then you play that move anyway.']),
  clockRuns: L('calm', 'idle', ['Saat çalışıyor. ~ Sen çalışmıyorsun.', 'Süren azalıyor. ~ Benimki değil.'], ['The clock is working. ~ You are not.', 'Your time is running out. ~ Mine is not.']),
  askStare: L('question', 'idle', 'Düşünüyor musun, ~ dua mı ediyorsun?', 'Are you thinking ~ or praying?'),
  stareThink: L('sarcasm', 'idle', 'Stockfish de düşündü. ~ Çoktan bitirdi.', 'Stockfish was thinking too. ~ It finished long ago.'),
  starePray: L('calm', 'beam', 'Seni duyan yok.', 'Nobody is listening.'),
  behindYou: L('calm', 'stare', ['Arkana bakma.', 'Arkandaki kim?', 'Biri daha bizi izliyor.'], ['Do not look behind you.', 'Who is that behind you?', 'Somebody else is watching us.']),

  // --- Requests ---------------------------------------------------------
  noTakeback: L('sarcasm', 'idle', ['Burada hamleleri yalnız ben geri alırım.', 'Geri mi almak istiyorsun? ~ Hayır.', 'O düğme süs.', 'Oynadın. ~ Bitti.'], ['I am the only one who takes moves back here.', 'You want to take it back? ~ No.', 'That button is decoration.', 'You played it. ~ It is done.']),
  noDraw: L('disgust', 'stare', ['Sana *beraberlik* gibi mi görünüyorum?', 'Beraberlik mi? ~ Kiminle?', 'Barış mı istiyorsun? ~ *Şimdi* mi?'], ['Do I look like a *draw* to you?', 'A draw? ~ With whom?', 'You want peace? ~ *Now?*']),

  // --- The end ----------------------------------------------------------
  endMate: L('calm', 'beam', ['Derslerini çalışmaya başla, ~ {name}.', 'Mat. ~ Işığı açık bırak, ~ {name}.', 'Bitti. ~ Yine geleceksin.', 'Şahın artık bende.'], ['Start doing your lessons, ~ {name}.', 'Mate. ~ Leave the light on, ~ {name}.', 'It is over. ~ You will be back.', 'I have your king now.']),
  endTime: L('calm', 'smile', ['Süre doldu. ~ Tam benim tempom değil.', 'Süren bitti. ~ Ben daha yeni başlamıştım.'], ['Time. ~ Not quite my tempo.', 'You are out of time. ~ I was just getting started.']),
  endResign: L('disgust', 'smile', ['Kaçıyorsun. ~ Biliyordum.', 'Taşların hâlâ ayaktaydı. ~ Sen değildin.', 'Terk ettin. ~ *Onları* bırakıp gittin.'], ['You are running. ~ I knew it.', 'Your pieces were still standing. ~ You were not.', 'You resigned. ~ You left *them* behind.']),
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
  unseen: ['Görmedim', "I didn't see it"],
  hoping: ['Umut ettim', 'I was hoping'],
  purposely: ['Bilerek', 'On purpose'],
  light: ['Açık', 'Light'],
  dark: ['Koyu', 'Dark'],
  didNot: ['Kırpmadım', "I didn't"],
  did: ['Kırptım', 'I blinked'],
  seeIt: ['Görüyorum', 'I see it'],
  seeNot: ['Göremiyorum', "I don't see it"],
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
  /** A line of the bank, or `said`: words that belong to one conversation (evil/talks.ts). */
  key?: LineKey;
  said?: Said;
  vars?: Record<string, string | number>;
}

export interface Spoken {
  text: string;
  delivery: Delivery;
  face: Face;
}

const locale = (lang: Lang) => (lang === 'tr' ? 'tr-TR' : 'en-US');

/** For a player without a name: "Sit down, {name}." is "Sit down.", and sentences about the name are left out. */
function nameless(opts: string[]): string[] {
  return opts.map((o) => o.replace(/,\s*(?:~\s*)?\{name\}/g, '')).filter((o) => !o.includes('{name}'));
}

/**
 * One of his lines, in the interface language, with its delivery. Shouts come
 * out in capitals. Of several versions the one heard least comes up, over all
 * games, and never the same one twice in a row (evil/memory.ts).
 */
export function speak(line: Line, lang: Lang, rng: () => number = Math.random): Spoken {
  const e: Entry = line.said ? { d: line.said.d, f: line.said.f, tr: [line.said.text[0]], en: [line.said.text[1]] } : bank[line.key!];
  const all = e[lang];
  const opts = line.vars?.name ? all : nameless(all);
  const i = opts.length > 1 ? nextVersion(`${lang}:${line.key}${opts.length < all.length ? ':-' : ''}`, opts.length, rng) : 0;
  let text = fill(opts[i], line.vars ?? {}, lang).replace(/\s+/g, ' ').trim();
  if (e.d === 'shout') text = text.toLocaleUpperCase(locale(lang));
  return { text, delivery: e.d, face: e.f };
}

/** For tests: every template with its key and delivery. */
export function allLines(lang: Lang): [LineKey, Delivery, string[]][] {
  return (Object.entries(bank) as [LineKey, Entry][]).map(([k, e]) => [k, e.d, e[lang]]);
}

export function allAnswers(): [AnswerKey, [string, string]][] {
  return Object.entries(answers) as [AnswerKey, [string, string]][];
}
