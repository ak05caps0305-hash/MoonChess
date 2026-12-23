// MoonChess Engine: original, lightweight browser opponent.
// Displayed ELO numbers are difficulty targets, not calibrated playing ratings.
export const BOTS=Object.freeze([
  {id:"crescent",name:"Crescent",elo:"400",symbol:"☾",depth:1,time:120,nodes:500,random:0.55,noise:220,q:0},
  {id:"half",name:"Half Moon",elo:"800",symbol:"◐",depth:2,time:300,nodes:1800,random:0.18,noise:100,q:0},
  {id:"gibbous",name:"Gibbous",elo:"1200",symbol:"◕",depth:3,time:550,nodes:4500,random:0.04,noise:35,q:1},
  {id:"full",name:"Full Moon",elo:"1600",symbol:"●",depth:4,time:950,nodes:12000,random:0,noise:0,q:1},
  {id:"eclipse",name:"Eclipse",elo:"2000",symbol:"◉",depth:5,time:1700,nodes:24000,random:0,noise:0,q:2},
  {id:"master",name:"Lunar Master",elo:"2500+",symbol:"✦",depth:6,time:2800,nodes:50000,random:0,noise:0,q:3}
]);
const VALUE={p:100,n:320,b:335,r:500,q:925,k:0};
const MATE=100000,INF=1000000,TIMEOUT=Symbol("search timeout");
export function getBot(id){return BOTS.find(b=>b.id===id)||BOTS[2];}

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
export function chooseMove(game,botId,options={}){
  const bot=getBot(botId),now=options.now||(()=>Date.now()),random=options.random||Math.random;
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
