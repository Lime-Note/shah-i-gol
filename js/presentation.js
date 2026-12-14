/* MatchLab · Presentation only. Match state stays in the engine. */
(function (FC) {
  'use strict';
  const $ = id => document.getElementById(id);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const view = FC.Presentation = {};
  const lessons = [
    ['Пас', 'Выберите игрока с мячом, затем партнёра и тип передачи. Нажмите «Сделать ход».', 'M52 112 L237 48', 'M237 48h0', 'M52 112h0'],
    ['Забег', 'В режиме тренера потяните от партнёра в свободную зону. Пас в ноги пойдёт туда, где он окажется.', 'M52 112 L242 112', 'M237 48L242 112', 'M52 112h0'],
    ['Ведение', 'Выберите вид дриблинга и потяните от владельца мяча в пределах круга. Для удара откройте «Удар».', 'M52 112 L134 89', 'M237 48h0', 'M52 112 L134 89'],
    ['Защита', 'Выберите защитника и нажмите на соперника с мячом. «Сдерживать» помогает закрыть путь к воротам.', 'M158 56h0', 'M237 48h0', 'M52 112 L110 63']
  ];
  view.guide = function () {
    const box = $('mlGuide');
    let index = 0, paused = false;
    function show(i) {
      index = i;
      const [, copy, ball, mate, actor] = lessons[i];
      $('mlCopy').textContent = copy;
      box.querySelectorAll('[data-lesson]').forEach((b,k) => b.setAttribute('aria-pressed', String(i === k)));
      const still = path => paused || reduced.matches || path.endsWith('h0');
      const move = path => still(path) ? '' :
        '<animateMotion dur="3.6s" repeatCount="indefinite" calcMode="linear" keyTimes="0;0.2;0.73;1" keyPoints="0;0;1;1" path="'+path+'"/>';
      const chip = (path, number, x, y) => '<g '+(still(path) ? 'transform="translate('+x+' '+y+')"':'')+'>'+move(path)+'<circle r="13" fill="#fff"/><text y="4" text-anchor="middle" fill="#092b2b" font-size="12" font-weight="800">'+number+'</text></g>';
      $('mlMoves').innerHTML = '<path d="'+(i===3?actor:ball)+'" stroke="#dcff77" stroke-dasharray="5 4" stroke-width="2"/>'+
        (i===1?'<path d="'+mate+'" stroke="white" stroke-dasharray="3 4" stroke-width="2"/>':'')+
        chip(actor,7,52,112)+chip(mate,9,237,48)+
        '<g '+(still(ball) ? 'transform="translate('+(i===3?'158 56':'52 112')+')"':'')+'>'+move(ball)+'<circle cx="12" cy="8" r="6" fill="#dcff77" stroke="#0a2226" stroke-width="2"/></g>';
      $('mlPause').hidden = reduced.matches;
      $('mlPause').textContent = paused ? 'Воспроизвести' : 'Пауза';
    }
    $('mlLearn').onclick = () => { box.scrollIntoView({block:'nearest'}); box.querySelector('[aria-pressed=true]').focus({preventScroll:true}); };
    lessons.forEach(([name],i) => {
      const b = document.createElement('button');
      b.dataset.lesson = i; b.textContent = name; b.onclick = () => show(i);
      $('mlLessons').append(b);
    });
    $('mlPause').onclick = () => { paused = !paused; show(index); };
    reduced.addEventListener('change', () => show(index));
    show(0);
  };

  const expanded = new Set([0]);
  view.setup = function (root) {
    const sections = [...root.querySelectorAll('.setup-sec')];
    const intro = sections[0]?.querySelector('p');
    const groups = [
      ['Кем играть', ['control','mode']],
      ['Соперник и сценарий', ['level','scenario','oppStyle']],
      ['Команда и правила', ['formation','idle','rules','length']]
    ];
    groups.forEach(([title,keys],i) => {
      const list = keys.map(k=>sections.find(s=>s.querySelector('[data-g="'+k+'"]'))).filter(Boolean);
      const group = document.createElement('details'), head = document.createElement('summary');
      group.className = 'ml-group';
      group.open = expanded.has(i);
      group.ontoggle = () => { if(group.isConnected) group.open ? expanded.add(i) : expanded.delete(i); };
      const label = document.createElement('small');
      label.textContent = list.map(s=>s.querySelector('.sel .t')?.textContent.trim()).filter(Boolean).join('  ·  ');
      head.append(title,label); group.append(head,...list); root.append(group);
    });
    if(intro) {
      const more = document.createElement('details');
      more.innerHTML = '<summary>Как рассчитывается результат хода?</summary>';
      more.append(intro); root.append(more);
    }
    root.querySelectorAll('.opt').forEach(b=>b.setAttribute('aria-pressed',String(b.classList.contains('sel'))));
  };

  view.actions = function (ui,i,only,select) {
    const m=ui.match, p=ui.plan, b=p?.ball, c=m.ball.owner, root=$('actions');
    if(ui.state!=='play' || ui.viewPrev || !p) return;
    const owner=m.players[c], player=m.players[i];
    const mine=owner?.team===m.userTeam;
    const n=j=>'№'+m.players[j]?.num;
    const name=b?.kind==='pass' ? FC.PASS_TYPES[b.type].name+' → '+n(b.to)
      : b?.kind==='shot' ? FC.SHOT_TYPES[b.type].name
      : b?.kind==='dribble' ? FC.DRIBBLE_TYPES[b.dtype].name
      : p.dive ? 'Прыжок' : p.slide ? 'Подкат' : p.stay ? 'На месте' : p.move ? 'Забег' : '';
    let hint = !player ? 'Выберите своего игрока.'
      : p.mode==='recv' && p.recvPick ? (FC.RECV_TYPES[p.recvPick].pick==='mate'?'Укажите партнёра для передачи.':FC.RECV_TYPES[p.recvPick].desc)
      : p.mode==='aimShot' ? 'Укажите точку в воротах. Потяните от игрока для ведения перед ударом.'
      : p.mode==='pickPassPoint' ? 'Укажите точку, куда должен прийти мяч.'
      : (p.dive||p.slide)&&!p.move ? 'Потяните от игрока в сторону '+(p.dive?'прыжка.':'подката.')
      : name ? 'Проверьте стрелки и нажмите «Сделать ход».'
      : c===i && only ? 'Сначала нажмите на партнёра и выберите пас.'
      : c===i ? 'Нажмите на партнёра для паса или потяните от игрока для ведения.'
      : !owner ? 'Потяните от игрока к свободному мячу.'
      : mine ? 'Потяните от игрока в свободную зону.'
      : 'Нажмите на соперника для опеки или прессинга.';
    const tip=document.createElement('div');
    tip.className='ml-tip'; tip.setAttribute('role','status');
    const title=document.createElement('strong');
    title.textContent=(player?n(i)+' · '+FC.ROLES[player.role].name:'Команда')+(name?' · '+name:'');
    tip.append(title,hint);
    if(mine && c!==i && m.control==='team') {
      const back=document.createElement('button');
      back.textContent='К мячу · '+n(c); back.onclick=()=>select(c); tip.append(back);
    }
    root.prepend(tip);
    const chips=root.querySelector('.pchips');
    if(chips) tip.after(chips);
    for(const b of root.querySelectorAll('[data-dt],[data-st],[data-rv],[data-rvj],.pchip')) {
      b.setAttribute('aria-pressed',String(b.matches('.sel,.on')));
    }
  };

  // Draw only the action recorded for this player. No position or packet writes.
  view.motion = function (ui,R,a,t,x,y,pos) {
    if(reduced.matches || !pos || t<=0 || t>=1) return;
    const turn=ui.lastTurn, c=turn?.before?.ball?.owner;
    const orders=turn?.team ? {...turn.other,...turn.orders} : {[ui.match.userIdx]:turn?.ua};
    const ball=orders[c]?.ball || ui.anim?.act, g=R.ctx, r=R.pr;
    const pulse=Math.sin(Math.PI*t);
    g.save();
    for(const [key,order] of Object.entries(orders)) {
      if(!order?.slide && !order?.dive) continue;
      const i=+key, dx=R.X(x[i])-R.X(a.from.x[i]), dy=R.Y(y[i])-R.Y(a.from.y[i]);
      if(Math.hypot(dx,dy)<1) continue;
      g.save(); g.translate(R.X(x[i]),R.Y(y[i])); g.rotate(Math.atan2(dy,dx));
      g.globalAlpha=pulse; g.lineCap='round';
      g.strokeStyle=order.dive?'#9aeaff':'#ffd699'; g.lineWidth=r*.32;
      for(const sign of [-1,1]) {
        g.beginPath(); g.moveTo(-r*.45,sign*r*.56);
        g.lineTo(order.dive?r*1.6:-r*2.2,sign*r*(order.dive ? .85 : .44)); g.stroke();
      }
      g.restore();
    }
    const attached=a.ball.length===2 && a.ball.every(k=>k.att===c);
    if(attached && c>=0 && ball?.kind==='dribble') {
      const dx=a.to.x[c]-a.from.x[c],dy=a.to.y[c]-a.from.y[c],len=Math.hypot(dx,dy);
      if(len>0) {
        const unit=r/R.s, phase=2*Math.PI*t;
        let forward=0,side=0;
        switch(ball.dtype) {
          case 'rainbow': pos.lift=unit*3.4*4*t*(1-t); break;
          case 'knock': forward=Math.min(len*(1-t),unit*2.4*pulse); break;
          case 'roulette': forward=unit*pulse*Math.cos(phase); side=unit*pulse*Math.sin(phase); break;
          case 'elastico': side=unit*1.6*pulse*Math.sin(phase); break;
          case 'feint': side=-unit*1.35*pulse; break;
          default: side=unit*.4*pulse*Math.sin(phase*2);
        }
        pos.x+=(dx*forward-dy*side)/len; pos.y+=(dy*forward+dx*side)/len;
      }
    }
    // Contact rings at the kick, second touch, rebound and landing.
    for(const k of a.ball) {
      const age=(t-k.t)*5;
      if(age<0 || age>=1 || k.att!=null) continue;
      g.globalAlpha=(1-age)*.85; g.strokeStyle=ball?.kind==='shot'?'#ffcd70':'#ccffec';
      g.lineWidth=2; g.beginPath(); g.arc(R.X(k.x),R.Y(k.y),r*(.7+age*1.65),0,Math.PI*2); g.stroke();
    }
    g.restore();
  };
  view.spin = function(R,ball,t) {
    if(reduced.matches || !t || ball.lift>0) return;
    const x=R.X(ball.x),y=R.Y(ball.y)-(ball.lift||0)*R.s;
    R.ctx.translate(x,y); R.ctx.rotate(t*Math.PI*4); R.ctx.translate(-x,-y);
  };
})(window.FC);
