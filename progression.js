// Progression is independent of ELO and MoonCoins. All calendar boundaries use UTC.
export const utcDay = () => Math.floor(Date.now() / 86400000);
export const weekStart = day => day - ((day + 3) % 7);
export const quests = [
  {key:'weeklySolved',target:10,xp:50,label:'Solve 10 new puzzles'},
  {key:'weeklySolved',target:25,xp:100,label:'Solve 25 new puzzles'},
  {key:'weeklyDaily',target:3,xp:75,label:'Complete 3 daily puzzles'}
];
export const streakRewards = {3:30,7:70,14:140,30:300};
export function rankFor(rating=1000) {
  if (rating < 1000) return {name:'Crescent',symbol:'☾',next:1000};
  if (rating < 1300) return {name:'Half Moon',symbol:'◐',next:1300};
  if (rating < 1600) return {name:'Gibbous',symbol:'◕',next:1600};
  if (rating < 1900) return {name:'Full Moon',symbol:'●',next:1900};
  if (rating < 2200) return {name:'Eclipse',symbol:'◉',next:2200};
  return {name:'Lunar Master',symbol:'✦',next:null};
}
export function advanceProgress(data,newSolve,dailyClaim,today=utcDay()) {
  const old=data.progress??{}, week=weekStart(today);
  const streak=old.day===today ? old.streak : old.day===today-1 ? (old.streak??0)+1 : 1;
  const previousSolved=old.week===week ? old.weeklySolved : 0;
  const previousDaily=old.week===week ? old.weeklyDaily : 0;
  const progress={day:today,streak,bestStreak:Math.max(old.bestStreak??0,streak),week,
    weeklySolved:previousSolved+Number(newSolve),weeklyDaily:previousDaily+Number(dailyClaim),extraXp:old.extraXp??0};
  let bonus=dailyClaim?(newSolve?15:25):0;
  if(old.day!==today) bonus+=streakRewards[streak]??0;
  for(const q of quests){
    const before=q.key==='weeklySolved'?previousSolved:previousDaily;
    if(before<q.target && progress[q.key]>=q.target) bonus+=q.xp;
  }
  progress.extraXp+=bonus;
  return {progress,xp:10*Number(newSolve)+bonus};
}
export function progression(data={},today=utcDay()) {
  const p=data.progress??{}, xp=10*(Array.isArray(data.solved)?data.solved.length:0)+(p.extraXp??0);
  return {xp,level:Math.floor(xp/100)+1,levelXP:xp%100,
    rank:rankFor(data.rating??1000),
    streak:p.day===today||p.day===today-1?(p.streak??0):0,
    bestStreak:p.bestStreak??0,
    weeklySolved:p.week===weekStart(today)?p.weeklySolved:0,
    weeklyDaily:p.week===weekStart(today)?p.weeklyDaily:0};
}
export function renderProgress(root,data={},guest=false) {
  if(!root) return;
  const p=progression(data);
  const set=(key,value)=>{const el=root.querySelector('[data-progress="'+key+'"]');if(el)el.textContent=value;};
  set('level',guest?'Guest':'Level '+p.level);set('xp',p.xp.toLocaleString()+' XP');
  set('next',p.levelXP+' / 100 XP to next level');set('rank',guest?'Unranked':p.rank.symbol+' '+p.rank.name);
  set('rankNext',guest?'Sign in to earn a rank':p.rank.next?'Next rank at '+p.rank.next+' ELO':'Highest division');
  set('streak',p.streak+' day'+(p.streak===1?'':'s'));set('best','Best: '+p.bestStreak+' days');
  const bar=root.querySelector('[data-progress="bar"]');if(bar){bar.style.width=p.levelXP+'%';bar.parentElement.setAttribute('aria-valuenow',p.levelXP);}
  const list=root.querySelector('[data-progress="quests"]');
  if(list){list.replaceChildren(...quests.map(q=>{
    const row=document.createElement('div');row.className='quest-row';
    const top=document.createElement('div');top.className='quest-top';
    const label=document.createElement('strong');label.textContent=q.label;
    const info=document.createElement('span');info.textContent=p[q.key]>=q.target?'✓ Complete · +'+q.xp+' XP':Math.min(p[q.key],q.target)+' / '+q.target+' · +'+q.xp+' XP';
    top.append(label,info);
    const track=document.createElement('div');track.className='mc-track';const fill=document.createElement('div');fill.style.width=Math.min(100,100*p[q.key]/q.target)+'%';track.append(fill);row.append(top,track);return row;
  }));}
  set('guest',guest?'Sign in to save XP, streaks and weekly quests.':'');
}
