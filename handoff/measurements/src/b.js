const fs=require("fs"),{DatabaseSync}=require("node:sqlite");
const P=process.env.CRATE_DB_PATH||"data/crate.sqlite";
if(!fs.existsSync(P)){console.error("No database at "+P+" - run this from ~/Crate. Nothing was created.");process.exit(1);}
const db=new DatabaseSync(P,{readOnly:true});
const CUT=process.argv[1]||"2026-10-12",FROM=process.argv[2]||"2026-09-28";
const T=(h,rows)=>{console.log("\n"+h);if(!rows.length){console.log("  (none)");return;}const k=Object.keys(rows[0]);const w=k.map(c=>Math.max(c.length,...rows.map(r=>String(r[c]).length)));const num=k.map(c=>typeof rows[0][c]==="number");console.log("  "+k.map((c,i)=>num[i]?c.padStart(w[i]):c.padEnd(w[i])).join(" "));for(const r of rows)console.log("  "+k.map((c,i)=>num[i]?String(r[c]).padStart(w[i]):String(r[c]).padEnd(w[i])).join(" "));};
const pc=(n,d)=>d?Math.round(100*n/d)+"%":"-";
const rows=db.prepare("SELECT analyzed_at a,preview_url pu,label,genres g,release_checked_at rc,preview_checked_at pk FROM tracks").all();
const day={};const D=d=>day[d]=day[d]||{labelChecks:0,gotLabel:0,noLabel:0,gotGenre:0,onOld:0,onNew:0,previewChecks:0,relatedAsked:0,tagsAsked:0};
for(const r of rows){if(r.rc&&r.rc.slice(0,10)>=FROM){const o=D(r.rc.slice(0,10));o.labelChecks++;if(r.label)o.gotLabel++;else o.noLabel++;if(r.g)o.gotGenre++;if(r.a.slice(0,10)<CUT)o.onOld++;else o.onNew++;}if(r.pk&&r.pk.slice(0,10)>=FROM)D(r.pk.slice(0,10)).previewChecks++;}
for(const [t,c,f] of [["artist_related_checked","checked_at","relatedAsked"],["artist_tags","checked_at","tagsAsked"]]){try{for(const r of db.prepare("SELECT substr("+c+",1,10) d,COUNT(*) n FROM "+t+" WHERE "+c+">=? GROUP BY d").all(FROM))D(r.d)[f]=r.n;}catch(e){}}
T("B1. WHAT THE BACKGROUND JOBS CHANGED PER DAY since "+FROM+" (UTC). labelChecks = tracks whose label/genre lookup finished that day (gotLabel / noLabel); onOld/onNew = those tracks arrived before / on-or-after "+CUT+"; previewChecks = Deezer had no clip; relatedAsked / tagsAsked = artists looked up",Object.keys(day).sort().map(d=>({day:d,...day[d]})));
const play=rows.filter(r=>r.pu&&r.pu.length);const today=new Date().toISOString().slice(0,10);const cov=[];
for(let t=Date.parse(FROM+"T00:00:00Z");new Date(t).toISOString().slice(0,10)<=today;t+=86400000){const d=new Date(t).toISOString().slice(0,10);let n=0,l=0,g=0;for(const r of play){if(r.a.slice(0,10)>d)continue;n++;const done=r.rc&&r.rc.slice(0,10)<=d;if(done&&r.label)l++;if(done&&r.g)g++;}if(n)cov.push({day:d,playable:n,label:pc(l,n),genre:pc(g,n)});}
T("B2. LABEL AND GENRE COVERAGE AT THE END OF EACH DAY (playable tracks that existed that day; playable is judged as of today)",cov);
const gw={};for(const r of play)for(const w of (r.g?r.g.split("|"):["(no genre)"]))gw[w]=(gw[w]||0)+1;
T("B3. GENRE WORDS ACROSS ALL PLAYABLE TRACKS TODAY (a word on X% of tracks means the +0.6 shared-genre lift can fire on roughly X% x X% of all pairs)",Object.entries(gw).sort((x,y)=>y[1]-x[1]||(x[0]<y[0]?-1:1)).slice(0,10).map(([w,n])=>({word:w,tracks:n,share:pc(n,play.length)})));
console.log("");
