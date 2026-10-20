const fs=require("fs"),{DatabaseSync}=require("node:sqlite");
const P=process.env.CRATE_DB_PATH||"data/crate.sqlite";
if(!fs.existsSync(P)){console.error("No database at "+P+" - run this from ~/Crate. Nothing was created.");process.exit(1);}
const db=new DatabaseSync(P,{readOnly:true});
const CUT=process.argv[1]||"2026-10-12",FROM=process.argv[2]||"2026-09-28";
const T=(h,rows)=>{console.log("\n"+h);if(!rows.length){console.log("  (none)");return;}const k=Object.keys(rows[0]);const w=k.map(c=>Math.max(c.length,...rows.map(r=>String(r[c]).length)));const num=k.map(c=>typeof rows[0][c]==="number");console.log("  "+k.map((c,i)=>num[i]?c.padStart(w[i]):c.padEnd(w[i])).join(" "));for(const r of rows)console.log("  "+k.map((c,i)=>num[i]?String(r[c]).padStart(w[i]):String(r[c]).padEnd(w[i])).join(" "));};
const pc=(n,d)=>d?Math.round(100*n/d)+"%":"-";
const SP={"\u00f8":"o","\u00e6":"ae","\u0153":"oe","\u00df":"ss","\u0142":"l","\u0111":"d","\u00f0":"d","\u00fe":"th","\u0131":"i"};
const norm=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[\u00f8\u00e6\u0153\u00df\u0142\u0111\u00f0\u00fe\u0131]/g,c=>SP[c]).replace(/&/g," and ").replace(/[^a-z0-9]+/g," ").trim();
const normT=s=>norm(String(s||"").replace(/[\(\[]\s*(original|extended|club)(\s+mix)?\s*[\)\]]/gi,""));
const TR=db.prepare("SELECT id,artist,title,artist_norm an,title_norm tn,bpm,pitch,source s,label,genres g,artist_fans f,deezer_artist_id da,analyzed_at a,release_checked_at rc,preview_url pu FROM tracks").all();
const byId=new Map(),byA=new Map(),byAT=new Map();
for(const t of TR){byId.set(t.id,t);const keys=new Set([t.an,...String(t.artist).split(/\s*,\s*/).map(norm)]);for(const k of keys){if(!k)continue;if(!byA.has(k))byA.set(k,[]);byA.get(k).push(t);}const at=String(t.artist).slice(0,60)+"\n"+String(t.title).slice(0,80);if(!byAT.has(at))byAT.set(at,[]);byAT.get(at).push(t);}
const RK={"reccobeats":3,"reccobeats-audio":2,"deezer-bpm":1};
const best=c=>c.sort((x,y)=>y.sc-x.sc||(RK[y.t.s]||0)-(RK[x.t.s]||0)||(y.t.pu?1:0)-(x.t.pu?1:0)||x.t.id-y.t.id)[0];
const RC=new Map();
const resolve=q=>{if(RC.has(q))return RC.get(q);const c=[];const parts=String(q).split(/\s+[-\u2013\u2014]\s+/);if(parts.length===2)for(const [a,t] of [[parts[0],parts[1]],[parts[1],parts[0]]])for(const x of (byA.get(norm(a))||[]))if(x.tn===normT(t))c.push({t:x,sc:3});if(!c.length){const w=norm(q).split(" ").filter(Boolean);for(let i=0;i<w.length;i++)for(let j=i+1;j<=w.length;j++){const L=byA.get(w.slice(i,j).join(" "));if(!L)continue;const rest=[...w.slice(0,i),...w.slice(j)];if(!rest.length)continue;for(const x of L){const tw=x.tn.split(" ");if(x.tn===rest.join(" "))c.push({t:x,sc:2});else if(rest.every(r=>tw.includes(r)))c.push({t:x,sc:1});}}}const r=c.length?best(c).t:null;RC.set(q,r);return r;};
const byArtTitle=(a,t)=>{const L=byAT.get(String(a).slice(0,60)+"\n"+String(t).slice(0,80));return L?best(L.map(x=>({t:x,sc:0}))).t:null;};
const fanB=f=>f==null?"fans?":f<5000?"<5k":f<=50000?"5-50k":">50k";
const linked=new Set();const rel=new Set();for(const r of db.prepare("SELECT artist_id a,related_id b FROM artist_related").all()){rel.add(r.a+"|"+r.b);rel.add(r.b+"|"+r.a);linked.add(r.a);linked.add(r.b);}
const dev=new Set(db.prepare("SELECT device_id FROM devices").all().map(r=>r.device_id));
const seen=new Set(),S=[];for(const e of db.prepare("SELECT device_id dv,detail q,created_at c FROM usage_events WHERE event_type=? AND created_at>=? ORDER BY id").all("search",FROM)){if(!dev.has(e.dv))continue;const k=e.dv+"|"+e.c.slice(0,10)+"|"+String(e.q||"").trim().toLowerCase();if(seen.has(k))continue;seen.add(k);S.push({...e,seed:resolve(e.q)});}
const blank=()=>({uniq:0,found:0,unresolved:0,reccobeats:0,clip:0,bpmOnly:0,keyless:0,fresh:0,seedLabel:0,seedLinks:0,"<5k":0,"5-50k":0,">50k":0,"fans?":0});
const day={},per={before:blank(),after:blank()},un={},kl={};
for(const s of S){const d=s.c.slice(0,10),k=d<CUT?"before":"after";const o=day[d]=day[d]||blank();for(const x of [o,per[k]]){x.uniq++;const t=s.seed;if(!t){x.unresolved++;continue;}x.found++;x[t.s==="reccobeats-audio"?"clip":t.s==="deezer-bpm"?"bpmOnly":"reccobeats"]++;if(t.pitch==null)x.keyless++;const ms=Date.parse(t.a)-Date.parse(s.c);if(ms>=0&&ms<=300000)x.fresh++;if(t.label)x.seedLabel++;if(t.da!=null&&linked.has(t.da))x.seedLinks++;x[fanB(t.f)]++;}if(k==="after"){const q=String(s.q||"").slice(0,50);if(!s.seed)un[q]=(un[q]||0)+1;else if(s.seed.pitch==null){const n=(s.seed.artist+" - "+s.seed.title).slice(0,50)+" ("+s.seed.s+")";kl[n]=(kl[n]||0)+1;}}}
T("E1. WHAT TESTERS SEARCHED FROM, per day since "+FROM+" (registered testers, one row per tester+day+query). found = the query resolves to a stored track (approximation of the app own lookup: exact words, no typo tolerance); clip / bpmOnly = seed has no key; fresh = seed was first analysed by that very search; seedLabel = seed has a label; seedLinks = seed artist has related-artist links (the +1.2 lift can fire); fan bands are the seed artist",Object.keys(day).sort().map(d=>({day:d,...day[d]})));
T("E2. BEFORE vs ON/AFTER "+CUT,["before","after"].map(k=>({period:k,...per[k]})));
const L=m=>Object.entries(m).sort((x,y)=>y[1]-x[1]||(x[0]<y[0]?-1:1)).slice(0,20).map(([q,n])=>({n,text:q}));
T("E3. ON/AFTER "+CUT+": queries that did not resolve to a stored track (artist-only searches, pick-lists, typos, not found), most frequent first",L(un));
T("E4. ON/AFTER "+CUT+": seeds with NO KEY (these rank on much weaker evidence)",L(kl));
console.log("");
