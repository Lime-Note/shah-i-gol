const assert=require('node:assert/strict'),path=require('node:path');
const root=process.env.GAME_ROOT||path.join(__dirname,'..');
for(const name of ['core','tactics','model','evalfn','rules','ai','engine','duel','remote-ai','combos','tutorial'])require(path.join(root,'js',name+'.js'));
const F=globalThis.FC;
// Позиции в проверках механики ниже заданы для поля 5×5 шириной 20 м (каким оно было до 15.12.2026). От ширины механика
// не зависит, поэтому они идут на прежнем поле; обучение в конце файла — на нынешнем, 40×24.
const FIELD24=F.MODES['5v5'];assert.equal(FIELD24.W,24);F.MODES['5v5']=F.modeWithW('5v5',20);assert.equal(F.MODES['5v5'].W,20);
const config={mode:'5v5',rules:'fifa',level:'oracle',formation:Object.keys(F.FORMATIONS['5v5'])[0],control:'team',idle:'auto',seed:42};
function fixture(){
 const m=F.Engine.createMatch(config);m.restart=null;
 [[2,10],[14,3],[16,17],[33,8],[35,6],[35,10],[15,2],[17,5],[19,15],[16,18]].forEach(([x,y],i)=>{m.players[i].x=x;m.players[i].y=y;});m.ball={owner:4,x:35,y:6};return m;
}
function stationary(m){return {px:Float64Array.from(m.players.map(p=>p.x)),py:Float64Array.from(m.players.map(p=>p.y)),acts:m.players.map(p=>({tx:p.x,ty:p.y,ball:null})),oppDist:null,forced:-1};}
async function main(){
 for(const [mode,move,carry] of [['4v4',3.84,2.8],['5v5',4.16,2.96],['11v11',8,5.6]]) {
   assert.equal(F.MODES[mode].moveR,move);
   assert.equal(F.MODES[mode].dribR,carry);
 }
 {
   const game=fixture(), c=4, d=6;
   Object.assign(game.players[c],{x:20,y:12});
   Object.assign(game.players[d],{x:18,y:10});
   game.ball={owner:c,x:20,y:12};
   const w=F.Model.makeWorld(game), plan=stationary(game);
   const S={sx:plan.px,sy:plan.py,ex:plan.px.slice(),ey:plan.py.slice(),path:{}};
   S.ey[c]=9.2; S.ex[d]=21.5;
   const dr=type=>F.Model.dribbleProbs(w,S,c,type);
   const hit=dr('carry');
   assert.deepEqual([hit[0].k,hit[0].x,hit[0].y,hit[0].p],['tkl',20,10,1]);
   assert.equal(dr('elastico')[0].k,'keep');
   S.sx[d]=16.4; S.sy[d]=S.ey[d]=11.6; S.ex[d]=20.4;
   assert.equal(dr('carry')[0].k,'keep');
   S.sx[d]=18; S.ex[d]=20; S.sy[d]=S.ey[d]=10.5; S.ey[c]=10.5;
   for(const type of Object.keys(F.DRIBBLE_TYPES)) {
     const out=dr(type);
     assert.equal(out[0].k,'tkl',type);
     // встреча в точке выхода: когда оба добежали (время теперь зависит от длины пробежки)
     assert(out[0].s<1 && Math.hypot(out[0].x-20,out[0].y-10.5)<.05,type);
   }
   w.down[d]=1; assert.equal(dr('carry')[0].k,'keep'); w.down[d]=0;
   S.ex[d]=S.sx[d]=18; w.slide[d]=1;
   assert.equal(w.line[d],'DEF');
   assert(Math.abs(dr('carry').find(o=>o.k==='keep').p-.3)<1e-8);
   w.line[d]='ATT';
   assert.equal(dr('carry').find(o=>o.k==='keep').p,.5);
   const order={4:{tx:20,ty:9.2,ball:{kind:'dribble',dtype:'carry',tx:20,ty:9.2}},6:{tx:21.5,ty:10}};
   const res=F.Engine.resolve(game,F.Model.makeWorld(game),stationary(game),order);
   assert.deepEqual([game.ball.owner,game.ball.x,game.ball.y],[d,20,10]);
   assert.equal(res.anim.arrive[d],res.anim.ball[1].t);
 }

 for(const side of [0,1]) {
   const seen=new Set();
   for(let seed=1;seed<=200 && seen.size<2;seed++) {
     const game=fixture(), shooter=side?9:4, keeper=side?0:5;
     game.seed=Math.imul(seed,2654435761)>>>0;
     game.players.forEach(p=>Object.assign(p,{x:20,y:2}));
     const x=side?7:game.m.L-7;
     Object.assign(game.players[shooter],{x,y:9});
     Object.assign(game.players[keeper],{x:side ? .6:game.m.L-.6,y:10});
     game.ball={owner:shooter,x,y:9};
     const orders={[shooter]:{tx:x,ty:9,ball:{kind:'shot',type:'power',aimY:10.7}}};
     const {anim,events}=F.Engine.resolve(game,F.Model.makeWorld(game),stationary(game),orders);
     if(!events.some(e=>e.type==='save')) continue;
     const hit=anim.fx.find(f=>['catch','parry'].includes(f.kind));
     assert.equal(hit.i,keeper);
     assert.equal(anim.arrive[keeper],hit.t);
     const k=anim.ball.findIndex(b=>b.t===hit.t && b.x===hit.x && b.y===hit.y);
     assert(k>0 && hit.t<=.81);
     if(hit.kind==='catch') {
       assert.equal(anim.owner,keeper);
       assert.equal(k,anim.ball.length-1);
       assert(game.ball.hands);
     } else assert(anim.ball[k+1].t>hit.t);
     seen.add(hit.kind);
   }
   assert.equal(seen.size,2);
 }
 for(const high of [false,true]) {
   const game=fixture();
   [[1,10],[6,6],[9,8],[12,7],[15,9]].forEach(([x,y],i)=>Object.assign(game.players[i],{x,y}));
   game.ball={owner:1,x:6,y:6};
   for(const p of game.players.slice(5)) p.x=game.m.L-2;
   const orders={1:{tx:6,ty:6,ball:{kind:'pass',type:'ground',to:2}},
     2:{tx:9,ty:8,recv:{type:'onetouch',to:3}},
     3:{tx:12,ty:7,recv:{type:high?'onetouchHigh':'onetouch',to:4}}};
   const result=F.Engine.resolve(game,F.Model.makeWorld(game),stationary(game),orders);
   assert.equal(game.ball.owner,4,JSON.stringify(result.events));
   assert.deepEqual(result.anim.ball.map(k=>k.x),[6,9,12,15]);
   assert.equal(result.anim.ball.at(-1).loft,high);
   assert.equal(game.stats.passesOk[0],3);
 }
 // Regression: fragmented defensive outcomes must not hand the attack a goal.
 assert.notEqual(F.Model.decide([{k:'goal',p:.4},{k:'held',p:.2},{k:'block',p:.2},{k:'miss',p:.2}]).k,'goal');
 assert.equal(F.Model.decide([{k:'goal',p:.6},{k:'held',p:.2},{k:'miss',p:.2}]).k,'goal');
 assert.equal(F.Model.decide([{k:'ok',p:.4},{k:'int',by:2,p:.3},{k:'int',by:3,p:.3}]).k,'int');
 const m=fixture(),W=F.Model.makeWorld(m),p=stationary(m);
 const pass={tx:35,ty:6,ball:{kind:'pass',type:'backheel',to:3}};
 // A walking defender can't tackle, so a dribble round the keeper is now the best move here; the pass is still no blunder.
 const grade=F.AI.evaluatePlayer(m,W,p,4,pass,{team:true});assert.ok(grade.cls!=='blunder');
 F.Engine.resolve(m,W,p,{4:pass});assert.equal(m.ball.owner,3);
 const shot=F.Eval.shotOptionEV(F.Model.makeWorld(m),Float64Array.from(m.players.map(p=>p.x)),Float64Array.from(m.players.map(p=>p.y)),3);
 assert.ok(shot.pGoal>0.6); // shots are a coin toss now: expected goal chance against a reacting keeper, not a sure thing
 // Geometry: defender directly on the passing lane can stop the ball.
 const d=fixture();d.players[6].x=34;d.players[6].y=7;
 const pd=stationary(d),wd=F.Model.makeWorld(d),out=F.AI.actionOutcomes(wd,{sx:pd.px,sy:pd.py,ex:pd.px,ey:pd.py},4,pass.ball,null);
 assert.notEqual(F.Model.decide(out).k,'ok');
 const defensive=F.Tactics.defensiveOrders({...d,userTeam:1,ctrl:d.players.map(p=>p.team===1?1:0)},'press');
 assert.ok(Object.keys(defensive).length>=4);
 for(const [i,o]of Object.entries(defensive))assert.ok(Math.hypot(o.tx-d.players[i].x,o.ty-d.players[i].y)<=F.AI.radius(wd,+i)+1e-8);
 // No stamina or tempo: a run never changes the next turn's radius (chess in football style).
 const fresh=F.Engine.createMatch(config),w0=F.Model.makeWorld(fresh),radius=F.AI.radius(w0,1);
 fresh.players[1].stamina=20;assert.equal(F.AI.radius(F.Model.makeWorld(fresh),1),radius);
 const sx=Float64Array.from(fresh.players.map(p=>p.x)),sy=Float64Array.from(fresh.players.map(p=>p.y)),ex=Float64Array.from(sx);ex[1]+=radius;
 F.Tactics.afterTurn(fresh,F.Model.makeWorld(fresh),{sx,sy,ex,ey:sy});assert.equal(F.AI.radius(F.Model.makeWorld(fresh),1),radius);
 for(const scenario of Object.keys(F.Tactics.scenarios)){
  const game=F.Engine.createMatch({...config,scenario});for(const p of game.players)assert.ok(Number.isFinite(p.x)&&Number.isFinite(p.y));
  if(scenario==='comeback'){assert.deepEqual(game.score,[0,1]);assert.equal(game.maxTurns,16);}
 }
 // Network mocks only: no real provider or credential is needed for API validation.
 const a=F.Engine.createMatch(config);F.Engine.kickoff(a,1);const wa=F.Model.makeWorld(a),pa=F.Engine.prepare(a).plan,c=a.ball.owner;
 const choices=F.AI.tacticalOptions(a,wa,pa.px,pa.py,pa.acts,c,'kick',3,pa.acts[c].ball);
 const before=JSON.stringify(pa);
 assert.throws(()=>F.RemoteAI.apply(a,wa,pa,choices,{actionId:0,moves:[{player:1,x:4,y:4}]}));assert.equal(JSON.stringify(pa),before);
 F.RemoteAI.apply(a,wa,pa,choices,{actionId:0,moves:[{player:6,x:9999,y:-9999}]});
 assert.ok(Math.hypot(pa.acts[6].tx-pa.px[6],pa.acts[6].ty-pa.py[6])<=F.AI.radius(wa,6)+1e-7);
 assert.throws(()=>F.RemoteAI.configure({endpoint:'http://example.test',model:'test'},'dummy'));
 F.RemoteAI.configure({endpoint:'https://example.test/v1',model:'test'},'test-key-only');
 const result=await F.RemoteAI.request({test:true},async(url,options)=>{
  assert.equal(url,'https://example.test/v1/chat/completions');assert.equal(options.headers.Authorization,'Bearer test-key-only');
  assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
  return {ok:true,json:async()=>({choices:[{message:{content:'{"actionId":0,"moves":[]}'}}]})};
 });assert.deepEqual(result,{actionId:0,moves:[]});
 await assert.rejects(F.RemoteAI.request({},async()=>({ok:false,status:401})),/401/);
 await assert.rejects(F.RemoteAI.request({},async()=>({ok:true,json:async()=>({choices:[{message:{content:'broken'}}]})})));
 assert.ok(!JSON.stringify(F.RemoteAI).includes('test-key-only'));F.RemoteAI.disconnect();await assert.rejects(F.RemoteAI.request({}));
 // Match smoke tests: both rulesets, repeated result and finite positions.
 for(const mode of ['4v4','5v5','11v11']){
   const cfg={...config,mode,rules:mode==='4v4'?'street':'fifa',level:'queen',formation:Object.keys(F.FORMATIONS[mode])[0]};
   // 50/50 in duels use a per-turn coin from the match seed: same seed, same match.
   const left=F.Engine.createMatch(cfg),right=F.Engine.createMatch(cfg);
   for(const game of [left,right])game.rng=()=>{throw Error('Randomness used')};
   for(let i=0;i<3;i++){F.Engine.playTeamTurn(left,{});F.Engine.playTeamTurn(right,{});assert.deepEqual(left.players,right.players);assert.deepEqual(left.score,right.score);}
   console.log('PASS match',mode);
 }
 // Feint cooldown: per player and per feint. Rainbow used -> two turns without it, other feints still allowed.
 {
  const g=F.Engine.createMatch({...config,rules:'street',level:'oracle'});g.restart=null;
  const att=g.players.findIndex(p=>p.team===0&&p.role!=='GK'&&F.LINE_SKILLS[F.lineOf(p.role)].dribble.includes('rainbow'));
  assert.ok(att>=0);
  const run=(dtype)=>{g.ball={owner:att,x:g.players[att].x,y:g.players[att].y};g.restart=null;g.over=false;
   const w=F.Model.makeWorld(g),pl=F.Engine.prepare(g).plan,tx=g.players[att].x+(g.players[att].team===0?1:-1);
   const o={tx,ty:g.players[att].y,ball:{kind:'dribble',dtype,tx,ty:g.players[att].y}};
   F.Engine.resolve(g,w,pl,{[att]:o});return o.ball.dtype;};
  assert.equal(run('rainbow'),'rainbow');assert.equal(g.players[att].cd['d:rainbow'],2);
  assert.equal(run('rainbow'),'carry');assert.equal(g.players[att].cd['d:rainbow'],1);
  assert.equal(run('elastico'),'elastico');assert.equal(g.players[att].cd['d:elastico'],2);assert.ok(!g.players[att].cd['d:rainbow']);
  assert.equal(run('rainbow'),'rainbow');
  const mate=g.players.findIndex((p,i)=>i!==att&&p.team===0&&p.role!=='GK');assert.ok(!g.players[mate].cd);
  const st=F.Duel.snapshot(g);assert.equal(st.players[att].cd['d:rainbow'],2);
  // Long dribble: no stamina needed, and the dribbler is stunned for exactly one turn.
  g.players.forEach(p=>{p.down=0;p.stunned=0;});assert.equal(run('longFeint'),'longFeint');assert.equal(g.players[att].down,1);assert.equal(g.players[att].stunned,1);
  assert.equal(F.DRIBBLE_TYPES.longFeint.rK,1.5);
  assert.equal(F.AI.radius(F.Model.makeWorld(g),att),g.m.moveR*0.9);
  assert.equal(g.players[att].cd['d:longFeint'],2);
  assert.equal(F.AI.radius(F.Model.makeWorld(g),att,true,false,'carry'),g.m.dribR*.9);
  run('carry');assert.equal(g.players[att].stunned,0);
  assert.equal(F.AI.radius(F.Model.makeWorld(g),att),g.m.moveR);
  for(const mode of ['4v4','5v5','11v11']){
    const match=F.Engine.createMatch({...config,mode,formation:Object.keys(F.FORMATIONS[mode])[0]});
    const w=F.Model.makeWorld(match), i=match.players.findIndex(p=>p.team===0&&F.LINE_SKILLS[F.lineOf(p.role)].dribble.includes('longFeint'));
    assert(i>=0);
    for(const [type,scale] of [['longFeint',1.5],['knock',1.35]]){
      const radius=F.AI.radius(w,i,true,false,type);
      assert.equal(radius,w.m.dribR*scale);
      assert.equal(F.Model.speeds(w,i,type)[i],radius);
    }
  }
 }
 // Tournament rules (5v5 only): keeper passes, mercy, time-wasting, the box limit, extra time and a 10-minute clock.
 {
  const cup={...config,rules:'cup'};
  const g=F.Engine.createMatch(cup);assert.equal(g.cup,true);assert.equal(g.rules,'cup');assert.equal(g.maxTurns,F.LENGTHS.normal.turns);
  g.turn=g.maxTurns;assert.equal(F.Engine.minute(g),10);g.turn=0;
  const gk=g.players.findIndex(p=>p.team===0&&p.gk),c=g.players.findIndex(p=>p.team===0&&!p.gk);
  // Без приказа вратарь держит створ. За навесом в глубину штрафной нужен ручной выход.
  {
    const h=F.Engine.createMatch({...config,rules:'street',idle:'stay'});
    h.restart=null; h.ball={owner:3,x:25,y:10};
    h.players.forEach((p,i)=>Object.assign(p,{x:i===5?39.5:i===4?33:i===3?25:10,y:[3,4,5].includes(i)?10:2}));
    const {W,plan}=F.Engine.prepare(h);
    assert.ok(plan.acts[5].tx>39 && Math.abs(plan.acts[5].ty-10)<0.01);
    const S={sx:plan.px,sy:plan.py,ex:plan.px.slice(),ey:plan.py.slice()};
    S.ex[4]=36;
    const claim=()=>F.Model.passProbs(W,S,3,36,10,'lofted',4).some(o=>o.k==='int'&&o.by===5);
    assert.equal(claim(),false);
    S.ex[5]=36; assert.equal(claim(),true);
    S.ex[5]=39.5; S.ex[4]=33;
    for(const [type,kind] of [['ground','volley'],['lofted','header']]){
      const outcomes=F.AI.actionOutcomes(W,S,3,{kind:'pass',type,to:4,recv:{type:'volley',aimY:11.14}},null);
      const goal=F.Model.leaves(outcomes).find(l=>l.o.k==='goal');
      assert.equal(goal.o.via.shot,kind);
      assert.ok(goal.p>0.3 && goal.p<0.7);
    }
  }
  // Keeper possession is protected inside the box, including against a slide.
  for (const team of [0,1]) {
    const w=F.Model.makeWorld(g), keeper=w.gkIdx[team], foe=g.players.findIndex(p=>p.team!==team&&!p.gk);
    const x=Float64Array.from(g.players.map(p=>p.x)), y=Float64Array.from(g.players.map(p=>p.y));
    const at=d=>team ? w.L-d : d;
    x[keeper]=x[foe]=at(w.m.boxD-0.1); y[keeper]=y[foe]=w.Wd/2; w.slide[foe]=1;
    const pos={sx:x,sy:y,ex:x.slice(),ey:y.slice()};
    w.hands=keeper;
    assert.equal(F.Model.challengers(w,pos,keeper,'carry').list.length,0);
    assert.ok(F.Model.challengers(w,pos,keeper,'roulette').list.some(a=>a.d===foe));
    pos.ex[keeper]=at(w.m.boxD+0.3);
    assert.ok(F.Model.challengers(w,pos,keeper,'carry').list.some(a=>a.d===foe));
  }
  const away=()=>{for(const p of g.players)if(p.team===1)p.x=Math.max(p.x,25);};
  const pass=()=>{Object.assign(g.players[c],{x:8,y:10});Object.assign(g.players[gk],{x:2,y:10});g.ball={owner:c,x:8,y:10};g.restart=null;away();
   const w=F.Model.makeWorld(g),pl=F.Engine.prepare(g).plan;F.Engine.resolve(g,w,pl,{[c]:{tx:8,ty:10,ball:{kind:'pass',type:'ground',to:gk}}});return g.players[g.ball.owner].team;};
  assert.equal(pass(),0);
  assert.equal(F.Duel.cleanState(g,F.Duel.snapshot(g)).ball.hands,true);
  {const {W,plan}=F.Engine.prepare(g),p=g.players[gk];
   assert.ok(F.Model.keeperHands(W,gk,p.x,p.y));
   F.Engine.resolve(g,W,plan,{[gk]:{tx:p.x,ty:p.y}});
   assert.equal(g.ball.owner,gk);assert.equal(F.Model.keeperHands(F.Model.makeWorld(g),gk,p.x,p.y),false);}
  assert.equal(pass(),1);assert.equal(g.restart.type,'free');
  // AI never offers a second pass to its own keeper
  {const w=F.Model.makeWorld(g);w.cupGk=[1,1];const px=Float64Array.from(g.players.map(p=>p.x)),py=Float64Array.from(g.players.map(p=>p.y));
   const acts=F.AI.genBallActions(w,px,py,c,null,{pass:Object.keys(F.PASS_TYPES),shot:[],dribble:[]},{});assert.ok(acts.every(a=>a.kind!=='pass'||a.to!==gk));}
  g.score=[6,0];F.Engine.cupRules(g,F.Model.makeWorld(g),null,-1,[],0);assert.equal(g.over,true);
  assert.equal(F.Engine.createMatch({...cup,mode:'11v11',formation:Object.keys(F.FORMATIONS['11v11'])[0]}).cup,false);
  // time-wasting: holding the ball 3 turns without progress — warning, then the ball goes to the opponent
  {const h=F.Engine.createMatch(cup);h.restart=null;const o=h.players.findIndex(p=>p.team===0&&!p.gk);
   const hold=()=>{const ev=[];h.ball={owner:o,x:h.players[o].x,y:h.players[o].y};F.Engine.cupRules(h,F.Model.makeWorld(h),{kind:'hold'},o,ev,-1);return ev.map(e=>e.text).join(' ');};
   hold();hold();hold();assert.match(hold(),/предупреждение/);assert.equal(h.ball.owner,o);
   hold();hold();assert.match(hold(),/затягивание времени — мяч переходит/);assert.equal(h.restart.team,1);}
  // box: four defenders heading into their own box — the human order is refused, AI players are moved out
  {const b=F.Engine.createMatch(cup);b.restart=null;const L=b.m.L,Wd=b.m.W;
   const att=b.players.findIndex(p=>p.team===1&&!p.gk);Object.assign(b.players[att],{x:L/2,y:Wd/2});b.ball={owner:att,x:L/2,y:Wd/2};
   const def=b.players.map((p,i)=>i).filter(i=>b.players[i].team===0&&!b.players[i].gk);
   def.forEach((i,k)=>Object.assign(b.players[i],{x:b.m.boxD+2,y:Wd/2-3+2*k}));
   const input=Object.fromEntries(def.map((i,k)=>[i,{tx:b.m.boxD-1,ty:Wd/2-3+2*k}]));
   assert.match(F.Engine.cupBoxCheck(b,input)||'',/3\.4/);
   const three=Object.fromEntries(def.slice(0,3).map(i=>[i,input[i]]));assert.equal(F.Engine.cupBoxCheck(b,three),null);
   const w=F.Model.makeWorld(b),px=Float64Array.from(b.players.map(p=>p.x)),py=Float64Array.from(b.players.map(p=>p.y));
   const S={ex:Float64Array.from(px),ey:Float64Array.from(py),path:{}};def.forEach(i=>{S.ex[i]=input[i].tx;S.ey[i]=input[i].ty;});
   F.Engine.cupBox(b,w,px,py,S,new Set(def.slice(0,3)));
   assert.equal(def.filter(i=>F.Engine.cupZone(w,0,S.ex[i],S.ey[i],F.CUP.near)).length,3);
   // last defence: the ball is already at the box — everyone may drop back
   Object.assign(b.players[att],{x:b.m.boxD+2,y:Wd/2});assert.equal(F.Engine.cupBoxCheck(b,input),null);}
  // play-off: a draw after regular time brings extra time to the first goal
  {const p=F.Engine.createMatch({...cup,stage:'playoff'});p.turn=p.maxTurns-1;const reg=p.maxTurns;
   F.Engine.cupRules(p,F.Model.makeWorld(p),null,-1,[],-1);assert.ok(p.cupS.extra&&p.maxTurns>reg);
   p.score=[1,0];F.Engine.cupRules(p,F.Model.makeWorld(p),null,-1,[],0);assert.equal(p.over,true);
   const q=F.Engine.createMatch(cup);q.turn=q.maxTurns-1;F.Engine.cupRules(q,F.Model.makeWorld(q),null,-1,[],-1);assert.equal(q.cupS.extra,false);}
 }
 console.log('PASS defence, combination grading, no stamina, scenarios, feint cooldowns, tournament regulation, API constraints/errors and deterministic matches');
 {
   // скорость зависит от расстояния, линия отбора, второй этаж и борьба в воздухе
   const g=fixture(), far=()=>g.players.forEach((p,i)=>Object.assign(p,{x:i<5?3+i:37-i+5,y:i%2?1:19}));
   const plan=()=>stationary(g), Sof=pl=>({sx:pl.px,sy:pl.py,ex:pl.px.slice(),ey:pl.py.slice(),path:{}});
   far(); Object.assign(g.players[1],{x:18,y:10}); Object.assign(g.players[6],{x:23,y:10}); g.ball={owner:-1,x:20,y:10};
   let W=F.Model.makeWorld(g), S=Sof(plan());
   S.ex[1]=20; S.ex[6]=19; S.v=F.Model.speeds(W,-1);
   assert.deepEqual(F.Model.looseProbs(W,S,20,10).map(o=>[o.by,o.p]),[[1,1]]);
   S.ex[6]=20; S.path[1]=[[18,10],[18,11.5],[20,10]];
   assert.equal(F.Model.looseProbs(W,S,20,10)[0].by,6);
   S.path={};S.sx[1]=17;S.sx[6]=22;
   assert.equal(F.Model.looseProbs(W,S,20,10)[0].by,6);
   assert(!F.PASS_TYPES.onetwo);
   for(const m of Object.values(F.MODES)){
     assert.equal(F.passRange(m,F.PASS_TYPES.lofted),3*m.L/m.stripes);
     assert.equal(F.passRange(m,F.PASS_TYPES.long),4.5*m.L/m.stripes);
     assert(Math.abs(F.passRange(m,F.PASS_TYPES.chip)-.7*.35*m.loftMax)<1e-8);
   }
   far(); Object.assign(g.players[4],{x:20,y:12}); Object.assign(g.players[6],{x:21,y:12});
   g.ball={owner:4,x:20,y:12}; W=F.Model.makeWorld(g); S=Sof(plan()); W.poke[6]=1;
   for(const a of [{kind:'pass',type:'ground',to:3},{kind:'shot',type:'power',aimY:12}])
     assert(F.AI.actionOutcomes(W,S,4,{...a,mx:21.5,my:12},null,()=>null)[0].poke);
   const cut=x=>{
     S.sx[6]=S.ex[6]=x; S.sx[3]=S.ex[3]=27; S.sy[3]=S.ey[3]=12;
     return F.Model.passProbs(W,S,4,27,12,'chip',3,{}).some(o=>o.k==='int'&&o.by===6&&o.p>0);
   };
   assert(cut(20.9)&&!cut(21.1)&&!cut(24)&&!cut(25.9)&&cut(26.1));
   for(const type of ['onetouch','onetouchHigh']){
     const m=fixture();m.rules='street';m.players.forEach((p,i)=>Object.assign(p,{x:i<5?2:35,y:1+i}));
     Object.assign(m.players[4],{x:10,y:10});Object.assign(m.players[3],{x:14,y:10});m.ball={owner:4,x:10,y:10};
     const r=F.Engine.resolve(m,F.Model.makeWorld(m),stationary(m),{4:{tx:10,ty:10,ball:{kind:'pass',type:'ground',to:3}},3:{tx:14,ty:10,recv:{type,dx:6,dy:3,qx:19,qy:13}}});
     assert.deepEqual(m.ball,{owner:-1,x:19,y:13});
     assert.equal(r.anim.ball.at(-1).loft,type==='onetouchHigh');
     assert.equal(m.stats.passes[0],2);
   }
   {
     const m=F.Engine.createMatch({...config,duel:true,side:0,idle:'stay',rules:'street'});
     m.restart=null;m.ball={owner:4,x:20,y:12};
     Object.assign(m.players[4],{x:20,y:12});Object.assign(m.players[6],{x:21,y:12,cd:{'t:poke':2}});
     const inputs=[{4:{tx:22,ty:12,ball:{kind:'dribble',dtype:'carry',tx:22,ty:12}}},{6:{tx:21,ty:12,poke:true}}];
     for(const raw of F.Duel.resolve(m,inputs,[{},{}])){
       const pk=F.Duel.cleanPacket(m,JSON.parse(JSON.stringify(raw)));
       const line=pk.anim.fx.find(f=>f.kind==='pokeLine');
       assert.equal(line.x1,21);assert(line.y1!==line.y2);
       assert(pk.anim.fx.some(f=>f.kind==='poke'));
     }
     const decide=F.Model.decide;
     try {
       F.Model.decide=()=>({k:'miss',y:16});
       inputs[0][4]={tx:20,ty:12,ball:{kind:'shot',type:'power',aimY:10}};
       for(const raw of F.Duel.resolve(m,inputs,[{},{}])){
         const pk=F.Duel.cleanPacket(m,JSON.parse(JSON.stringify(raw)));
         const hit=pk.anim.ball.at(-2),end=pk.anim.ball.at(-1);
         assert.equal(hit.x,m.m.L);assert(hit.t<end.t&&end.x<hit.x);
         assert(pk.anim.fx.some(f=>f.kind==='wall'&&f.t===hit.t));
       }
     } finally { F.Model.decide=decide; }
   }
   {
     const m=F.MODES['5v5'];
     const shot=(type,dist,pressure)=>F.Model.shotCore(m,40,20,40-dist,10,39.5,10,1,F.SHOT_TYPES[type],11.65,pressure,.8);
     const close=shot('volley',3,0);
     assert(!close.geo.sure && close.pOn>.5 && close.pOn<.75);
     assert.equal(shot('header',3,0).pOn,1);
     assert.equal(shot('power',3,0).pOn,1);
     assert(shot('volley',9,1).pOn<shot('volley',9,0).pOn);
     const save=y=>F.Model.shotCore(m,40,20,34,10,39,y,1,F.SHOT_TYPES.volley,10,0,1).pSave;
     assert.equal(save(11.25),.5); assert.equal(save(10),.8); assert.equal(save(12),0);
     assert(save(10.3)>save(10.7));
     far();g.ball={owner:4,x:20,y:12};
     Object.assign(g.players[4],{x:20,y:12});Object.assign(g.players[6],{x:21,y:9});
     const w=F.Model.makeWorld(g),s=Sof(plan());s.ex[6]=22;s.ey[6]=11;s.v=F.Model.speeds(w,4);
     s.path[6]=[[21,9],[22,9],[22,11]];
     for(const k of ['int','tkl','loose','clear']) {
       const o={k,by:6,s:.5,x:22.6,y:10,at:{x:22.6,y:10},tackler:6};
       w.rules='street';
       const result=F.Rules.applyOutcome(w,s,4,o,null);
       assert.deepEqual([result.px[6],result.py[6]],[22,9+.5*m.moveR-1],k);
     }
     const pick=F.Rules.applyOutcome(w,s,4,{k:'int',by:6,x:22.6,y:11},null);
     assert.deepEqual(pick.ball,{owner:6,x:22,y:11});
     s.sx[4]=s.ex[4]=34;s.sy[4]=s.ey[4]=10;
     s.sx[5]=s.ex[5]=39;s.sy[5]=s.ey[5]=11.25;
     const passes=F.Model.shotProbs(w,s,4,10,'volley');
     const prob=k=>passes.find(o=>o.k===k).p;
     assert(prob('held')>0 && Math.abs(prob('held')-prob('goal'))<1e-8);
     assert(!passes.some(o=>o.k==='parry'));
   }
   far(); Object.assign(g.players[4],{x:20,y:12});Object.assign(g.players[6],{x:22,y:12});
   g.ball={owner:4,x:20,y:12};W=F.Model.makeWorld(g);S=Sof(plan());
   S.ex[4]=23.9;
   assert.equal(F.Model.dribbleProbs(W,S,4,'longFeint')[0].k,'keep');
   assert.equal(F.Model.dribbleProbs(W,S,4,'knock').find(o=>o.k==='keep').p,.5);
   S.ex[6]=23.9;
   assert.equal(F.Model.dribbleProbs(W,S,4,'longFeint')[0].k,'tkl');
   const poke=(dtype,tx,ty,on=1)=>{far();Object.assign(g.players[4],{x:20,y:12});Object.assign(g.players[6],{x:22,y:9});g.ball={owner:4,x:20,y:12};
     const W=F.Model.makeWorld(g),S=Sof(plan());S.ex[6]=20.4;S.ey[6]=9.6;S.ex[4]=tx;S.ey[4]=ty;W.poke[6]=on;return F.Model.dribbleProbs(W,S,4,dtype)[0];};
   // эластико проходит через край линии: без отбора мяч остался бы у владельца, с отбором — отлетает
   assert(poke('elastico',21.86,9.78).poke);
   assert.equal(poke('elastico',21.86,9.78,0).k,'keep');
   assert.equal(poke('carry',22.3,13.5).k,'keep');
   far();Object.assign(g.players[4],{x:20,y:12});Object.assign(g.players[6],{x:22,y:9});g.ball={owner:4,x:20,y:12};
   let r=F.Engine.resolve(g,F.Model.makeWorld(g),plan(),{4:{tx:20.5,ty:9.4,ball:{kind:'dribble',dtype:'elastico',tx:20.5,ty:9.4}},6:{tx:20.4,ty:9.6,poke:true}});
   assert(r.events.some(e=>/^Отбор: .*отлетел/.test(e.text)) && r.anim.fx.some(f=>f.kind==='poke') && !g.players[6].cd?.['t:poke']);

   const head=(d,air)=>{far();g.restart=null;Object.assign(g.players[2],{x:30,y:3});Object.assign(g.players[3],{x:36,y:10});Object.assign(g.players[7],{x:36+d,y:10.4});Object.assign(g.players[5],{x:39.4,y:10});
     g.ball={owner:2,x:30,y:3};const W=F.Model.makeWorld(g);W.air[7]=air;const S=Sof(plan());
     let p=0;for(const l of F.Model.leaves(F.AI.actionOutcomes(W,S,2,{kind:'pass',type:'lofted',to:3,qx:36,qy:10},null,()=>null)))if(l.o.k==='int'&&l.o.by===7)p+=l.p;return p;};
   const aerial=(type,dist,opts={})=>{
     const m=F.Engine.createMatch({...config,duel:true,side:0,idle:'stay',rules:'street'});
     m.restart=null;
     const flip=opts.flip, a=flip?5:0,b=5-a,c=a+2,r=a+3,d=b+2;
     const X=x=>flip?40-x:x;
     m.players.forEach((p,i)=>Object.assign(p,{x:i<5?2:38,y:i+1}));
     const source=type==='long'?11:18;
     Object.assign(m.players[c],{x:X(source),y:10});
     Object.assign(m.players[r],{x:X(25),y:10});
     Object.assign(m.players[d],{x:X(28),y:10});
     if(opts.extra)Object.assign(m.players[b+1],{x:X(25),y:10});
     m.ball={owner:c,x:X(source),y:10};
     const inputs=[{},{}];
     inputs[+!!flip][c]={tx:X(source),ty:10,ball:{kind:'pass',type,to:r,qx:X(25),qy:10,free:!!opts.free}};
     inputs[+!!flip][r]={tx:X(25),ty:10,air:!!opts.jump,recv:opts.head?{type:'volley',aimY:10}:null};
     inputs[+!flip][d]={tx:X(25+dist),ty:10,air:true};
     for(const raw of F.Duel.resolve(m,inputs,[{},{}])){
       const pk=F.Duel.cleanPacket(m,JSON.parse(JSON.stringify(raw)));
       if(opts.miss){assert.notEqual(pk.state.ball.owner,d);continue;}
       assert.equal(pk.state.ball.owner,d,JSON.stringify([type,dist,opts,pk.events]));
       assert.equal(pk.anim.to.x[d],X(25+dist));
       assert(pk.anim.fx.some(f=>f.kind==='air'&&f.i===d));
       assert(!pk.anim.fx.some(f=>f.kind==='header'));
       assert(pk.events.some(e=>/второй этаж/i.test(e.text)));
     }
   };
   for(const flip of [false,true])for(const type of ['chip','lofted','long']){
     aerial(type,.75,{flip,head:true,extra:true});
     aerial(type,1,{flip});
     aerial(type,.6,{flip,free:true});
     aerial(type,.6,{flip,head:true,jump:true,miss:true});
   }
   aerial('chip',1.1,{head:true,miss:true});
   const p0=head(0,0),p1=head(0,1),p3=head(3,0);
   assert(p0>.5&&p0<.65&&p1>.7&&p3<.15,[p0,p1,p3].join());
 }
 console.log('PASS скорость по расстоянию, линия отбора, второй этаж, борьба в воздухе');
 {
   // ведение, затем пас: мяч уходит из новой точки и обходит защитника, который перекрывал линию
   const lane=()=>{const g=F.Engine.createMatch(config);g.restart=null;
     [[2,10],[14,4],[16,16],[20,10],[30,10],[38,10],[25.5,9.6],[29,3],[30,17],[34,10]].forEach(([x,y],i)=>Object.assign(g.players[i],{x,y}));
     g.ball={owner:3,x:20,y:10};return g;};
   const turn=(g,o)=>F.Engine.resolve(g,F.Model.makeWorld(g),stationary(g),o);
   const still=lane();turn(still,{3:{tx:20,ty:10,ball:{kind:'pass',type:'ground',to:4}}});
   assert.equal(still.ball.owner,6,'с места пас перехватывают');
   assert.deepEqual([still.players[6].x,still.players[6].y],[25.5,9.6]);
   // Слишком далёкая точка паса даже без флага free не расширяет круг движения.
   const run=lane();
   Object.assign(run.players[4],{x:23,y:14});
   const reach=run.m.moveR;
   const delivery=turn(run,{3:{tx:20,ty:10,ball:{kind:'pass',type:'through',to:4,qx:23+reach+1,qy:14}}});
   assert.equal(delivery.o.k,'free');
   assert(Math.hypot(run.players[4].x-23,run.players[4].y-14)<=reach+1e-8);
   assert.equal(delivery.anim.to.x[4],run.players[4].x);
   for(const flip of [false,true])for(const bend of [-.2,.2]){
     const m=F.Engine.createMatch({...config,duel:true,side:+flip,idle:'stay',rules:'street'});
     const c=flip?8:3,r=c+1,d=flip?1:6,X=x=>flip?40-x:x,Y=y=>flip?20-y:y;
     m.restart=null;
     m.players.forEach((p,i)=>Object.assign(p,{x:i<5?2:38,y:i+2}));
     Object.assign(m.players[c],{x:X(14),y:10}); Object.assign(m.players[r],{x:X(26),y:10});
     Object.assign(m.players[d],{x:20,y:10});m.ball={owner:c,x:X(14),y:10};
     const inputs=[{},{}], ball={kind:'pass',type:'ground',to:r,bend};
     inputs[+flip][c]={tx:X(14),ty:10,ball};
     const packets=()=>F.Duel.resolve(m,inputs,[{},{}]).map(p=>F.Duel.cleanPacket(m,JSON.parse(JSON.stringify(p))));
     for(const pk of packets()){
       assert.equal(pk.state.ball.owner,r);
       assert.equal(pk.orders[c].ball.bend,bend);
       assert(Math.abs(pk.anim.ball[1].bowY-(Y(10+12*bend)-10))<1e-8);
     }
     m.players[d].y=Y(10+12*bend);
     for(const pk of packets()){
       assert.equal(pk.state.ball.owner,d);
       assert(Math.abs(pk.anim.ball[1].bowY)<Math.abs(12*bend));
     }
     ball.bend=10;assert.equal(F.Duel.cleanInput(m,+flip,inputs[+flip])[c].ball.bend,.28);
     const edge=F.Model.passBow(m.m,1,.1,18,1,-.28);
     for(let j=0;j<=100;j++){const u=j/100;assert(.1+.9*u+4*u*(1-u)*edge.y>=-1e-8);}
   }
   const outside=lane();outside.players[6].y=8.8;
   turn(outside,{3:{tx:20,ty:10,ball:{kind:'pass',type:'ground',to:4}}});
   assert.equal(outside.ball.owner,4,'защитник в 1,2 м от линии не притягивает пас');
   const moved=lane(),b={res:turn(moved,{3:{tx:20,ty:11.7,ball:{kind:'pass',type:'ground',to:4,mx:20,my:11.7}}})};
   assert.equal(moved.ball.owner,4,'после ведения в сторону пас проходит');
   assert.ok(b.res.events.some(e=>/^Ведение и пас/.test(e.text)));
   assert.ok(Math.hypot(moved.players[3].x-20,moved.players[3].y-11.7)<.01,'пасующий остаётся в точке ведения');
   const kf=b.res.anim.ball; assert.ok(kf[1].att===3&&kf[1].t>.3&&kf[1].t<.8,'мяч сначала у ног, потом пас');
   // ведение ограничено радиусом, как перед ударом
   const far=lane(),R=F.AI.shotMoveR(F.Model.makeWorld(far),3);turn(far,{3:{tx:20,ty:19,ball:{kind:'pass',type:'ground',to:4,mx:20,my:19}}});
   assert.ok(Math.hypot(far.players[3].x-20,far.players[3].y-10)<=R+.02);
   // со стандарта ведения нет: пас с места
   const fk=lane();fk.restart={type:'free',team:0,x:20,y:10};const c=turn(fk,{3:{tx:20,ty:11.7,ball:{kind:'pass',type:'ground',to:4,mx:20,my:11.7}}});
   assert.ok(!c.events.some(e=>/Ведение/.test(e.text)));
   // в матче с человеком точка ведения передаётся
   const dm=lane(),side=dm.players[3].team,ci=F.Duel.cleanInput(dm,side,{3:{tx:20,ty:11.7,ball:{kind:'pass',type:'ground',to:4,mx:20,my:11.7}}});
   assert.equal(ci[3].ball.mx,20); assert.equal(ci[3].ball.my,11.7);
   console.log('PASS ведение, затем пас');
 }
 {
   // Обучение: верный приказ в каждом уроке даёт задуманный исход, а неверный — нет (уроки опираются на механику движка)
   F.MODES['5v5']=FIELD24;
   const T=F.Tutorial,ours=(m)=>m.ball.owner>=0&&m.players[m.ball.owner].team===m.userTeam,ev=(o)=>o.res.events.map(e=>e.text).join(' | ');
   const run=(k,ua)=>{const m=T.load(k),o=F.Engine.playTurn(m,ua);return {m,o};};
   const fakeUI=(k,plan)=>({match:T.load(k),plan});
   assert.equal(T.STEPS.length,6);
   let r=run(0,{tx:16.5,ty:13.5}); assert.ok(ours(r.m),'бег: мяч остаётся у команды');
   assert.ok(T.check(fakeUI(0,{move:{tx:16.6,ty:13.4}})).ok); assert.ok(!T.check(fakeUI(0,{move:{tx:12,ty:17}})).ok);
   r=run(1,{tx:14,ty:12,ball:{kind:'pass',type:'ground',to:4}}); assert.ok(ours(r.m)&&r.m.ball.owner===4,'пас доходит: '+ev(r.o));
   r=run(2,{tx:18.4,ty:11,ball:{kind:'dribble',dtype:'carry',tx:18.4,ty:11}}); assert.ok(ours(r.m),'ведение: мяч у нас');
   const g=T.STEPS[3].goal;
   for(const a of [g.y0,(g.y0+g.y1)/2,g.y1]){r=run(3,{tx:34,ty:13.5,ball:{kind:'shot',type:'placed',aimY:a}}); assert.ok(/^ГОЛ/.test(ev(r.o)),'удар в дальний угол '+a+': '+ev(r.o));}
   assert.ok(!T.check(fakeUI(3,{ball:{kind:'shot',type:'placed',aimY:12.8}})).ok,'в ближний угол урок не пускает');
   r=run(4,{tx:20,ty:12,ball:{kind:'pass',type:'ground',to:4}}); assert.ok(!ours(r.m),'с места пас перехватывают');
   const c=T.STEPS[4].goal; r=run(4,{tx:c.x,ty:c.y,ball:{kind:'pass',type:'ground',to:4,mx:c.x,my:c.y}}); assert.ok(ours(r.m),'после ведения пас доходит: '+ev(r.o));
   assert.ok(!T.check(fakeUI(4,{ball:{kind:'pass',type:'ground',to:4}})).ok,'пас с места урок не засчитывает');
   const p=T.STEPS[5].goal; r=run(5,{tx:p.x,ty:p.y,poke:true}); assert.ok(ours(r.m)||/Отбор/.test(ev(r.o)),'отбор в зелёном круге: '+ev(r.o));
   assert.ok(!T.check(fakeUI(5,{move:{tx:p.x,ty:p.y}})).ok,'без кнопки «Отбор» урок не засчитывается');
   const s=T.load(5); assert.ok(Object.keys(s.script).length===s.players.length-1&&s.script[s.userIdx]===undefined,'все, кроме вас, по сценарию');
   console.log('PASS обучение: шесть уроков');
 }
}
main().catch(e=>{console.error(e);process.exit(1)});
