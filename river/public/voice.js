'use strict';
// Dialogue is rendered offline in Sichuanese. One local audio sprite keeps the
// same pronunciation across platforms and avoids sending game data to a TTS API.
const voices=(()=>{
 const times={"rush": [0.156, 2.25179], "doubt": [2.48779, 2.69779], "quiz": [5.26558, 6.24404], "options": [11.58962, 2.43454], "offer": [14.10417, 2.47192], "withdraw": [16.65608, 2.90958], "claim": [19.64567, 2.66546], "trust": [22.39112, 1.10325], "right": [23.57437, 1.85917], "wrong": [25.51354, 1.82275], "call": [27.41629, 0.80642], "raise": [28.30271, 0.954], "allin": [29.33671, 0.74454], "check": [30.16125, 0.60333], "fold": [30.84458, 1.43479], "see": [32.35938, 3.25446], "lock": [35.69383, 1.75133]};
 let context,buffer,load,serial=0,end=0;
 const playing=new Set();
 function mount(ctx){
  if(context!==ctx){stop();context=ctx;load=buffer=null}
  if(!load)load=fetch('/chuan.mp3').then(r=>{
   if(!r.ok)throw Error('audio');
   return r.arrayBuffer();
  }).then(b=>ctx.decodeAudioData(b)).then(b=>{buffer=b;return b}).catch(()=>{load=null});
 }
 function stop(){
  serial++;end=0;
  for(const item of playing){try{item.stop()}catch{}}
  playing.clear();
 }
 function play(names,interrupt=false){
  if(!sound||!names.length||document.hidden||!context)return;
  if(interrupt)stop();
  const id=serial;
  const schedule=()=>{
   if(!buffer||id!==serial||!sound||document.hidden||context.state!=='running')return;
   let start=Math.max(context.currentTime+.04,end);
   for(const name of names){
    if(!times[name])continue;
    const [offset,duration]=times[name],src=context.createBufferSource();
    src.buffer=buffer;
    const volume=context.createGain();
    volume.gain.value=.87;
    src.connect(volume).connect(context.destination);
    playing.add(src);
    src.onended=()=>playing.delete(src);
    src.start(start,offset,duration);
    start+=duration+.09;
   }
   end=start;
  };
  if(buffer)schedule();
  else if(interrupt||names.includes('lock'))load?.then(schedule);
 }
 function sample(key){
  const start=()=>play(key==='quiz'?['quiz','options']:[key],true);
  if(context?.state==='suspended')context.resume().then(start).catch(()=>{});
  else start();
 }
 function sync(events){
  if(!events.length)return;
  const specials=events.map(e=>e.kind).filter(k=>['offer','withdraw','trust','claim','rush','doubt','quiz','right','wrong','see','lock'].includes(k));
  if(specials.length){
   const follow=specials.length===1&&specials[0]==='lock';
   play(specials.flatMap(k=>k==='quiz'?['quiz','options']:[k]),!follow);
   return;
  }
  if(!buffer||end>context.currentTime)return;
  const e=events.at(-1);
  if(['fold','check','call','bet','raise','allin'].includes(e.kind))play([e.kind==='bet'?'raise':e.kind]);
 }
 document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
 return {mount,stop,sync,sample};
})();
