(function(G){
  'use strict';
  const F=G.FC,L=F.LocalSearch={};
  const workerURL=typeof document!=='undefined'?new URL('search-worker.js'+new URL(document.currentScript.src).search,document.currentScript.src):null;
  let worker=null,serial=0;
  L.prepare=async function(match){
    if(!workerURL||typeof Worker==='undefined'||G.location?.protocol==='file:')return F.Engine.prepare(match);
    let active;
    try{
      // One worker per turn also prevents stale results after restarting a match.
      active=new Worker(workerURL);worker=active;
      const clean=JSON.parse(JSON.stringify({...match,history:[],rng:undefined})),id=++serial;
      const plan=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Search timeout')),30000);
        active.onmessage=event=>{if(event.data.id!==id)return;clearTimeout(timer);event.data.error?reject(Error(event.data.error)):resolve(event.data.plan);};
        active.onerror=()=>{clearTimeout(timer);reject(Error('Worker unavailable'));};
        active.postMessage({id,match:clean});
      });
      return {W:F.Model.makeWorld(match),plan};
    }catch(error){return F.Engine.prepare(match);}
    finally{if(active)active.terminate();if(worker===active)worker=null;}
  };
})(typeof window!=='undefined'?window:globalThis);
