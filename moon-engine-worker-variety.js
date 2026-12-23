import {Chess} from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import {chooseMove} from "./moon-engine-v2.js?v=2";

// MoonChess Engine 2.0 opening repertoire. These are hand-selected, standard
// chess opening move sequences. Randomness is restricted to book positions;
// the actual tactical engine and the local Training Lab remain unchanged.
const LINES = [
  // Open games: Ruy Lopez, Italian, Scotch, Petroff, Vienna, Four Knights.
  "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5",
  "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6",
  "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6",
  "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Bc5 O-O d6",
  "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nc3 Bb4",
  "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Be3 Qf6",
  "e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5 Bb4 O-O O-O",
  "e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5",
  "e4 e5 Nf3 Nf6 d4 Nxe4 Bd3 d5",
  "e4 e5 Nc3 Nf6 Nf3 Nc6 Bb5 Bb4",
  "e4 e5 Nc3 Nc6 Nf3 Nf6",
  "e4 e5 Bc4 Nf6 d3 Nc6 Nf3 Bc5",
  // Sicilian Defense — several mainstream systems.
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e6",
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7",
  "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6 Bg5 e6",
  "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 c4 Bg7",
  "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5",
  "e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6 Nc3 Qc7",
  "e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6 Bd3 Nf6",
  "e4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7 d3 d6",
  "e4 c5 Nc3 d6 f4 Nc6 Nf3 g6",
  "e4 c5 c3 Nf6 e5 Nd5 d4 cxd4",
  "e4 c5 Nf3 Nc6 Bb5 g6 O-O Bg7",
  "e4 c5 Nf3 d6 Bb5+ Bd7 Bxd7+ Qxd7",
  // French Defense.
  "e4 e6 d4 d5 Nc3 Nf6 Bg5 Be7 e5 Nfd7",
  "e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+",
  "e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7 Bd3 c5",
  "e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6",
  "e4 e6 d4 d5 exd5 exd5 Nf3 Nf6 Bd3 Bd6",
  "e4 e6 Nf3 d5 Nc3 Nf6 e5 Nfd7",
  // Caro-Kann Defense.
  "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6",
  "e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5",
  "e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6",
  "e4 c6 d4 d5 Nd2 dxe4 Nxe4 Nf6 Nxf6+ exf6",
  "e4 c6 Nf3 d5 Nc3 Bg4 h3 Bxf3",
  // Other established replies to e4.
  "e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6",
  "e4 d6 d4 Nf6 Nc3 g6 Be3 Bg7 Qd2 O-O",
  "e4 Nf6 e5 Nd5 d4 d6 Nf3 dxe5",
  "e4 g6 d4 Bg7 Nc3 d6 Be3 Nf6",
  // Queen's Gambit, Slav and related d4 d5 positions.
  "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O",
  "d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 c6",
  "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5",
  "d4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7",
  "d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5",
  "d4 d5 Nf3 Nf6 Bf4 e6 e3 c5 c3 Nc6",
  "d4 d5 Bf4 Nf6 e3 e6 Nf3 c5",
  // Indian defenses and Dutch.
  "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O",
  "d4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3",
  "d4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5",
  "d4 Nf6 c4 e6 Nf3 b6 g3 Ba6",
  "d4 Nf6 c4 e6 Nf3 d5 Nc3 Be7",
  "d4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6",
  "d4 Nf6 Nf3 d5 Bf4 c5 e3 Nc6",
  "d4 Nf6 Nf3 g6 g3 Bg7 Bg2 O-O",
  "d4 f5 g3 Nf6 Bg2 g6 Nf3 Bg7",
  // English and Reti openings.
  "c4 e5 Nc3 Nf6 g3 d5 cxd5 Nxd5 Bg2 Nb6",
  "c4 e5 g3 Nf6 Bg2 Nc6 Nc3 Bb4",
  "c4 c5 Nc3 Nc6 g3 g6 Bg2 Bg7",
  "c4 Nf6 Nc3 e6 Nf3 d5 d4 Be7",
  "c4 Nf6 g3 g6 Bg2 Bg7 Nc3 O-O",
  "Nf3 d5 g3 Nf6 Bg2 g6 O-O Bg7",
  "Nf3 d5 c4 e6 d4 Nf6 Nc3 Be7",
  "Nf3 d5 d4 Nf6 c4 e6",
  "Nf3 Nf6 c4 g6 Nc3 Bg7 g3 O-O",
  "Nf3 Nf6 g3 g6 Bg2 Bg7 O-O O-O",
  "Nf3 c5 c4 Nc6 Nc3 g6 g3 Bg7"
];

const BOOK_LEVELS=new Set(["gibbous","full","eclipse","master"]);
const MAX_BOOK_PLIES=12;
let book=null;

function positionKey(game){
  return game.fen().split(" ").slice(0,4).join(" ");
}

function moveKey(move){
  return move.from+move.to+(move.promotion||"");
}

function buildBook(){
  const map=new Map();
  for(const line of LINES){
    const g=new Chess();
    for(const san of line.split(" ")){
      const key=positionKey(g);
      let move;
      try{move=g.move(san);}catch(error){
        // Ignore a malformed continuation rather than disabling the bot.
        break;
      }
      const plain={from:move.from,to:move.to,...(move.promotion?{promotion:move.promotion}:{})};
      if(!map.has(key))map.set(key,new Map());
      map.get(key).set(moveKey(plain),plain);
    }
  }
  return map;
}

// Exported for tests. In normal use the worker uses independent random choices
// among distinct book moves. All candidate moves are already legal and are
// checked again against the current game, so no illegal book move is returned.
export function chooseBookMove(game,bot,ply,random=Math.random){
  if(!BOOK_LEVELS.has(bot)||!Number.isInteger(ply)||ply<0||ply>=MAX_BOOK_PLIES||game.isGameOver())return null;
  if(!book)book=buildBook();
  const entries=book.get(positionKey(game));
  if(!entries)return null;
  const legal=new Set(game.moves({verbose:true}).map(moveKey));
  const candidates=[...entries.values()].filter(m=>legal.has(moveKey(m)));
  if(!candidates.length)return null;
  return candidates[Math.min(candidates.length-1,Math.max(0,Math.floor(random()*candidates.length)))];
}

self.addEventListener("message",event=>{
  const {id,fen,history,bot}=event.data||{};
  try{
    let game=new Chess();
    let matched=false;
    if(Array.isArray(history)){
      for(const move of history)game.move(move);
      matched=game.fen()===fen;
    }
    if(!matched)game=new Chess(fen);
    const opening=matched?chooseBookMove(game,bot,history.length):null;
    if(opening){
      self.postMessage({id,move:opening,depth:0,nodes:0,version:"2.0",source:"opening-book"});
      return;
    }
    self.postMessage({id,...chooseMove(game,bot)});
  }catch(error){
    self.postMessage({id,error:String(error?.message||error)});
  }
});
