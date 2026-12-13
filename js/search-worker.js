// та же версия файлов, что и у страницы (?v=…), чтобы не взять старые из кэша
importScripts(...['core.js','tactics.js','model.js','evalfn.js','rules.js','ai.js','engine.js'].map((f)=>f+self.location.search));
self.onmessage=function(event){
  const {id,match}=event.data;
  try{
    match.rng=FC.rng(match.seed||1);
    const result=FC.Engine.prepare(match);
    self.postMessage({id,plan:result.plan});
  }catch(error){self.postMessage({id,error:'Search failed'});}
};
