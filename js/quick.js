/* MatchLab — manual tools. No turn submission, target selection or AI. */
(function(FC) {
  'use strict';
  const $=id=>document.getElementById(id);
  const groups=[
    ['С мячом',{
      ground:['Q','Пас низом'],through:['W','Разрез'],lofted:['E','Навес'],driven:['R','Прострел'],
      chip:['T','Короткий навес'],long:['Y','Заброс'],onetwo:['G','Стенка'],backheel:['B','Пяткой'],passFake:['N','Финт + пас'],
      shoot:['S','Удар'],carry:['L','Ведение'],knock:['F','Прокидка'],feint:['A','Финт корпусом'],
      roulette:['Z','Рулетка'],elastico:['X','Эластико'],rainbow:['C','Радуга'],longFeint:['V','Длинный финт']
    }],
    ['Без мяча',{
      press:['Q','Прессинг'],mark:['W','Опека'],contain:['E','Сдерживать'],lane:['T','Перекрыть пас'],
      slide:['R','Подкат'],dive:['F','Прыжок'],hold:['A','Стоять'],onetouch:['Z','В касание'],
      onetouchHigh:['X','В касание верхом'],touch:['C','Приём на ход'],volley:['V','С лёта'],dummy:['B','Пропустить'],flick:['G','Перебросить']
    }]
  ];
  const shirtKey=num=>num===10?'0':num===11?'-':String(num);
  const settings=()=>FC.Profile.settings();
  const enabled=()=>settings().quickKeys!==false;
  const group=has=>groups[has?0:1][1];
  const bindings=Object.assign({},...groups.map(g=>g[1]));
  const key=id=>settings().keys?.[id]||bindings[id]?.[0];
  const pass=id=>id==='passFake'?'feint':id;
  const defence=['press','mark','contain','lane'];
  const buttons={slide:'btnSlide',dive:'btnDive',hold:'btnHold',shoot:'btnShot'};
  function configure() {
    const box=$('quickConfig');
    box.innerHTML='<summary>Быстрое управление · клавиши</summary><p>Клавиша выбирает действие, мышь задаёт цель. Удерживайте колёсико над игроком для кругового меню. Отпустите в центре для отмены.</p>'+
      '<p>Выбор по номеру на футболке: 1–9 — №1–9, 0 — №10, минус — №11. Работает и на цифровом блоке. Alt — показать клавиши. Ё — к мячу. Tab / Shift+Tab — без приказа. ПКМ по игроку — снять приказ. Esc — отменить выбор. Пробел или Enter — подтвердить ход.</p>'+
      '<p>Для паса на ход тяните от адресата к точке. Для удара нажмите клавишу удара, затем при необходимости выберите тип цифрой и укажите прицел. Для смены клавиши нажмите на неё и введите букву. Совпадающие назначения поменяются местами. D и H заняты рисованием и просмотром хода.</p>';
    for(const [name,list] of groups) {
      const title=document.createElement('h4');title.textContent=name;box.append(title);
      const grid=document.createElement('div');grid.className='q-grid';box.append(grid);
      for(const [id,[,label]] of Object.entries(list)) {
        const b=document.createElement('button');b.textContent=label;
        const k=document.createElement('kbd');k.textContent=key(id);b.append(k);grid.append(b);
        b.onclick=()=>{k.textContent='…';b.focus();};
        b.onblur=()=>k.textContent=key(id);
        b.onkeydown=e=>{
          if(k.textContent!=='…')return;
          e.preventDefault();e.stopPropagation();
          if(e.code==='Escape'){b.blur();return;}
          if(!/^Key[A-Z]$/.test(e.code)||['KeyD','KeyH'].includes(e.code)||e.ctrlKey||e.altKey||e.metaKey)return;
          const val=e.code.slice(3),other=Object.keys(list).find(i=>key(i)===val);
          const map=settings().keys||={};
          if(other)map[other]=key(id);
          map[id]=val;FC.Profile.save();configure();
        };
      }
    }
    const reset=document.createElement('button');reset.textContent='Вернуть стандартные клавиши';
    reset.onclick=()=>{delete settings().keys;FC.Profile.save();configure();};box.append(reset);
  }

  FC.quickControls=function(ui,api) {
    const cv=$('pitch'),popup=$('passmenu');
    const {cu,team,mine,hasBall,select,hitPlayer,toast}=api;
    let pending=null,wheel=null,alt=false;
    const hint=document.createElement('div');hint.id='quickHint';hint.hidden=true;$('pitchwrap').append(hint);
    const live=()=>enabled()&&!ui.screen&&!ui.viewPrev&&ui.state==='play'&&!ui.drawOn&&ui.match&&ui.plan&&cu()>=0;
    const own=()=>ui.match.players.map((_,i)=>i).filter(mine);
    const actionButton=id=>buttons[id]?$(buttons[id]):$('actions').querySelector('[data-dt="'+id+'"],[data-rv="'+id+'"],[data-rvj="'+id+'"]');
    const isPass=id=>['ground','through','lofted','driven','chip','long','onetwo','backheel','passFake'].includes(id);
    const shots=()=>[...$('actions').querySelectorAll('[data-st]')];
    function clear() {
      pending=null;hint.hidden=true;
      wheel?.root.remove();wheel=null;
      if(alt){alt=false;ui.dirty=true;}
    }
    function arm(id,help) {
      pending={id,plan:ui.plan};hint.hidden=false;
      hint.textContent=bindings[id][1]+' · '+help+' · Esc';
    }
    function available(id) {
      if(cu()===api.forcedCarrier())return false;
      if(isPass(id))return hasBall()&&ui.match.lvl.arsenal.pass.includes(pass(id))&&ownTargets().some(j=>!api.passAvail(j,pass(id)));
      if(defence.includes(id))return !hasBall()&&ui.match.players.some((p,i)=>api.oppMenuOk(i)&&api.oppOptions(i).some(o=>o.id===id));
      const b=actionButton(id);return b&&!b.disabled;
    }
    function ownTargets(){return ui.match.players.map((_,i)=>i).filter(i=>i!==cu()&&ui.match.players[i].team===ui.match.userTeam);}
    function activate(id) {
      clear();
      const pm=isPass(id)?'[data-k="'+pass(id)+'"]':defence.includes(id)?'[data-o="'+id+'"]':null;
      if(pm&&!popup.classList.contains('hidden')) {
        const b=popup.querySelector(pm);
        if(b&&!b.disabled){b.click();return;}
        toast('Недоступно для выбранного игрока');return;
      }
      if(!available(id)){toast(bindings[id][1]+' — сейчас недоступно');return;}
      api.closePassMenu();
      if(isPass(id)||defence.includes(id)) {
        arm(id,isPass(id)?FC.PASS_TYPES[pass(id)].space?'Тяните от партнёра к цели':'Выберите партнёра':'Выберите соперника');return;
      }
      const b=actionButton(id);
      if(id==='shoot') {
        if(!shots().length)b.click();
        if(!shots().some(s=>!s.disabled)){toast('Нет доступных ударов');return;}
        arm(id,'Клик по воротам или цифра для типа удара');return;
      }
      if(b.dataset.dt && ui.plan.ball && ui.plan.ball.kind!=='dribble'){
        ui.plan.ball=null;ui.plan.move=null;ui.plan.shotOpen=false;
      }
      ui.plan.mode='idle';ui.plan.stay=false;
      if(id==='hold'){ui.plan.slide=ui.plan.dive=ui.plan.slideOut=false;}
      b.click();
    }
    function target(e,i,x,y) {
      if(!pending)return false;
      if(!live()||pending.plan!==ui.plan){clear();return false;}
      const {id}=pending;
      if(id==='shoot'){
        const b=shots().find(b=>!b.disabled&&b.dataset.st===(pending.type||ui.plan.shotType||'power'))||shots().find(b=>!b.disabled);
        if(!b){clear();return true;}
        clear();b.click();api.setAim(x,y);ui.drag={kind:'aim'};api.renderHint();return true;
      }
      if(isPass(id)) {
        if(!ownTargets().includes(i)){toast('Укажите партнёра');return true;}
        const k=pass(id),reason=api.passAvail(i,k);
        if(reason){toast(reason);return true;}
        clear();ui.plan.stay=false;api.choosePass(i,k);
        if(FC.PASS_TYPES[k].space) {
          // A click specifies the teammate's exact position. Dragging chooses space.
          api.setPassPoint(ui.match.players[i].x,ui.match.players[i].y);
          ui.drag={kind:'passpt',quick:true};
        }
        return true;
      }
      if(!api.oppMenuOk(i)){toast('Укажите соперника');return true;}
      const o=api.oppOptions(i).find(o=>o.id===id);
      if(!o){toast('Эта команда недоступна для выбранной цели');return true;}
      clear();api.assignOpponent(o);return true;
    }
    function labels() {
      if(!enabled())return;
      function tag(b,k){
        if(!b||!k||b.querySelector('kbd'))return;
        const el=document.createElement('kbd');el.textContent=k;el.className='q-key';b.append(el);
      }
      for(const id of Object.keys(group(hasBall()))) if(!isPass(id)&&!defence.includes(id)) tag(actionButton(id),key(id));
      for(const id of Object.keys(FC.RECV_TYPES))tag($('actions').querySelector('[data-rvj="'+id+'"]'),key(id));
      shots().forEach((b,i)=>tag(b,i+1));
      if(team()) $('actions').querySelectorAll('.pchip').forEach(b=>{
        const shortcut=shirtKey(ui.match.players[+b.dataset.sel].num);
        tag(b,shortcut);b.title+=' · Клавиша '+shortcut;
      });
      const tip=$('actions').querySelector('.ml-tip');
      if(tip){
        const note=document.createElement('small');note.className='q-legend';
        note.textContent=(hasBall()?['ground','through','lofted','driven']:['press','mark','contain']).map(id=>key(id)+' '+bindings[id][1]).join(' · ')+'  |  ◉ Меню';
        note.title='Зажмите колёсико мыши над игроком. Настройки → Быстрое управление';
        tip.append(note);
      }
    }
    function popupKeys() {
      if(!enabled())return;
      for(const b of popup.querySelectorAll('[data-k],[data-o]')){
        const k=key(b.dataset.o||(b.dataset.k==='feint'?'passFake':b.dataset.k));
        if(k){const badge=document.createElement('kbd');badge.textContent=k;b.querySelector('span').prepend(badge,' ');}
      }
    }
    function keyboard(e) {
      if(!live()||e.ctrlKey||e.metaKey||e.isComposing)return false;
      const code=e.code;
      if(e.key==='Alt'&&team()){alt=true;ui.dirty=true;return true;}
      if(e.altKey)return false;
      if(code==='Escape'&&(pending||wheel)){clear();return true;}
      if(ui.mark||wheel||ui.drag||ui.pending)return code==='Space'||code==='Enter';
      if((pending||(ui.plan.mode==='recv'&&ui.plan.recvPick&&!ui.plan.recv))&&['Space','Enter','NumpadEnter'].includes(code)){toast('Сначала укажите цель или нажмите Esc');return true;}
      const digit=/^(Digit|Numpad)[0-9]$/.test(code)?code.slice(-1):'';
      const shortcut=code==='Minus'||code==='NumpadSubtract'?'-':digit;
      if(shortcut&&pending?.id==='shoot'){
        const b=shots()[Number(digit)-1];
        if(!b||b.disabled){toast('Этот удар недоступен');return true;}
        pending.type=b.dataset.st;hint.textContent=FC.SHOT_TYPES[pending.type].name+' · Укажите цель · Esc';return true;
      }
      if(team()&&(shortcut||code==='Backquote'||code==='Tab')){
        const all=own();
        let i=code==='Backquote'?ui.match.ball.owner:all.find(j=>shirtKey(ui.match.players[j].num)===shortcut);
        if(code==='Tab'){
          const k=all.indexOf(cu()),dir=e.shiftKey?-1:1;
          const next=all.map((_,n)=>all[(k+dir*(n+1)+all.length)%all.length]);
          i=next.find(j=>j!==cu()&&!api.hasOrder(j)&&j!==api.forcedCarrier())??next[0];
        }
        if(i!=null&&mine(i)){clear();select(i);}else toast('Игрок недоступен');
        return true;
      }
      const id=Object.keys(group(hasBall())).find(id=>code==='Key'+key(id));
      if(!id)return false;
      if(!e.repeat)activate(id);
      return true;
    }

    function startWheel(e) {
      if(e.button!==1||!live()||ui.drag||ui.pending)return false;
      e.preventDefault();clear();api.closePassMenu();
      const i=hitPlayer(e.offsetX,e.offsetY);
      if(team()&&mine(i))select(i);
      const list=(hasBall()?['ground','through','lofted','driven','shoot','knock','feint','roulette']:
        ['press','mark','contain','lane','slide','dive','hold','onetouch','onetouchHigh','touch']).filter(available);
      if(!list.length){toast('Нет доступных действий');return true;}
      const root=document.createElement('div');root.id='qWheel';
      const x=Math.max(150,Math.min(innerWidth-150,e.clientX)),y=Math.max(130,Math.min(innerHeight-130,e.clientY));
      root.style.left=x+'px';root.style.top=y+'px';
      const center=document.createElement('strong');center.textContent='№'+ui.match.players[cu()].num;root.append(center);
      const nodes=list.map((id,j)=>{
        const item=document.createElement('span'),a=j*2*Math.PI/list.length;
        item.style.left=Math.sin(a)*106+'px';item.style.top=-Math.cos(a)*96+'px';
        item.textContent=bindings[id][1];root.append(item);return item;
      });
      document.body.append(root);
      wheel={root,nodes,list,x,y,index:-1,pointer:e.pointerId};
      cv.setPointerCapture(e.pointerId);return true;
    }
    function wheelMove(e) {
      if(!wheel||e.pointerId!==wheel.pointer)return false;
      const {x,y,list,nodes}=wheel,dx=e.clientX-x,dy=e.clientY-y,n=list.length;
      wheel.index=Math.hypot(dx,dy)<28?-1:(Math.round(Math.atan2(dx,-dy)*n/(Math.PI*2))+n)%n;
      nodes.forEach((node,j)=>node.classList.toggle('active',j===wheel.index));return true;
    }
    function wheelEnd(e) {
      if(!wheel||e.pointerId!==wheel.pointer)return false;
      const id=wheel.list[wheel.index];clear();
      if(id&&e.type==='pointerup'&&live())activate(id);
      return true;
    }
    function overlay(R,x,y) {
      if(!alt||!live()||!team())return;
      const g=R.ctx;g.save();g.font='bold 14px sans-serif';g.textAlign='center';g.textBaseline='middle';
      own().forEach(i=>{
        const X=R.X(x[i]),Y=R.Y(y[i]);
        g.fillStyle='#102b30';g.beginPath();g.arc(X,Y,13,0,Math.PI*2);g.fill();
        g.strokeStyle='#ccf875';g.lineWidth=2;g.stroke();g.fillStyle='#ccf875';g.fillText(shirtKey(ui.match.players[i].num),X,Y);
      });g.restore();
    }
    window.addEventListener('keyup',e=>{if(e.key==='Alt'){alt=false;ui.dirty=true;}});
    window.addEventListener('blur',clear);
    document.addEventListener('pointerdown',e=>{if(e.target!==cv)clear();},true);
    cv.addEventListener('auxclick',e=>{if(e.button===1&&live())e.preventDefault();});
    return {clear,configure,keyboard,labels,popupKeys,startWheel,wheelMove,wheelEnd,target,overlay,
      active:()=>!!pending||!!wheel, enabled, live,key};
  };
})(window.FC);
