// Pulls named top-level functions/consts out of burnwindow.html and evaluates them in a sandbox.
const fs=require('fs'), vm=require('vm');
const SRC=fs.readFileSync(process.env.BW||require('path').join(__dirname,'..','burnwindow.html'),'utf8');
function grab(name){
  const re=new RegExp('\\n(async )?function '+name+'\\s*\\(|\\nconst '+name+'\\s*=');
  const m=re.exec(SRC); if(!m) throw new Error('not found: '+name);
  const isFn=!m[0].includes('const ');
  let i;
  if(isFn){ const r=/\)\s*\{/g; r.lastIndex=m.index; const mm=r.exec(SRC); i=mm.index+mm[0].length-1; }
  else{
    const semi=SRC.indexOf(';',m.index), brace=SRC.indexOf('{',m.index);
    if(brace<0||semi<brace) return SRC.slice(m.index,semi+1);
    i=brace;
  }
  let depth=0,j=i;
  for(;j<SRC.length;j++){ if(SRC[j]==='{')depth++; else if(SRC[j]==='}'){ if(--depth===0)break; } }
  let end=j+1; if(SRC[end]===';')end++;
  return SRC.slice(m.index,end);
}
function load(names, now){
  const store={};
  const RealDate=Date;
  class FakeDate extends RealDate{constructor(...a){ if(a.length===0) super(ctx.__now??RealDate.now()); else super(...a);} static now(){return ctx.__now??RealDate.now();}}
  const ctx={Math,JSON,console,parseFloat,parseInt,isNaN,Number,String,Array,Object,Set,Error,Promise,encodeURIComponent,setTimeout,clearTimeout,
    fetch:globalThis.fetch,AbortController,Date:FakeDate,__now:now,
    localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}},__store:store};
  vm.createContext(ctx);
  vm.runInContext(names.map(grab).join('\n')+'\n;this.__exports={'+names.join(',')+'};',ctx);
  return Object.assign(ctx.__exports,{__ctx:ctx});
}
module.exports={load,grab,SRC};
