/**
 * "Championship positions": winning positions from World Championship games.
 * The player takes the side that went on to win (the champion's seat) and
 * has to convert the position against Stockfish.
 *
 * Each position is the first moment of the game from which the eventual
 * winner, to move, stayed clearly winning (Stockfish +3 or better on every
 * later move of theirs). Game scores come from public game collections; every
 * position was re-checked with Stockfish at depth 24, and `eval` is that
 * evaluation from the winner's side. `played` is what was actually played
 * from here to the end of the game.
 */

import type { Color } from '../analysis/types.ts';
import { loadJSON, saveJSON } from './storage.ts';

export interface ChampionshipPosition {
  id: string;
  year: number;
  /** Game number of the match (round number of the 1948 tournament). */
  game: number;
  /** The 1948 title was decided in a match-tournament. */
  tournament: boolean;
  where: { tr: string; en: string };
  white: string;
  black: string;
  /** The side that won the game: the side the player takes. */
  winner: Color;
  fen: string;
  /** The game's real continuation from here (SAN), to the last move. */
  played: string[];
  /** Move number of the game's last move. */
  lastMove: number;
  /** Stockfish (depth 24) for the side to move: centipawns or mate in n. */
  eval: { cp?: number; mate?: number };
  /** 1 easy (crushing), 2 medium, 3 hard (about +3 to +4.5). */
  difficulty: 1 | 2 | 3;
  note: { tr: string; en: string };
}

export const CHAMPIONSHIP_POSITIONS: ChampionshipPosition[] = [
  {id: "1886-g20", year: 1886, game: 20, tournament: false, where: {tr: "New Orleans", en: "New Orleans"}, white: "Steinitz", black: "Zukertort", winner: "w", fen: "r3k2r/pppbb1pp/5p1n/3P1n2/4NBq1/3B1NP1/PPP3K1/R3Q2R w kq - 2 16", played: ["Bxh6","Nxh6","Rxh6","gxh6","Nxf6+","Kf7","Nxg4"], lastMove: 19, eval: {cp: 393}, difficulty: 3, note: {tr: "Tarihin ilk resmî Dünya Şampiyonası maçının son oyunu. Steinitz bu oyunu kazanarak ilk dünya şampiyonu oldu.", en: "The last game of the first official World Championship match. Steinitz won it and became the first World Champion."}},
  {id: "1894-g19", year: 1894, game: 19, tournament: false, where: {tr: "Montreal", en: "Montreal"}, white: "Lasker", black: "Steinitz", winner: "w", fen: "4n3/p2rkppp/1p1b2n1/1N2p3/1P6/P3PP1P/1BB1KP2/3R4 w - - 8 28", played: ["Bf5","a6","Bxd7","Kxd7","Nc3","f5","b5","axb5","Nxb5","Ke6","Bc3","Ne7","Nxd6","Nxd6","Bb4","Nd5","Rc1","Nf7","Bd2","Nd6","Kd3","Kd7","e4","Nf6","Be3","fxe4+","fxe4","b5","f3","Nc4","Rc3","Ne8","Bc1","Ncd6","Rc5","Nc7","Rxe5","Ne6","Rh5","h6","Re5","g5","h4","gxh4","Rh5","Kc6","Rxh6","Nc5+","Kc2"], lastMove: 52, eval: {cp: 373}, difficulty: 3, note: {tr: "Lasker bu oyunla onuncu galibiyetine ulaştı ve ikinci dünya şampiyonu oldu.", en: "With this game Lasker reached his tenth win and became the second World Champion."}},
  {id: "1910-g10", year: 1910, game: 10, tournament: false, where: {tr: "Berlin", en: "Berlin"}, white: "Lasker", black: "Schlechter", winner: "w", fen: "8/2k1p3/3n4/5Q2/q7/P7/K2R4/8 w - - 19 65", played: ["Qc2+","Qxc2+","Rxc2+","Kb7","Re2","Nc8","Kb3","Kc6","Rc2+","Kb7","Kb4","Na7","Kc5"], lastMove: 71, eval: {cp: 513}, difficulty: 2, note: {tr: "Maçın son oyunu: Schlechter bir puan öndeydi, Lasker unvanını korumak için kazanmak zorundaydı. Kazandı ve maç 5–5 bitti.", en: "The last game: Schlechter was a point ahead and Lasker had to win to keep his title. He won, and the match ended 5–5."}},
  {id: "1921-g10", year: 1921, game: 10, tournament: false, where: {tr: "Havana", en: "Havana"}, white: "Lasker", black: "Capablanca", winner: "b", fen: "6k1/4np2/4p1p1/3p4/1r1P4/3RK1PP/4N3/8 b - - 5 47", played: ["Nf5+","Kf2","g5","g4","Nd6","Ng1","Ne4+","Kf1","Rb1+","Kg2","Rb2+","Kf1","Rf2+","Ke1","Ra2","Kf1","Kg7","Re3","Kg6","Rd3","f6","Re3","Kf7","Rd3","Ke7","Re3","Kd6","Rd3","Rf2+","Ke1","Rg2","Kf1","Ra2","Re3","e5","Rd3","exd4","Rxd4","Kc5","Rd1","d4","Rc1+","Kd5"], lastMove: 68, eval: {cp: 303}, difficulty: 3, note: {tr: "Capablanca'nın siyahla kazandığı ünlü oyunsonu. Maçı hiç oyun kaybetmeden kazanıp üçüncü dünya şampiyonu oldu.", en: "Capablanca's famous endgame win with Black. He won the match without losing a game and became the third World Champion."}},
  {id: "1927-g1", year: 1927, game: 1, tournament: false, where: {tr: "Buenos Aires", en: "Buenos Aires"}, white: "Capablanca", black: "Alekhine", winner: "b", fen: "3R4/5p1k/1p2q1p1/2p1r3/P2p3P/3Q2P1/1P3P2/6K1 b - - 0 36", played: ["Re1+","Kg2","Qc6+","f3","Re3","Qd1","Qe6","g4","Re2+","Kh3","Qe3","Qh1","Qf4","h5","Rf2"], lastMove: 43, eval: {cp: 583}, difficulty: 2, note: {tr: "Maçın ilk oyunu, Alekhine siyahla kazandı. Maçı 6 galibiyete karşı 3 yenilgiyle alıp dördüncü dünya şampiyonu oldu.", en: "The first game of the match, won by Alekhine with Black. He took the match six wins to three and became the fourth World Champion."}},
  {id: "1929-g1", year: 1929, game: 1, tournament: false, where: {tr: "Almanya", en: "Germany"}, white: "Alekhine", black: "Bogoljubov", winner: "w", fen: "rnbqk2r/6p1/p1p1pn1p/1p4N1/P1pP4/2P2B2/3B1PPP/R2QK2R w KQkq - 0 14", played: ["Bh5+","Nxh5","Qxh5+","Kd7","Nf7","Qe8","Qg6","Rg8","Bf4","Bb7","Bg3","Ke7","Bd6+","Kd7","O-O","c5","dxc5","Bd5","axb5","axb5","Rxa8","Bxa8","Ra1","Nc6","Ne5+"], lastMove: 26, eval: {cp: 344}, difficulty: 3, note: {tr: "Alekhine'in ilk unvan savunmasının ilk oyunu. Alekhine maçı rahat kazandı.", en: "The first game of Alekhine's first title defence. He won the match comfortably."}},
  {id: "1935-g26", year: 1935, game: 26, tournament: false, where: {tr: "Zandvoort", en: "Zandvoort"}, white: "Euwe", black: "Alekhine", winner: "w", fen: "3N3k/p3r3/1p5p/2pPP3/2P5/8/PP3r1P/4R2K w - - 2 40", played: ["e6","Rd2","Nc6","Re8","e7","b5","Nd8","Kg7","Nb7","Kf6","Re6+","Kg5","Nd6","Rxe7","Ne4+"], lastMove: 47, eval: {cp: 400}, difficulty: 3, note: {tr: "'Zandvoort İncisi' olarak bilinen oyun. Euwe maçı kazanıp beşinci dünya şampiyonu oldu.", en: "The game known as the 'Pearl of Zandvoort'. Euwe won the match and became the fifth World Champion."}},
  {id: "1937-g6", year: 1937, game: 6, tournament: false, where: {tr: "Hollanda", en: "Netherlands"}, white: "Alekhine", black: "Euwe", winner: "w", fen: "rn1qkbnr/p4ppp/b1p5/1N6/2BpP3/5N2/PP3PPP/R1BQK2R w KQkq - 1 8", played: ["Qb3","Qe7","O-O","Bxb5","Bxb5","Nf6","Bc4","Nbd7","Nxd4","Rb8","Qc2","Qc5","Nf5","Ne5","Bf4","Nh5","Bxf7+","Kxf7","Qxc5","Bxc5","Bxe5","Rb5","Bd6","Bb6","b4","Rd8","Rad1","c5","bxc5","Bxc5","Rd5"], lastMove: 23, eval: {cp: 366}, difficulty: 3, note: {tr: "Euwe açılışta yolunu şaşırdı, Alekhine oyunu 23 hamlede bitirdi. Alekhine bu rövanş maçında unvanını geri aldı.", en: "Euwe went astray in the opening and Alekhine finished the game in 23 moves. Alekhine won his title back in this rematch."}},
  {id: "1948-r10", year: 1948, game: 10, tournament: true, where: {tr: "Lahey / Moskova", en: "The Hague / Moscow"}, white: "Botvinnik", black: "Keres", winner: "w", fen: "r5k1/pp2rppp/1n2bn2/2R5/3QPq2/P4PN1/1B2B1PP/5RK1 w - - 1 19", played: ["Bc1","Qb8","Rg5","Nbd7","Rxg7+","Kxg7","Nh5+","Kg6","Qe3"], lastMove: 23, eval: {cp: 378}, difficulty: 3, note: {tr: "Alekhine'in ölümünden sonra unvan beş oyunculu bir turnuvada belirlendi. Botvinnik turnuvayı kazanıp altıncı dünya şampiyonu oldu.", en: "After Alekhine's death the title was decided in a five-player tournament. Botvinnik won it and became the sixth World Champion."}},
  {id: "1960-g6", year: 1960, game: 6, tournament: false, where: {tr: "Moskova", en: "Moscow"}, white: "Botvinnik", black: "Tal", winner: "b", fen: "2r3k1/pp4bp/3p2p1/3P1b2/2r5/1RN4P/P2BpPBK/2R5 b - - 1 26", played: ["Rd4","Be1","Be5+","Kg1","Bf4","Nxe2","Rxc1","Nxd4","Rxe1+","Bf1","Be4","Ne2","Be5","f4","Bf6","Rxb7","Bxd5","Rc7","Bxa2","Rxa7","Bc4","Ra8+","Kf7","Ra7+","Ke6","Ra3","d5","Kf2","Bh4+","Kg2","Kd6","Ng3","Bxg3","Bxc4","dxc4","Kxg3","Kd5","Ra7","c3","Rc7","Kd4"], lastMove: 46, eval: {cp: 377}, difficulty: 3, note: {tr: "Tal'in 21...Nf4 at fedasıyla ünlü oyun. Tal maçı kazanıp sekizinci dünya şampiyonu oldu.", en: "The game famous for Tal's knight sacrifice 21...Nf4. Tal won the match and became the eighth World Champion."}},
  {id: "1963-g5", year: 1963, game: 5, tournament: false, where: {tr: "Moskova", en: "Moscow"}, white: "Petrosian", black: "Botvinnik", winner: "w", fen: "8/p2kb1Kp/1pR3p1/1P2p3/P3N3/4P1P1/5P2/7r w - - 2 41", played: ["Kf7","Ra1","Re6","Bd8","Rd6+","Kc8","Ke8","Bc7","Rc6","Rd1","Ng5","Rd8+","Kf7","Rd7+","Kg8"], lastMove: 48, eval: {cp: 356}, difficulty: 3, note: {tr: "Petrosian'ın oyunsonu tekniğiyle kazandığı oyun. Maçı kazanıp dokuzuncu dünya şampiyonu oldu.", en: "Petrosian won this one with endgame technique. He won the match and became the ninth World Champion."}},
  {id: "1966-g10", year: 1966, game: 10, tournament: false, where: {tr: "Moskova", en: "Moscow"}, white: "Petrosian", black: "Spassky", winner: "w", fen: "r2q1rk1/7p/p2p4/nppP4/2P2nB1/1P2N3/PQ1N3P/5RK1 w - - 0 24", played: ["Rxf4","Rxf4","Be6+","Rf7","Ne4","Qh4","Nxd6","Qg5+","Kh1","Ra7","Bxf7+","Rxf7","Qh8+"], lastMove: 30, eval: {cp: 381}, difficulty: 3, note: {tr: "Petrosian iki kez kalite feda edip oyunu 30.Qh8+ ile bitirdi. Unvanını Spassky'ye karşı korudu.", en: "Petrosian gave up the exchange twice and finished with 30.Qh8+. He kept his title against Spassky."}},
  {id: "1969-g19", year: 1969, game: 19, tournament: false, where: {tr: "Moskova", en: "Moscow"}, white: "Spassky", black: "Petrosian", winner: "w", fen: "r2qrb1k/1p1b2p1/p3pn1p/4p3/3N4/1BN5/PPP3QP/1K3RR1 w - - 0 22", played: ["Ne4","Nh5","Qg6","exd4","Ng5"], lastMove: 24, eval: {cp: 524}, difficulty: 2, note: {tr: "Spassky'nin 24 hamlelik şah saldırısı. Spassky maçı kazanıp onuncu dünya şampiyonu oldu.", en: "Spassky's 24-move attack on the king. He won the match and became the tenth World Champion."}},
  {id: "1972-g6", year: 1972, game: 6, tournament: false, where: {tr: "Reykjavik", en: "Reykjavik"}, white: "Fischer", black: "Spassky", winner: "w", fen: "1r1q3k/r5pn/7p/p1p1PR2/2Bp4/1P5Q/P5PP/5RK1 w - - 3 29", played: ["Qg3","Re7","h4","Rbb7","e6","Rbc7","Qe5","Qe8","a4","Qd8","R1f2","Qe8","R2f3","Qd8","Bd3","Qe8","Qe4","Nf6","Rxf6","gxf6","Rxf6","Kg8","Bc4","Kh8","Qf4"], lastMove: 41, eval: {cp: 396}, difficulty: 3, note: {tr: "Fischer'in bu maçtaki en ünlü oyunlarından biri. Fischer maçı kazanıp 11. dünya şampiyonu oldu.", en: "One of Fischer's most famous games of the match. He won it and became the 11th World Champion."}},
  {id: "1972-g13", year: 1972, game: 13, tournament: false, where: {tr: "Reykjavik", en: "Reykjavik"}, white: "Spassky", black: "Fischer", winner: "b", fen: "5Br1/6P1/8/8/2p2p2/1p1k4/pK6/3R4 b - - 5 69", played: ["Ke2","Rc1","f3","Bc5","Rxg7","Rxc4","Rd7","Re4+","Kf1","Bd4","f2"], lastMove: 74, eval: {cp: 513}, difficulty: 2, note: {tr: "Fischer'in siyahla kazandığı 74 hamlelik oyunun sonu: geçer piyonlar yürüyor.", en: "The end of Fischer's 74-move win with Black: the passed pawns march."}},
  {id: "1978-g32", year: 1978, game: 32, tournament: false, where: {tr: "Baguio", en: "Baguio"}, white: "Karpov", black: "Korchnoi", winner: "w", fen: "5qr1/r3ppkp/2n1bnp1/8/2P5/4QNNP/1P1R1PP1/4RBK1 w - - 13 38", played: ["Ng5","Bd7","b4","Qa8","b5","Na5","b6","Rb7"], lastMove: 41, eval: {cp: 422}, difficulty: 3, note: {tr: "Maçın son oyunu: Karpov altıncı galibiyetini alıp unvanını 6–5 korudu.", en: "The last game of the match: Karpov scored his sixth win and kept his title 6–5."}},
  {id: "1985-g16", year: 1985, game: 16, tournament: false, where: {tr: "Moskova", en: "Moscow"}, white: "Karpov", black: "Kasparov", winner: "b", fen: "2r1r3/3n1pk1/3P1qbp/8/Np4p1/1P1n1PP1/3Q2BP/1N1R1RK1 b - - 0 30", played: ["Qxd6","fxg4","Qd4+","Kh1","Nf6","Rf4","Ne4","Qxd3","Nf2+","Rxf2","Bxd3","Rfd2","Qe3","Rxd3","Rc1","Nb2","Qf2","Nd2","Rxd1+","Nxd1","Re1+"], lastMove: 40, eval: {cp: 452}, difficulty: 2, note: {tr: "Kasparov'un d3'e kurulan 'ahtapot' atıyla ünlü oyun.", en: "The game famous for Kasparov's 'octopus' knight on d3."}},
  {id: "1985-g24", year: 1985, game: 24, tournament: false, where: {tr: "Moskova", en: "Moscow"}, white: "Karpov", black: "Kasparov", winner: "b", fen: "bq2r2k/6bp/4R3/4P1P1/P1Q4R/2N5/1rn3BP/6K1 b - - 0 40", played: ["Qa7+","Kh1","Bxg2+","Kxg2","Nd4+"], lastMove: 42, eval: {cp: 1240}, difficulty: 1, note: {tr: "Maçın son oyunu. Kasparov siyahla kazanıp 13. dünya şampiyonu oldu.", en: "The last game of the match. Kasparov won with Black and became the 13th World Champion."}},
  {id: "1987-g24", year: 1987, game: 24, tournament: false, where: {tr: "Sevilla", en: "Seville"}, white: "Kasparov", black: "Karpov", winner: "w", fen: "5nk1/1Q6/2B1p1p1/q3P2p/7P/6P1/5PK1/8 w - - 1 58", played: ["Be8","Qc5","Qf7+","Kh8","Ba4","Qd5+","Kh2","Qc5","Bb3","Qc8","Bd1","Qc5","Kg2"], lastMove: 64, eval: {cp: 451}, difficulty: 2, note: {tr: "Kasparov unvanını korumak için son oyunu kazanmak zorundaydı. Kazandı ve maç 12–12 bitti.", en: "Kasparov had to win the last game to keep his title. He did, and the match ended 12–12."}},
  {id: "1990-g20", year: 1990, game: 20, tournament: false, where: {tr: "Lyon", en: "Lyon"}, white: "Kasparov", black: "Karpov", winner: "w", fen: "r1b1qb1k/6p1/p2pr3/3n1N2/Pn2N1Q1/6RP/1p3PP1/1B2R1K1 w - - 2 29", played: ["Qh4+","Rh6","Nxh6","gxh6","Kh2","Qe5","Ng5","Qf6","Re8","Bf5","Qxh6+","Qxh6","Nf7+","Kh7","Bxf5+","Qg6","Bxg6+","Kg7","Rxa8","Be7","Rb8","a5","Be4+","Kxf7","Bxd5+"], lastMove: 41, eval: {cp: 598}, difficulty: 2, note: {tr: "Kasparov'un saldırıyla kazandığı oyun. Kasparov unvanını Karpov'a karşı korudu.", en: "Kasparov won this one with an attack. He kept his title against Karpov."}},
  {id: "1995-g10", year: 1995, game: 10, tournament: false, where: {tr: "New York", en: "New York"}, white: "Kasparov", black: "Anand", winner: "w", fen: "8/4k2p/8/2prP3/1pRn1PP1/p3K3/P6P/3B4 w - - 0 32", played: ["Ke4","Rd8","Rxc5","Ne6","Rd5","Rc8","f5","Rc4+","Ke3","Nc5","g5","Rc1","Rd6"], lastMove: 38, eval: {cp: 474}, difficulty: 2, note: {tr: "Kasparov'un açılış hazırlığıyla ünlü oyun. Kasparov unvanını korudu.", en: "A game famous for Kasparov's opening preparation. He kept his title."}},
  {id: "2000-g10", year: 2000, game: 10, tournament: false, where: {tr: "Londra", en: "London"}, white: "Kramnik", black: "Kasparov", winner: "w", fen: "5rk1/p4Npp/1p2Qn2/8/8/5P2/Pq3P1P/4R1K1 w - - 6 24", played: ["Nd8+","Kh8","Qe7"], lastMove: 25, eval: {cp: 475}, difficulty: 2, note: {tr: "Kramnik 25 hamlede kazandı. Maçı tek oyun kaybetmeden alıp dünya şampiyonu oldu.", en: "Kramnik won in 25 moves. He took the match without losing a game and became World Champion."}},
  {id: "2004-g14", year: 2004, game: 14, tournament: false, where: {tr: "Brissago", en: "Brissago"}, white: "Kramnik", black: "Leko", winner: "w", fen: "2k4r/1p3pp1/pPb1p3/3pP1N1/P2P3P/3K4/5P2/2R5 w - - 2 29", played: ["Nxf7","Rxh4","Nd6+","Kd8","Rg1","Rh3+","Ke2","Ra3","Rxg7","Rxa4","f4","Ra2+","Kf3","Ra3+","Kg4","Rd3","f5","Rxd4+","Kg5","exf5","Kf6","Rg4","Rc7","Rh4","Nf7+"], lastMove: 41, eval: {cp: 346}, difficulty: 3, note: {tr: "Son oyun: Kramnik unvanını korumak için kazanmak zorundaydı. Kazandı, maç 7–7 bitti.", en: "The last game: Kramnik had to win to keep his title. He did, and the match ended 7–7."}},
  {id: "2008-g3", year: 2008, game: 3, tournament: false, where: {tr: "Bonn", en: "Bonn"}, white: "Kramnik", black: "Anand", winner: "b", fen: "8/8/4pp1k/5b1p/P2q1P2/R2B1P2/1PK1Q2P/6r1 b - - 2 33", played: ["Bh3","a5","Rg2","a6","Rxe2+","Bxe2","Bf5+","Kb3","Qe3+","Ka2","Qxe2","a7","Qc4+","Ka1","Qf1+","Ka2","Bb1+"], lastMove: 41, eval: {mate: 13}, difficulty: 1, note: {tr: "Anand'ın siyahla kazandığı keskin oyun. Stockfish bu konumda 13 hamlelik bir mat görüyor. Anand maçı kazanıp unvanını korudu.", en: "Anand's sharp win with Black. Stockfish sees a mate in 13 here. Anand won the match and kept his title."}},
  {id: "2010-g12", year: 2010, game: 12, tournament: false, where: {tr: "Sofya", en: "Sofia"}, white: "Topalov", black: "Anand", winner: "b", fen: "b2r2k1/p1r1q1p1/7p/2p2P2/2N1P3/R5P1/PP3RKP/2Q5 b - - 0 32", played: ["Qxe4+","Kh3","Rd4","Ne3","Qe8","g4","h5","Kh4","g5+","fxg6","Qxg6","Qf1","Rxg4+","Kh3","Re7","Rf8+","Kg7","Nf5+","Kh7","Rg3","Rxg3+","hxg3","Qg4+","Kh2","Re2+","Kg1","Rg2+","Qxg2","Bxg2","Kxg2","Qe2+","Kh3","c4","a4","a5","Rf6","Kg8","Nh6+","Kg7","Rb6","Qe4","Kh2","Kh7","Rd6","Qe5","Nf7","Qxb2+","Kh3","Qg7"], lastMove: 56, eval: {cp: 430}, difficulty: 3, note: {tr: "Maçın son oyunu: Anand siyahla kazanıp unvanını korudu.", en: "The last game of the match: Anand won with Black and kept his title."}},
  {id: "2012-g8", year: 2012, game: 8, tournament: false, where: {tr: "Moskova", en: "Moscow"}, white: "Anand", black: "Gelfand", winner: "w", fen: "rn2r1k1/pp3p1p/3p2p1/2pP3P/2P5/2N2q2/PP1Q3P/1R1K1B1R w - - 0 16", played: ["Kc2","Qxh1","Qf2"], lastMove: 17, eval: {cp: 342}, difficulty: 3, note: {tr: "17 hamle süren bu oyun, Dünya Şampiyonası tarihinin en kısa kararlı oyunu olarak bilinir. Anand unvanını korudu.", en: "At 17 moves, this is known as the shortest decisive game in World Championship history. Anand kept his title."}},
  {id: "2014-g6", year: 2014, game: 6, tournament: false, where: {tr: "Soçi", en: "Sochi"}, white: "Carlsen", black: "Anand", winner: "w", fen: "r7/1k6/1p2R2p/2p1P2R/2P5/B1P1KP2/P1b3P1/r7 w - - 3 38", played: ["Re7+"], lastMove: 38, eval: {cp: 525}, difficulty: 2, note: {tr: "Carlsen bu oyunla maçta öne geçti ve unvanını korudu.", en: "With this game Carlsen took the lead in the match, and he kept his title."}},
  {id: "2014-g11", year: 2014, game: 11, tournament: false, where: {tr: "Soçi", en: "Sochi"}, white: "Carlsen", black: "Anand", winner: "w", fen: "8/8/2k4p/pbb1P3/Pp2K1P1/7P/8/4R3 w - - 0 39", played: ["axb5+","Kxb5","e6","b3","Kd3","Be7","h4","a4","g5","hxg5","hxg5","a3","Kc3"], lastMove: 45, eval: {cp: 529}, difficulty: 2, note: {tr: "Maçın son oyunu: Carlsen kazanıp unvanını korudu.", en: "The last game of the match: Carlsen won and kept his title."}},
  {id: "2016-g10", year: 2016, game: 10, tournament: false, where: {tr: "New York", en: "New York"}, white: "Carlsen", black: "Karjakin", winner: "w", fen: "8/1pk5/3RP3/P6p/3p3P/4r1P1/6K1/8 w - - 1 70", played: ["Rxd4","Rxe6","Rd5","Rh6","Kf3","Kb8","Kf4","Ka7","Kg5","Rh8","Kf6"], lastMove: 75, eval: {cp: 442}, difficulty: 3, note: {tr: "Sekizinci oyunu kaybeden Carlsen bu oyunla eşitliği yakaladı. Maçı hızlı oyunlarda kazandı.", en: "Carlsen, who had lost game 8, levelled the match with this game. He won it in the rapid tiebreaks."}},
  {id: "2021-g6", year: 2021, game: 6, tournament: false, where: {tr: "Dubai", en: "Dubai"}, white: "Carlsen", black: "Nepomniachtchi", winner: "w", fen: "4k3/8/4P1q1/5R1N/5P1K/8/8/8 w - - 1 134", played: ["Rf7","Kd8","f5","Qg1","Ng7"], lastMove: 136, eval: {cp: 3410}, difficulty: 1, note: {tr: "136 hamleyle Dünya Şampiyonası tarihinin en uzun oyunu. Carlsen maçı kazandı.", en: "At 136 moves, the longest game in World Championship history. Carlsen won the match."}},
];

export function championById(id: string | undefined | null): ChampionshipPosition | null {
  return CHAMPIONSHIP_POSITIONS.find((p) => p.id === id) ?? null;
}

/** "Fischer – Spassky" */
export function positionTitle(p: ChampionshipPosition): string {
  return `${p.white} – ${p.black}`;
}

/** "1972 · 6. oyun · Reykjavik" / "1972 · Game 6 · Reykjavik" */
export function positionSubtitle(p: ChampionshipPosition, lang: 'tr' | 'en'): string {
  const game = lang === 'tr' ? `${p.game}. ${p.tournament ? 'tur' : 'oyun'}` : `${p.tournament ? 'Round' : 'Game'} ${p.game}`;
  return `${p.year} · ${game} · ${p.where[lang]}`;
}

/** The champion: the winner's name. */
export function championOf(p: ChampionshipPosition): string {
  return p.winner === 'w' ? p.white : p.black;
}

/** Full-move number of the position. */
export function positionMoveNo(p: ChampionshipPosition): number {
  return Math.max(1, Number(p.fen.split(' ')[5]) || 1);
}

/** The real continuation with move numbers: "29. Qg3 Re7 30. h4 …" (at most `maxPlies` moves). */
export function playedLine(p: ChampionshipPosition, maxPlies = 10): string {
  let no = positionMoveNo(p);
  let white = p.fen.split(' ')[1] !== 'b';
  const out: string[] = [];
  p.played.slice(0, maxPlies).forEach((san, i) => {
    if (white) out.push(`${no}.`);
    else if (i === 0) out.push(`${no}…`);
    out.push(san);
    if (!white) no++;
    white = !white;
  });
  if (p.played.length > maxPlies) out.push('…');
  return out.join(' ');
}

/** Stockfish's verdict on the position, from the champion's side: "+3.9" or "M13". */
export function evalLabel(p: ChampionshipPosition): string {
  if (p.eval.mate !== undefined) return `M${p.eval.mate}`;
  return `+${((p.eval.cp ?? 0) / 100).toFixed(1)}`;
}

// ---------------------------------------------------------------------------
// Progress: which positions the player has won, and at which Stockfish level.
// ---------------------------------------------------------------------------

export interface ChampionshipProgress {
  v: 1;
  /** id -> highest Stockfish level beaten from this position. */
  solved: Record<string, number>;
}

const PROGRESS_KEY = 'championship';
let progress: ChampionshipProgress | null = null;

export async function loadProgress(): Promise<ChampionshipProgress> {
  if (progress) return progress;
  const saved = await loadJSON<ChampionshipProgress>(PROGRESS_KEY);
  progress = saved && saved.v === 1 && saved.solved && typeof saved.solved === 'object' ? saved : { v: 1, solved: {} };
  return progress;
}

/** Records a win from `id` against Stockfish `level`. */
export async function markSolved(id: string, level: number): Promise<void> {
  const p = await loadProgress();
  if ((p.solved[id] ?? 0) >= level) return;
  p.solved[id] = level;
  await saveJSON(PROGRESS_KEY, p);
}
