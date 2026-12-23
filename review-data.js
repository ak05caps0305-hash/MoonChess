// Review statistics and selection. These helpers never modify the profile.
export function puzzleKey(id) { return "lichess:" + String(id); }
export function reviewStats(failed, solved, poolByKey) {
  const missed = new Set(failed), completed = new Set(solved);
  const attempted = new Set([...missed,...completed]);
  const corrected = [...missed].filter(key => completed.has(key)).length;
  const cleanSolves = [...completed].filter(key => !missed.has(key)).length;
  const available = [...missed].filter(key => poolByKey.has(key));
  const remaining = missed.size-corrected;
  const availableRemaining = available.filter(key=>!completed.has(key)).length;
  return {
    missed: missed.size, corrected, remaining, cleanSolves, attempted: attempted.size,
    firstTry: attempted.size ? Math.round(cleanSolves/attempted.size*100) : null,
    correctedPercent: missed.size ? Math.round(corrected/missed.size*100) : 0,
    available: available.length, availableRemaining, unavailableRemaining: remaining-availableRemaining
  };
}
// Follow the saved failed-ID order, and wrap at the end. Never pick an
// unfailed puzzle; in "needs" mode, exclude ones already solved.
export function chooseReview(failed, solved, poolByKey, mode, previousKey=null) {
  const keys=[...new Set(failed)];
  const completed=new Set(solved);
  const start=previousKey===null?-1:keys.indexOf(previousKey);
  for(let offset=1;offset<=keys.length;offset++){
    const key=keys[(start+offset)%keys.length];
    if(poolByKey.has(key)&&(mode==="all"||!completed.has(key)))return poolByKey.get(key);
  }
  return null;
}
