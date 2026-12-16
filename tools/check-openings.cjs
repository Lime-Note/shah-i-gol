for(const name of ['core','tactics','model','evalfn','rules','ai','engine','duel','combos','debuts'])require('../js/'+name+'.js');
const F=globalThis.FC;
function game(mode,formation,side=0){return F.Engine.createMatch({mode,formation,rules:'cup',level:'oracle',control:'team',idle:'stay',seed:42,side,first:side,duel:true})}
const assert=require('node:assert/strict');
let count=0;
for(const mode in F.MODES)for(const f in F.FORMATIONS[mode])for(const side of [0,1]){
const m=game(mode,f,side),basic=F.Debuts.basic(m);
assert.equal(basic.length,4,mode+f+side);
for(const d of basic){
 const input={};
 for(const [i,p] of Object.entries(d.phases[0].orders))input[i]={...p.move,ball:p.ball,recv:p.recv};
 const start=m.ball.owner;let final=input[start].ball.to;
 while(input[final].recv)final=input[final].recv.to;
 const pk=F.Duel.resolve(m,side?[{},input]:[input,{}],[null,null])[side];
 const a=F.Duel.cleanPacket(m,pk).anim;
 assert.equal(F.Combos.preview(m,input).ball.owner,final);
 assert.equal(a.owner,final,mode+f+side+d.id+JSON.stringify(pk.events));
 assert.equal(a.ball.length,{'b:back':2,'b:wing':3,'b:deep':3,'b:third':4}[d.id]);
 assert.equal(a.ball.at(-1).loft,d.id==='b:deep');
 for(let j=1;j<a.ball.length;j++){
  const k=a.ball[j];
  assert(k.t>a.ball[j-1].t);
  if(j===a.ball.length-1)continue;
  assert(a.arrive[k.touch]<=k.t);
  assert(Math.hypot(a.to.x[k.touch]-k.x,a.to.y[k.touch]-k.y)<.001,mode+f+d.id+JSON.stringify(k));
 }
 count++;
}}
for(const y of [0,1,6,12,24])for(const end of [0,1,6,12,24]){
 const height=F.flightHeight(25,true,y,end);
 for(let j=0;j<=100;j++){
  const t=j/100;
  assert(y+(end-y)*t-4*t*(1-t)*height>=-.701);
 }
}
console.log('PASS',count,'открытий с мячом');
