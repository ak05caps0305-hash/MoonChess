// MoonChess Engine 2.0 — original search and evaluation.
// Original public-API search retained as a compatibility fallback.
// MoonChess Engine: original, lightweight browser opponent.
// Displayed ELO numbers are difficulty targets, not calibrated playing ratings.
const LEGACY_BOTS=Object.freeze([
  {id:"crescent",name:"Crescent",elo:"400",symbol:"☾",depth:1,time:120,nodes:500,random:0.55,noise:220,q:0},
  {id:"half",name:"Half Moon",elo:"800",symbol:"◐",depth:2,time:300,nodes:1800,random:0.18,noise:100,q:0},
  {id:"gibbous",name:"Gibbous",elo:"1200",symbol:"◕",depth:3,time:550,nodes:4500,random:0.04,noise:35,q:1},
  {id:"full",name:"Full Moon",elo:"1600",symbol:"●",depth:4,time:950,nodes:12000,random:0,noise:0,q:1},
  {id:"eclipse",name:"Eclipse",elo:"2000",symbol:"◉",depth:5,time:1700,nodes:24000,random:0,noise:0,q:2},
  {id:"master",name:"Lunar Master",elo:"2500+",symbol:"✦",depth:6,time:2800,nodes:50000,random:0,noise:0,q:3}
]);
const VALUE={p:100,n:320,b:335,r:500,q:925,k:0};
const MATE=100000,INF=1000000,TIMEOUT=Symbol("search timeout");
function getLegacyBot(id){return LEGACY_BOTS.find(b=>b.id===id)||LEGACY_BOTS[2];}

function evaluate(game){
  const board=game.board();
  const pawns={w:Array(8).fill(0),b:Array(8).fill(0)}, bishops={w:0,b:0};
  let material=0;
  for(const row of board)for(let f=0;f<8;f++){
    const p=row[f];if(!p)continue;
    if(p.type==="p")pawns[p.color][f]++;
    else if(p.type!=="k")material+=VALUE[p.type]||0;
    if(p.type==="b")bishops[p.color]++;
  }
  const endgame=material<2300;
  let white=0;
  for(let r=0;r<8;r++)for(let f=0;f<8;f++){
    const p=board[r][f];if(!p)continue;
    const rank=p.color==="w"?7-r:r;
    const center=(3.5-Math.abs(3.5-r))+(3.5-Math.abs(3.5-f));
    let bonus=0;
    switch(p.type){
      case "p": {
        bonus=rank*8+center*5;
        if(endgame)bonus+=rank*rank*2;
        if(pawns[p.color][f]>1)bonus-=13;
        const left=f>0?pawns[p.color][f-1]:0,right=f<7?pawns[p.color][f+1]:0;
        if(!left&&!right)bonus-=12;
        break;
      }
      case "n": bonus=center*12-(rank===0?10:0);break;
      case "b": bonus=center*7+(rank>0?8:0);break;
      case "r": bonus=(pawns[p.color][f]===0?18:0)+(rank===6?18:0);break;
      case "q": bonus=center*3;break;
      case "k": bonus=endgame?center*10:((rank===0&&(f===2||f===6))?36:0)-center*7-rank*14;break;
    }
    white+=(p.color==="w"?1:-1)*((VALUE[p.type]||0)+bonus);
  }
  if(bishops.w>=2)white+=28;if(bishops.b>=2)white-=28;
  return game.turn()==="w"?white:-white;
}
const coord=m=>m.from+m.to+(m.promotion||"");
const plain=m=>({from:m.from,to:m.to,...(m.promotion?{promotion:m.promotion}:{})});
function moveOrder(m,preferred){
  let s=0;
  if(coord(m)===preferred)s+=100000;
  if(m.captured)s+=10000+16*(VALUE[m.captured]||0)-(VALUE[m.piece]||0);
  if(m.promotion)s+=8000+(VALUE[m.promotion]||0);
  if(m.san?.includes("#"))s+=90000;else if(m.san?.includes("+"))s+=150;
  if(m.piece==="k"&&m.san?.startsWith("O-O"))s+=50;
  return s;
}
function sorted(moves,preferred=""){return [...moves].sort((a,b)=>moveOrder(b,preferred)-moveOrder(a,preferred));}
function draw(game){return game.isInsufficientMaterial?.()||game.isDrawByFiftyMoves?.()||game.isThreefoldRepetition?.();}
function check(ctx){
  if(++ctx.nodes>ctx.maxNodes||ctx.now()>=ctx.deadline)throw TIMEOUT;
}
function terminal(game,moves,ply){
  if(!moves.length)return game.isCheck()?-MATE+ply:0;
  if(draw(game))return 0;
  return null;
}
function withMove(game,m,fn){
  game.move(plain(m));
  try{return fn();}finally{game.undo();}
}
function quiet(game,alpha,beta,ply,remaining,ctx,moves){
  check(ctx);
  const legal=moves||game.moves({verbose:true});
  const end=terminal(game,legal,ply);if(end!==null)return end;
  const inCheck=game.isCheck(),stand=evaluate(game);
  if(remaining<=0)return stand;
  let best=inCheck?-INF:stand;
  if(!inCheck){if(stand>=beta)return stand;alpha=Math.max(alpha,stand);}
  const candidates=sorted(inCheck?legal:legal.filter(m=>m.captured||m.promotion));
  for(const m of candidates){
    const score=withMove(game,m,()=>-quiet(game,-beta,-alpha,ply+1,remaining-1,ctx));
    best=Math.max(best,score);alpha=Math.max(alpha,score);
    if(alpha>=beta)break;
  }
  return best;
}
function negamax(game,depth,alpha,beta,ply,ctx){
  check(ctx);
  const legal=game.moves({verbose:true});
  const end=terminal(game,legal,ply);if(end!==null)return end;
  if(depth<=0)return ctx.q?quiet(game,alpha,beta,ply,ctx.q,ctx,legal):evaluate(game);
  let best=-INF;
  for(const m of sorted(legal)){
    const score=withMove(game,m,()=>-negamax(game,depth-1,-beta,-alpha,ply+1,ctx));
    best=Math.max(best,score);alpha=Math.max(alpha,score);
    if(alpha>=beta)break;
  }
  return best;
}
// Iterative deepening with bounded time and node count. Never leaves the game mutated.
function legacyChooseMove(game,botId,options={}){
  const bot=getLegacyBot(botId),now=options.now||(()=>Date.now()),random=options.random||Math.random;
  const root=game.moves({verbose:true});
  if(!root.length||draw(game))return {move:null,depth:0,nodes:0};
  // A deliberate uncertainty setting differentiates beginner bots.
  if(bot.random>0&&random()<bot.random){
    const m=root[Math.min(root.length-1,Math.floor(random()*root.length))];
    return {move:plain(m),depth:0,nodes:0};
  }
  const ctx={now,deadline:now()+Math.max(20,options.maxTime??bot.time),maxNodes:Math.max(1,options.maxNodes??bot.nodes),nodes:0,q:bot.q};
  const maxDepth=Math.min(bot.depth,options.maxDepth??bot.depth);
  const ordered=sorted(root);
  // Even an interrupted search has a legal fallback. Prefer a known immediate mate.
  let best=ordered[0],completed=0;
  if(root.some(m=>m.san?.includes("#"))&&bot.random===0) return {move:plain(root.find(m=>m.san?.includes("#"))),depth:1,nodes:0};
  const noise=new Map(root.map(m=>[coord(m),(random()*2-1)*bot.noise]));
  for(let depth=1;depth<=maxDepth;depth++){
    let roundBest=null,roundScore=-INF,alpha=-INF;
    try{
      for(const m of sorted(root,coord(best))){
        check(ctx);
        const score=withMove(game,m,()=>-negamax(game,depth-1,-INF,bot.noise?INF:-alpha,1,ctx));
        const adjusted=score+(Math.abs(score)<MATE/2?noise.get(coord(m)):0);
        if(adjusted>roundScore){roundScore=adjusted;roundBest=m;}
        alpha=Math.max(alpha,score);
      }
      if(roundBest){best=roundBest;completed=depth;}
      if(roundScore>=MATE-100)break;
    }catch(e){if(e!==TIMEOUT)throw e;break;}
  }
  return {move:plain(best),depth:completed,nodes:ctx.nodes};
}


// V2: raw legal moves avoid SAN formatting and repeated move validation at every
// node. chess.js 1.4.0 provides the rules; this engine supplies its own search.
// Private API use is intentionally gated. Public-API search above is a fallback.
export const ENGINE_VERSION = "2.0";
export const BOTS=Object.freeze([
  {...LEGACY_BOTS[0],depth:1,time:120,nodes:700},
  {...LEGACY_BOTS[1],depth:2,time:300,nodes:2500},
  {...LEGACY_BOTS[2],depth:4,time:550,nodes:12000,q:2},
  {...LEGACY_BOTS[3],depth:6,time:1100,nodes:50000,q:3},
  {...LEGACY_BOTS[4],depth:8,time:2100,nodes:120000,q:4},
  {...LEGACY_BOTS[5],depth:10,time:3800,nodes:300000,q:5}
]);
export function getBot(id){return BOTS.find(b=>b.id===id)||BOTS[2];}
const MASK64=(1n<<64n)-1n, CACHE_LIMIT=100000;
const PROMO={n:1,b:2,r:3,q:4};
const SIDES={w:0,b:1};
const FILES="abcdefgh";
const VALID_SQUARES=Array.from({length:64},(_,i)=>((i>>3)<<4)|(i&7));
const CENTER=Array.from({length:128},(_,i)=>7-Math.abs(3.5-(i>>4))-Math.abs(3.5-(i&7)));
const squareName=s=>FILES[s&7]+(8-(s>>4));
const rawPlain=m=>({from:squareName(m.from),to:squareName(m.to),...(m.promotion?{promotion:m.promotion}:{})});
const moveID=m=>1+m.from*1024+m.to*8+(PROMO[m.promotion]||0);
const histID=m=>SIDES[m.color]*16384+m.from*128+m.to;
const quietMove=m=>!m.captured&&!m.promotion;
const isMateScore=s=>Math.abs(s)>MATE-1000;
const encodeMate=(s,ply)=>s>MATE-1000?s+ply:s<-MATE+1000?s-ply:s;
const decodeMate=(s,ply)=>s>MATE-1000?s-ply:s<-MATE+1000?s+ply:s;
function canUseFast(game){
  return typeof game._moves==="function"&&typeof game._makeMove==="function"&&
    typeof game._undoMove==="function"&&typeof game._hash==="bigint"&&
    Array.isArray(game._board)&&game._positionCount instanceof Map&&
    Number.isInteger(game._halfMoves)&&typeof game._isKingAttacked==="function";
}
function repToken(hash,count){
  if(!count)return 0n;
  let v=(hash+BigInt(count)*0x9e3779b97f4a7c15n)&MASK64;
  v=((v^(v>>30n))*0xbf58476d1ce4e5b9n)&MASK64;
  v=((v^(v>>27n))*0x94d049bb133111ebn)&MASK64;
  return v^(v>>31n);
}
class SearchPosition {
  constructor(game){
    // New board: a timeout or internal error cannot damage the UI's game.
    this.game=new game.constructor(game.fen());
    if(!canUseFast(this.game))throw Error("Unsupported chess.js fast API");
    this.counts=new Map(game._positionCount);
    // Preserve the exact root hash and en-passant state, including a pinned
    // en-passant pawn that might otherwise be normalized by fen().
    this.game._epSquare=game._epSquare;
    this.game._hash=game._hash;
    this.counts.set(this.hash,Math.max(1,this.counts.get(this.hash)||0));
    this.repSig=0n;for(const [k,n] of this.counts)this.repSig^=repToken(k,n);
    this.stack=[];
  }
  get hash(){return this.game._hash;}
  get half(){return this.game._halfMoves;}
  get turn(){return this.game._turn;}
  moves(){return this.game._moves({legal:true});}
  inCheck(){return this.game._isKingAttacked(this.turn);}
  draw(){return this.half>=100||(this.counts.get(this.hash)||0)>=3||this.game.isInsufficientMaterial();}
  make(m){
    const prev=this.repSig;
    this.game._makeMove(m);
    const key=this.hash,n=this.counts.get(key)||0;
    this.stack.push({prev,key,n});
    this.counts.set(key,n+1);
    // Pawn moves and captures are irreversible. Earlier repetition positions
    // cannot recur after them. Keep only relevant history in the TT signature.
    this.repSig=this.half===0?repToken(key,n+1):prev^repToken(key,n)^repToken(key,n+1);
  }
  undo(){
    const {prev,key,n}=this.stack.pop();
    if(n)this.counts.set(key,n);else this.counts.delete(key);
    this.repSig=prev;
    this.game._undoMove();
  }
}
const EVAL_DEFAULTS=Object.freeze({pawnAdvance:8,pawnCenter:5,pawnEndgame:2,doubledPawn:13,isolatedPawn:12,knightCenter:12,knightBackRank:10,bishopCenter:7,bishopDevelop:8,rookOpenFile:18,rookSeventh:18,queenCenter:3,kingEndgameCenter:10,kingCastle:36,kingCenterPenalty:7,kingAdvancePenalty:14,bishopPair:28});
function evalFast(pos,w){
  const b=pos.game._board;
  const wp=new Int8Array(8),bp=new Int8Array(8);
  const wr=new Int8Array(8).fill(-1),br=new Int8Array(8).fill(-1);
  let material=0,whiteB=0,blackB=0;
  for(const s of VALID_SQUARES){
    const p=b[s];if(!p)continue;
    const f=s&7,r=s>>4;
    if(p.type==="p"){
      if(p.color==="w"){wp[f]++;wr[f]=Math.max(wr[f],r);}
      else{bp[f]++;br[f]=br[f]<0?r:Math.min(br[f],r);}
    }else if(p.type!=="k"){
      material+=VALUE[p.type];
      if(p.type==="b"){if(p.color==="w")whiteB++;else blackB++;}
    }
  }
  // Blend king and pawn endgame weights rather than abruptly changing them.
  const end=Math.max(0,Math.min(1,(4200-material)/3000));
  let result=(Number(whiteB>=2)-Number(blackB>=2))*w.bishopPair;
  for(const s of VALID_SQUARES){
    const p=b[s];if(!p)continue;
    const white=p.color==="w",f=s&7,r=s>>4,rank=white?7-r:r;
    const own=white?wp:bp,opp=white?bp:wp,oppRanks=white?br:wr,c=CENTER[s];
    let bonus=0;
    switch(p.type){
      case "p":{
        bonus=rank*w.pawnAdvance+c*w.pawnCenter+end*rank*rank*w.pawnEndgame;
        if(own[f]>1)bonus-=w.doubledPawn;
        if(!(f>0&&own[f-1])&&!(f<7&&own[f+1]))bonus-=w.isolatedPawn;
        let passed=true;
        for(let nf=Math.max(0,f-1);nf<=Math.min(7,f+1);nf++){
          if(opp[nf]&&(white?oppRanks[nf]<r:oppRanks[nf]>r)){passed=false;break;}
        }
        if(passed)bonus+=(5+rank*rank*2)*(0.6+end*.8);
        break;
      }
      case "n":bonus=c*w.knightCenter-(rank===0?w.knightBackRank:0);break;
      case "b":bonus=c*w.bishopCenter+(rank>0?w.bishopDevelop:0);break;
      case "r":bonus=(!own[f]?(opp[f]?w.rookOpenFile*.55:w.rookOpenFile):0)+(rank===6?w.rookSeventh:0);break;
      case "q":bonus=c*w.queenCenter;break;
      case "k":{
        const shelterRank=white?r-1:r+1;
        let shelter=0;
        if(shelterRank>=0&&shelterRank<8)for(let sf=Math.max(0,f-1);sf<=Math.min(7,f+1);sf++){
          const pawn=b[shelterRank*16+sf];if(pawn?.type==="p"&&pawn.color===p.color)shelter+=9;
        }
        const mg=(rank===0&&(f===2||f===6)?w.kingCastle:0)-c*w.kingCenterPenalty-rank*w.kingAdvancePenalty+shelter;
        bonus=(1-end)*mg+end*c*w.kingEndgameCenter;
        break;
      }
    }
    result+=(white?1:-1)*((VALUE[p.type]||0)+bonus);
  }
  // Integer scores support a one-centipawn scout window.
  return Math.round(pos.turn==="w"?result:-result);
}
function visit(ctx){
  if(++ctx.nodes>ctx.maxNodes)throw TIMEOUT;
  if((ctx.nodes&63)===0&&ctx.now()>=ctx.deadline)throw TIMEOUT;
}
function orderFast(moves,preferred,ply,ctx){
  const killers=ctx.killers[ply]||[];
  for(const m of moves){
    const id=moveID(m);
    let score=0;
    if(id===preferred)score=2000000;
    else if(m.promotion||m.captured)score=100000+(m.promotion?VALUE[m.promotion]*12:0)+(m.captured?16*VALUE[m.captured]-VALUE[m.piece]:0);
    else if(id===killers[0])score=90000;
    else if(id===killers[1])score=80000;
    else score=Math.min(30000,ctx.history[histID(m)])+(m.piece==="k"&&(m.flags&96)?25:0)+CENTER[m.to]-CENTER[m.from];
    m.order=score;
  }
  return moves.sort((a,b)=>b.order-a.order);
}
function rememberCutoff(ctx,m,ply,depth){
  if(!quietMove(m))return;
  const id=moveID(m),pair=ctx.killers[ply]||(ctx.killers[ply]=[0,0]);
  if(pair[0]!==id){pair[1]=pair[0];pair[0]=id;}
  const k=histID(m);
  ctx.history[k]=Math.min(30000,ctx.history[k]+depth*depth*8);
}
function cacheStore(ctx,pos,depth,score,flag,best,ply){
  const old=ctx.tt.get(pos.hash);
  if(old&&old.depth>depth&&old.sig===pos.repSig&&old.half===pos.half)return;
  if(ctx.tt.size>=CACHE_LIMIT&&!old)ctx.tt.delete(ctx.tt.keys().next().value);
  ctx.tt.set(pos.hash,{depth,score:encodeMate(score,ply),flag,move:best,sig:pos.repSig,half:pos.half});
}
// At quiet leaves, avoid validating every quiet move. Validate one to rule
// out stalemate, and validate tactical candidates only when we search them.
function hasLegalMove(pos,moves){
  const game=pos.game,side=pos.turn;
  for(const m of moves){
    game._makeMove(m);
    let legal;try{legal=!game._isKingAttacked(side);}finally{game._undoMove();}
    if(legal)return true;
  }
  return false;
}
function quiesce(pos,alpha,beta,ply,left,checksLeft,ctx){
  visit(ctx);
  const checked=pos.inCheck(),side=pos.turn;
  const moves=checked?pos.moves():pos.game._moves({legal:false});
  if(checked?!moves.length:!hasLegalMove(pos,moves))return checked?-MATE+ply:0;
  if(pos.draw())return 0;
  const stand=evalFast(pos,ctx.weights);
  // Extend check evasions even at the normal capture limit. Cap extreme
  // perpetual-check branches to keep the search bounded.
  if((left<=0&&!checked)||(checked&&checksLeft<=0))return stand;
  let best=checked?-INF:stand;
  if(!checked){if(stand>=beta)return stand;alpha=Math.max(alpha,stand);}
  const choices=checked?moves:moves.filter(m=>m.captured||m.promotion);
  for(const m of orderFast(choices,0,ply,ctx)){
    pos.make(m);
    let score;try{
      // Pseudo-legal captures may expose our own king (including en passant).
      if(!checked&&pos.game._isKingAttacked(side))continue;
      score=-quiesce(pos,-beta,-alpha,ply+1,left-1,checksLeft-(checked?1:0),ctx);
    }finally{pos.undo();}
    if(score>best)best=score;
    if(score>alpha)alpha=score;
    if(alpha>=beta)break;
  }
  return best;
}
function searchFast(pos,depth,alpha,beta,ply,ctx){
  if(depth<=0)return quiesce(pos,alpha,beta,ply,ctx.q,2,ctx);
  visit(ctx);
  const checked=pos.inCheck(),legal=pos.moves();
  if(!legal.length)return checked?-MATE+ply:0;
  if(pos.draw())return 0;
  const origAlpha=alpha,entry=ctx.tt.get(pos.hash);
  if(entry&&entry.sig===pos.repSig&&entry.half===pos.half&&entry.depth>=depth){
    const s=decodeMate(entry.score,ply);
    if(entry.flag===0||(entry.flag===1&&s>=beta)||(entry.flag===2&&s<=alpha)){ctx.ttHits++;return s;}
  }
  let best=-INF,bestMove=0,i=0;
  for(const m of orderFast(legal,entry?.move||0,ply,ctx)){
    const id=moveID(m);
    pos.make(m);
    let score;
    try{
      const next=depth-1;
      if(i===0)score=-searchFast(pos,next,-beta,-alpha,ply+1,ctx);
      else{
        // Conservative LMR: only late quiet moves in non-PV nodes, when
        // neither side is in check. Re-search at full depth if promising.
        const reduce=ctx.lmr&&depth>=4&&i>=5&&beta-alpha===1&&!checked&&quietMove(m)&&!pos.inCheck()&&id!==entry?.move&&!(ctx.killers[ply]||[]).includes(id)?1:0;
        score=-searchFast(pos,next-reduce,-alpha-1,-alpha,ply+1,ctx);
        if(reduce&&score>alpha)score=-searchFast(pos,next,-alpha-1,-alpha,ply+1,ctx);
        if(score>alpha&&score<beta)score=-searchFast(pos,next,-beta,-alpha,ply+1,ctx);
      }
    }finally{pos.undo();}
    i++;
    if(score>best){best=score;bestMove=id;}
    if(score>alpha)alpha=score;
    if(alpha>=beta){rememberCutoff(ctx,m,ply,depth);break;}
  }
  cacheStore(ctx,pos,depth,best,best>=beta?1:best<=origAlpha?2:0,bestMove,ply);
  return best;
}
function fastChooseMove(game,botId,options){
  const bot=getBot(botId),now=options.now||(()=>performance.now()),random=options.random||Math.random;
  const started=now(),pos=new SearchPosition(game),root=pos.moves();
  if(!root.length||pos.draw())return {move:null,depth:0,nodes:0,version:ENGINE_VERSION};
  if(bot.random>0&&random()<bot.random)return {move:rawPlain(root[Math.min(root.length-1,Math.floor(random()*root.length))]),depth:0,nodes:0,version:ENGINE_VERSION};
  const ctx={
    nodes:0,maxNodes:Math.max(1,options.maxNodes??bot.nodes),deadline:started+Math.max(20,options.maxTime??bot.time),now,q:bot.q,lmr:options.lmr!==false,
    tt:new Map(),ttHits:0,killers:[],history:new Int32Array(32768),weights:{...EVAL_DEFAULTS,...(options.weights||{})}
  };
  const limit=Math.max(1,Math.min(bot.depth,options.maxDepth??bot.depth));
  let best=orderFast(root,0,0,ctx)[0],completed=0,scoreFinal=null;
  // Always prefer a legal immediate mate at non-random strengths.
  if(bot.random===0)for(const m of root){
    pos.make(m);let mate;try{mate=pos.inCheck()&&!pos.moves().length;}finally{pos.undo();}
    if(mate)return {move:rawPlain(m),depth:1,nodes:0,score:MATE-1,ttHits:0,elapsedMs:Math.round(now()-started),version:ENGINE_VERSION};
  }
  const noise=new Map(root.map(m=>[moveID(m),(random()*2-1)*bot.noise]));
  for(let depth=1;depth<=limit;depth++){
    if(now()>=ctx.deadline)break;
    let candidate=null,roundBest=-INF,alpha=-INF,i=0;
    try{
      for(const m of orderFast(root,moveID(best),0,ctx)){
        if(now()>=ctx.deadline)throw TIMEOUT;
        pos.make(m);
        let score;try{
          if(bot.noise||i===0)score=-searchFast(pos,depth-1,-INF,bot.noise?INF:-alpha,1,ctx);
          else{
            score=-searchFast(pos,depth-1,-alpha-1,-alpha,1,ctx);
            if(score>alpha)score=-searchFast(pos,depth-1,-INF,-alpha,1,ctx);
          }
        }finally{pos.undo();}
        const adjusted=score+(isMateScore(score)?0:noise.get(moveID(m)));
        if(adjusted>roundBest){candidate=m;roundBest=adjusted;}
        alpha=Math.max(alpha,score);i++;
      }
      if(candidate){best=candidate;completed=depth;scoreFinal=roundBest;}
      if(isMateScore(roundBest))break;
    }catch(error){if(error!==TIMEOUT)throw error;break;}
  }
  return {move:rawPlain(best),depth:completed,nodes:Math.min(ctx.nodes,ctx.maxNodes),score:scoreFinal,ttHits:ctx.ttHits,elapsedMs:Math.round(now()-started),version:ENGINE_VERSION};
}
export function chooseMove(game,botId,options={}){
  if(canUseFast(game)){
    try{return fastChooseMove(game,botId,options);}
    catch(error){console.warn("MoonChess 2.0 fast search unavailable; using compatibility search.",error);}
  }
  return {...legacyChooseMove(game,botId,{...options,maxTime:Math.min(options.maxTime??400,400),maxDepth:Math.min(options.maxDepth??3,3)}),version:"1.0-compatibility"};
}
