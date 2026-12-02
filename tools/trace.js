const path = require('path');
['core','model','evalfn','rules','ai','engine'].forEach(f=>require(path.join(__dirname,'..','js',f+'.js')));
const FC=globalThis.FC;
const mode=process.argv[2]||'11v11', level=process.argv[3]||'queen', turns=+(process.argv[4]||30);
const match = FC.Engine.createMatch({mode,rules:'fifa',level,formation:Object.keys(FC.FORMATIONS[mode])[0],userSlot:mode==='11v11'?6:2,turns,seed:+(process.argv[5]||1000)});
while(!match.over){
  const prep=FC.Engine.prepare(match);
  const c=match.ball.owner, W=prep.W;
  const p=match.players[match.userIdx];
  let info='';
  if(c>=0 && c!==match.userIdx){
    const a=prep.plan.acts[c].ball;
    const fx=FC.Model.fx(W,W.team[c],p.x);
    info=`T${W.team[c]}#${W.num[c]}@${FC.Model.fx(W,W.team[c],match.players[c].x).toFixed(0)} ${a.kind}:${a.type||a.dtype||''}${a.to!=null?'->#'+W.num[a.to]:''} ev=${a.ev.toFixed(3)}`;
  }
  const ua = c===match.userIdx ? {tx:p.x,ty:p.y,ball:{kind:'hold',dtype:'carry',tx:p.x,ty:p.y}} : {tx:p.x,ty:p.y};
  const r=FC.Engine.playTurn(match,ua,prep);
  console.log(String(match.turn).padStart(2),info.padEnd(48),'=>',r.res.o.k.padEnd(5), r.res.events.map(e=>e.text).join(' | '));
}
console.log('score',match.score, match.stats);
