const path=require('path');
['core','model'].forEach(f=>require(path.join(__dirname,'..','js',f+'.js')));
const FC=globalThis.FC;
const mode=process.argv[2]||'11v11';
const m=FC.MODES[mode];
const L=m.L, Wd=m.W;
const sc=L/105;
const pts = mode==='11v11' ? [[94,34,'pen spot'],[99.5,34,'6yd'],[88.5,34,'edge box'],[80,34,'25m'],[75,34,'30m'],[100,15,'wide box'],[104.5,30,'byline near'],[96,22,'angle box']]
 : [[L-m.penD,Wd/2,'pen'],[L-3,Wd/2,'3m'],[L-10,Wd/2,'10m'],[L-15,Wd/2,'15m'],[L-6,2,'wide'],[L-0.5,Wd/2-m.goalW/2-0.5,'byline near']];
for(const [x,y,n] of pts){
  const g = m.gk ? FC.Model.idealGK(m,L,Wd,x,y) : null;
  let row=n.padEnd(12);
  for(const tk of ['placed','power','sidefoot','chip','trivela']){
    let best=0,ba=0;
    for(let a=-0.48;a<=0.48;a+=0.04){ const r=FC.Model.shotCore(m,L,Wd,x,y,g?g.x:null,g?g.y:null,1,FC.SHOT_TYPES[tk],Wd/2+a*m.goalW,0,1); const pg=r.pOn*(1-r.pSave); if(pg>best){best=pg;ba=a;} }
    row+=` ${tk}:${best.toFixed(3)}@${ba.toFixed(2)}`;
  }
  console.log(row, g? `gk(${g.x.toFixed(1)},${g.y.toFixed(1)})`:'');
}
