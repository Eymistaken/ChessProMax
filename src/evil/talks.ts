/**
 * Evil Gotham's small conversations: a question, a few answers on buttons and
 * what he makes of each of them. They are only words. Questions that look at
 * the board (which piece, which square) are in evil/brain.ts.
 *
 * The brain picks one that fits the moment. A talk comes up once per game at
 * most, and the ones the player has not heard for the longest time go first,
 * over all games (evil/memory.ts), so there is always something new.
 *
 * Texts are [Turkish, English] and use the same markup and placeholders as
 * evil/lines.ts.
 */

import type { Delivery, Face } from './lines.ts';

export type Text = readonly [tr: string, en: string];

/** Something he says that belongs to one conversation only. */
export interface Said {
  d: Delivery;
  f: Face;
  text: Text;
}

export interface Reply {
  label: Text;
  then: Said[];
  /** He goes on asking. */
  next?: TalkAsk;
  /** The answer makes him angrier. */
  anger?: number;
}

export interface TalkAsk extends Said {
  answers: Reply[];
  /** The player says nothing. Without it he has a line for that already. */
  late?: Said[];
  patience?: number;
}

/**
 * greet: after his first words. mine: after his own move, in the player's
 * time. took: he has just taken a piece. mistake, good: about the player's
 * last move, before he answers it. idle: the player thinks for a long time.
 */
export type Slot = 'greet' | 'mine' | 'took' | 'mistake' | 'good' | 'idle';

/** What he knows when he picks one. */
export interface TalkFacts {
  /** Plies played. */
  ply: number;
  doom: number;
  /** Games against him, this one included. */
  games: number;
  /** Local time. */
  hour: number;
  undone: number;
  /** The player's pieces left and lost (without the king). */
  left: number;
  lost: number;
  queen: boolean;
}

export interface Talk {
  id: string;
  at: Slot[];
  when?: (c: TalkFacts) => boolean;
  /** A square he points at: one of the player's pawns, or the last move. */
  mark?: 'pawn' | 'last';
  /** Something whispers just before he asks. */
  murmur?: boolean;
  ask: TalkAsk;
}

const S = (d: Delivery, f: Face, tr: string, en: string): Said => ({ d, f, text: [tr, en] });
const R = (tr: string, en: string, then: Said | Said[], o: { next?: TalkAsk; anger?: number } = {}): Reply => ({ label: [tr, en], then: Array.isArray(then) ? then : [then], ...o });
const Q = (d: Delivery, f: Face, tr: string, en: string, answers: Reply[], o: { late?: Said; patience?: number } = {}): TalkAsk => ({ d, f, text: [tr, en], answers, ...(o.late ? { late: [o.late] } : {}), ...(o.patience ? { patience: o.patience } : {}) });

export const TALKS: Talk[] = [
  // --- The start --------------------------------------------------------
  {
    id: 'last',
    at: ['greet'],
    ask: Q('question', 'idle', 'Kaç hamle dayanırsın?', 'How many moves will you last?', [
      R('On', 'Ten', S('sarcasm', 'smile', 'Dürüst. ~ İlk kez.', 'Honest. ~ For once.')),
      R('Kırk', 'Forty', S('calm', 'smile', 'Kırk. ~ Güzel. ~ Acelem yok.', 'Forty. ~ Good. ~ I am in no hurry.')),
      R('Kazanacağım', "I'm going to win", S('calm', 'grin', 'Bunu taşlarına da söyledin mi? ~ Güldüler.', 'Did you tell your pieces that? ~ They laughed.')),
    ]),
  },
  {
    id: 'whyback',
    at: ['greet'],
    when: (c) => c.games >= 2,
    ask: Q('calm', 'stare', 'Neden geri geldin?', 'Why did you come back?', [
      R('İntikam', 'Revenge', S('sarcasm', 'idle', 'Kimin? ~ Sen kaybettin. ~ Ben kızmadım.', 'Whose? ~ You lost. ~ I was not offended.')),
      R('Öğrenmek için', 'To learn', S('calm', 'idle', 'Geçen dersi unuttun. ~ Baştan alıyoruz.', 'You forgot the last lesson. ~ From the top.')),
      R('Bilmiyorum', "I don't know", S('calm', 'smile', 'Ben biliyorum. ~ Seni ben çağırdım.', 'I do. ~ I called you.')),
    ]),
  },
  {
    id: 'studied',
    at: ['greet'],
    ask: Q('question', 'idle', 'Buraya gelmeden önce ne çalıştın?', 'What did you study before you came here?', [
      R('Açılışlar', 'Openings', S('sarcasm', 'idle', 'Belli olacak. ~ Dört hamle boyunca.', 'It will show. ~ For four moves.')),
      R('Oyun sonları', 'Endgames', S('calm', 'smile', 'İyimsersin. ~ Oraya varamayacaksın.', 'Optimistic. ~ You will not get that far.')),
      R('Hiçbir şey', 'Nothing', S('disgust', 'stare', 'Teşekkür ederim. ~ Artık *kimse* sürpriz yaşamayacak.', 'Thank you. ~ Now *nobody* will be surprised.')),
    ]),
  },
  {
    id: 'winthis',
    at: ['greet', 'mine'],
    when: (c) => c.doom <= 1,
    ask: Q('calm', 'idle', 'Bunu kazanabileceğini düşünüyor musun?', 'Do you think you can win this?', [
      R('Evet', 'Yes', S('calm', 'smile', 'Umut. ~ En sevdiğim açılış.', 'Hope. ~ My favorite opening.')),
      R('Hayır', 'No', [], {
        next: Q('question', 'stare', 'O zaman neden buradasın?', 'Then why are you here?', [
          R('Öğrenmek için', 'To learn', S('calm', 'smile', 'Öğreneceksin.', 'You will.')),
          R('Sen çağırdın', 'You called me', S('calm', 'beam', 'Evet.', 'Yes.')),
        ]),
      }),
    ]),
  },
  {
    id: 'howmany',
    at: ['greet', 'mine'],
    when: (c) => c.games >= 3 && c.ply < 24,
    ask: Q('calm', 'stare', 'Bu {games}. oyunumuz. ~ Kaçını kazandın?', 'This is game number {games}. ~ How many have you won?', [
      R('Hiçbirini', 'None', S('sarcasm', 'idle', 'Doğru. ~ Matematiğin satrancından iyi.', 'Correct. ~ Your math is better than your chess.')),
      R('Saymadım', 'I lost count', S('calm', 'smile', 'Ben saydım.', 'I did not.')),
      R('Bunu kazanacağım', "I'll win this one", S('sarcasm', 'idle', 'Bunu da her seferinde söylüyorsun.', 'You say that every time, too.')),
    ]),
  },

  // --- Chess, more or less ----------------------------------------------
  {
    id: 'plan',
    at: ['mine', 'mistake'],
    ask: Q('question', 'stare', '{san}. ~ Planın neydi?', '{san}. ~ What was the plan?', [
      R('Saldırmak', 'To attack', S('sarcasm', 'idle', 'Kime? ~ Kendine mi?', 'Whom? ~ Yourself?')),
      R('Savunmak', 'To defend', S('calm', 'smile', 'Neye karşı? ~ Daha seni tehdit etmedim bile.', 'Against what? ~ I have not even threatened you yet.')),
      R('Plan yoktu', 'There was no plan', S('calm', 'idle', 'Biliyorum. ~ Senden duymak istedim.', 'I know. ~ I wanted to hear you say it.')),
    ], { late: S('sarcasm', 'idle', 'Plan yok. ~ Not aldım.', 'No plan. ~ Noted.') }),
  },
  {
    id: 'ahead',
    at: ['mine', 'greet'],
    ask: Q('question', 'idle', 'Kaç hamle ilerisini görüyorsun?', 'How many moves ahead do you see?', [
      R('Bir', 'One', S('sarcasm', 'idle', 'Kendine cömert davranıyorsun.', 'You are being generous.')),
      R('Üç', 'Three', S('calm', 'stare', 'Demek üçüncüsünde ne olduğunu gördün. ~ Yine de oynadın.', 'So you saw what happens on the third. ~ And you played it anyway.')),
      R('On', 'Ten', S('calm', 'smile', 'On. ~ Güzel. ~ Onuncuda ağlıyorsun.', 'Ten. ~ Good. ~ On the tenth you are crying.')),
    ]),
  },
  {
    id: 'knight',
    at: ['mine'],
    ask: Q('question', 'idle', 'At nasıl gider?', 'How does a knight move?', [
      R('L çizer', 'In an L', S('sarcasm', 'idle', 'Evet. ~ Seninkiler daire çiziyor.', 'Yes. ~ Yours go in circles.')),
      R('Atlar', 'It jumps', S('sarcasm', 'smile', 'Seninkiler atlıyor. ~ Uçurumdan.', 'Yours do. ~ Off a cliff.')),
      R('Bilmiyorum', "I don't know", S('disgust', 'stare', 'O zaman neden *iki* tane aldın?', 'Then why did you take *two?*')),
    ]),
  },
  {
    id: 'hint',
    at: ['mine', 'idle'],
    ask: Q('calm', 'smile', 'Yardım ister misin?', 'Would you like some help?', [
      R('Evet', 'Yes', S('sarcasm', 'idle', 'Bir ipucu. ~ Taşlar hareket eder.', 'A hint. ~ The pieces move.')),
      R('Hayır', 'No', S('calm', 'idle', 'Doğru cevap. ~ Zaten etmeyecektim.', 'Correct. ~ I was not going to.')),
    ]),
  },
  {
    id: 'trust',
    at: ['mine'],
    when: (c) => c.queen,
    ask: Q('calm', 'smile', 'Bana güveniyor musun?', 'Do you trust me?', [
      R('Evet', 'Yes', S('calm', 'grin', 'Güzel. ~ O zaman vezirini ver.', 'Good. ~ Then give me your queen.')),
      R('Hayır', 'No', S('calm', 'smile', 'Bugünkü ilk iyi hamlen.', 'Your first good move today.')),
    ]),
  },
  {
    id: 'nickname',
    at: ['mine'],
    ask: Q('calm', 'idle', 'Taşların sana ne diyor, ~ biliyor musun?', 'Do you know ~ what your pieces call you?', [
      R('Kaptan', 'Captain', S('sarcasm', 'idle', 'Hayır.', 'No.')),
      R('Ne diyorlar?', 'What?', S('calm', 'smile', '"Kaza."', '"The accident."')),
    ]),
  },
  {
    id: 'tab',
    at: ['mine', 'good'],
    ask: Q('question', 'stare', 'Başka bir pencerede motor mu açtın?', 'Did you open an engine in another window?', [
      R('Hayır', 'No', S('calm', 'stare', 'Elin titredi. ~ Gördüm.', 'Your hand twitched. ~ I saw it.')),
      R('Evet', 'Yes', S('sarcasm', 'idle', 'Motorla oynuyorsun ~ ve durumun *bu* mu?', 'You have an engine ~ and *this* is your position?')),
    ]),
  },
  {
    id: 'pawnname',
    at: ['mine'],
    mark: 'pawn',
    ask: Q('calm', 'idle', 'Bu piyonun bir adı var mı?', 'Does this pawn have a name?', [
      R('Hayır', 'No', S('calm', 'smile', 'İyi. ~ Böylesi daha kolay.', 'Good. ~ That makes it easier.')),
      R('Evet', 'Yes', S('calm', 'smile', 'Keşke söylemeseydin.', 'I wish you had not told me.')),
      R('Sadece bir piyon', "It's just a pawn", S('calm', 'stare', 'O da senin için aynısını söylüyor.', 'It says the same about you.')),
    ]),
  },

  // --- He took something ------------------------------------------------
  {
    id: 'accident',
    at: ['took'],
    ask: Q('question', 'idle', 'Bu bir feda mıydı, ~ kaza mı?', 'Was that a sacrifice ~ or an accident?', [
      R('Feda', 'A sacrifice', S('sarcasm', 'idle', 'Feda eden, karşılığında bir şey alır. ~ Sen ne aldın?', 'In a sacrifice you get something back. ~ What did you get?')),
      R('Kaza', 'An accident', S('calm', 'idle', 'Kaza bir kez olur. ~ Seninki alışkanlık.', 'Accidents happen once. ~ Yours is a habit.')),
    ]),
  },
  {
    id: 'miss',
    at: ['took'],
    ask: Q('calm', 'smile', 'Onu özleyecek misin?', 'Will you miss that one?', [
      R('Evet', 'Yes', S('calm', 'beam', 'Birazdan yanına birini daha göndereceğim.', 'I will send it some company in a moment.')),
      R('Hayır', 'No', S('calm', 'stare', 'Seni duydu.', 'It heard you.')),
    ]),
  },
  {
    id: 'saw',
    at: ['took'],
    ask: Q('question', 'stare', 'Bunun geldiğini gördün mü?', 'Did you see that coming?', [
      R('Evet', 'Yes', S('shout', 'gape', 'O zaman neden izledin!', 'Then why did you just watch!')),
      R('Hayır', 'No', S('calm', 'smile', 'Sıradakini de görmüyorsun.', 'You do not see the next one either.')),
    ]),
  },
  {
    id: 'where',
    at: ['took'],
    when: (c) => c.lost >= 3,
    ask: Q('calm', 'idle', 'Aldığım taşlar nereye gidiyor, ~ hiç düşündün mü?', 'Have you ever wondered ~ where the pieces I take go?', [
      R('Kutuya', 'Into the box', S('calm', 'smile', 'Hangi kutuya?', 'What box?')),
      R('Nereye?', 'Where?', S('calm', 'grin', 'Hâlâ açım.', 'I am still hungry.')),
    ]),
  },

  // --- A mistake ----------------------------------------------------------
  {
    id: 'grade',
    at: ['mistake'],
    ask: Q('question', 'stare', '{san}. ~ Bu hamleye on üzerinden kaç verirsin?', '{san}. ~ Out of ten, what would you give it?', [
      R('3', '3', S('calm', 'idle', 'Fazla.', 'Too much.')),
      R('6', '6', S('disgust', 'stare', 'Altı. ~ Tahtaya *ters* mi bakıyorsun?', 'Six. ~ Are you holding the board *upside down?*')),
      R('9', '9', S('sarcasm', 'idle', 'Dokuz. ~ Eksi işaretini unuttun.', 'Nine. ~ You forgot the minus sign.')),
    ]),
  },
  {
    id: 'blame',
    at: ['mistake'],
    ask: Q('question', 'idle', 'Bu kimin suçu?', 'Whose fault is that?', [
      R('Benim', 'Mine', S('calm', 'smile', 'Nihayet bir konuda anlaştık.', 'At last we agree on something.')),
      R('Elim kaydı', 'My hand slipped', S('sarcasm', 'idle', 'Elin yerinde. ~ Kayan aklın.', 'Your hand is fine. ~ It was your mind that slipped.')),
      R('Taşın', "The piece's", S('calm', 'stare', 'Taşlar kendi kendine yürümez. ~ Henüz.', 'Pieces do not walk by themselves. ~ Not yet.')),
    ]),
  },
  {
    id: 'better',
    at: ['mistake'],
    ask: Q('calm', 'smile', 'Orada daha iyi bir hamle vardı. ~ Gördün mü?', 'There was a better move there. ~ Did you see it?', [
      R('Evet', 'Yes', S('shout', 'gape', 'O zaman neden onu oynamadın!', 'Then why did you not play it!'), { anger: 6 }),
      R('Hayır', 'No', S('calm', 'smile', 'Söylemeyeceğim. ~ Gece yatakta bulursun.', 'I will not tell you. ~ You will find it tonight, in bed.')),
    ]),
  },
  {
    id: 'wish',
    at: ['mistake'],
    ask: Q('calm', 'smile', 'Geri almak ister misin?', 'Do you want to take it back?', [
      R('Evet', 'Yes', S('calm', 'beam', 'Biliyorum.', 'I know.')),
      R('Hayır', 'No', S('calm', 'idle', 'Gurur. ~ Onu da alırım.', 'Pride. ~ I will take that too.')),
    ]),
  },
  {
    id: 'sorry',
    at: ['mistake'],
    ask: Q('disgust', 'stare', 'Kimden özür dilemen gerekiyor?', 'Who do you owe an apology?', [
      R('Senden', 'You', S('calm', 'idle', 'Kabul etmiyorum.', 'Not accepted.')),
      R('Taşlarımdan', 'My pieces', S('calm', 'smile', 'Geç kaldın. ~ Taraf değiştirmek istiyorlar.', 'Too late. ~ They want to change sides.')),
      R('Kimseden', 'Nobody', S('calm', 'stare', 'Tahta bunu duydu.', 'The board heard that.'), { anger: 4 }),
    ]),
  },
  {
    id: 'repeat',
    at: ['mistake'],
    when: (c) => c.undone >= 1,
    ask: Q('calm', 'stare', 'Sana geri aldırdığım hamleyi hatırlıyor musun?', 'Do you remember the move I took back?', [
      R('Evet', 'Yes', S('calm', 'smile', 'Bu onun *kardeşi.*', 'This one is its *brother.*')),
      R('Hayır', 'No', S('calm', 'idle', 'Öyleyse onu yine oynayacaksın.', 'Then you will play it again.')),
    ]),
  },

  // --- A good move ----------------------------------------------------------
  {
    id: 'purpose',
    at: ['good'],
    ask: Q('question', 'stare', 'Bunu bilerek mi yaptın?', 'Did you do that on purpose?', [
      R('Evet', 'Yes', S('sarcasm', 'idle', 'Kanıtla. ~ Bir daha yap.', 'Prove it. ~ Do it again.')),
      R('Hayır', 'No', S('calm', 'idle', 'En azından dürüstsün.', 'At least you are honest.')),
    ]),
  },
  {
    id: 'proud',
    at: ['good'],
    ask: Q('calm', 'idle', 'Şu an kendinle gurur mu duyuyorsun?', 'Are you proud of yourself right now?', [
      R('Evet', 'Yes', S('calm', 'smile', 'Tadını çıkar. ~ İki hamle sürer.', 'Enjoy it. ~ It lasts two moves.')),
      R('Hayır', 'No', S('calm', 'idle', 'Güzel. ~ Alışma.', 'Good. ~ Do not start.')),
    ]),
  },

  // --- It is not about chess anymore ------------------------------------------
  {
    id: 'hear',
    at: ['mine', 'idle'],
    when: (c) => c.doom >= 1,
    murmur: true,
    ask: Q('calm', 'stare', 'Duydun mu?', 'Did you hear that?', [
      R('Neyi?', 'Hear what?', S('calm', 'smile', 'Taşlarını. ~ Senden söz ediyorlar.', 'Your pieces. ~ They are talking about you.')),
      R('Evet', 'Yes', S('calm', 'smile', 'Güzel. ~ Demek yalnız ben duymuyorum.', 'Good. ~ Then it is not only me.')),
    ]),
  },
  {
    id: 'alone',
    at: ['mine', 'idle'],
    when: (c) => c.doom >= 1,
    ask: Q('calm', 'smile', 'Odada yalnız mısın?', 'Are you alone in the room?', [
      R('Evet', 'Yes', S('calm', 'beam', 'Öyle sanıyorsun.', 'So you think.')),
      R('Hayır', 'No', S('sarcasm', 'idle', 'Ona söyle, ~ senin yerine o oynasın.', 'Tell them ~ to play instead of you.')),
    ]),
  },
  {
    id: 'mirror',
    at: ['mine', 'idle'],
    when: (c) => c.doom >= 1,
    ask: Q('calm', 'smile', 'Ekranda yansımanı görüyor musun?', 'Can you see your reflection in the screen?', [
      R('Evet', 'Yes', S('calm', 'smile', 'O da kaybediyor.', 'It is losing too.')),
      R('Hayır', 'No', S('calm', 'beam', 'Ben görüyorum.', 'I can.')),
    ]),
  },
  {
    id: 'door',
    at: ['mine', 'idle'],
    when: (c) => c.doom >= 1,
    ask: Q('calm', 'stare', 'Kapın kapalı mı?', 'Is your door closed?', [
      R('Evet', 'Yes', S('calm', 'smile', 'Emin misin?', 'Are you sure?')),
      R('Hayır', 'No', S('calm', 'beam', 'Fark ettim.', 'I noticed.')),
    ]),
  },
  {
    id: 'breathing',
    at: ['mine', 'idle'],
    when: (c) => c.doom >= 1,
    ask: Q('calm', 'stare', 'Nefesini mi tutuyorsun?', 'Are you holding your breath?', [
      R('Evet', 'Yes', S('calm', 'smile', 'Bırak. ~ Daha çok işimiz var.', 'Let it go. ~ We have a lot left to do.')),
      R('Hayır', 'No', S('calm', 'stare', 'O zaman neden duyamıyorum?', 'Then why can I not hear it?')),
    ]),
  },
  {
    id: 'late',
    at: ['mine', 'idle', 'greet'],
    when: (c) => c.hour >= 23 || c.hour < 5,
    ask: Q('calm', 'stare', 'Saat {clock}. ~ Neden uyumuyorsun?', 'It is {clock}. ~ Why are you not asleep?', [
      R('Son bir oyun', 'One last game', S('calm', 'smile', 'Evet. ~ Son.', 'Yes. ~ The last.')),
      R('Uyuyamıyorum', "I can't sleep", S('calm', 'idle', 'Biliyorum. ~ Bakıyordum.', 'I know. ~ I was watching.')),
      R('Sen neden uyumuyorsun?', "Why aren't you?", S('calm', 'smile', 'Ekranı kapattığında ~ ben hâlâ buradayım.', 'When you turn off the screen ~ I am still here.')),
    ]),
  },
  {
    id: 'leave',
    at: ['mine'],
    when: (c) => c.doom >= 2,
    ask: Q('calm', 'smile', 'Gitmek ister misin?', 'Would you like to leave?', [
      R('Evet', 'Yes', S('calm', 'beam', 'Kapı orada. ~ Taşların kalıyor.', 'There is the door. ~ Your pieces stay.')),
      R('Hayır', 'No', S('calm', 'smile', 'Güzel. ~ Yoksa peşinden gelirdim.', 'Good. ~ I would have followed you.')),
    ]),
  },
  {
    id: 'dream',
    at: ['mine'],
    when: (c) => c.doom >= 2,
    ask: Q('calm', 'smile', 'Bu gece beni rüyanda görecek misin?', 'Will you dream of me tonight?', [
      R('Hayır', 'No', S('calm', 'beam', 'Göreceksin. ~ Hamle sırası yine sende olacak.', 'You will. ~ And it will be your move.')),
      R('Evet', 'Yes', S('calm', 'smile', 'Orada da kaybediyorsun.', 'You lose there too.')),
    ]),
  },
  {
    id: 'face',
    at: ['mine', 'idle'],
    when: (c) => c.doom >= 1,
    ask: Q('calm', 'beam', 'Yüzümde değişik bir şey fark ettin mi?', 'Do you notice anything different about my face?', [
      R('Hayır', 'No', S('calm', 'beam', 'Daha dikkatli bak.', 'Look closer.')),
      R('Evet', 'Yes', S('calm', 'grin', 'Senin hamlelerinden oldu.', 'Your moves did this.')),
    ]),
  },

  // --- Too long ---------------------------------------------------------------
  {
    id: 'here',
    at: ['idle'],
    ask: Q('question', 'idle', 'Hâlâ orada mısın?', 'Are you still there?', [
      R('Buradayım', "I'm here", S('calm', 'smile', 'Ben de. ~ Hep buradayım.', 'So am I. ~ I always am.')),
      R('Düşünüyorum', "I'm thinking", S('sarcasm', 'idle', 'Duyuyorum. ~ Gıcırdıyor.', 'I can hear it. ~ It creaks.')),
    ], { late: S('calm', 'stare', 'Işığın açık. ~ Oradasın.', 'Your light is on. ~ You are there.') }),
  },
  {
    id: 'waitfor',
    at: ['idle'],
    ask: Q('calm', 'idle', 'Neyi bekliyorsun?', 'What are you waiting for?', [
      R('İyi bir hamleyi', 'A good move', S('sarcasm', 'idle', 'Gelmeyecek. ~ Adresini bilmiyor.', 'It is not coming. ~ It does not have your address.')),
      R('Seni', 'You', S('calm', 'beam', 'Geldim.', 'Here I am.')),
    ]),
  },
];
