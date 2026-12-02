importScripts('core.js','tactics.js','model.js','evalfn.js','rules.js','ai.js','engine.js');
self.onmessage=function(event){
  const {id,match}=event.data;
  try{
    match.rng=FC.rng(match.seed||1);
    const result=FC.Engine.prepare(match);
    self.postMessage({id,plan:result.plan});
  }catch(error){self.postMessage({id,error:'Search failed'});}
};
