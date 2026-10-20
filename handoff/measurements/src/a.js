const fs=require("fs"),{DatabaseSync}=require("node:sqlite");
const P=process.env.CRATE_DB_PATH||"data/crate.sqlite";
if(!fs.existsSync(P)){console.error("No database at "+P+" - run this from ~/Crate. Nothing was created.");process.exit(1);}
const db=new DatabaseSync(P,{readOnly:true});
const CUT=process.argv[1]||"2026-10-12",FROM=process.argv[2]||"2026-09-28";
const T=(h,rows)=>{console.log("\n"+h);if(!rows.length){console.log("  (none)");return;}const k=Object.keys(rows[0]);const w=k.map(c=>Math.max(c.length,...rows.map(r=>String(r[c]).length)));const num=k.map(c=>typeof rows[0][c]==="number");console.log("  "+k.map((c,i)=>num[i]?c.padStart(w[i]):c.padEnd(w[i])).join(" "));for(const r of rows)console.log("  "+k.map((c,i)=>num[i]?String(r[c]).padStart(w[i]):String(r[c]).padEnd(w[i])).join(" "));};
const pc=(n,d)=>d?Math.round(100*n/d)+"%":"-";
const grown=new Set(db.prepare("SELECT deezer_artist_id d FROM expanded_artists").all().map(r=>r.d));
const rows=db.prepare("SELECT id,artist,analyzed_at a,preview_url pu,source s,artist_fans f,bpm,label,genres g,deezer_artist_id da FROM tracks WHERE analyzed_at>=? ORDER BY id").all(FROM);
const play=r=>!!(r.pu&&r.pu.length);
const org=r=>r.s==="reccobeats-audio"?"clip":r.s==="deezer-bpm"?"bpmOnly":r.s!=="reccobeats"?"other":grown.has(r.da)?"seedArt":"related";
const fan=r=>r.f==null?"fans?":r.f<5000?"<5k":r.f<=50000?"5-50k":">50k";
const tb=r=>r.bpm<100?"<100":r.bpm<115?"100-115":r.bpm<136?"115-135":r.bpm<151?"135-150":"150+";
const COLS=["seedArt","related","clip","bpmOnly","other","<5k","5-50k",">50k","fans?","<100","100-115","115-135","135-150","150+","lbl"];
const blank=()=>{const o={added:0,play:0};for(const c of COLS)o[c]=0;return o;};
const byDay={},per={before:blank(),after:blank()};
for(const r of rows){const d=r.a.slice(0,10);const o=byDay[d]=byDay[d]||blank();for(const x of [o,per[d<CUT?"before":"after"]]){x.added++;if(play(r)){x.play++;x[org(r)]++;x[fan(r)]++;x[tb(r)]++;if(r.label)x.lbl++;}}}
T("A1. TRACKS ARRIVING PER DAY since "+FROM+" (UTC day of analyzed_at). added = all rows; every other column counts PLAYABLE rows only. seedArt = artist was grown from; related = arrived only as someone else related artist; clip/bpmOnly = searched seeds with no key. lbl = has a label today",Object.keys(byDay).sort().map(d=>({day:d,...byDay[d]})));
T("A2. BEFORE vs ON/AFTER "+CUT+" (columns after play = share of playable arrivals)",["before","after"].map(k=>{const o=per[k];const r={period:k,added:o.added,play:o.play};for(const c of COLS)r[c]=pc(o[c],o.play);return r;}));
const gw={before:{},after:{}},lb={before:{},after:{}};
for(const r of rows){if(!play(r))continue;const k=r.a.slice(0,10)<CUT?"before":"after";for(const g of (r.g?r.g.split("|"):["(no genre)"]))gw[k][g]=(gw[k][g]||0)+1;const L=r.label||"(no label)";const e=lb[k][L]=lb[k][L]||{n:0,a:new Set()};e.n++;e.a.add(r.da==null?r.artist:r.da);}
const srt=(x,y)=>y[1]-x[1]||(x[0]<y[0]?-1:1);
const G=k=>Object.entries(gw[k]).sort(srt).slice(0,12).map(([g,n])=>g+" "+n+" ("+pc(n,per[k].play)+")");
const Lb=k=>Object.entries(lb[k]).map(([l,e])=>[l,e.n,e.a.size]).sort(srt).slice(0,12).map(([l,n,a])=>l+" "+n+"t/"+a+"a");
const side=(f)=>{const b=f("before"),a=f("after");return Array.from({length:Math.max(b.length,a.length)},(_,i)=>({rank:i+1,before:b[i]||"",after:a[i]||""}));};
T("A3. GENRE WORDS on playable arrivals (share of that period playable arrivals)",side(G));
T("A4. LABELS on playable arrivals (t = tracks, a = distinct artists; many t from 1 a = a self-release)",side(Lb));
T("A5. ARTISTS GROWN FROM, per day (only the LATEST growth of each artist is kept, so older days undercount)",db.prepare("SELECT substr(expanded_at,1,10) day,COUNT(*) n,group_concat(artist) names FROM expanded_artists WHERE expanded_at>=? GROUP BY day ORDER BY day").all(FROM).map(r=>({day:r.day,n:r.n,names:String(r.names).slice(0,70)})));
let mn="9999",bad=0;for(const r of db.prepare("SELECT analyzed_at a FROM tracks ORDER BY id DESC").all()){const d=r.a.slice(0,10);if(d>mn)bad++;else mn=d;}
console.log("\nA6. CHECK: "+bad+" rows carry a later arrival day than a newer row (re-analysed rows). Near 0 means the days above are real arrival days.\n");
