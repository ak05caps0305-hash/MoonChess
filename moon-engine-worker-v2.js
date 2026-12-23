import {Chess} from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";
import {chooseMove} from "./moon-engine-v2.js?v=2";
self.addEventListener("message",event=>{
  const {id,fen,history,bot}=event.data||{};
  try{
    // Reconstruct the game to preserve repetition history when possible.
    let game=new Chess();
    if(Array.isArray(history)){
      for(const move of history)game.move(move);
    }
    if(game.fen()!==fen)game=new Chess(fen);
    const result=chooseMove(game,bot);
    self.postMessage({id,...result});
  }catch(error){
    self.postMessage({id,error:String(error?.message||error)});
  }
});
