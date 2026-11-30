"""SFX build recipe: which downloaded source (and which slice of it) becomes which file.

Source refs:
  fs:<id>               freesound.org sound <id> (CC0, verified by fs_get.py)
  kenney:<pack>/<file>  file from a Kenney (kenney.nl, CC0) audio pack

Entry keys (all optional except src/mix):
  ss, t        time window in the source (seconds)
  af           extra ffmpeg audio filter chain
  mix          list of {src, ss, t, delay(ms), gain(dB), af} layered together
  maxlen       cap the trimmed length (seconds), with a fade-out
  fadeout      fade-out length override (seconds)
  head_db/tail_db  silence-trim thresholds relative to the peak
  notrim       keep the full window (for loops)
  tapestop     apply a tape-stop (seconds)
  stereo       force stereo/mono (default: stereo for STEREO_CATS)
"""

KENNEY_PACKS = {
    "impact-sounds": "Impact Sounds",
    "interface-sounds": "Interface Sounds",
    "ui-audio": "UI Audio",
    "sci-fi-sounds": "Sci-fi Sounds",
    "digital-audio": "Digital Audio",
    "rpg-audio": "RPG Audio",
    "casino-audio": "Casino Audio",
    "music-jingles": "Music Jingles",
}

STEREO_CATS = {
    "impact", "boom", "whoosh", "riser", "reverse", "glitch", "bass-drop", "glass", "thunder",
    "explosion", "sparkle", "gong", "braam", "choir", "crowd", "fire", "tape-stop", "game-end-win",
}

CHESS = "fs:629181"   # Amatsuuu - Chess_foley (pieces hitting a wooden board)
BOARD = "fs:556387"   # zachrau - Moving piece on a boardgame

SFX = {
    # ---------------------------------------------------------------- board
    "move": [
        {"src": "fs:546119"},                       # el_boss - Piece Placement (real wood board)
        {"src": CHESS, "ss": 4.782, "t": 0.30},
        {"src": CHESS, "ss": 9.023, "t": 0.30},
        {"src": CHESS, "ss": 10.948, "t": 0.30},
        {"src": CHESS, "ss": 11.684, "t": 0.30},
        {"src": BOARD, "ss": 0.987, "t": 0.30},
    ],
    "capture": [
        {"src": CHESS, "ss": 0.742, "t": 0.32},
        {"src": CHESS, "ss": 2.307, "t": 0.30},
        {"src": CHESS, "ss": 13.870, "t": 0.30},
        {"src": CHESS, "ss": 20.533, "t": 0.30},
        {"src": BOARD, "ss": 4.627, "t": 0.32},
        {"src": BOARD, "ss": 7.656, "t": 0.32},
    ],
    "check": [
        {"mix": [{"src": CHESS, "ss": 0.742, "t": 0.32},
                 {"src": "kenney:impact-sounds/impactBell_heavy_000.ogg", "delay": 5, "gain": -5}],
         "maxlen": 1.6},
        {"src": "kenney:impact-sounds/impactBell_heavy_002.ogg", "maxlen": 1.6},
        {"src": "kenney:interface-sounds/bong_001.ogg"},
    ],
    "castle": [
        {"mix": [{"src": CHESS, "ss": 9.023, "t": 0.30},
                 {"src": CHESS, "ss": 13.517, "t": 0.30, "delay": 160, "gain": -1}]},
        {"mix": [{"src": BOARD, "ss": 0.987, "t": 0.30},
                 {"src": CHESS, "ss": 11.684, "t": 0.30, "delay": 190}]},
    ],
    "promote": [
        {"src": "fs:442943"},                       # qubodup - Level Up
        {"src": "fs:368651"},                       # Jofae - Game Powerup
        {"src": "fs:879797", "maxlen": 2.0},        # Qvantor - Shine Chime
    ],
    "select": [
        {"src": "fs:822565"},                       # qubodup - Picking Up A Small Item
        {"src": "kenney:interface-sounds/select_002.ogg"},
        {"src": CHESS, "ss": 6.563, "t": 0.14, "tail_db": -45},
    ],
    "illegal": [
        {"src": "kenney:interface-sounds/error_005.ogg"},
        {"src": "kenney:interface-sounds/error_006.ogg"},
    ],
    "game-start": [
        {"src": "fs:546121"},                       # el_boss - Board Start (pieces scattered on a board)
        {"src": "kenney:music-jingles/jingles_HIT15.ogg"},
    ],
    "game-end-win": [
        {"src": "fs:456966"},                       # FunWithSound - Success Fanfare Trumpets
        {"src": "fs:677859"},                       # el_boss - Game Success Fanfare
        {"src": "fs:269198"},                       # mickleness - game-win
    ],
    "game-end-draw": [
        {"src": "kenney:music-jingles/jingles_PIZZI03.ogg"},
        {"src": "kenney:music-jingles/jingles_PIZZI07.ogg"},
    ],
    "low-time": [
        {"src": "fs:467882"},                       # SamsterBirdies - Beep warning
        {"src": "fs:607943"},                       # BloodPixelHero - Sensor signal
    ],
    "tick": [
        {"src": "fs:534094"},                       # pbimal - clock-tick-01
        {"src": "fs:403001", "ss": 0.0, "t": 0.30}, # KaosMakinesi - Clock Tick (single tick)
    ],
    "notify": [
        {"src": "fs:235911"},                       # yfjesse - Notification Sound
        {"src": "fs:380482"},                       # Jofae - Chime Notification
    ],
    # ---------------------------------------------------------------- UI
    "ui-click": [
        {"src": "kenney:interface-sounds/click_001.ogg"},
        {"src": "kenney:ui-audio/click2.ogg"},
        {"src": "kenney:ui-audio/click1.ogg"},
    ],
    "ui-hover": [
        {"src": "kenney:ui-audio/rollover2.ogg"},
        {"src": "kenney:ui-audio/rollover5.ogg"},
    ],
    "ui-toggle": [
        {"src": "kenney:interface-sounds/toggle_001.ogg"},
        {"src": "kenney:interface-sounds/toggle_002.ogg"},
    ],
    "ui-open": [
        {"src": "kenney:interface-sounds/open_001.ogg"},
        {"src": "kenney:interface-sounds/open_002.ogg"},
    ],
    "ui-close": [
        {"src": "kenney:interface-sounds/close_001.ogg"},
        {"src": "kenney:interface-sounds/close_002.ogg"},
    ],
    "ui-confirm": [
        {"src": "kenney:interface-sounds/confirmation_001.ogg"},
        {"src": "kenney:interface-sounds/confirmation_002.ogg"},
    ],
    "ui-error": [
        {"src": "kenney:interface-sounds/error_007.ogg"},
        {"src": "kenney:interface-sounds/error_004.ogg"},
    ],
    # ---------------------------------------------------------------- cinematic
    "impact": [
        {"src": "fs:222517", "maxlen": 3.2},        # qubodup - Dramatic Hit
        {"src": "fs:427803", "maxlen": 3.2},        # DeVern - Cinematic Hit With Horns
        {"src": "fs:430977", "maxlen": 3.2},        # AudioPapkin - Big impact
        {"src": "fs:430978", "maxlen": 3.2},        # AudioPapkin - Low impact
        {"src": "fs:535554", "maxlen": 3.2},        # XHALE303 - IMPACT DOWNER
        {"src": "fs:423239", "maxlen": 3.2},        # eardeer - BleachHit
        {"src": "fs:701309", "maxlen": 3.0},        # xkeril - Hit reverb (natural)
        {"src": "fs:701308", "maxlen": 3.0},        # xkeril - Hit reverb (dark)
        {"src": "fs:513110", "maxlen": 3.2},        # Wakerone - Cinematic Trailer Hit Explosion
    ],
    "boom": [
        {"src": "fs:559529", "maxlen": 3.0},        # Rizzard - Cinematic Boom
        {"src": "fs:816376", "maxlen": 3.0},        # harrisonlace - trailer boom impact
        {"src": "fs:201571", "maxlen": 3.0},        # Julien_Matthey - JM_FX_Boom 01a
        {"src": "fs:512389", "maxlen": 3.0},        # Kievinay - Bass Impact
        {"src": "fs:157245", "maxlen": 2.0},        # Snapper4298 - boom (808)
        {"src": "fs:408141", "maxlen": 3.0},        # Jofae - Cinematic Low Pitch Impact
    ],
    "whoosh": [
        {"src": "fs:169867"},                       # Halgrimm - swoosh
        {"src": "fs:243400"},                       # freakinbehemoth - woosh
        {"src": "fs:683096"},                       # florianreichelt - Woosh
        {"src": "fs:649445", "maxlen": 3.0},        # AudioPapkin - Cinematic Woosh 015
        {"src": "fs:648729"},                       # AudioPapkin - Cinematic Woosh 010
        {"src": "fs:648614", "maxlen": 3.0},        # AudioPapkin - Cinematic Woosh 009
        {"src": "fs:181889"},                       # PrdiChlp - reversed/reverbed breath
        {"src": "fs:332003"},                       # LloydEvans09 - whoosh
    ],
    "swoosh": [
        {"src": "fs:60013"},                        # qubodup - Whoosh
        {"src": "fs:59988"},                        # qubodup - SWOSH-01
        {"src": "fs:585257"},                       # lesaucisson - swoosh-1
        {"src": "fs:72191"},                        # snowflakes - whip03
        {"src": "fs:346373"},                       # denao270 - Throwing / Whip Effect
        {"src": "fs:263595", "ss": 1.06, "t": 0.35},  # PorkMuncher - swoosh (one of four)
    ],
    "riser": [
        {"src": "fs:261415", "maxlen": 5.0, "fadeout": 0.01},  # Stereo Surgeon - Percussive Noise Riser
        {"src": "fs:561207", "fadeout": 0.01},                 # Rizzard - Riser
        {"src": "fs:840719", "fadeout": 0.02},                 # SoundEffectsForAll - Simple Riser
        {"src": "fs:683667", "fadeout": 0.02},                 # CogFireStudios - dark riser buildup
        {"src": "fs:685256", "fadeout": 0.01},                 # syntheffects - Riser short
        {"src": "fs:545798", "fadeout": 0.02},                 # eldiariosonoro_ - Metallic Horror Riser
    ],
    "reverse": [
        {"src": "fs:774635", "fadeout": 0.01},      # loganzsound - Reverse Cymbal Shiny
        {"src": "fs:674292", "fadeout": 0.01},      # TheEndOfACycle - Reversed Crash Cymbal (low)
        {"src": "fs:9523", "fadeout": 0.01},        # burnttoys - reversed glassy cymbal
        {"src": "fs:396190", "fadeout": 0.02},      # PivanlaDbrouille - woosh fx 3 (suck-back)
    ],
    "glitch": [
        {"src": "fs:332711", "maxlen": 1.2, "fadeout": 0.05},  # AmicaSys - Glitch
        {"src": "fs:58929"},                                   # electrosnail - interference
        {"src": "fs:264935"},                                  # Sassaby - VHS Glitch
        {"src": "fs:2314", "maxlen": 1.8},                     # syn2x-v0 - glitch096
        {"mix": [{"src": "kenney:interface-sounds/glitch_001.ogg"},
                 {"src": "kenney:interface-sounds/glitch_002.ogg", "delay": 55},
                 {"src": "kenney:interface-sounds/glitch_001.ogg", "delay": 95},
                 {"src": "kenney:interface-sounds/glitch_003.ogg", "delay": 150},
                 {"src": "kenney:interface-sounds/glitch_004.ogg", "delay": 190},
                 {"src": "kenney:interface-sounds/glitch_002.ogg", "delay": 260}],
         "note": "stutter built from Kenney glitch one-shots"},
        {"src": "kenney:sci-fi-sounds/computerNoise_000.ogg", "ss": 1.5, "t": 0.9, "notrim": True,
         "fadeout": 0.06},
    ],
    "bass-drop": [
        {"src": "fs:428073"},                       # newagesoup - Sub Drop Smooth
        {"src": "fs:212768", "maxlen": 4.0},        # qubodup - Bass Drop
        {"src": "fs:361592"},                       # Dasgoat - Explosion drop
        {"src": "fs:169713", "maxlen": 4.0},        # GnoteSoundz - Bass Drop Nasty 001
    ],
    "heartbeat": [
        {"src": "fs:276578"},                       # MickBoere - Heavy Heartbeat
        {"src": "fs:541434", "ss": 0.29, "t": 0.62},  # PollyannaMedia - heartbeat (one lub-dub)
        {"src": "fs:493132", "ss": 0.22, "t": 0.70},  # Bpianoholic - Simple heartbeat (one lub-dub)
    ],
    "shutter": [
        {"src": "fs:170229"},                       # roachpowder - Camera Shutter
        {"src": "fs:231286"},                       # ulose2piranha - 5DMkII shutter
        {"src": "fs:167556"},                       # mmaruska - Nice Camera click
    ],
    "record-scratch": [
        {"src": "fs:43404", "maxlen": 1.0},         # simkiott - record_scratch
        {"src": "fs:71853"},                        # ludvique - record_scratch
        {"src": "fs:431780"},                       # musicvision31 - Record Scratch #5
    ],
    "tape-stop": [
        {"src": "fs:842582"},                       # loganzsound - Vinyl Rewind Dark 01
        {"src": "fs:47928", "t": 1.6, "tapestop": 1.4},  # dantheman5491 - Distorted 808
        {"src": "kenney:music-jingles/jingles_STEEL03.ogg", "tapestop": 1.2},
    ],
    "glass": [
        {"src": "fs:221528"},                       # unfa - Glass Break
        {"src": "fs:244238"},                       # chewiesmissus - Glass Smash
        {"src": "fs:233607"},                       # abstraktgeneriert - Breaking Glass #1
    ],
    "metal": [
        {"src": "fs:320521", "maxlen": 2.5},        # Unsheathed blade
        {"src": "fs:591155", "maxlen": 2.5},        # ultraaxvii - Sword Contact (with swipe)
        {"src": "fs:52458"},                        # audione - sword-01
        {"src": "fs:351372"},                       # wilhellboy - LightRingingClang
    ],
    "thunder": [
        {"src": "fs:475094", "maxlen": 4.0},        # Josh74000MC - thunder3
        {"src": "fs:195439", "maxlen": 4.0},        # Littlebrojay - strike 3 sec
        {"src": "fs:188767", "maxlen": 4.0},        # vonz - Thunder (Krakow)
    ],
    "explosion": [
        {"src": "fs:587886", "maxlen": 3.5},        # SamsterBirdies - Explosion large
        {"src": "fs:251759", "maxlen": 3.0},        # misosound - booming punchy explosion
        {"src": "fs:182429", "maxlen": 3.0},        # qubodup - Explosion
        {"src": "fs:234555", "maxlen": 3.5},        # Electroviolence - Swoosh Explosion
    ],
    "zap": [
        {"src": "fs:136542"},                       # JoelAudio - ELECTRIC_ZAP_001
        {"src": "fs:512471"},                       # michael_grinnell - Electric zap
        {"src": "fs:189630"},                       # elliott.klein - Spark
        {"src": "kenney:digital-audio/zap1.ogg"},
    ],
    "sparkle": [
        {"src": "fs:880771"},                       # Qvantor - Sparkle Burst
        {"src": "fs:844398", "maxlen": 3.0},        # SkySpeira - Mysterious Sparkle Flourish
        {"src": "fs:545238"},                       # Mr._Fritz_ - Item Sparkle
        {"src": "fs:562292"},                       # colorsCrimsonTears - Heal (RPG)
    ],
    "chime": [
        {"src": "fs:611113"},                       # 5ro4 - bell ding 1
        {"src": "fs:333629"},                       # jgreer - Chime sound
        {"src": "fs:376807"},                       # chennes - Ding
    ],
    "gong": [
        {"src": "fs:121800", "maxlen": 4.5, "fadeout": 1.5},   # BOSS MUSIC - gong
        {"src": "fs:207167", "maxlen": 4.5, "fadeout": 1.5},   # Logicogonist - spooky gong
    ],
    "braam": [
        {"src": "fs:697057", "maxlen": 4.0},        # InMotionAudio - BramDistorted01
        {"src": "fs:431316", "maxlen": 4.0},        # vykroft - BRAAM-HIT
        {"src": "fs:592041", "maxlen": 4.0},        # XHALE303 - BRAAMS and TIMPANI
    ],
    "choir": [
        {"src": "fs:444491"},                       # Breviceps - Short Choir
        {"src": "fs:240745"},                       # majoranman - Choir One-Shot
        {"src": "fs:394226", "maxlen": 4.0},        # daalvinz - Haaaa Epiphany Choir
    ],
    "crowd": [
        {"src": "fs:870650"},                       # CHallSmith - Group Ooh 1
        {"src": "fs:635110"},                       # RadioCounseling - Crowd gasp
        {"src": "fs:870653"},                       # CHallSmith - Group Wow 1
        {"src": "fs:333404", "maxlen": 4.0},        # jayfrosting - Cheer 2
        {"src": "fs:182571", "maxlen": 4.0},        # qubodup - Short Crowd Cheer
    ],
    "fail": [
        {"src": "fs:335906"},                       # LittleRainySeasons - Fail (trombone)
        {"src": "fs:362206", "maxlen": 4.0},        # TaranP - horn_fail_wahwah_1
        {"src": "fs:648462"},                       # -Andreas - Wrong Answer
    ],
    "punch": [
        {"src": "fs:104183"},                       # Ekokubza123 - punch
        {"src": "fs:118513"},                       # thefsoundman - Punch_02
        {"src": "fs:390462"},                       # Huminaatio - Punch in the face
        {"src": "kenney:impact-sounds/impactPunch_heavy_000.ogg"},
    ],
    "slam": [
        {"src": "fs:571797"},                       # NachtmahrTV - Door slamming hard
        {"src": "fs:48980"},                        # Lunardrive - Metal Door Slam
        {"src": "fs:51817"},                        # kyles - thud bassy slam
        {"src": "fs:266682"},                       # wjtaylor - door_close
    ],
    "fire": [
        {"src": "fs:267887"},                       # wjl - Short-Fireball-Woosh
        {"src": "fs:412558", "maxlen": 2.5},        # GrimGrum - Combust
        {"src": "fs:539972"},                       # Za-Games - Fire Burst Flash
    ],
    "tick-tock": [
        {"src": "fs:212181", "notrim": True, "fadein": 0.0, "fadeout": 0.0,
         "note": "loopable"},                       # OwlStorm - Loopable Ticking Clock
        {"src": "fs:403001", "notrim": True, "fadein": 0.0, "fadeout": 0.0,
         "note": "loopable"},                       # KaosMakinesi - Clock Tick (Tik Tak) Loop
    ],
}
