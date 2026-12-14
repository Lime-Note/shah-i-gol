(function(G){
  'use strict';
  const F=G.FC,R=F.RemoteAI={enabled:false,status:'Локальный ИИ',config:{endpoint:'https://api.openai.com/v1',model:''}};
  let secret='';
  R.configure=function(config,key){
    const u=new URL(config.endpoint);
    if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('Нужен HTTPS-адрес API без пароля и параметров');
    if(!String(config.model||'').trim())throw Error('Укажите модель');
    if(!String(key||'').trim())throw Error('Введите API-ключ');
    R.config={endpoint:u.href.replace(/\/$/,''),model:String(config.model).trim()};secret=String(key).trim();R.enabled=true;R.status='Внешний ИИ подключён';
  };
  R.disconnect=function(){secret='';R.enabled=false;R.status='Локальный ИИ';};
  R.request=async function(payload,fetcher=G.fetch){
    if(!R.enabled||!secret)throw Error('API не подключён');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
    try{
      const endpoint=R.config.endpoint.endsWith('/chat/completions')?R.config.endpoint:R.config.endpoint+'/chat/completions';
      const response=await fetcher(endpoint,{
        method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+secret},signal:controller.signal,
        redirect:'error',credentials:'omit',cache:'no-store',
        body:JSON.stringify({model:R.config.model,messages:[
          {role:'system',content:'You are the opponent coach in a deterministic simultaneous-turn football game. Use only the public position, never assume knowledge of unsubmitted user orders. Improve defence, support, passing lanes and combinations. You control only the opponent team. Choose actionId from provided legal ball actions if you own the ball. Give coordinated movements as absolute pitch coordinates. Moves are clamped to legal reach. Return only JSON: {"actionId":integer or null,"moves":[{"player":integer,"x":number,"y":number}]}. No prose.'},
          {role:'user',content:JSON.stringify(payload)}]})
      });
      if(!response.ok)throw Error('API HTTP '+response.status);
      const data=await response.json(),text=data.choices?.[0]?.message?.content;
      if(typeof text!=='string'||text.length>50000)throw Error('Неверный формат ответа API');
      return JSON.parse(text.trim().replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,''));
    }finally{clearTimeout(timer);}
  };
  R.apply=function(match,W,plan,choices,decision){
    const team=1-match.userTeam,c=match.ball.owner;
    if(!decision||!Array.isArray(decision.moves)||decision.moves.length>W.n)throw Error('ИИ вернул неверные приказы');
    let a=null;
    if(c>=0&&W.team[c]===team){
      if(!Number.isInteger(decision.actionId)||!choices[decision.actionId])throw Error('ИИ выбрал недоступное действие');
      a=choices[decision.actionId];
    }
    const acts=plan.acts.map(x=>Object.assign({},x));const seen=new Set();
    for(const move of decision.moves){
      const i=move.player;
      if(!Number.isInteger(i)||i<0||i>=W.n||W.team[i]!==team||seen.has(i)||!Number.isFinite(move.x)||!Number.isFinite(move.y))throw Error('Недопустимый приказ API');
      seen.add(i);
      if (W.gk[i] && i !== c) continue;
      const radius=F.AI.radius(W,i,i===c&&a&&(a.kind==='dribble'||a.kind==='hold'),i===c&&a&&(a.kind==='pass'||a.kind==='shot'),a?.dtype);
      const p=F.AI.clampTo(W,i,plan.px,plan.py,move.x,move.y,radius);
      acts[i].tx=p[0];acts[i].ty=p[1];
    }
    if(a){
      acts[c].ball=a;
      if(a.kind==='dribble'||a.kind==='hold'){acts[c].tx=a.tx;acts[c].ty=a.ty;}
      if(a.kind==='pass'&&a.qx!=null){const p=F.AI.clampTo(W,a.to,plan.px,plan.py,a.qx,a.qy,F.AI.radius(W,a.to));acts[a.to].tx=p[0];acts[a.to].ty=p[1];}
      plan.oppDist=[{act:a,p:1}];
    }
    plan.acts=acts;
  };
  R.enhance=async function(match,W,plan){
    if(!R.enabled)return plan;
    const c=match.ball.owner,team=1-match.userTeam,restart=match.restart?.type||null;
    const choices=c>=0&&W.team[c]===team?F.AI.tacticalOptions(match,W,plan.px,plan.py,plan.acts,c,restart,16,plan.acts[c].ball):[];
    const payload={pitch:{length:W.L,width:W.Wd},turn:match.turn,score:match.score,opponentTeam:team,attackDirection:team===0?'+x':'-x',ball:match.ball,restart,
      players:match.players.map((p,i)=>({id:i,team:p.team,role:p.role,x:p.x,y:p.y,stamina:p.stamina??100,reach:F.AI.radius(W,i,i===c)})),
      legalActions:choices.map((a,id)=>({id,...a})),baseline:plan.acts.map((a,i)=>W.team[i]===team?{player:i,x:a.tx,y:a.ty}:null).filter(Boolean)};
    R.status='Внешний ИИ думает…';
    try{const decision=await R.request(payload);R.apply(match,W,plan,choices,decision);R.status='Ход внешнего ИИ';}
    catch(e){R.status=e.name==='AbortError'?'API: время ожидания вышло, сыграл локальный ИИ':String(e.message).startsWith('API HTTP ')?e.message+' — сыграл локальный ИИ':'API недоступен или ответ некорректен — сыграл локальный ИИ';}
    return plan;
  };
})(typeof window!=='undefined'?window:globalThis);
