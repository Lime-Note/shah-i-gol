/* Coach combination planner. Preview projects own orders, never hidden AI moves. */
(function(G){
  'use strict';
  const FC=G.FC, C=FC.Combos={maxPhases:4};
  C.copy=x=>JSON.parse(JSON.stringify(x));
  C.preview=function(match,input){
    const next=Object.assign({},match,{players:match.players.map(p=>Object.assign({},p,{down:0})),ball:Object.assign({},match.ball),restart:null});
    const W=FC.Model.makeWorld(match),px=Float64Array.from(match.players.map(p=>p.x)),py=Float64Array.from(match.players.map(p=>p.y));
    const c=match.ball.owner, orders=C.copy(input);
    for(const k of Object.keys(orders)){
      const i=+k;if(!match.ctrl[i])continue;
      const p=FC.Engine.clampOrder(W,i,px,py,orders[i],i===c);
      next.players[i].x=p[0];next.players[i].y=p[1];next.players[i].down=orders[i].slide?1:0;
    }
    const a=orders[c]&&orders[c].ball;
    if(a&&a.kind==='pass'){
      let receiver=next.players[a.to];
      if(!receiver||receiver.team!==match.userTeam)throw Error('Выберите партнёра для паса');
      if(a.qx!=null){const p=FC.AI.clampTo(W,a.to,px,py,a.qx,a.qy,FC.AI.radius(W,a.to));receiver.x=p[0];receiver.y=p[1];}
      if(a.free&&Math.hypot(receiver.x-a.qx,receiver.y-a.qy)>W.m.ctrlR){next.ball={owner:-1,x:a.qx,y:a.qy};return next;}
      let owner=a.to, loft=!!FC.PASS_TYPES[a.type]?.loft;
      const seen=new Set();
      let recv=orders[owner]?.recv;
      while((recv?.type==='onetouch'||recv?.type==='onetouchHigh') && recv.to!=null && !seen.has(owner)){
        seen.add(owner);
        loft=loft || recv.type==='onetouchHigh';
        owner=recv.to;
        receiver=next.players[owner];
        if(!receiver||receiver.team!==match.userTeam)throw Error('Выберите партнёра для паса в касание');
        const follow=orders[owner]?.recv;
        recv=!seen.has(owner) && (follow?.type==='onetouch'||follow?.type==='onetouchHigh') ? follow : null;
      }
      if(recv){
        if(recv.type==='dummy' && recv.to!=null) {
            const dx=receiver.x-px[c],dy=receiver.y-py[c],l=Math.hypot(dx,dy)||1;
            const target=next.players[recv.to],vx=target.x-receiver.x,vy=target.y-receiver.y;
            if((vx*dx+vy*dy)/((Math.hypot(vx,vy)||1)*l)>=0.55)owner=recv.to;
        } else {
          if (recv.type==='onetouch'||recv.type==='onetouchHigh') {
            const high=recv.type==='onetouchHigh'||loft;
            const max=FC.passRange(W.m,FC.PASS_TYPES[high?'firstLoft':'first']);
            const dx=recv.qx!=null?recv.qx-receiver.x:recv.dx,dy=recv.qy!=null?recv.qy-receiver.y:recv.dy;
            const scale=Math.min(1,max/(Math.hypot(dx,dy)||1));
            const x=FC.M.clamp(receiver.x+dx*scale,0,W.L),y=FC.M.clamp(receiver.y+dy*scale,0,W.Wd);
            next.ball={owner:-1,x,y};
            return next;
          }
          const radius=W.m.dribR*(recv.type==='dummy'?0.9:0.6);
          let dx=recv.dx||0,dy=recv.dy||0;
          if(recv.type==='dummy') {
            const l=FC.M.clamp(Math.hypot(dx,dy),1,radius),vx=receiver.x-px[c],vy=receiver.y-py[c],d=Math.hypot(vx,vy)||1;
            dx=vx/d*l;dy=vy/d*l;
          }
          const length=Math.hypot(dx,dy);
          if(length>radius){dx*=radius/length;dy*=radius/length;}
          if(length>=0.3){receiver.x=FC.M.clamp(receiver.x+dx,0.5,W.L-0.5);receiver.y=FC.M.clamp(receiver.y+dy,0.5,W.Wd-0.5);}
        }
      }
      if(owner>=0)next.ball={owner,x:next.players[owner].x,y:next.players[owner].y};
    }else if(a&&a.kind==='shot'){
      throw Error('Удар завершает комбинацию — нажмите «Сохранить комбинацию»');
    }else if(c>=0)next.ball={owner:c,x:next.players[c].x,y:next.players[c].y};
    return next;
  };
  C.canContinue=function(match,phase){
    if(match.over||match.restart)return false;
    return match.ball.owner===phase.owner&&match.ball.owner>=0&&!!match.ctrl[match.ball.owner];
  };
})(typeof window!=='undefined'?window:globalThis);
