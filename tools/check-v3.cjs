const assert=require('node:assert/strict'),path=require('node:path');
const root=process.env.GAME_ROOT||path.join(__dirname,'..');
for(const name of ['core','tactics','model','evalfn','rules','ai','engine','duel','remote-ai','combos'])require(path.join(root,'js',name+'.js'));
const F=globalThis.FC;
const config={mode:'5v5',rules:'fifa',level:'oracle',formation:Object.keys(F.FORMATIONS['5v5'])[0],control:'team',idle:'auto',seed:42};
function fixture(){
 const m=F.Engine.createMatch(config);m.restart=null;
 [[2,10],[14,3],[16,17],[33,8],[35,6],[35,10],[15,2],[17,5],[19,15],[16,18]].forEach(([x,y],i)=>{m.players[i].x=x;m.players[i].y=y;});m.ball={owner:4,x:35,y:6};return m;
}
function stationary(m){return {px:Float64Array.from(m.players.map(p=>p.x)),py:Float64Array.from(m.players.map(p=>p.y)),acts:m.players.map(p=>({tx:p.x,ty:p.y,ball:null})),oppDist:null,forced:-1};}
async function main(){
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
  run('carry');assert.equal(g.players[att].stunned,0);
 }
 // Tournament regulation 5v5: second pass to own keeper in one attack hands the ball over; mercy at 6 goals.
 {
  const g=F.Engine.createMatch({...config,cup:'on'});assert.equal(g.cup,true);
  const gk=g.players.findIndex(p=>p.team===0&&p.gk),c=g.players.findIndex(p=>p.team===0&&!p.gk);
  const pass=()=>{Object.assign(g.players[c],{x:8,y:10});Object.assign(g.players[gk],{x:2,y:10});g.ball={owner:c,x:8,y:10};g.restart=null;
   for(const p of g.players)if(p.team===1)p.x=Math.max(p.x,25);
   const w=F.Model.makeWorld(g),pl=F.Engine.prepare(g).plan;F.Engine.resolve(g,w,pl,{[c]:{tx:8,ty:10,ball:{kind:'pass',type:'ground',to:gk}}});return g.players[g.ball.owner].team;};
  assert.equal(pass(),0);assert.equal(pass(),1);assert.equal(g.restart.type,'free');
  g.score=[6,0];const ev=[];F.Engine.cupRules(g,F.Model.makeWorld(g),null,-1,ev,0);assert.equal(g.over,true);
  assert.equal(F.Engine.createMatch({...config,mode:'11v11',formation:Object.keys(F.FORMATIONS['11v11'])[0],cup:'on'}).cup,false);
 }
 console.log('PASS defence, combination grading, no stamina, scenarios, feint cooldowns, tournament regulation, API constraints/errors and deterministic matches');
}
main().catch(e=>{console.error(e);process.exit(1)});
