// A local, unrated challenge. All clock math uses an absolute deadline.
export class RushRun {
  constructor(minutes, now=Date.now()) {
    if (![3,5].includes(minutes)) throw new Error('Invalid duration');
    this.minutes=minutes;
    this.deadline=now+minutes*60000;
    this.score=0;
    this.lives=3;
    this.history=[];
    this.active=true;
    this.reason=null;
    this.endedAt=null;
  }
  remaining(now=Date.now()) {
    return Math.max(0,this.deadline-(this.endedAt??now));
  }
  check(now=Date.now()) {
    if(this.active && this.remaining(now)===0) this.finish('time',now);
    return this.active;
  }
  finish(reason='stopped',now=Date.now()) {
    if(!this.active) return false;
    this.active=false;
    this.reason=reason;
    this.endedAt=Math.min(now,this.deadline);
    return true;
  }
  record(correct,now=Date.now()) {
    if(!this.check(now)) return false;
    this.history.push(Boolean(correct));
    if(correct) this.score++;
    else if(--this.lives===0) this.finish('lives',now);
    return true;
  }
}

export function targetRating(score) {
  return Math.min(2600,800+65*Math.max(0,score));
}

// Find a random puzzle close to the current difficulty, with no repeats.
export function chooseRushPuzzle(pool,used,score,random=Math.random) {
  const target=targetRating(score);
  let closest=Infinity;
  const fresh=[];
  for(const puzzle of pool) {
    if(!puzzle?.id || used.has(String(puzzle.id)) || !Number.isFinite(Number(puzzle.rating))) continue;
    const distance=Math.abs(Number(puzzle.rating)-target);
    closest=Math.min(distance,closest);
    fresh.push({puzzle,distance});
  }
  if(!fresh.length) return null;
  const range=Math.max(100,closest);
  const choices=fresh.filter(p=>p.distance<=range);
  return choices[Math.min(choices.length-1,Math.max(0,Math.floor(random()*choices.length)))].puzzle;
}

export function formatClock(milliseconds) {
  const seconds=Math.max(0,Math.ceil(milliseconds/1000));
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}
