/**
 * Story bank: every piece of text the "every piece has a story" layer can show.
 *
 * English is the main bank (largest and most varied). Turkish is a smaller
 * bank; when a Turkish pool runs dry the story engine falls back to English.
 *
 * Authoring rules
 * - Titles, chapter titles and second lines are written in lowercase and
 *   upper-cased at render time (Turkish with the 'tr' locale, so i -> İ and
 *   ı -> I are always right). Subs (whispers) and mottos are sentence case and
 *   shown exactly as written.
 * - Hard limits after rendering: title 30 chars (aim 22), line 40 chars. The
 *   engine skips any rendering that does not fit, and the tests check that
 *   every template fits with realistic values.
 * - Placeholders (resolved in story.ts):
 *     {a} {v}            subject / counterpart piece name ("knight", "at")
 *     {a:gen} ...        Turkish case of a piece name: gen acc dat abl loc ins poss
 *     {E} {T}            subject persona epithet / title (already upper case)
 *     {from} {sq}        subject origin square / current (or death) square
 *     {vfrom} {vsq}      same for the counterpart
 *     {from:abl} ...     Turkish case suffix after a square ("g1'den", "e4'ten")
 *     {last} {vlast}     last piece captured by subject / counterpart
 *     {kill-list}        everything the subject captured, in order
 *     {moves} {kills} {waited} {dist} {checks} {vmoves} {vkills}
 *     {mate} {streak} {turn} {born}           bare numbers
 *     {#moves} {#kills} ...                   number + noun ("7 moves", "1 victim", "7 hamle")
 *   A template whose placeholders cannot be resolved is skipped.
 * - Facts: a template that claims something only true in some cases starts
 *   with a condition prefix, checked against the subject:
 *     [q] [nb] ...   subject type is one of these letters (pnbrqk)
 *     [k2]           subject has captured at least 2 pieces
 *     [w8]           subject sat out at least 8 of its side's turns before this move
 *     [m1]           subject has made exactly 1 move (this is its first)
 *   Everything without a prefix must be true for any event of its pool.
 * - The counterpart {v} is the victim, except for 'death' cards, where the
 *   subject {a} is the fallen piece and {v} is its killer.
 * - No low-effort meme words: the tests reject them.
 */
import type { PieceType } from '../analysis/types.ts';
import type { PersonaMood, PersonaScheme, StoryEventKind } from './story.ts';

export type Lang = 'tr' | 'en';

/** A bilingual template list. `tr` may be empty: the engine then uses English. */
export interface Bi {
  readonly en: readonly string[];
  readonly tr: readonly string[];
}

/** One entry per non-empty line of a template literal. */
function L(block: string): string[] {
  return block
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}
function bi(en: string, tr = ''): Bi {
  return { en: L(en), tr: L(tr) };
}

// ---------------------------------------------------------------------------
// Titles by event kind (piece-agnostic)
// ---------------------------------------------------------------------------

/** Shared title pools mixed into several event kinds. */
export type SharedPool = 'strike' | 'tactic' | 'hero' | 'doom' | 'royal' | 'rise' | 'fall';
export type TitlePoolKey = StoryEventKind | SharedPool;

export const TITLES: Record<TitlePoolKey, Bi> = {
  capture: bi(
    `taken.
    one less.
    gone.
    erased.
    off the board
    it falls.
    clean work
    harvest time
    claimed.
    the board gets quieter
    written out of the story
    collected.
    who's next?
    down it goes
    payment received
    [k2]one more for the pile
    removed.
    [k2]the count goes up
    no witnesses
    it had to go
    the price of standing there
    swept away`,
    `alındı.
    bir eksik
    gitti.
    silindi.
    tahtadan kazındı
    yere serildi
    temiz iş
    hasat zamanı
    avını aldı
    tahta sessizleşiyor
    hikayeden çıkarıldı
    toplandı.
    sıradaki kim?
    av düştü
    ödeme alındı
    bir taş daha`,
  ),
  'big-capture': bi(
    `massive.
    the big one
    that will leave a mark
    a giant falls
    jackpot.
    heavy loss
    a crater on the board
    the scales tip
    they will feel that
    the big gun is silenced
    the balance breaks
    heist.
    big game hunting
    a fortune changes hands
    the heavyweight drops
    material earthquake
    the treasury is empty
    that one hurt
    a king's ransom
    the giant slayer`,
    `dev av
    büyük balık
    bu iz bırakır
    bir dev düştü
    büyük ikramiye
    ağır kayıp
    tahtada krater
    terazi bozuldu
    bunu hissedecekler
    ağır top susturuldu
    dengeler değişti
    vurgun!
    büyük lokma
    servet el değiştirdi`,
  ),
  fork: bi(
    `fork!
    pick one.
    two targets, one strike
    divide and conquer
    one of them dies
    no good options
    split in two
    two pieces, one fate
    either way, you lose
    which one do you save?
    the pincer closes
    double threat
    two doors, one key
    choose your loss
    the impossible choice
    both in the crosshairs
    a fork in the road
    two for the price of one
    something has to give
    there is no right answer`,
    `çatal!
    birini seç
    iki hedef, tek darbe
    böl ve yönet
    biri gidecek
    seçenek yok
    ikiye bölündü
    iki taş, tek kader
    ne yapsan kaybedersin
    hangisini kurtaracaksın?
    kıskaç kapandı
    çifte tehdit
    iki kapı, tek anahtar
    birini feda etmek zorunda`,
  ),
  'royal-fork': bi(
    `royal fork
    the crown, split
    king and queen. both.
    the royal family, cornered
    say goodbye to her
    the palace is open
    two crowns, one blow
    the queen will not survive
    the palace falls
    forking royalty
    the king runs. she dies.
    long live the {a}
    the royal wedding is off
    check, and the queen is gone`,
    `kraliyet çatalı
    taç ikiye bölündü
    kral ve kraliçe aynı anda
    saraya baskın
    vezire veda et
    tahtın kapısı açık
    kraliyet ailesi kıskaçta
    iki taç, tek darbe
    kraliçe kurtulamaz
    saray düştü
    majestelerine çatal
    kral kaçar, kraliçe gider`,
  ),
  pin: bi(
    `pinned.
    frozen.
    don't move.
    nailed to the floor
    a chain around its neck
    move and die
    paralyzed.
    on a leash
    stay. right. there.
    held hostage
    the invisible wall
    the strings pull tight
    it guards what's behind
    locked in place
    chained to the crown
    the cage has no bars`,
    `açmaz!
    kıpırdama.
    yerine çivilendi
    boynunda zincir
    kımıldarsan ölürsün
    felç oldu
    tasma takıldı
    olduğun yerde kal
    rehin alındı
    görünmez duvar
    donup kaldı
    ipler gerildi
    arkasındakini koruyor`,
  ),
  skewer: bi(
    `skewer!
    right through
    the spear goes deep
    x-ray.
    run, and lose the other
    one line, two victims
    pierced.
    line of fire
    through and through
    nothing behind you is safe
    lined up for the kill
    impaled.
    like a bullet through
    the lance finds two`,
    `şiş!
    delip geçti
    mızrak derine indi
    röntgen gibi
    kaçarsan arkadaki gider
    tek hat, iki kurban
    delindi.
    ateş hattı
    içinden geçti
    arkan da güvende değil
    sıraya dizildiler
    saplandı.
    kurşun gibi geçti`,
  ),
  check: bi(
    `check!
    the king trembles
    run.
    knock knock.
    the crown shakes
    no rest for the king
    heads up, your majesty
    the palace alarm
    the king is the target
    eyes on the king
    nowhere is safe
    bow or run
    greetings, your majesty
    the crown is in reach
    the walls are shaking
    answer the door, king
    the king must move
    royal panic`,
    `şah!
    kral titriyor
    kaç!
    tak tak.
    taç sallanıyor
    krala rahat yok
    dikkat, majesteleri
    saray alarmda
    kral hedefte
    gözler kralda
    hiçbir yer güvenli değil
    eğil ya da kaç
    krala selam`,
  ),
  'double-check': bi(
    `double check!
    two blades
    no block. only run.
    twice.
    from both sides
    the king has no answer
    crossfire.
    a two-way ambush
    nothing to block with
    both at once
    two swords at the throat
    block one, die to the other`,
    `çifte şah!
    iki kılıç
    engel yok, sadece kaç
    iki kez.
    iki yandan
    kralın cevabı yok
    çapraz ateş
    iki yönden baskın
    kapanacak yer yok
    ikisi birden`,
  ),
  discovered: bi(
    `discovered attack
    the curtain rises
    from behind
    the hidden blade
    the door was a weapon
    surprise.
    nobody saw the second one
    step aside. fire.
    one move, two threats
    out of the shadow
    the masked attack
    the double edge
    the hidden barrel
    the reveal`,
    `açarak saldırı
    perde açıldı
    arkadan gelen
    gizli kılıç
    kapı aralandı
    sürpriz!
    ikinciyi kimse görmedi
    kenara çekildi, ateş açıldı
    tek hamle, iki tehdit
    gölgeden vurdu
    maskeli saldırı
    çifte bıçak
    saklı namlu`,
  ),
  mate: bi(
    `checkmate.
    it's over.
    the end.
    the crown falls
    the king is dead
    game over.
    no moves left
    the final word
    curtain.
    the throne is empty
    written in stone
    silence.
    history.
    the king's last breath
    mate in {mate}
    countdown: {mate}
    roll the credits
    the last move
    there is no tomorrow
    the war is won`,
    `şah mat
    bitti.
    son.
    taç düştü
    kral öldü
    oyun bitti
    hamle kalmadı
    son söz
    perde.
    taht boş
    taşa yazıldı
    sessizlik.
    tarih yazıldı
    kralın son nefesi
    {mate} hamlede mat
    geri sayım: {mate}`,
  ),
  sacrifice: bi(
    `sacrifice!
    given, not taken
    the price of glory
    an offering
    for the cause
    on purpose.
    no fear.
    a gift.
    trust the process
    it gave itself away
    worth it?
    for the greater good
    a calculated loss
    blood for position
    the bravest move
    nobody gives that away
    the altar is ready
    paid in full
    it knew the cost
    a down payment on victory`,
    `feda!
    verildi, alınmadı
    zaferin bedeli
    bir adak
    dava için
    bilerek.
    korku yok
    hediye.
    sürece güven
    bile bile verdi
    değer miydi?
    büyük amaç için
    hesaplı kayıp`,
  ),
  'queen-sac': bi(
    `queen sacrifice!
    she gave herself
    the empress falls on purpose
    madness or genius?
    no queen. no problem.
    the ultimate offering
    a queen for the crown
    unthinkable.
    the boldest gift
    they will talk about this
    she knew.
    the queen walks into fire
    crown jewel, thrown away
    everything for the win
    she was the price
    the queen's last order`,
    `vezir fedası!
    kendini feda etti
    kraliçe bilerek düştü
    delilik mi dahilik mi?
    vezir yok, sorun yok
    en büyük adak
    taç için kraliçe
    akıl almaz
    en cesur hediye
    bunu yıllarca konuşacaklar
    o biliyordu.`,
  ),
  promotion: bi(
    `promotion!
    a {a} is born
    ascension.
    from nothing to everything
    the crown at last
    it reached for the crown
    the last rank
    born again
    the underdog wins
    from dirt to diamond
    evolution.
    the long walk ends
    [q]welcome, your majesty
    [q]the pawn's dream comes true
    crowned.
    coronation day
    the impossible journey
    a new power rises`,
    `terfi!
    bir {a} doğdu
    yükseliş.
    sıfırdan zirveye
    sonunda taç
    taca uzandı
    son sıra
    yeniden doğdu
    garibanın zaferi
    topraktan elmasa
    evrim.
    uzun yürüyüş bitti
    [q]hoş geldiniz, majesteleri`,
  ),
  underpromotion: bi(
    `underpromotion?!
    not a queen?!
    it chose a {a}
    the humble crown
    a smaller crown
    less is more
    trust me.
    the unexpected heir
    a different destiny
    it knew exactly why
    not the obvious one
    a crown it didn't take`,
    `alt terfi?!
    vezir değil mi?!
    {a} seçti!
    mütevazı taç
    küçük taç
    az çoktur
    bana güven.
    beklenmedik varis
    başka bir kader
    bilerek, isteyerek`,
  ),
  brilliant: bi(
    `brilliant!!
    genius.
    pure art
    it saw it.
    a legendary move
    move of the year
    poetry.
    straight into the books
    not human.
    frame this one
    masterpiece.
    a moment of genius
    the board bows
    nobody plays that
    from another planet
    the immortal move
    art on sixty-four squares
    the move they'll remember`,
    `muhteşem!!
    dahiyane.
    saf sanat
    bunu gördü.
    efsane hamle
    yılın hamlesi
    şiir gibi
    kitaplara girer
    bu insan işi değil
    bunu çerçevele
    başyapıt.
    bir deha anı
    tahta eğildi`,
  ),
  great: bi(
    `great move!
    found it!
    the only move
    sharp.
    precise.
    the narrow path
    perfect under pressure
    ice in the veins
    exactly that.
    clutch.
    the needle, threaded
    cold-blooded
    it saw the way
    the one that matters`,
    `harika!
    buldu!
    tek hamle buydu
    keskin.
    kusursuz.
    dar geçit
    baskı altında kusursuz
    damarlarında buz
    tam olarak bu
    kritik anda geldi`,
  ),
  blunder: bi(
    `blunder??
    oh no.
    why?!
    no takebacks
    disaster.
    it didn't see it
    it's all falling apart
    the floor is gone
    what was that?
    he was not supposed to do that
    a fatal error
    the dream is over
    one move. all gone.
    unforgivable.
    you can't undo this
    wrong time, wrong square
    how did that happen?
    the collapse begins
    a historic mistake
    the worst possible moment`,
    `büyük hata??
    olamaz.
    neden?!
    eyvah.
    geri alma yok
    felaket.
    göremedi.
    her şey çöküyor
    zemin kaydı
    bu neydi?
    bunu yapmaması gerekiyordu
    ölümcül hata
    rüya bitti
    tek hamle, her şey gitti
    affedilmez
    bunu geri alamazsın
    yanlış zaman, yanlış kare`,
  ),
  miss: bi(
    `missed it.
    it was right there
    so close.
    the door was open
    chance gone
    not this time
    the one that got away
    the ghost of a win
    blind spot
    what could have been
    the window closes
    opportunity knocked once
    the golden chance
    had it. lost it.
    the square was right there
    lost treasure
    the win was there
    too late now`,
    `kaçırdı.
    oradaydı...
    çok yakındı
    kapı açıktı
    fırsat gitti
    bu sefer değil
    elinden kaçtı
    zaferin hayaleti
    kör nokta
    ne olabilirdi...
    pencere kapandı
    altın fırsat
    elde vardı, gitti`,
  ),
  castle: bi(
    `castled.
    the king hides
    behind the walls
    fortress mode
    the tower moves
    safe house
    gates closed
    the wall is up
    regroup.
    into the bunker
    stone shield
    the line holds
    the king is secured
    the gate is barred
    the fortress rises
    drawbridge up
    a king in his keep
    out of the storm
    shelter.
    stone and safety
    the castle is complete
    battle stations`,
    `rok.
    kral saklandı
    surların ardında
    kale modu
    kule yürüdü
    güvenli ev
    kapılar kapandı
    duvar örüldü
    toparlan.
    sığınağa çekildi
    taş kalkan
    kral emniyette
    kral sığınakta
    surlar hazır
    savunma kuruldu
    fırtınadan önce`,
  ),
  'en-passant': bi(
    `en passant!
    holy hell
    google en passant
    the ancient rule
    in passing
    it knew the rule
    the sideways strike
    nobody reads the rules
    the forgotten law
    a rule from another century
    the pawn's secret
    illegal? no. legendary.`,
    `geçerken alma
    en passant!
    kural bu
    kadim kural
    geçerken!
    kuralı biliyordu
    yandan vurdu
    google'a sor
    kuralı kimse okumaz
    bunu kimse beklemiyordu`,
  ),
  death: bi(
    `fallen.
    rest now.
    the {a} falls
    gone, not forgotten
    farewell, {a}
    its last move
    a soldier's end
    the light goes out
    here lies a {a}
    end of the road
    the war is over for it
    remember the {a}
    it fought to the end
    silence for the fallen
    a fresh grave
    the {a} is no more
    taken from the story
    the final square
    a life on the board
    no more tomorrows`,
    `düştü.
    artık dinlen
    {a} düştü
    gitti ama unutulmadı
    elveda, {a}
    son hamlesi
    bir askerin sonu
    ışık söndü
    burada bir {a} yatıyor
    yolun sonu
    onun için savaş bitti
    {a:acc} unutma
    sonuna kadar savaştı
    düşenler için sessizlik
    taze bir mezar`,
  ),
  awaken: bi(
    `awakened.
    it finally moves
    the sleeper wakes
    out of the shadows
    the long wait is over
    remember me?
    not forgotten.
    the silence breaks
    it was waiting for this
    patience pays
    dust falls off
    back in the story
    hello again.
    the forgotten one returns
    eyes open
    the quiet one moves
    time to work
    it heard the call
    no more waiting
    now it's time
    it was never asleep
    the quiet ends
    its turn now`,
    `uyandı.
    sonunda kımıldadı
    uyuyan uyandı
    gölgeden çıktı
    uzun bekleyiş bitti
    beni hatırladın mı?
    unutulmadı
    sessizlik bozuldu
    bu anı bekliyordu
    sabır kazandı
    tozunu silkeledi
    hikayeye geri döndü
    yeniden merhaba`,
  ),
  'last-stand': bi(
    `last stand
    the last one standing
    alone against all
    one left. still fighting.
    the final guard
    no backup. no retreat.
    the last defender
    they left it alone
    one versus many
    until the very end
    the army of one
    it will not kneel
    hold the line
    the last wall`,
    `son direniş
    ayakta kalan son
    herkese karşı tek
    tek kaldı, yine savaşıyor
    son muhafız
    destek yok, geri çekilme yok
    son savunucu
    yalnız bıraktılar
    hepsine karşı bir
    sonuna kadar`,
  ),
  comeback: bi(
    `the comeback
    tables turned
    plot twist
    nobody expected this
    back from the dead
    born from the ashes
    the tide turns
    it's not over
    the reversal
    don't bury them yet
    the story changes
    never count them out
    the second act
    from the edge`,
    `geri dönüş
    oyun döndü
    senaryo değişti
    kimse beklemiyordu
    ölümden döndü
    küllerinden doğdu
    rüzgar döndü
    daha bitmedi
    tersine döndü
    henüz gömmeyin
    hikaye değişti`,
  ),
  'king-hunt': bi(
    `king hunt
    the hunt is on
    run, king, run
    no place to hide
    the royal chase
    cornered.
    check after check
    the noose tightens
    hounded.
    the king is prey
    the hounds are loose
    nowhere left to run
    the chase
    the crown on the run`,
    `kral avı
    av başladı
    kaç kral kaç
    saklanacak yer yok
    kraliyet kovalamacası
    köşeye sıkıştı
    şah üstüne şah
    ilmek daralıyor
    kovalanıyor
    kral artık av`,
  ),
  'first-blood': bi(
    `first blood
    it begins.
    the war starts here
    the first to fall
    the seal is broken
    no more peace
    the first casualty
    now it's real
    blood on the board
    the dance is over
    the first scar
    the gloves are off`,
    `ilk kan
    başladı.
    savaş burada başlıyor
    ilk düşen
    mühür kırıldı
    barış bitti
    ilk kayıp
    artık gerçek
    tahtada kan
    dans bitti`,
  ),
  revenge: bi(
    `revenge.
    payback.
    an eye for an eye
    for the fallen
    justice.
    debt paid
    i didn't forget.
    you reap what you sow
    served cold
    this one's personal
    you took one of mine
    the score is settled
    it remembered
    blood answers blood`,
    `intikam.
    hesap soruldu
    göze göz
    düşenler için
    adalet.
    borç ödendi
    unutmadım.
    ektiğini biçtin
    intikam soğuk yenir
    bu kişisel
    benden birini aldın`,
  ),
  'big-move': bi(
    `big move.
    here we go
    statement.
    the board shifts
    watch this
    main character energy
    everything changes
    a bold step
    the plot thickens
    something big is coming
    the game changes here
    a loud move
    the board will not forget
    remember this one`,
    `büyük hamle
    işte başlıyoruz
    mesaj verildi
    tahta kaydı
    izle.
    başrol enerjisi
    her şey değişiyor
    cesur adım
    işler ısınıyor
    büyük bir şey geliyor`,
  ),

  // ---- shared pools ----
  strike: bi(
    `no mercy
    strike!
    clean cut
    it never saw it coming
    swift and final
    one hit
    the hunter's mark
    sharp teeth
    the reaper's work
    a quiet execution
    the blade falls
    marked and taken
    claws out
    sentence passed
    gone in a heartbeat
    no second chances
    the hunter feeds
    precision strike`,
    `merhamet yok
    vuruş!
    temiz kesik
    gelişini görmedi
    hızlı ve kesin
    tek darbe
    avcının izi
    keskin dişler
    azrail'in işi
    sessiz infaz
    kılıç indi
    işaretlendi, alındı
    pençe.
    hüküm verildi`,
  ),
  tactic: bi(
    `calculated.
    the trap is set
    geometry.
    chess, not checkers
    the net closes
    a web of steel
    angles.
    the board is a weapon
    surgical.
    it planned this
    the setup.
    three moves deep
    this is chess
    the snare snaps shut
    the math is brutal
    every line leads here`,
    `hesaplandı.
    tuzak kuruldu
    geometri.
    bu dama değil
    ağ kapanıyor
    çelik ağ
    açılar.
    tahta bir silah
    cerrah titizliği
    bunu planladı
    kurgu.
    üç hamle derinde
    satranç budur`,
  ),
  hero: bi(
    `{E}
    {E} strikes
    {E} has spoken
    behold, {E}
    {E} rises
    legend of {E}
    main character
    its moment
    legend.
    witness this.
    unstoppable.
    the hero moment
    {T}
    all eyes on it
    iconic.
    {E} answers
    fear {E}
    {E}, unleashed
    made for this
    this is its stage`,
    `{E}
    {E} vurdu
    {E} konuştu
    sahnede: {E}
    {E} yükseliyor
    {E} efsanesi
    başrol.
    onun anı
    efsane.
    tanık olun.
    durdurulamaz.
    kahramanlık anı
    {T}
    tüm gözler onda
    ikonik.`,
  ),
  doom: bi(
    `doom.
    the floor gives way
    uh oh.
    a crack in the wall
    the mask slips
    everything hurts
    this will cost
    regret.
    wrong square
    house of cards
    not like this
    a shadow falls
    pain.
    no, no, no
    alarm bells
    the nightmare begins
    it all unravels
    the walls cave in`,
    `kıyamet.
    zemin çöktü
    eyvahlar olsun
    duvarda çatlak
    maske düştü
    her şey acıyor
    bunun bedeli ağır
    pişmanlık.
    yanlış kare
    kağıttan kule
    böyle olmamalıydı
    gölge düştü
    acı.
    hayır, hayır, hayır`,
  ),
  royal: bi(
    `the crown
    royal blood
    the throne shakes
    god save the king
    the king's road
    heavy is the head
    palace intrigue
    long live the king
    the royal guard
    a king's burden
    kneel.
    the throne's shadow
    the crown is cracking
    the palace trembles
    the king's fear
    a royal reckoning`,
    `taç.
    kraliyet kanı
    taht sallanıyor
    tanrı kralı korusun
    kralın yolu
    taç ağırdır
    saray entrikası
    yaşasın kral
    kraliyet muhafızı
    kralın yükü
    diz çök.
    tahtın gölgesi`,
  ),
  rise: bi(
    `rise.
    the climb
    from the ashes
    rebirth.
    zero to hero
    level up
    new power
    glow up.
    destiny.
    a new page
    to the top
    genesis.
    the ascent
    power awakens
    reborn in fire
    the next level`,
    `yüksel.
    tırmanış
    küllerden
    yeniden doğuş
    garibanın günü
    seviye atladı
    yeni güç
    parlama vakti
    kader.
    yeni bir sayfa
    zirveye doğru
    doğuş.`,
  ),
  fall: bi(
    `the fall
    dust to dust
    the end of a legend
    requiem.
    the last breath
    taken too soon
    a moment of silence
    fade to black
    the price of war
    goodbye.
    in memoriam
    the bell tolls
    ashes.
    the last salute
    gone forever
    the long sleep`,
    `düşüş.
    toprağa döndü
    bir efsanenin sonu
    ağıt.
    son nefes
    erken gitti
    saygı duruşu
    karanlığa gömüldü
    savaşın bedeli
    hoşça kal.
    anısına.
    kara haber`,
  ),
};

// ---------------------------------------------------------------------------
// Titles by piece type (English only; Turkish falls back to the pools above)
// ---------------------------------------------------------------------------

export type TypeGroup = 'capture' | 'fork' | 'check' | 'sacrifice' | 'death' | 'awaken' | 'hero';

function en(block: string): Bi {
  return { en: L(block), tr: [] };
}

export const TYPE_TITLES: Record<PieceType, Record<TypeGroup, Bi>> = {
  p: {
    capture: en(`small but deadly
      the foot soldier strikes
      never underestimate a pawn
      one step, one kill
      the infantry advances
      pawn power
      the pawn bites
      the smallest hunter
      a pawn's justice
      the front line bites back
      no rank needed
      the peasant's blade`),
    fork: en(`pawn fork!
      the two-headed pawn
      a small trap
      small fork, big trouble
      the pawn splits the line
      tiny, double, deadly
      the peasant's pitchfork
      the pawn's dilemma
      one pawn, two problems
      the humble fork
      cheap threat, costly answer
      the pawn's pincer`),
    check: en(`a pawn checks the king
      the peasant's check
      even a pawn can shake a crown
      a soldier at the gate
      a commoner at the throne
      insolence!
      the people have spoken
      the pawn talks back
      the infantry at the door
      the smallest threat
      a pawn in the palace
      rebellion.`),
    sacrifice: en(`the pawn gives itself
      a soldier's sacrifice
      small gift, big plan
      the pawn opens the door
      for the line
      one pawn for the attack
      spent, not wasted
      the fearless infantry
      the breach is paid for
      a pawn for the storm
      first through the wall
      the soldier volunteers`),
    death: en(`a pawn falls
      the unknown soldier
      no name. no grave.
      it never reached the end
      a soldier's goodbye
      the infantry pays
      just a pawn?
      gone before its time
      a dream, unfinished
      the line loses one
      a soldier's grave
      it wanted to be a queen`),
    awaken: en(`the pawn marches
      the pawn remembers its dream
      one step closer
      the march begins
      don't sleep on the pawn
      small steps, big dreams
      the forgotten soldier moves
      onward!
      the long march
      eyes on the last rank
      the soldier wakes up
      the pawn has plans`),
    hero: en(`the people's champion
      the pawn of destiny
      small soldier, big heart
      the brave little soldier
      the little giant
      no rank, all heart
      the bravest pawn
      made to rise
      the soul of chess
      the feet of the army
      the nobody
      the hero no one sees`),
  },
  n: {
    capture: en(`the rider strikes
      out of nowhere
      l-shaped death
      hooves of steel
      the knight feasts
      jumped and gone
      nobody saw him come
      the cavalry has arrived
      trampled.
      the knight's toll
      over the wall, into the heart
      the jump that kills`),
    fork: en(`knight fork!
      one jump, two targets
      classic knight
      the horse sees everything
      the eight-legged threat
      the trickster's trap
      where no one looks
      jump. split. take.
      the knight's favorite trick
      eight squares of danger
      the horse always forks
      the fork of legends`),
    check: en(`the knight checks
      over the wall
      no line to block
      a horse at the gate
      the jump that shakes the crown
      you can't block a horse
      from an impossible angle
      the rider knocks
      hoofbeats at the door
      a horse in the bedroom
      the crooked check
      the trick from the side`),
    sacrifice: en(`the knight leaps into fire
      a rider's last charge
      the horse falls for the king
      the sacrificial jump
      ride or die
      one last gallop
      the knight pays the toll
      a reckless rider
      the cavalry charge
      the horse is the price
      the rider's gift
      charge!`),
    death: en(`the rider falls
      the last gallop
      no more jumps
      the horse goes down
      an empty saddle
      the trickster, tricked
      the hooves go silent
      they shot the horse
      the last trick
      a rider down
      the rider rides no more
      no more forks`),
    awaken: en(`out of the stable
      saddle up!
      the rider wakes
      the horse is loose
      hoofbeats on the board
      it smells blood
      the cavalry stirs
      unleashed.
      the knight is out
      the rider joins the war
      from the stable to the storm
      the trickster wakes`),
    hero: en(`the dark horse
      the knight of chaos
      legend of the saddle
      king of the jump
      the knight's dance
      uncatchable.
      the rider in the night
      nobody catches it
      the crooked hero
      master of the jump
      the wild card
      chaos on horseback`),
  },
  b: {
    capture: en(`the sniper fires
      the bishop's verdict
      on target
      the diagonal of death
      one shot.
      the priest's judgment
      sniped.
      clear line, clean kill
      the diagonal strikes
      the shot lands
      the diagonal judges
      the holy bullet`),
    fork: en(`bishop fork!
      one diagonal, two targets
      the long cross
      the sniper splits the board
      double scope
      the cross of death
      both on the line
      the holy pincer
      two in the crosshairs
      the priest chooses
      one diagonal, two sins
      the x of doom`),
    check: en(`the bishop checks
      a long shadow
      the sniper finds the king
      divine judgment
      the diagonal speaks
      the bishop speaks
      crosshairs on the king
      holy fire
      the king is in the scope
      a prayer at the gate
      the priest's warning
      the priest finds the king`),
    sacrifice: en(`a holy offering
      the priest's sacrifice
      martyr.
      the attack is blessed
      sacrificed on the altar
      the sniper lays down its rifle
      a final prayer
      a blessed sacrifice
      the priest walks into fire
      the sermon ends in blood
      faith over material
      the bishop's blessing`),
    death: en(`sniper down
      the priest falls
      one color, now none
      the long shadow fades
      the scope goes dark
      last rites
      the diagonal goes cold
      no more prayers
      the chapel is empty
      the cross is broken
      the sniper's last shot
      the holy light fades`),
    awaken: en(`the sniper takes position
      the bishop opens its eyes
      the diagonal is open
      the priest leaves the chapel
      locked and loaded
      long range, online
      scope on.
      out of the cathedral
      the diagonal burns
      the long diagonal wakes
      the priest is preaching
      the bishop finds its line`),
    hero: en(`one color forever
      eagle eye
      the far seer
      the zealot
      master of angles
      the silent marksman
      the long arm of faith
      the long shot
      lord of the diagonal
      the faithful
      no target too far
      the cross-board sniper`),
  },
  r: {
    capture: en(`the tower crushes
      siege engine
      the rook rolls in
      heavy artillery
      the wall moves
      steamroller.
      crushed by stone
      the rook does not miss
      the battering ram hits
      down the open line
      stone-cold kill
      the tower takes its due`),
    fork: en(`rook fork!
      the tower splits the board
      two lines, one tower
      the iron cross
      the long arm
      rank and file
      a stone trap
      the wall closes on both
      the siege of two
      the tower sees both
      two in the rook's reach
      the heavy fork`),
    check: en(`the rook checks
      the wall at the door
      the open line
      siege of the king
      the tower's verdict
      the iron curtain
      no escape on the line
      battering ram
      the tower knocks
      the line burns
      the rook roars
      the line of no return`),
    sacrifice: en(`the tower falls on purpose
      the rook pays the price
      a wall for a crown
      exchange sacrifice
      the gates swing open
      stone for glory
      the tower kneels
      the wall comes down
      the fortress gives way
      the tower's gift
      a castle for a crown
      the rook burns the bridge`),
    death: en(`the tower falls
      the wall is breached
      the fortress crumbles
      stone to dust
      the siege is over
      a bastion falls
      the rook goes down
      an empty tower
      the tower is silent
      the tower collapses
      rubble.
      the stone giant sleeps`),
    awaken: en(`the rook wakes up
      the tower stirs
      the giant rises
      the file is open
      the siege begins
      the giant walks
      stone wakes
      heavy footsteps
      the tower moves out
      the giant opens its eyes
      the rook enters the war
      the war machine rolls`),
    hero: en(`the tower
      iron and stone
      unbreakable.
      the patient giant
      lord of the siege
      the heavy hand
      walls that walk
      rock solid
      the fortress
      the iron giant
      heavy metal
      the stone legend`),
  },
  q: {
    capture: en(`the empress takes
      she wants it all
      her majesty is hungry
      bow before the queen
      the queen collects
      from every direction
      she does not ask
      royal decree
      nothing escapes her
      the queen's tax
      her majesty feasts
      the crown takes its share`),
    fork: en(`queen fork!
      eight directions
      she sees everything
      the queen splits the board
      the empress chooses
      you can't hide from her
      a double decree
      her net is wide
      two victims, one queen
      the queen's dilemma
      she wants both
      the royal net`),
    check: en(`the queen checks
      she is at the gates
      the empress hunts
      her shadow on the king
      the queen knocks
      an audience with the queen
      the queen is coming
      bend the knee
      the queen's verdict
      she found him
      her majesty's visit
      the queen whispers check`),
    sacrifice: en(`the queen gives everything
      long live the queen
      her final gift
      she fell for the crown
      she chose this
      the greatest sacrifice
      a queen for a kingdom
      the brave empress
      the queen's last dance
      her crown for his
      she dies for the king
      the empress pays`),
    death: en(`the queen is dead
      the empress falls
      her majesty is gone
      the throne weeps
      a kingdom without a queen
      the brightest light goes out
      no more queen
      the crown loses its jewel
      the empress's last breath
      the palace mourns
      she falls.
      the queen's funeral`),
    awaken: en(`the queen enters
      her majesty arrives
      the empress wakes
      make way for the queen
      she's coming
      the queen leaves the palace
      all hail.
      the queen takes the field
      the queen is loose
      the queen steps out
      she's awake
      the empress walks`),
    hero: en(`queen of the board
      all eight directions
      absolute power
      her majesty's will
      unrivaled.
      her majesty
      the true ruler
      the queen is everything
      the empress reigns
      power in motion
      the most dangerous piece
      she rules.`),
  },
  k: {
    capture: en(`the king takes
      the king gets his hands dirty
      royal hands
      the monarch strikes
      even kings fight
      the king himself
      a king's justice
      don't touch the king
      the king's blade
      the crown bites back
      the monarch's wrath
      the king collects`),
    fork: en(`king fork!
      the king splits them
      the monarch's trap
      a crown and two targets
      the royal pincer
      the king goes to war
      the king attacks
      the crown's pincer
      the king's double
      two subjects, one king
      the king is a fighter
      his majesty forks`),
    check: en(`the king unveils
      the king steps aside
      the crown reveals
      the king opens fire
      royal surprise
      a king's move, a king's check
      the monarch commands
      the king makes way
      the king's signal
      the throne gives the order
      by royal command
      the king clears the path`),
    sacrifice: en(`the king walks into fire
      the king risks it all
      the crown on the line
      the king leads the charge
      brave king
      a king's gamble
      the monarch dares
      not even the king is afraid
      the king goes all in
      the reckless crown
      the king bets the throne
      his majesty's bluff`),
    death: en(`the king falls
      the crown hits the floor
      the king has died
      the last king
      a fallen monarch
      the empty throne
      the end of a reign
      the crown rolls away
      the kingdom ends
      the king's final hour
      the throne is lost
      long live no one`),
    awaken: en(`the king walks
      the king leaves the castle
      the royal march
      the king comes out
      the monarch moves
      the king is on the road
      the crown wakes
      the king joins the war
      the king marches
      the crown goes to war
      the king fights now
      his majesty takes the field`),
    hero: en(`the king
      a long reign
      the crown endures
      the unbreakable king
      everything is for him
      the crown speaks
      the monarch
      the iron crown
      the king stands
      the crown never bends
      the sovereign
      the king of kings`),
  },
};

// ---------------------------------------------------------------------------
// Chapter-style titles ("CHAPTER III: THE KNIGHT'S REVENGE")
// ---------------------------------------------------------------------------

export type ChapterGroup =
  | 'generic'
  | 'hunt'
  | 'revenge'
  | 'trap'
  | 'royal'
  | 'sacrifice'
  | 'promotion'
  | 'awaken'
  | 'death'
  | 'last-stand'
  | 'genius'
  | 'folly'
  | 'castle'
  | 'regicide'
  | 'kinghunt';

export const CHAPTERS: Record<ChapterGroup, Bi> = {
  generic: bi(
    `the rise of the {a}
    the legend of the {a}
    the {a}'s hour
    the long night
    the storm
    the turning point
    the {a}'s road
    shadows on the board
    the iron hour
    point of no return
    the silent war
    the gathering storm
    the {a} and the {v}
    the tale of the {a}
    the age of the {a}
    ivory and ash
    the {a}'s oath
    the long game
    the {a} of {from}
    the {from} chronicles
    blood and ivory
    the sixty-four
    the {a}'s war
    a {a} among kings
    the black and the white
    the {a}'s legacy
    dawn of the {a}`,
    `{a:gen} yükselişi
    {a:gen} efsanesi
    {a:gen} saati
    uzun gece
    fırtına
    dönüm noktası
    {a:gen} yolu
    tahtadaki gölgeler
    demir saat
    dönüşü olmayan nokta
    sessiz savaş
    yaklaşan fırtına
    {a} ve {v}
    bir {a:gen} hikayesi
    {a:gen} çağı
    fildişi ve kül
    {a:gen} yemini
    uzun oyun
    {from:gen} {a:poss}`,
  ),
  hunt: bi(
    `the {a}'s hunt
    the fall of the {v}
    the {v} falls
    the {a}'s harvest
    the price of the {v}
    predator and prey
    the hunting season
    the first wound
    the {a}'s appetite
    the {a} takes the {v}`,
    `{a:gen} avı
    {v:gen} düşüşü
    {v} düşüyor
    {a:gen} hasadı
    avcı ve av
    av mevsimi
    ilk yara`,
  ),
  revenge: bi(
    `the {a}'s revenge
    vengeance of the {a}
    the debt
    blood for blood
    the {a} remembers
    the {a} settles the score
    the reckoning
    the reckoning of the {v}
    the debt comes due`,
    `{a:gen} intikamı
    hesaplaşma
    {a:gen} öcü
    borç
    kana kan
    {a} unutmadı
    {a} hesabı kapattı`,
  ),
  trap: bi(
    `the {a}'s trap
    the web
    the snare
    the impossible choice
    the cage
    the {a}'s web
    the spider's game
    the fork in the road`,
    `{a:gen} tuzağı
    ağ
    kapan
    imkansız seçim
    kafes
    {a:gen} ağı`,
  ),
  royal: bi(
    `the siege of the king
    the {a} and the king
    the crown in the dark
    the trembling throne
    the king's nightmare`,
    `kral kuşatması
    karanlıkta taç
    titreyen taht`,
  ),
  regicide: bi(
    `the fall of the crown
    the last throne
    the end of a reign
    the final move
    regicide`,
    `tacın düşüşü
    son taht
    bir saltanatın sonu`,
  ),
  kinghunt: bi(
    `the king hunt
    the hunt for the crown
    run, king`,
    `kral avı`,
  ),
  sacrifice: bi(
    `the {a}'s sacrifice
    the {a}'s gambit
    the offering
    what the {a} gave
    the price of victory
    the gift
    the martyr
    the altar
    the {a}'s last gift
    blood for the crown
    the {a} who gave everything`,
    `{a:gen} fedası
    {a:gen} gambiti
    adak
    {a:gen} armağanı
    galibiyetin bedeli
    armağan
    sunak`,
  ),
  promotion: bi(
    `the pawn who became a {a}
    a crown for a pawn
    the long walk
    from {from} to the crown
    the pawn's dream
    the coronation
    the {a} reborn
    the last rank`,
    `{a} olan piyon
    bir piyona taç
    uzun yürüyüş
    {from:abl} taca
    piyonun rüyası
    taç giyme töreni`,
  ),
  awaken: bi(
    `the {a} awakens
    the sleeper
    the long wait
    return of the {a}
    the second wind
    against all odds
    the {a} returns
    out of the dark`,
    `{a} uyanıyor
    uyuyan
    uzun bekleyiş
    {a:gen} dönüşü
    ikinci nefes
    her şeye rağmen`,
  ),
  death: bi(
    `the fall of the {a}
    requiem for a {a}
    the {a}'s last move
    elegy
    the death of the {a}
    ashes of the {a}
    the {a} of {from}, fallen
    goodbye, {a}
    the empty square
    a grave on {sq}`,
    `{a:gen} düşüşü
    bir {a} için ağıt
    {a:gen} son hamlesi
    mersiye
    {a:gen} ölümü
    {a:gen} külleri`,
  ),
  'last-stand': bi(
    `the last stand
    the last {a}
    alone
    the {a} alone
    the final wall
    the last of its kind
    one against the world`,
    `son {a}
    yapayalnız
    tek başına {a}
    son duvar`,
  ),
  genius: bi(
    `the masterstroke
    the {a}'s masterpiece
    genius
    the move
    the vision
    the immortal {a}
    the stroke of genius`,
    `ustalık darbesi
    {a:gen} başyapıtı
    deha
    o hamle
    vizyon`,
  ),
  folly: bi(
    `the mistake
    fall from grace
    what could have been
    the {a}'s folly
    the crack
    the broken plan
    the cursed square`,
    `hata
    gözden düşüş
    olabilecekler
    {a:gen} gafleti
    çatlak`,
  ),
  castle: bi(
    `the fortress
    the king retreats
    walls of stone
    the keep
    the king's sanctuary`,
    `kale
    kralın çekilişi
    taş duvarlar`,
  ),
};

/** Chapter titles in each piece's own voice (English only). */
export const TYPE_CHAPTERS: Record<PieceType, Bi> = {
  p: en(`the foot soldier's march
    the pawn's oath
    the long march
    the infantry's hour
    a soldier's story
    the smallest hero`),
  n: en(`the rider's tale
    the dance of the knight
    the trickster's hour
    hooves in the dark
    the crooked road
    the knight's riddle`),
  b: en(`the long diagonal
    the priest's sermon
    the sniper's creed
    one color, one path
    the bishop's vigil
    the cathedral`),
  r: en(`the tower's watch
    the iron line
    the stone giant
    the siege
    the rook's patience
    the tower's road`),
  q: en(`the empress
    the queen's decree
    her majesty's war
    the eight roads
    the queen's game
    the reign of the queen`),
  k: en(`the crown's burden
    the monarch's war
    the throne
    the king's vigil
    the weight of the crown
    the king's resolve`),
};

// ---------------------------------------------------------------------------
// Bio-aware second lines
// ---------------------------------------------------------------------------

export type LineTag =
  | 'origin'
  | 'killer'
  | 'killnow'
  | 'serial'
  | 'idle'
  | 'firstmove'
  | 'promoted'
  | 'ascend'
  | 'traveler'
  | 'checker'
  | 'streak'
  | 'mate-in'
  | 'vkiller'
  | 'revenge'
  | 'vveteran'
  | 'vvirgin'
  | 'vorigin'
  | 'vdead'
  | 'elegy'
  | 'elegy-virgin'
  | 'elegy-killer'
  | 'laststand'
  | 'firstblood'
  | 'castle'
  | 'offering';

export const LINES: Record<LineTag, Bi> = {
  origin: bi(
    `from {from}.
    born on {from}.
    {from}. {#moves}.
    the {a} of {from}
    the {a} from {from}
    it started on {from}
    the one from {from}
    {from}. still standing.`,
    `{from:abl} geldi.
    {from:loc} doğdu.
    {from}. {#moves}.
    {from:gen} {a:poss}
    {from:abl} gelen {a}
    hikayesi {from:loc} başladı`,
  ),
  killer: bi(
    `from {from}. {#moves}. {#kills}.
    {#kills} since {from}
    last victim: the {last}
    {#kills} and counting
    the {a} of {from}: {#kills}
    it has tasted blood: {#kills}`,
    `{from:abl} geldi. {#moves}. {#kills}.
    {from:abl} beri {#kills}
    son kurbanı: {last}
    {#kills} ve devam ediyor`,
  ),
  /** Only when this very move is the subject's kill. */
  killnow: bi(
    `kill number {kills}
    victim number {kills}: the {v}
    [k2]the {v} goes down. that's {#kills}.
    [k2]another name on its list`,
    `{kills}. kurbanı
    {kills}. kurban: {v}`,
  ),
  serial: bi(
    `kill list: {kill-list}
    {#kills}. no witnesses.
    {kills} down. who's next?
    a hunter with {#kills}
    {#kills} in {#moves}
    the {a} from {from}: {#kills}`,
    `kurban listesi: {kill-list}
    {#kills}. tanık yok.
    {kills} gitti. sırada kim?
    seri avcı: {#kills}`,
  ),
  idle: bi(
    `waited {#waited}
    {waited} moves in the dark
    silent for {#waited}
    it watched {#waited} go by
    {#waited} of patience
    [m1]{#waited} on {from}. no more.
    benched for {#waited}`,
    `{#waited} bekledi
    {waited} hamle karanlıkta
    {#waited} boyunca sessiz
    {#waited} sabretti
    {waited} hamledir izliyordu`,
  ),
  firstmove: bi(
    `its first move. move {turn}.
    never moved before. until now.
    first step from {from}
    silent since move 1
    move {turn}. finally.`,
    `ilk hamlesi. {turn}. hamlede.
    daha önce hiç oynamamıştı
    {from:abl} ilk adım
    oyunun başından beri sessizdi`,
  ),
  promoted: bi(
    `born a pawn on {from}
    once a pawn. now a {a}.
    a pawn from {from}. crowned move {born}.
    it remembers being a pawn
    from the pawns of {from}`,
    `{from:loc} piyon olarak doğdu
    bir zamanlar piyondu, şimdi {a}
    {from:gen} piyonu, {born}. hamlede taç
    piyon olduğunu unutmadı`,
  ),
  ascend: bi(
    `from {from} to {sq}. {#moves}.
    {#moves} to the crown
    born on {from}. crowned on {sq}.
    {#moves}, one dream
    it walked the whole way
    a pawn from {from}. a {a} now.`,
    `{from:abl} {sq:dat}. {#moves}.
    taca {#moves}
    {from:loc} doğdu, {sq:loc} taç giydi
    {moves} adım, tek hayal
    bütün yolu yürüdü`,
  ),
  traveler: bi(
    `{#dist} traveled
    {dist} squares of war
    it has seen the whole board
    a long road: {#dist}
    {#dist} from {from}`,
    `{#dist} yol yaptı
    {dist} karelik savaş
    bütün tahtayı gördü
    uzun yol: {#dist}`,
  ),
  checker: bi(
    `{#checks} delivered
    the king has seen it {checks} times
    {checks} times at the king's door
    {#checks} so far`,
    `{#checks} çekti
    kral onu {checks} kez gördü
    {checks} kez kralın kapısında`,
  ),
  streak: bi(
    `{#streak} in a row
    check number {streak}
    {#streak}. no rest.
    the king can't breathe
    {streak} checks. no escape.`,
    `üst üste {#streak}
    {streak}. şah
    {streak} şah, nefes yok
    kral nefes alamıyor`,
  ),
  'mate-in': bi(
    `{#mate} to the end
    forced. {#mate}.
    {#mate} from history
    no way out in {mate}
    the clock reads {mate}`,
    `sona {#mate}
    zorunlu. {#mate}.
    tarihe {#mate}
    {mate} hamlede çıkış yok`,
  ),
  vkiller: bi(
    `it had taken a {vlast}. not anymore.
    the {v} took {#vkills}. it pays.
    {#vkills} on its record. closed.
    the {v} that took our {vlast}
    a killer, killed`,
    `{vlast:acc} almıştı. bitti.
    {v} {vkills} taş almıştı. sıra onda.
    sicilinde {#vkills}. kapandı.
    {vlast:acc} alan {v} buydu`,
  ),
  revenge: bi(
    `it took our {vlast}. now it pays.
    for the {vlast}.
    you took the {vlast}.
    remember the {vlast}?
    the {vlast} is avenged
    {#vkills} it took. one it pays.`,
    `{vlast:acc} almıştı. bedeli bu.
    {vlast} için.
    {vlast:acc} sen aldın.
    {vlast:acc} hatırladın mı?`,
  ),
  vveteran: bi(
    `the {v} made {#vmoves}. no more.
    {#vmoves} on the board. over.
    a veteran of {#vmoves}
    {#vmoves} survived. not this one.`,
    `{v} {#vmoves} yaptı. son.
    {#vmoves} yaşadı. bitti.
    {#vmoves} gören bir gazi`,
  ),
  vvirgin: bi(
    `the {v} never moved. not once.
    it died where it was born: {vfrom}
    never left {vfrom}
    the {v} never got its chance`,
    `{v} hiç oynamamıştı
    doğduğu yerde öldü: {vfrom}
    {vfrom:abl} hiç ayrılmadı`,
  ),
  vorigin: bi(
    `the {v} of {vfrom}
    target: the {v} of {vfrom}
    the {v} from {vfrom}`,
    `{vfrom:gen} {v:poss}
    hedef: {vfrom:gen} {v:poss}`,
  ),
  vdead: bi(
    `born on {vfrom}. died on {vsq}.
    the {v} from {vfrom}, gone
    {vfrom} to {vsq}. over.
    the {v} of {vfrom} ends on {vsq}`,
    `{vfrom:loc} doğdu, {vsq:loc} öldü
    {vfrom:abl} gelen {v} gitti
    {vfrom:abl} {vsq:dat}. bitti.`,
  ),
  elegy: bi(
    `born on {from}. fell on {sq}.
    it lived {#moves}
    taken by a {v} on {sq}
    {from} to {sq}. the end.
    move {turn}. the {a} of {from} falls.
    {#moves}. {#dist}. one grave.
    the {a} of {from}. rest now.`,
    `{from:loc} doğdu. {sq:loc} düştü.
    {#moves} yaşadı
    bir {v} onu {sq:loc} aldı
    {from:abl} {sq:dat}. son.
    {turn}. hamle. {from:gen} {a:poss} düştü.`,
  ),
  'elegy-virgin': bi(
    `it never moved. not once.
    it never left {from}
    it never got to play
    born on {from}. died on {from}.`,
    `hiç oynamadı. bir kez bile.
    {from:abl} hiç ayrılmadı
    sırası hiç gelmedi`,
  ),
  'elegy-killer': bi(
    `it took {#kills} with it
    {#kills}, then silence
    it died a hunter: {#kills}
    {#kills}. it was not enough.`,
    `yanında {#kills} götürdü
    {#kills}, sonra sessizlik
    avcı olarak öldü: {#kills}`,
  ),
  laststand: bi(
    `the last officer standing
    everyone else is gone
    one {a} against an army
    nobody left behind it
    the last {a} holds the line`,
    `ordusunun son subayı
    geriye bir tek o kaldı
    bir orduya karşı tek {a}
    arkasında kimse yok`,
  ),
  firstblood: bi(
    `move {turn}. the first to fall: the {v}.
    the {v} of {vfrom} falls first
    first kill of the game
    the {a} of {from} draws first blood`,
    `{turn}. hamle. ilk düşen: {v}
    ilk kurban: {vfrom:gen} {v:poss}
    oyunun ilk avı`,
  ),
  castle: bi(
    `the king hides on {sq}
    the rook takes the watch
    walls up on move {turn}
    the king of {from} goes into hiding`,
    `kral {sq:loc} saklanıyor
    nöbeti kale devraldı
    {turn}. hamlede surlar yükseldi`,
  ),
  offering: bi(
    `{#moves} of service. given away.
    the {a} of {from} pays the price
    it gave everything it had
    {#kills} taken. now it gives itself.
    from {from} to the altar
    born on {from}. offered on {sq}.
    no hesitation. no return.`,
    `{from:abl} sunağa
    {#moves} hizmet. şimdi feda.
    her şeyini verdi
    {from:loc} doğdu, {sq:loc} feda edildi`,
  ),
};

/** Extra sacrifice lines per piece type ('sacrifice' / 'queen-sac' cards). */
export const SAC_LINES: Record<PieceType, Bi> = {
  p: bi(
    `the soldier from {from} buys the breach
    one pawn from {from}. one open door.
    it marched {#moves} for this
    the infantry pays for the attack`,
    `{from:gen} askeri gediği açtı`,
  ),
  n: bi(
    `the rider from {from} charges into fire
    {#moves} of jumping. one last leap.
    the stable at {from} sends its best
    one last gallop from {from}`,
    `{from:gen} süvarisi ateşe atladı`,
  ),
  b: bi(
    `the priest of {from} kneels on the altar
    one color. one life. given.
    the sniper from {from} breaks cover
    the diagonal from {from} ends here`,
    `{from:gen} rahibi sunakta`,
  ),
  r: bi(
    `the tower of {from} opens its gates
    the stone from {from}, thrown in the fire
    [w8]it waited {#waited} for this
    the wall of {from} comes down`,
    `{from:gen} kulesi kapılarını açtı`,
  ),
  q: bi(
    `the empress of {from} gives her crown
    {#kills} taken. now she gives herself.
    {#moves} of rule. one last order.
    the queen of {from}, offered`,
    `{from:gen} kraliçesi tacını verdi`,
  ),
  k: bi(
    `the king of {from} risks the crown
    the monarch walks into the storm
    the king gambles everything
    the crown of {from} on the table`,
    `{from:gen} kralı tacı ortaya koydu`,
  ),
};

// ---------------------------------------------------------------------------
// Whispers (sentence case, shown as written)
// ---------------------------------------------------------------------------

export type SubGroup =
  | 'strike'
  | 'tactic'
  | 'royal'
  | 'mate'
  | 'sacrifice'
  | 'rise'
  | 'hero'
  | 'doom'
  | 'castle'
  | 'enpassant'
  | 'revenge'
  | 'firstblood'
  | 'awaken'
  | 'fall'
  | 'laststand'
  | 'comeback';

export const SUBS: Record<SubGroup, Bi> = {
  strike: bi(
    `It never saw it coming.
    Quiet. Fast. Final.
    One less voice on the board.
    The board remembers everything.
    Nothing personal. Just chess.
    Every square has a price.
    Some pieces hunt. Some are hunted.`,
    `Gelişini görmedi bile.
    Sessiz. Hızlı. Kesin.
    Tahtada bir ses eksildi.
    Tahta her şeyi hatırlar.
    Kişisel değil. Sadece satranç.`,
  ),
  tactic: bi(
    `Two threats. One answer. Neither is good.
    This was planned three moves ago.
    Every line was a trap.
    Geometry does not forgive.
    The board was a web all along.
    Some moves are questions with no answer.`,
    `İki tehdit, tek cevap. İkisi de kötü.
    Bu, üç hamle önce planlandı.
    Her hat bir tuzaktı.
    Geometri affetmez.`,
  ),
  royal: bi(
    `Heavy is the head that wears the crown.
    The palace walls are thin tonight.
    Every road leads to the king.
    The crown was never safe.
    Kings don't run. Until they do.
    Somewhere, a throne is shaking.`,
    `Taç taşıyan başın yükü ağırdır.
    Saray duvarları bu gece ince.
    Bütün yollar krala çıkar.
    Taç hiçbir zaman güvende değildi.`,
  ),
  mate: bi(
    `Nothing left to say.
    And just like that, it was over.
    History is written by the winner.
    The last move is the one they remember.
    The board falls silent.`,
    `Söylenecek söz kalmadı.
    Ve işte, bitti.
    Tarihi kazananlar yazar.
    Hatırlanan tek hamle sonuncusudur.`,
  ),
  sacrifice: bi(
    `Some things are worth more than material.
    It knew. It went anyway.
    Not a loss. An investment.
    The board will remember the price.
    Fortune favors the bold.
    Victory always sends a bill.
    Count the pieces later. Win now.`,
    `Bazı şeyler malzemeden değerlidir.
    Biliyordu. Yine de gitti.
    Kayıp değil, yatırım.
    Talih cesurdan yanadır.`,
  ),
  rise: bi(
    `Every queen was once a pawn.
    Nobody believed. Nobody.
    From the bottom to the top.
    This is how legends start.
    Small things become kings.`,
    `Her vezir bir zamanlar piyondu.
    Kimse inanmadı. Hiç kimse.
    Dipten zirveye.
    Efsaneler böyle başlar.`,
  ),
  hero: bi(
    `Remember this moment.
    Some pieces are just different.
    They will talk about this one.
    Rewind. Watch it again.
    The board belongs to it now.
    Legends are made one move at a time.`,
    `Bu anı hatırla.
    Bazı taşlar başkadır.
    Bunu uzun süre konuşacaklar.
    Geri sar. Bir daha izle.`,
  ),
  doom: bi(
    `Some moves you can't take back.
    That one is going to hurt.
    The floor just disappeared.
    Breathe. It gets worse.
    Somewhere, an engine is screaming.
    One square. One second. One mistake.`,
    `Bazı hamleler geri alınmaz.
    Bu çok acıtacak.
    Zemin az önce kayboldu.
    Derin nefes al. Daha kötüsü geliyor.`,
  ),
  castle: bi(
    `The walls go up.
    Safe. For now.
    The king sleeps behind stone.
    Two pieces. One move. One fortress.
    The tower stands guard.`,
    `Duvarlar yükseliyor.
    Güvende. Şimdilik.
    Kral taşların ardında uyuyor.`,
  ),
  enpassant: bi(
    `Look it up.
    Yes, that is a real rule.
    The oldest trick in the book.
    The pawn had one chance. It took it.
    Blink and you miss it.`,
    `Araştır bakalım.
    Evet, böyle bir kural var.
    Kitaptaki en eski numara.`,
  ),
  revenge: bi(
    `It remembered.
    Debts are always paid.
    This was personal.
    What goes around comes around.
    The board keeps score.`,
    `Unutmadı.
    Borçlar her zaman ödenir.
    Bu kişiseldi.`,
  ),
  firstblood: bi(
    `The war has a body count now.
    Nothing will be the same.
    Someone had to be first.
    The peace was always a lie.`,
    `Savaşın artık bir bedeli var.
    Hiçbir şey eskisi gibi olmayacak.
    Birinin ilk olması gerekiyordu.`,
  ),
  awaken: bi(
    `Patience is a weapon.
    It was only waiting.
    Beware the quiet ones.
    It saw everything. It waited.
    Forgotten is not the same as finished.`,
    `Sabır bir silahtır.
    Sadece bekliyordu.
    Sessiz olanlardan kork.`,
  ),
  fall: bi(
    `Rest now, soldier.
    The board goes quiet for a moment.
    It fought until the very end.
    Every piece is someone's hero.
    The square it stood on is empty now.
    Not every story gets an ending.`,
    `Artık dinlen, asker.
    Tahta bir an sessizleşti.
    Sonuna kadar savaştı.
    Her taş birinin kahramanıdır.`,
  ),
  laststand: bi(
    `Alone, but not afraid.
    If it falls, it falls fighting.
    The army is gone. The will is not.
    One piece. One last chance.`,
    `Yalnız ama korkusuz.
    Düşerse savaşarak düşecek.
    Ordu gitti, irade kaldı.`,
  ),
  comeback: bi(
    `It's not over until the king falls.
    Never count them out.
    The story just changed hands.
    They were written off. Too early.`,
    `Kral düşmeden bitmez.
    Onları asla gömme.
    Hikaye el değiştirdi.`,
  ),
};

// ---------------------------------------------------------------------------
// Personas: each piece type is a character; White = light/order, Black = shadow/chaos
// ---------------------------------------------------------------------------

interface PersonaSide {
  scheme: PersonaScheme;
  mood: PersonaMood;
  /** Lowercase here; upper-cased when the persona is built. */
  epithet: { en: string; tr: string };
  motto: { en: string; tr: string };
}

export const PERSONAS: Record<PieceType, { title: { en: string; tr: string }; w: PersonaSide; b: PersonaSide }> = {
  p: {
    title: { en: 'the underdog', tr: 'adsız kahraman' },
    w: {
      scheme: 'gold',
      mood: 'heroic',
      epithet: { en: 'the foot soldier', tr: 'ak nefer' },
      motto: { en: 'One step. Then another. Never back.', tr: 'Bir adım, sonra bir adım daha. Geri dönüş yok.' },
    },
    b: {
      scheme: 'mono',
      mood: 'relentless',
      epithet: { en: 'the ash soldier', tr: 'kara nefer' },
      motto: { en: 'We are many. We do not stop.', tr: 'Biz çoğuz. Durmayız.' },
    },
  },
  n: {
    title: { en: 'the trickster', tr: 'oyunbaz' },
    w: {
      scheme: 'fire',
      mood: 'cunning',
      epithet: { en: 'the white rider', tr: 'ak süvari' },
      motto: { en: 'Over the wall, never through it.', tr: 'Duvarın içinden değil, üstünden.' },
    },
    b: {
      scheme: 'toxic',
      mood: 'menacing',
      epithet: { en: 'the dark rider', tr: 'kara süvari' },
      motto: { en: 'Nobody sees me coming.', tr: 'Geldiğimi kimse görmez.' },
    },
  },
  b: {
    title: { en: 'the sniper', tr: 'keskin nişancı' },
    w: {
      scheme: 'teal',
      mood: 'relentless',
      epithet: { en: 'the holy archer', tr: 'kutsal okçu' },
      motto: { en: 'One color. One line. One shot.', tr: 'Tek renk. Tek hat. Tek atış.' },
    },
    b: {
      scheme: 'violet',
      mood: 'menacing',
      epithet: { en: 'the shadow priest', tr: 'kara rahip' },
      motto: { en: 'I never change color. I never miss.', tr: 'Rengimi değiştirmem. Iskalamam.' },
    },
  },
  r: {
    title: { en: 'the sleeping giant', tr: 'uyuyan dev' },
    w: {
      scheme: 'ice',
      mood: 'heroic',
      epithet: { en: 'the stone guardian', tr: 'taş muhafız' },
      motto: { en: 'I wait. Then I arrive.', tr: 'Beklerim. Sonra gelirim.' },
    },
    b: {
      scheme: 'blood',
      mood: 'relentless',
      epithet: { en: 'the siege engine', tr: 'kuşatma kulesi' },
      motto: { en: 'Open a file and I will walk it.', tr: 'Bir hat aç, sonuna kadar yürürüm.' },
    },
  },
  q: {
    title: { en: 'the empress', tr: 'imparatoriçe' },
    w: {
      scheme: 'violet',
      mood: 'regal',
      epithet: { en: 'the ivory empress', tr: 'fildişi kraliçe' },
      motto: { en: 'Eight directions. No mercy.', tr: 'Sekiz yön. Sıfır merhamet.' },
    },
    b: {
      scheme: 'fire',
      mood: 'menacing',
      epithet: { en: 'the black widow', tr: 'kara dul' },
      motto: { en: 'Every road leads to me.', tr: 'Bütün yollar bana çıkar.' },
    },
  },
  k: {
    title: { en: 'the fragile crown', tr: 'kırılgan taç' },
    w: {
      scheme: 'gold',
      mood: 'regal',
      epithet: { en: 'the sun king', tr: 'güneş kral' },
      motto: { en: 'Everything is for me. Everything.', tr: 'Her şey benim için. Her şey.' },
    },
    b: {
      scheme: 'blood',
      mood: 'tragic',
      epithet: { en: 'the shadow king', tr: 'gölge kral' },
      motto: { en: 'If I fall, it all falls.', tr: 'Ben düşersem her şey düşer.' },
    },
  },
};

// ---------------------------------------------------------------------------
// Words used by the renderer
// ---------------------------------------------------------------------------

/** Narrative piece names (lowercase nominative). */
export const PIECE_WORD: Record<Lang, Record<PieceType, string>> = {
  en: { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' },
  tr: { p: 'piyon', n: 'at', b: 'fil', r: 'kale', q: 'vezir', k: 'kral' },
};

/** Nouns for {#key} count placeholders: English [singular, plural], Turkish (never pluralized after a number). */
export const COUNT_NOUN: Record<string, { en: [string, string]; tr: string }> = {
  moves: { en: ['move', 'moves'], tr: 'hamle' },
  kills: { en: ['victim', 'victims'], tr: 'kurban' },
  waited: { en: ['move', 'moves'], tr: 'hamle' },
  dist: { en: ['square', 'squares'], tr: 'kare' },
  checks: { en: ['check', 'checks'], tr: 'şah' },
  vmoves: { en: ['move', 'moves'], tr: 'hamle' },
  vkills: { en: ['victim', 'victims'], tr: 'kurban' },
  mate: { en: ['move', 'moves'], tr: 'hamle' },
  streak: { en: ['check', 'checks'], tr: 'şah' },
};

/** Turkish pronunciation of rank digits, used for suffix harmony after a square. */
export const TR_DIGIT_WORD: Record<string, string> = {
  '1': 'bir',
  '2': 'iki',
  '3': 'üç',
  '4': 'dört',
  '5': 'beş',
  '6': 'altı',
  '7': 'yedi',
  '8': 'sekiz',
};
