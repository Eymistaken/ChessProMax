# ChessProMax asset credits

All third-party assets in `public/assets/` are listed here with their authors and licenses. Nothing here is licensed "non-commercial". The machine-readable version of this list is the `credits` array in `manifest.json`.

## Chess piece sets (SVG)

Taken unmodified from the [lichess.org](https://github.com/lichess-org/lila) repository (`public/piece/<set>`); licenses as listed in lila's [COPYING.md](https://github.com/lichess-org/lila/blob/master/COPYING.md).

| Set | Author | License | Source |
| --- | --- | --- | --- |
| CBurnett (default) | Colin M.L. Burnett | [GPL-2.0-or-later](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) | [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/cburnett) / [original](https://en.wikipedia.org/wiki/User:Cburnett) |
| Merida | Armando Hernandez Marroquin | [GPL-2.0-or-later](https://www.gnu.org/licenses/old-licenses/gpl-2.0.html) | [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/merida) |
| Chessnut | Alexis Luengas | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) | [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/chessnut) / [original](https://github.com/LexLuengas/chessnut-pieces) |
| Fantasy | Maurizio Monge | [MIT](https://opensource.org/license/mit) | [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/fantasy) / [original](https://github.com/maurimo/chess-art) |
| Spatial | Maurizio Monge | [MIT](https://opensource.org/license/mit) | [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/spatial) / [original](https://github.com/maurimo/chess-art) |
| Celtic | Maurizio Monge | [MIT](https://opensource.org/license/mit) | [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/celtic) / [original](https://github.com/maurimo/chess-art) |
| Firi | James Faure | [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/) | [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/firi) / [original](https://github.com/jfaure/Firi-pieceset) |
| RhosGFX | RhosGFX | [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [lichess](https://github.com/lichess-org/lila/tree/master/public/piece/rhosgfx) / [original](https://rhosgfx.itch.io/) |

The GPL-licensed sets (CBurnett, Merida) are distributed as their SVG source files; the full license text is at the link above. Chessnut is Apache-2.0 (full text at the link above). Firi's CC BY 4.0 license is as stated in lila's COPYING.md (the upstream repository has no license file).

Fantasy, Spatial and Celtic are covered by this notice:

```
MIT License

Copyright (c) Maurizio Monge

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Christmas set (seasonal)

**Christmas** (`public/assets/pieces/xmas`, shown only from December 1 to January 6): the 32×32 pixel-art "xmas" pieces from [Xmass-chess](https://github.com/rescatorcz74-collab/Xmass-chess) by rescatorcz74-collab, licensed [GPL-3.0](https://www.gnu.org/licenses/gpl-3.0.html) (the source repository's `LICENSE` file; full text in this repository's `LICENSE`). White is the Ice Kingdom (King Frost, Snow Queen, ice obelisk, icicle mage, ice horse, snowman); black is Santa and friends (Santa, angel, chimney, elf, reindeer, gingerbread man). Unlike the sets above, these are not taken from lichess: the original drawing code was transcribed to Python (`scripts/assets/xmas_pixel_port.py`) and written out as SVG pixel blocks (`scripts/assets/build_xmas_svgs.py`), framed to match the other sets; colors and shapes are unchanged.

## Sound effects

All sound effects are CC0 1.0 (public domain dedication); credit is given as a courtesy. Each file was trimmed, faded, peak-normalized to -1 dBFS and re-encoded as Ogg Vorbis; a few were shortened, layered or processed as noted. Freesound files were taken from the sound's high-quality preview.

### Kenney (kenney.nl), CC0 1.0

- [Digital Audio](https://kenney.nl/assets/digital-audio): `zap-4`
- [Impact Sounds](https://kenney.nl/assets/impact-sounds): `check-1`, `check-2`, `punch-4`
- [Interface Sounds](https://kenney.nl/assets/interface-sounds): `check-3`, `glitch-5`, `select-2`, `ui-click-1`, `ui-close-1`, `ui-close-2`, `ui-confirm-1`, `ui-confirm-2`, `ui-open-1`, `ui-open-2`, `ui-toggle-1`, `ui-toggle-2`
- [Music Jingles](https://kenney.nl/assets/music-jingles): `game-end-draw-1`, `game-end-draw-2`, `game-start-2`, `tape-stop-3`
- [Sci-fi Sounds](https://kenney.nl/assets/sci-fi-sounds): `glitch-6`
- [UI Audio](https://kenney.nl/assets/ui-audio): `ui-click-2`, `ui-click-3`, `ui-hover-1`, `ui-hover-2`

### Freesound.org, CC0 1.0

- "bell ding 1.wav" (freesound #611113) by **5ro4** ([link](https://freesound.org/people/5ro4/sounds/611113/)): `chime-1`
- "Breaking Glass #1.wav" (freesound #233607) by **abstraktgeneriert** ([link](https://freesound.org/people/abstraktgeneriert/sounds/233607/)): `glass-3`
- "Chess_foley.mp3" (freesound #629181) by **Amatsuuu** ([link](https://freesound.org/people/Amatsuuu/sounds/629181/)): `capture-1`, `capture-2`, `capture-3`, `capture-4`, `castle-1`, `castle-2`, `check-1`, `move-2`, `move-3`, `move-4`, `move-5`, `select-3`
- "Glitch" (freesound #332711) by **AmicaSys** ([link](https://freesound.org/people/AmicaSys/sounds/332711/)): `glitch-1`
- "sword-01.wav" (freesound #52458) by **audione** ([link](https://freesound.org/people/audione/sounds/52458/)): `metal-3`
- "Big impact.wav" (freesound #430977) by **AudioPapkin** ([link](https://freesound.org/people/AudioPapkin/sounds/430977/)): `impact-3`
- "Low impact.wav" (freesound #430978) by **AudioPapkin** ([link](https://freesound.org/people/AudioPapkin/sounds/430978/)): `impact-4`
- "Cinematic Woosh SFX-015.wav" (freesound #649445) by **AudioPapkin** ([link](https://freesound.org/people/AudioPapkin/sounds/649445/)): `whoosh-4`
- "Cinematic Woosh SFX-010.wav" (freesound #648729) by **AudioPapkin** ([link](https://freesound.org/people/AudioPapkin/sounds/648729/)): `whoosh-5`
- "Cinematic Woosh SFX-009.wav" (freesound #648614) by **AudioPapkin** ([link](https://freesound.org/people/AudioPapkin/sounds/648614/)): `whoosh-6`
- "gong.WAV" (freesound #121800) by **BOSS MUSIC** ([link](https://freesound.org/people/BOSS%20MUSIC/sounds/121800/)): `gong-1`
- "Simple heartbeat" (freesound #493132) by **Bpianoholic** ([link](https://freesound.org/people/Bpianoholic/sounds/493132/)): `heartbeat-3`
- "Short Choir" (freesound #444491) by **Breviceps** ([link](https://freesound.org/people/Breviceps/sounds/444491/)): `choir-1`
- "cymbal-reversed-glassy-resonance.wav" (freesound #9523) by **burnttoys** ([link](https://freesound.org/people/burnttoys/sounds/9523/)): `reverse-3`
- "Group Ooh 1" (freesound #870650) by **CHallSmith** ([link](https://freesound.org/people/CHallSmith/sounds/870650/)): `crowd-1`
- "Group Wow 1" (freesound #870653) by **CHallSmith** ([link](https://freesound.org/people/CHallSmith/sounds/870653/)): `crowd-3`
- "Ding.wav" (freesound #376807) by **chennes** ([link](https://freesound.org/people/chennes/sounds/376807/)): `chime-3`
- "Glass Smash.wav" (freesound #244238) by **chewiesmissus** ([link](https://freesound.org/people/chewiesmissus/sounds/244238/)): `glass-2`
- "dark riser buildup" (freesound #683667) by **CogFireStudios** ([link](https://freesound.org/people/CogFireStudios/sounds/683667/)): `riser-4`
- "Heal - Rpg" (freesound #562292) by **colorsCrimsonTears** ([link](https://freesound.org/people/colorsCrimsonTears/sounds/562292/)): `sparkle-4`
- "Haaaa Epiphany Choir" (freesound #394226) by **daalvinz** ([link](https://freesound.org/people/daalvinz/sounds/394226/)): `choir-3`
- "Distorted 808.wav" (freesound #47928) by **dantheman5491** ([link](https://freesound.org/people/dantheman5491/sounds/47928/)): `tape-stop-2`
- "Explosion drop.mp3" (freesound #361592) by **Dasgoat** ([link](https://freesound.org/people/Dasgoat/sounds/361592/)): `bass-drop-3`
- "Unsheathed blade" (freesound #320521) by **deleted_user_2906614** ([link](https://freesound.org/people/deleted_user_2906614/sounds/320521/)): `metal-1`
- "Throwing / Whip Effect" (freesound #346373) by **denao270** ([link](https://freesound.org/people/denao270/sounds/346373/)): `swoosh-5`
- "Cinematic Hit With Horns.wav" (freesound #427803) by **DeVern** ([link](https://freesound.org/people/DeVern/sounds/427803/)): `impact-2`
- "BleachHit.wav" (freesound #423239) by **eardeer** ([link](https://freesound.org/people/eardeer/sounds/423239/)): `impact-6`
- "punch.wav" (freesound #104183) by **Ekokubza123** ([link](https://freesound.org/people/Ekokubza123/sounds/104183/)): `punch-1`
- "Piece Placement.mp3" (freesound #546119) by **el_boss** ([link](https://freesound.org/people/el_boss/sounds/546119/)): `move-1`
- "Board Start.mp3" (freesound #546121) by **el_boss** ([link](https://freesound.org/people/el_boss/sounds/546121/)): `game-start-1`
- "Game Success Fanfare" (freesound #677859) by **el_boss** ([link](https://freesound.org/people/el_boss/sounds/677859/)): `game-end-win-2`
- "Metallic Horror Riser FX.wav" (freesound #545798) by **eldiariosonoro_** ([link](https://freesound.org/people/eldiariosonoro_/sounds/545798/)): `riser-6`
- "interference.aif" (freesound #58929) by **electrosnail** ([link](https://freesound.org/people/electrosnail/sounds/58929/)): `glitch-2`
- "Swoosh Explosion" (freesound #234555) by **Electroviolence** ([link](https://freesound.org/people/Electroviolence/sounds/234555/)): `explosion-4`
- "Spark" (freesound #189630) by **elliott.klein** ([link](https://freesound.org/people/elliott.klein/sounds/189630/)): `zap-3`
- "Woosh" (freesound #683096) by **florianreichelt** ([link](https://freesound.org/people/florianreichelt/sounds/683096/)): `whoosh-3`
- "woosh.wav" (freesound #243400) by **freakinbehemoth** ([link](https://freesound.org/people/freakinbehemoth/sounds/243400/)): `whoosh-2`
- "Success Fanfare Trumpets.mp3" (freesound #456966) by **FunWithSound** ([link](https://freesound.org/people/FunWithSound/sounds/456966/)): `game-end-win-1`
- "Bass Drop - Nasty 001" (freesound #169713) by **GnoteSoundz** ([link](https://freesound.org/people/GnoteSoundz/sounds/169713/)): `bass-drop-4`
- "Combust.wav" (freesound #412558) by **GrimGrum** ([link](https://freesound.org/people/GrimGrum/sounds/412558/)): `fire-2`
- "swoosh" (freesound #169867) by **Halgrimm** ([link](https://freesound.org/people/Halgrimm/sounds/169867/)): `whoosh-1`
- "DSGNStngr_basic trailer boom impact" (freesound #816376) by **harrisonlace** ([link](https://freesound.org/people/harrisonlace/sounds/816376/)): `boom-2`
- "Punch in the face" (freesound #390462) by **Huminaatio** ([link](https://freesound.org/people/Huminaatio/sounds/390462/)): `punch-3`
- "DSGNBram_BramDistorted01_InMotionAudio_FREESampleSunday.wav" (freesound #697057) by **InMotionAudio** ([link](https://freesound.org/people/InMotionAudio/sounds/697057/)): `braam-1`
- "Cheer 2.wav" (freesound #333404) by **jayfrosting** ([link](https://freesound.org/people/jayfrosting/sounds/333404/)): `crowd-4`
- "Chime sound" (freesound #333629) by **jgreer** ([link](https://freesound.org/people/jgreer/sounds/333629/)): `chime-2`
- "ELECTRIC_ZAP_001.wav" (freesound #136542) by **JoelAudio** ([link](https://freesound.org/people/JoelAudio/sounds/136542/)): `zap-1`
- "Game Powerup" (freesound #368651) by **Jofae** ([link](https://freesound.org/people/Jofae/sounds/368651/)): `promote-2`
- "Chime Notification" (freesound #380482) by **Jofae** ([link](https://freesound.org/people/Jofae/sounds/380482/)): `notify-2`
- "Cinematic Low Pitch Impact" (freesound #408141) by **Jofae** ([link](https://freesound.org/people/Jofae/sounds/408141/)): `boom-6`
- "thunder3.ogg" (freesound #475094) by **Josh74000MC** ([link](https://freesound.org/people/Josh74000MC/sounds/475094/)): `thunder-1`
- "JM_FX_Boom 01a.wav" (freesound #201571) by **Julien_Matthey** ([link](https://freesound.org/people/Julien_Matthey/sounds/201571/)): `boom-3`
- "Clock Tick (Tik Tak) Loop" (freesound #403001) by **KaosMakinesi** ([link](https://freesound.org/people/KaosMakinesi/sounds/403001/)): `tick-2`, `tick-tock-2`
- "Bass Impact - Ki_01.mp3" (freesound #512389) by **Kievinay** ([link](https://freesound.org/people/Kievinay/sounds/512389/)): `boom-4`
- "thud bassy slam.aiff" (freesound #51817) by **kyles** ([link](https://freesound.org/people/kyles/sounds/51817/)): `slam-3`
- "swoosh-1.mp3" (freesound #585257) by **lesaucisson** ([link](https://freesound.org/people/lesaucisson/sounds/585257/)): `swoosh-3`
- "strike 3 sec.wav" (freesound #195439) by **Littlebrojay** ([link](https://freesound.org/people/Littlebrojay/sounds/195439/)): `thunder-2`
- "whoosh.wav" (freesound #332003) by **LloydEvans09** ([link](https://freesound.org/people/LloydEvans09/sounds/332003/)): `whoosh-8`
- "Reverse Cymbal Shiny" (freesound #774635) by **loganzsound** ([link](https://freesound.org/people/loganzsound/sounds/774635/)): `reverse-1`
- "Vinyl Rewind Dark 01" (freesound #842582) by **loganzsound** ([link](https://freesound.org/people/loganzsound/sounds/842582/)): `tape-stop-1`
- "spooky gong.wav" (freesound #207167) by **Logicogonist** ([link](https://freesound.org/people/Logicogonist/sounds/207167/)): `gong-2`
- "record_scratch.wav" (freesound #71853) by **ludvique** ([link](https://freesound.org/people/ludvique/sounds/71853/)): `record-scratch-2`
- "Metal Door Slam_SoundSmith.wav" (freesound #48980) by **Lunardrive** ([link](https://freesound.org/people/Lunardrive/sounds/48980/)): `slam-2`
- "Choir One-Shot" (freesound #240745) by **majoranman** ([link](https://freesound.org/people/majoranman/sounds/240745/)): `choir-2`
- "Electric zap.wav" (freesound #512471) by **michael_grinnell** ([link](https://freesound.org/people/michael_grinnell/sounds/512471/)): `zap-2`
- "Heavy Heartbeat" (freesound #276578) by **MickBoere** ([link](https://freesound.org/people/MickBoere/sounds/276578/)): `heartbeat-1`
- "game-win.mp3" (freesound #269198) by **mickleness** ([link](https://freesound.org/people/mickleness/sounds/269198/)): `game-end-win-3`
- "BOOMING PUNCHY EXPLOSION - close, big SCHOEPS MK41.wav" (freesound #251759) by **misosound** ([link](https://freesound.org/people/misosound/sounds/251759/)): `explosion-2`
- "Nice Camera click.wav" (freesound #167556) by **mmaruska** ([link](https://freesound.org/people/mmaruska/sounds/167556/)): `shutter-3`
- "Item Sparkle" (freesound #545238) by **Mr._Fritz_** ([link](https://freesound.org/people/Mr._Fritz_/sounds/545238/)): `sparkle-3`
- "Record Scratch #5" (freesound #431780) by **musicvision31** ([link](https://freesound.org/people/musicvision31/sounds/431780/)): `record-scratch-3`
- "Door slamming hard" (freesound #571797) by **NachtmahrTV** ([link](https://freesound.org/people/NachtmahrTV/sounds/571797/)): `slam-1`
- "Sub Drop Smooth.wav" (freesound #428073) by **newagesoup** ([link](https://freesound.org/people/newagesoup/sounds/428073/)): `bass-drop-1`
- "Loopable Ticking Clock" (freesound #212181) by **OwlStorm** ([link](https://freesound.org/people/OwlStorm/sounds/212181/)): `tick-tock-1`
- "clock-tick-01.flac" (freesound #534094) by **pbimal** ([link](https://freesound.org/people/pbimal/sounds/534094/)): `tick-1`
- "woosh fx 3" (freesound #396190) by **PivanlaDbrouille** ([link](https://freesound.org/people/PivanlaDbrouille/sounds/396190/)): `reverse-4`
- "heartbeat.wav" (freesound #541434) by **PollyannaMedia** ([link](https://freesound.org/people/PollyannaMedia/sounds/541434/)): `heartbeat-2`
- "swoosh.wav" (freesound #263595) by **PorkMuncher** ([link](https://freesound.org/people/PorkMuncher/sounds/263595/)): `swoosh-6`
- "Whosh - Reversed/Reverbed breath" (freesound #181889) by **PrdiChlp** ([link](https://freesound.org/people/PrdiChlp/sounds/181889/)): `whoosh-7`
- "Level Up" (freesound #442943) by **qubodup** ([link](https://freesound.org/people/qubodup/sounds/442943/)): `promote-1`
- "Picking Up A Small Item" (freesound #822565) by **qubodup** ([link](https://freesound.org/people/qubodup/sounds/822565/)): `select-1`
- "Dramatic Hit" (freesound #222517) by **qubodup** ([link](https://freesound.org/people/qubodup/sounds/222517/)): `impact-1`
- "Whoosh" (freesound #60013) by **qubodup** ([link](https://freesound.org/people/qubodup/sounds/60013/)): `swoosh-1`
- "SWOSH-01 44.1kHz" (freesound #59988) by **qubodup** ([link](https://freesound.org/people/qubodup/sounds/59988/)): `swoosh-2`
- "Bass Drop" (freesound #212768) by **qubodup** ([link](https://freesound.org/people/qubodup/sounds/212768/)): `bass-drop-2`
- "Explosion" (freesound #182429) by **qubodup** ([link](https://freesound.org/people/qubodup/sounds/182429/)): `explosion-3`
- "Short Crowd Cheer.flac" (freesound #182571) by **qubodup** ([link](https://freesound.org/people/qubodup/sounds/182571/)): `crowd-5`
- "Shine Chime" (freesound #879797) by **Qvantor** ([link](https://freesound.org/people/Qvantor/sounds/879797/)): `promote-3`
- "Sparkle Burst" (freesound #880771) by **Qvantor** ([link](https://freesound.org/people/Qvantor/sounds/880771/)): `sparkle-1`
- "Crowd gasp.wav" (freesound #635110) by **RadioCounseling** ([link](https://freesound.org/people/RadioCounseling/sounds/635110/)): `crowd-2`
- "Cinematic Boom" (freesound #559529) by **Rizzard** ([link](https://freesound.org/people/Rizzard/sounds/559529/)): `boom-1`
- "Riser" (freesound #561207) by **Rizzard** ([link](https://freesound.org/people/Rizzard/sounds/561207/)): `riser-2`
- "Camera Shutter" (freesound #170229) by **roachpowder** ([link](https://freesound.org/people/roachpowder/sounds/170229/)): `shutter-1`
- "Explosion large" (freesound #587886) by **SamsterBirdies** ([link](https://freesound.org/people/SamsterBirdies/sounds/587886/)): `explosion-1`
- "VHS Glitch" (freesound #264935) by **Sassaby** ([link](https://freesound.org/people/Sassaby/sounds/264935/)): `glitch-3`
- "record_scratch.wav" (freesound #43404) by **simkiott** ([link](https://freesound.org/people/simkiott/sounds/43404/)): `record-scratch-1`
- "Mysterious Sparkle Flourish" (freesound #844398) by **SkySpeira** ([link](https://freesound.org/people/SkySpeira/sounds/844398/)): `sparkle-2`
- "boom.wav" (freesound #157245) by **Snapper4298** ([link](https://freesound.org/people/Snapper4298/sounds/157245/)): `boom-5`
- "whip03.wav" (freesound #72191) by **snowflakes** ([link](https://freesound.org/people/snowflakes/sounds/72191/)): `swoosh-4`
- "Simple Riser" (freesound #840719) by **SoundEffectsForAll** ([link](https://freesound.org/people/SoundEffectsForAll/sounds/840719/)): `riser-3`
- "Percusive Noise Riser.wav" (freesound #261415) by **Stereo Surgeon** ([link](https://freesound.org/people/Stereo%20Surgeon/sounds/261415/)): `riser-1`
- "glitch096.wav" (freesound #2314) by **syn2x-v0** ([link](https://freesound.org/people/syn2x-v0/sounds/2314/)): `glitch-4`
- "Riser sound effect short.wav" (freesound #685256) by **syntheffects** ([link](https://freesound.org/people/syntheffects/sounds/685256/)): `riser-5`
- "Reversed Crash Cymbal - Low" (freesound #674292) by **TheEndOfACycle** ([link](https://freesound.org/people/TheEndOfACycle/sounds/674292/)): `reverse-2`
- "Punch_02.wav" (freesound #118513) by **thefsoundman** ([link](https://freesound.org/people/thefsoundman/sounds/118513/)): `punch-2`
- "5DMkII shutter sound.wav" (freesound #231286) by **ulose2piranha** ([link](https://freesound.org/people/ulose2piranha/sounds/231286/)): `shutter-2`
- "Sword Contact (with swipe)" (freesound #591155) by **ultraaxvii** ([link](https://freesound.org/people/ultraaxvii/sounds/591155/)): `metal-2`
- "Glass Break" (freesound #221528) by **unfa** ([link](https://freesound.org/people/unfa/sounds/221528/)): `glass-1`
- "Thunder (Kraków, Poland, 20.05.2013)" (freesound #188767) by **vonz** ([link](https://freesound.org/people/vonz/sounds/188767/)): `thunder-3`
- "BRAAM-HIT" (freesound #431316) by **vykroft** ([link](https://freesound.org/people/vykroft/sounds/431316/)): `braam-2`
- "Cinematic Trailer Hit Explosion CC0.mp3" (freesound #513110) by **Wakerone** ([link](https://freesound.org/people/Wakerone/sounds/513110/)): `impact-9`
- "LightRingingClang.mp3" (freesound #351372) by **wilhellboy** ([link](https://freesound.org/people/wilhellboy/sounds/351372/)): `metal-4`
- "Short-Fireball-Woosh.flac" (freesound #267887) by **wjl** ([link](https://freesound.org/people/wjl/sounds/267887/)): `fire-1`
- "door_close" (freesound #266682) by **wjtaylor** ([link](https://freesound.org/people/wjtaylor/sounds/266682/)): `slam-4`
- "IMPACT DOWNER" (freesound #535554) by **XHALE303** ([link](https://freesound.org/people/XHALE303/sounds/535554/)): `impact-5`
- "BRAAMS and TIMPANI" (freesound #592041) by **XHALE303** ([link](https://freesound.org/people/XHALE303/sounds/592041/)): `braam-3`
- "Hit reverb (natural)" (freesound #701309) by **xkeril** ([link](https://freesound.org/people/xkeril/sounds/701309/)): `impact-7`
- "Hit reverb (dark)" (freesound #701308) by **xkeril** ([link](https://freesound.org/people/xkeril/sounds/701308/)): `impact-8`
- "Notification Sound" (freesound #235911) by **yfjesse** ([link](https://freesound.org/people/yfjesse/sounds/235911/)): `notify-1`
- "Fire Burst Flash" (freesound #539972) by **Za-Games** ([link](https://freesound.org/people/Za-Games/sounds/539972/)): `fire-3`
- "Moving piece on a boardgame" (freesound #556387) by **zachrau** ([link](https://freesound.org/people/zachrau/sounds/556387/)): `capture-5`, `capture-6`, `castle-2`, `move-6`

### Processing notes

- `check-1.ogg`: layered/composited from 2 sources
- `castle-1.ogg`: layered/composited from 2 sources
- `castle-2.ogg`: layered/composited from 2 sources
- `promote-3.ogg`: shortened with fade-out
- `impact-1.ogg`: shortened with fade-out
- `impact-2.ogg`: shortened with fade-out
- `impact-3.ogg`: shortened with fade-out
- `impact-4.ogg`: shortened with fade-out
- `impact-5.ogg`: shortened with fade-out
- `impact-6.ogg`: shortened with fade-out
- `impact-7.ogg`: shortened with fade-out
- `impact-8.ogg`: shortened with fade-out
- `impact-9.ogg`: shortened with fade-out
- `boom-1.ogg`: shortened with fade-out
- `boom-2.ogg`: shortened with fade-out
- `boom-3.ogg`: shortened with fade-out
- `boom-4.ogg`: shortened with fade-out
- `boom-6.ogg`: shortened with fade-out
- `whoosh-4.ogg`: shortened with fade-out
- `whoosh-6.ogg`: shortened with fade-out
- `glitch-1.ogg`: shortened with fade-out
- `glitch-5.ogg`: layered/composited from 6 sources; stutter built from Kenney glitch one-shots
- `record-scratch-1.ogg`: shortened with fade-out
- `tape-stop-2.ogg`: tape-stop effect applied
- `tape-stop-3.ogg`: tape-stop effect applied
- `metal-1.ogg`: shortened with fade-out
- `explosion-4.ogg`: shortened with fade-out
- `sparkle-2.ogg`: shortened with fade-out
- `gong-1.ogg`: shortened with fade-out
- `gong-2.ogg`: shortened with fade-out
- `braam-2.ogg`: shortened with fade-out
- `crowd-4.ogg`: shortened with fade-out
- `crowd-5.ogg`: shortened with fade-out
- `tick-tock-1.ogg`: loopable
- `tick-tock-2.ogg`: loopable

## Music

Loudness-normalized (EBU R128, -16 LUFS) and re-encoded as Ogg Vorbis; otherwise unmodified.

- "Ossuary 1 - A Beginning" Kevin MacLeod (incompetech.com) (music/ossuary-beginning.ogg, mood: calm)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Ossuary%201%20-%20A%20Beginning.mp3
- "Sunset at Glengorm" Kevin MacLeod (incompetech.com) (music/sunset-glengorm.ogg, mood: calm)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Sunset%20at%20Glengorm.mp3
- "Constance" Kevin MacLeod (incompetech.com) (music/constance.ogg, mood: tense)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Constance.mp3
- "Impending Boom" Kevin MacLeod (incompetech.com) (music/impending-boom.ogg, mood: tense)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Impending%20Boom.mp3
- "Hitman" Kevin MacLeod (incompetech.com) (music/hitman.ogg, mood: intense)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Hitman.mp3
- "Lewis and Dekalb" Kevin MacLeod (incompetech.com) (music/lewis-and-dekalb.ogg, mood: intense)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Lewis%20and%20Dekalb.mp3
- "MTA" Kevin MacLeod (incompetech.com) (music/mta.ogg, mood: intense)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/MTA.mp3
- "Five Armies" Kevin MacLeod (incompetech.com) (music/five-armies.ogg, mood: epic)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Five%20Armies.mp3
- "Undaunted" Kevin MacLeod (incompetech.com) (music/undaunted.ogg, mood: epic)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Undaunted.mp3
- "Heroic Age" Kevin MacLeod (incompetech.com) (music/heroic-age.ogg, mood: victory)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Heroic%20Age.mp3
- "Adeste Fideles Waltz" Kevin MacLeod (incompetech.com) (music/xmas-adeste-fideles.ogg, mood: calm, Christmas season only)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Adeste%20Fideles%20Waltz.mp3
- "Dance of the Sugar Plum Fairies" Kevin MacLeod (incompetech.com) (music/xmas-sugar-plum-fairies.ogg, mood: calm, Christmas season only)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Dance%20Of%20The%20Sugar%20Plum%20Fairies.mp3
- "Krampus Workshop" Kevin MacLeod (incompetech.com) (music/xmas-krampus-workshop.ogg, mood: epic, Christmas season only)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Krampus%20Workshop.mp3

## Collage artwork

The rotating Earth uses [Blue Marble](https://svs.gsfc.nasa.gov/2915/) by Reto Stöckli, NASA Earth Observatory (NASA/GSFC). The paper figures are original AI-generated artwork for ChessProMax.

### 3D stage

The `stage-*` sounds are layered by `scripts/assets/stage_sfx.py` from recordings listed in this file (all CC0 1.0); the sub sweeps, the crackle and the room around them are synthesized there.

- `stage-bolt` (2): from `explosion-3`, `thunder-1`, `thunder-3`, `zap-2`
- `stage-ignite` (2): from `fire-2`, `whoosh-2`
- `stage-rubble` (3): from `capture-1`, `capture-2`, `capture-4`, `castle-1`, `castle-2`, `glass-3`, `move-2`, `move-3`, `punch-4`
- `stage-blast` (1): from `boom-3`, `explosion-1`, `explosion-2`, `thunder-2`
- `stage-column` (2): from `choir-1`, `explosion-3`
- `stage-void` (1): from `explosion-4`

## Evil Gotham mode

The portraits and scenes in `evil/` are original AI-generated cartoon artwork for ChessProMax, a parody of an internet meme; some of them are composed from the others by `scripts/assets/evil_images.py`.

`evil-blast`, `evil-hit`, `evil-lights` and `evil-hum` are synthesized by `scripts/assets/evil_sfx.py`. The other sounds are recordings from freesound.org, all CC0 1.0 (credit is given as a courtesy), cut, faded, filtered, leveled and in part layered by `scripts/assets/evil_audio.py` (which also adds the steel wire in some of the laser shots):

- "Ringer Stinger" (freesound #721432) by **9voltplasma** ([link](https://freesound.org/people/9voltplasma/sounds/721432/)): `evil-sting-4`
- "Glass Cleaning Squeak.wav" (freesound #540146) by **aidansamuel** ([link](https://freesound.org/people/aidansamuel/sounds/540146/)): `evil-glass-1`
- "Ghost Breath.wav" (freesound #338344) by **Argon098** ([link](https://freesound.org/people/Argon098/sounds/338344/)): `evil-breath-2`
- "indistinctwhispering.wav" (freesound #377743) by **BlueSiren** ([link](https://freesound.org/people/BlueSiren/sounds/377743/)): `evil-whisper-4`
- "Jumpscare Scream" (freesound #587354) by **Breviceps** ([link](https://freesound.org/people/Breviceps/sounds/587354/)): `evil-bam-1`
- "Dragon: Snarl, Roar + Attack" (freesound #466830) by **Breviceps** ([link](https://freesound.org/people/Breviceps/sounds/466830/)): `evil-bam-2`
- "Tinnitus sound" (freesound #450620) by **Breviceps** ([link](https://freesound.org/people/Breviceps/sounds/450620/)): `evil-ring-1`, `evil-ring-2`, `evil-ring-3`
- "Teeth chattering.wav" (freesound #238258) by **ChildProof_Food** ([link](https://freesound.org/people/ChildProof_Food/sounds/238258/)): `evil-teeth-2`
- "Spooky Stinger" (freesound #640854) by **ChristopherJngs** ([link](https://freesound.org/people/ChristopherJngs/sounds/640854/)): `evil-sting-2`
- "BreakingNeck.wav" (freesound #144159) by **cinevid** ([link](https://freesound.org/people/cinevid/sounds/144159/)): `evil-crack-1`
- "Creepy Bells" (freesound #683665) by **CogFireStudios** ([link](https://freesound.org/people/CogFireStudios/sounds/683665/)): `evil-sting-3`
- "dark riser buildup" (freesound #683667) by **CogFireStudios** ([link](https://freesound.org/people/CogFireStudios/sounds/683667/)): `evil-riser-1`
- "SLOW HEARTBEAT" (freesound #249716) by **daandraait** ([link](https://freesound.org/people/daandraait/sounds/249716/)): `evil-heart-1`
- "Chattering Teeth" (freesound #517676) by **danlucaz** ([link](https://freesound.org/people/danlucaz/sounds/517676/)): `evil-teeth-1`
- "burstscream.mp3" (freesound #699909) by **doctorsex** ([link](https://freesound.org/people/doctorsex/sounds/699909/)): `evil-scare-2`, `evil-scare-3`
- "Ominous breathe" (freesound #221800) by **draperz** ([link](https://freesound.org/people/draperz/sounds/221800/)): `evil-breath-3`
- "Creepy Ghost Scream" (freesound #352508) by **epicdude959** ([link](https://freesound.org/people/epicdude959/sounds/352508/)): `evil-behind-1`, `evil-behind-2`, `evil-behind-3`
- "Four_Voices_Whispering_6.wav" (freesound #193812) by **geoneo0** ([link](https://freesound.org/people/geoneo0/sounds/193812/)): `evil-whisper-1`, `evil-whisper-2`
- "Four_Voices_Whispering.wav" (freesound #143902) by **geoneo0** ([link](https://freesound.org/people/geoneo0/sounds/143902/)): `evil-whisper-3`
- "Door Creak" (freesound #607912) by **IENBA** ([link](https://freesound.org/people/IENBA/sounds/607912/)): `evil-creak-1`, `evil-creak-4`
- "break-window.mp3" (freesound #448004) by **Kneeling** ([link](https://freesound.org/people/Kneeling/sounds/448004/)): `evil-pane-1`, `evil-pane-2`, `evil-pane-3`
- "metal bang.mp3" (freesound #414848) by **Link-Boy** ([link](https://freesound.org/people/Link-Boy/sounds/414848/)): `evil-pane-2`
- "Gates of Hell 2 (Gate Slam 2)" (freesound #530061) by **magnuswaker** ([link](https://freesound.org/people/magnuswaker/sounds/530061/)): `evil-bam-1`, `evil-bam-2`, `evil-bam-3`, `evil-scare-1`, `evil-behind-2`, `evil-behind-3`, `evil-pane-1`, `evil-pane-3`
- "Car Crash (with Glass)" (freesound #592388) by **magnuswaker** ([link](https://freesound.org/people/magnuswaker/sounds/592388/)): `evil-pane-3`
- "horror hit.wav" (freesound #376204) by **Maximum993** ([link](https://freesound.org/people/Maximum993/sounds/376204/)): `evil-bam-1`, `evil-bam-2`, `evil-bam-3`, `evil-scare-1`, `evil-scare-2`, `evil-scare-3`, `evil-behind-1`, `evil-behind-2`, `evil-pane-2`, `evil-pane-3`
- "enhanced blaster.wav" (freesound #466834) by **MikeE63** ([link](https://freesound.org/people/MikeE63/sounds/466834/)): `evil-laser-1`, `evil-laser-2`, `evil-laser-4`
- "Demonic Woman Scream.wav" (freesound #333832) by **nick121087** ([link](https://freesound.org/people/nick121087/sounds/333832/)): `evil-bam-3`, `evil-scare-2`
- "Dissonant Piano Sting 8" (freesound #578358) by **nomiqbomi** ([link](https://freesound.org/people/nomiqbomi/sounds/578358/)): `evil-sting-1`
- "Shock Stab 12" (freesound #578382) by **nomiqbomi** ([link](https://freesound.org/people/nomiqbomi/sounds/578382/)): `evil-scare-3`
- "Creaking Floorboards 13 Long Slow" (freesound #802595) by **qubodup** ([link](https://freesound.org/people/qubodup/sounds/802595/)): `evil-creak-2`
- "Sudden Unbearable Weight Of creep" (freesound #748869) by **rahulsawla_** ([link](https://freesound.org/people/rahulsawla_/sounds/748869/)): `evil-bam-1`, `evil-bam-2`, `evil-bam-3`, `evil-scare-1`, `evil-scare-2`, `evil-scare-3`, `evil-behind-3`, `evil-pane-1`
- "knuckles cracking.wav" (freesound #217656) by **Reitanna** ([link](https://freesound.org/people/Reitanna/sounds/217656/)): `evil-crack-2`
- "Creaky Door Closing Slowly" (freesound #590950) by **Rudmer_Rotteveel** ([link](https://freesound.org/people/Rudmer_Rotteveel/sounds/590950/)): `evil-creak-3`
- "Piano Slam" (freesound #502551) by **Rvgerxini** ([link](https://freesound.org/people/Rvgerxini/sounds/502551/)): `evil-behind-1`, `evil-behind-3`
- "Mutant Scream" (freesound #396797) by **scorpion67890** ([link](https://freesound.org/people/scorpion67890/sounds/396797/)): `evil-bam-1`
- "Recreated Star Wars Blaster" (freesound #440665) by **SeanSecret** ([link](https://freesound.org/people/SeanSecret/sounds/440665/)): `evil-laser-3`, `evil-laser-5`
- "inhale/exhale.wav" (freesound #273979) by **superEGsonic** ([link](https://freesound.org/people/superEGsonic/sounds/273979/)): `evil-breath-1`
- "PGJ Breach. SFX - Blaster" (freesound #397473) by **Theogobbo** ([link](https://freesound.org/people/Theogobbo/sounds/397473/)): `evil-laser-1`, `evil-laser-2`, `evil-laser-4`
- "Girl Screaming_01.wav" (freesound #400183) by **tomattka** ([link](https://freesound.org/people/tomattka/sounds/400183/)): `evil-bam-2`
- "Jumpscare 1" (freesound #712416) by **zombyKlr** ([link](https://freesound.org/people/zombyKlr/sounds/712416/)): `evil-bam-3`, `evil-scare-1`

His music, loudness-normalized (EBU R128, -19 LUFS), faded at both ends and re-encoded as Ogg Vorbis ("Darkest Child" and "Right Behind You" are shortened):

- "Come Play with Me" Kevin MacLeod (incompetech.com) (music/evil-come-play.ogg)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Come%20Play%20with%20Me.mp3
- "Unnatural Situation" Kevin MacLeod (incompetech.com) (music/evil-unnatural.ogg)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Unnatural%20Situation.mp3
- "Darkest Child" Kevin MacLeod (incompetech.com) (music/evil-darkest-child.ogg)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Darkest%20Child.mp3
- "The House of Leaves" Kevin MacLeod (incompetech.com) (music/evil-house-of-leaves.ogg)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/The%20House%20of%20Leaves.mp3
- "Right Behind You" Kevin MacLeod (incompetech.com) (music/evil-right-behind-you.ogg)  
  Licensed under Creative Commons: By Attribution 4.0 License  
  http://creativecommons.org/licenses/by/4.0/ - source: https://incompetech.com/music/royalty-free/mp3-royaltyfree/Right%20Behind%20You.mp3
