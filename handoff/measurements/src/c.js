const fs=require("fs"),{DatabaseSync}=require("node:sqlite");
const P=process.env.CRATE_DB_PATH||"data/crate.sqlite";
if(!fs.existsSync(P)){console.error("No database at "+P+" - run this from ~/Crate. Nothing was created.");process.exit(1);}
const db=new DatabaseSync(P,{readOnly:true});
const CUT=process.argv[1]||"2026-10-12",FROM=process.argv[2]||"2026-09-28";
const T=(h,rows)=>{console.log("\n"+h);if(!rows.length){console.log("  (none)");return;}const k=Object.keys(rows[0]);const w=k.map(c=>Math.max(c.length,...rows.map(r=>String(r[c]).length)));const num=k.map(c=>typeof rows[0][c]==="number");console.log("  "+k.map((c,i)=>num[i]?c.padStart(w[i]):c.padEnd(w[i])).join(" "));for(const r of rows)console.log("  "+k.map((c,i)=>num[i]?String(r[c]).padStart(w[i]):String(r[c]).padEnd(w[i])).join(" "));};
const pc=(n,d)=>d?Math.round(100*n/d)+"%":"-";
const dev=new Map(db.prepare("SELECT device_id,name,created_at FROM devices").all().map(r=>[r.device_id,r]));
const ev=db.prepare("SELECT device_id dv,event_type t,detail,created_at c FROM usage_events WHERE created_at>=? ORDER BY id").all(FROM);
const RS={"Tempo":"rTempo","Vibe":"rVibe","Genre / scene":"rGenre","Other":"rOther"};
const blank=()=>({people:new Set(),srch:0,uniq:new Set(),flag:0,undo:0,save:0,like:0,play:0,rTempo:0,rVibe:0,rGenre:0,rOther:0,unreg:0});
const day={},per={before:blank(),after:blank()},who={};
for(const e of ev){const d=e.c.slice(0,10);const o=day[d]=day[d]||blank();const p=per[d<CUT?"before":"after"];if(!dev.has(e.dv)){o.unreg++;p.unreg++;continue;}const u=who[e.dv]=who[e.dv]||{before:blank(),after:blank()};for(const x of [o,p,u[d<CUT?"before":"after"]]){x.people.add(e.dv);if(e.t==="search"){x.srch++;x.uniq.add(e.dv+"|"+d+"|"+String(e.detail||"").trim().toLowerCase());}else if(e.t==="dislike")x.flag++;else if(e.t==="undislike")x.undo++;else if(e.t==="save")x.save++;else if(e.t==="like")x.like++;else if(e.t==="play")x.play++;else if(e.t==="dislike_reason"){let r="";try{r=JSON.parse(e.detail).reason;}catch(err){}x[RS[r]||"rOther"]++;}}}
const out=(o)=>{const u=o.uniq.size,n=o.flag-o.undo;return {people:o.people.size,srch:o.srch,uniq:u,flag:o.flag,undo:o.undo,net:n,"net/uniq":u?(n/u).toFixed(2):"-",save:o.save,"save/uniq":u?(o.save/u).toFixed(2):"-",like:o.like,play:o.play,rTempo:o.rTempo,rVibe:o.rVibe,rGenre:o.rGenre,rOther:o.rOther,unreg:o.unreg};};
T("C1. TESTER ACTIVITY PER DAY since "+FROM+" (UTC, registered testers only). srch = every search call (includes load-more and priority re-runs); uniq = distinct tester+day+query; net = not-a-match flags minus undos; r* = reasons picked; unreg = events from unregistered ids, left out of every other column",Object.keys(day).sort().map(d=>({day:d,...out(day[d])})));
T("C2. BEFORE vs ON/AFTER "+CUT,["before","after"].map(k=>({period:k,...out(per[k])})));
T("C3. WHO (registered testers with any event since "+FROM+"; busiest after the cut first)",Object.entries(who).map(([id,w])=>{const b=out(w.before),a=out(w.after);return {name:String(dev.get(id).name).slice(0,16),joined:String(dev.get(id).created_at).slice(0,10),uniqBefore:b.uniq,netBefore:b.net,uniqAfter:a.uniq,netAfter:a.net,"net/uniqAfter":a["net/uniq"]};}).sort((x,y)=>y.uniqAfter-x.uniqAfter||y.netAfter-x.netAfter));
console.log("");
