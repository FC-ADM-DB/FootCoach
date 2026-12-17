// ============ TERRAINS (T2) ============
// Terrains du club, divisibles en parties nommées (« Terrain A » → « A1 », « A2 »).
// Choix FACULTATIF d'un terrain pour un match à domicile ou un créneau d'annonce.
// Chevauchement = simple alerte : le coordinateur décide. Gestion : CQ et coordinateurs.
// Base : supabase/2026-12-17-T2-terrains.sql (terrains, terrain_conflits, terrain_id).
// Chargé après app.js, reseau.js et calendrier.js.

const terCache={};
async function terCharger(club,force){
  if(!club)return[];
  if(!force&&terCache[club])return terCache[club];
  const{data,error}=await sb.from('terrains').select('id,nom,parent_id,ordre').eq('club_id',club).order('ordre').order('nom');
  return terCache[club]=error?[]:(data||[]);
}
const terArbre=l=>l.filter(t=>!t.parent_id).flatMap(t=>[t,...l.filter(x=>x.parent_id===t.id)]);
function terNom(l,id){
  const t=(l||[]).find(x=>x.id===id);if(!t)return'';
  const p=t.parent_id&&l.find(x=>x.id===t.parent_id);
  return p?`${p.nom} › ${t.nom}`:t.nom;
}
const terOptions=(l,sel)=>`<option value="">— Sans terrain —</option>`+terArbre(l).map(t=>
  `<option value="${t.id}" ${t.id===sel?'selected':''}>${t.parent_id?'\u00a0\u00a0↳ ':''}${esc(terNom(l,t.id))}</option>`).join('');
const terClubEquipe=id=>(typeof teams!=='undefined'?teams:[]).find(t=>t.id===id)?.club_id||null;
const terFinMatch=(debut,half)=>new Date(debut.getTime()+(2*(half||30)+15)*60000);

// Alerte de chevauchement : renvoie true pour continuer
async function terAlerte(terrain,debut,fin,exMatch,exAnnonce){
  if(!terrain)return true;
  const{data,error}=await sb.rpc('terrain_conflits',{p_terrain:terrain,p_debut:debut.toISOString(),p_fin:fin.toISOString(),
    p_exclure_match:exMatch||null,p_exclure_annonce:exAnnonce||null});
  if(error||!data?.length)return true;
  const h=d=>new Date(d).toLocaleTimeString('fr-BE',{hour:'2-digit',minute:'2-digit'});
  const j=d=>new Date(d).toLocaleDateString('fr-BE',{weekday:'short',day:'numeric',month:'short'});
  const l=data.slice(0,4).map(c=>`• ${c.terrain} · ${j(c.debut)} ${h(c.debut)}–${h(c.fin)} · ${c.equipe} ${c.detail}`).join('\n');
  return askConfirm(`⚠️ Terrain déjà occupé sur ce créneau :\n${l}${data.length>4?'\n…':''}\n\nGarder ce terrain quand même ?`);
}

// ---------- Mon club : carte « Terrains » (CQ et coordinateurs)
async function terCarteClub(){
  const el=document.getElementById('club-content'),cid=typeof clubPageId!=='undefined'?clubPageId:null;
  if(!el||!cid||!isClubStaff(cid)||document.getElementById('ter-card'))return;
  const l=await terCharger(cid,true);
  el.insertAdjacentHTML('beforeend',`<div class="card" id="ter-card"><div class="club-sec">Terrains</div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px">Un terrain peut être divisé en parties (ex. deux demi-terrains pour le 8 contre 8). Un terrain et ses parties s'occupent mutuellement.</div>
    ${terArbre(l).map(t=>`<div class="ter-l${t.parent_id?' ter-part':''}">
      <input class="fi" value="${esc(t.nom)}" maxlength="60" aria-label="Nom du terrain" onchange="terRenommer('${t.id}',this.value)">
      ${t.parent_id?'':`<button class="bsec" onclick="terAjouter('${cid}','${t.id}')">+ Partie</button>`}
      <button class="bred" onclick="terSupprimer('${t.id}')" aria-label="Supprimer">✕</button></div>`).join('')||'<div style="font-size:13px;color:var(--text3);margin-bottom:8px">Aucun terrain pour l\'instant.</div>'}
    <div class="ter-l"><input class="fi" id="ter-nouveau" maxlength="60" placeholder="Nom du terrain (ex. Terrain A synthétique)">
      <button class="bp" onclick="terAjouter('${cid}')">Ajouter</button></div></div>`);
}
async function terAjouter(club,parent){
  const l=terCache[club]||[];
  let nom;
  if(parent){const p=l.find(t=>t.id===parent);const n=l.filter(t=>t.parent_id===parent).length+1;nom=`${p?.nom||'Partie'} ${n}`;}
  else{nom=(document.getElementById('ter-nouveau')?.value||'').trim();if(!nom)return showToast('Indique le nom du terrain','err');}
  const{error}=await sb.from('terrains').insert({club_id:club,nom,parent_id:parent||null,ordre:l.length});
  if(error)return showToast(error.message,'err');
  showToast(parent?'Partie ajoutée : renomme-la si besoin':'Terrain ajouté','ok');terRafraichir();
}
async function terRenommer(id,nom){
  nom=nom.trim();if(!nom)return showToast('Le nom ne peut pas être vide','err');
  const{error}=await sb.from('terrains').update({nom}).eq('id',id);
  if(error)return showToast(error.message,'err');
  showToast('Terrain renommé','ok');Object.keys(terCache).forEach(k=>delete terCache[k]);
}
async function terSupprimer(id){
  if(!await askConfirm('Supprimer ce terrain (et ses parties) ? Les matchs et créneaux qui l\'utilisent resteront, sans terrain.'))return;
  const{error}=await sb.from('terrains').delete().eq('id',id);
  if(error)return showToast(error.message,'err');
  showToast('Terrain supprimé','ok');terRafraichir();
}
function terRafraichir(){document.getElementById('ter-card')?.remove();Object.keys(terCache).forEach(k=>delete terCache[k]);terCarteClub();}
const terRenderClubPage=renderClubPage;
renderClubPage=async function(){await terRenderClubPage.apply(this,arguments);await terCarteClub();};

// ---------- Nouveau match : terrain facultatif (match à domicile)
async function terMajFormMatch(){
  const fg=document.getElementById('m-terrain-fg'),sel=document.getElementById('m-terrain');if(!fg||!sel)return;
  const l=await terCharger(CT?.club_id);
  sel.innerHTML=terOptions(l,'');
  fg.style.display=l.length&&document.getElementById('m-lieu').value==='domicile'?'':'none';
}
const terOpenMatchCreate=openMatchCreateModal;
openMatchCreateModal=function(){terOpenMatchCreate.apply(this,arguments);terMajFormMatch();};

// ---------- Fiche d'un match : voir / changer le terrain (encadrement, match à domicile)
async function terDetailMatch(){
  document.getElementById('det-terrain')?.remove();
  const m=typeof CM!=='undefined'?CM:null;if(!m||m.lieu!=='domicile')return;
  const l=await terCharger(CT?.club_id);if(!l.length||CM!==m)return;
  document.getElementById('det-sub')?.insertAdjacentHTML('afterend',`<div id="det-terrain" class="ter-det">📍
    <select class="sel" onchange="terChangerMatch(this)" ${m.statut==='termine'?'disabled':''}>${terOptions(l,m.terrain_id||'')}</select></div>`);
}
async function terChangerMatch(sel){
  const m=CM,v=sel.value||null;if(!m)return;
  const d=new Date(m.date);
  if(v&&!await terAlerte(v,d,terFinMatch(d,m.timeline_json?.halfDuration||HALF_MIN[CT?.format]),m.id)){sel.value=m.terrain_id||'';return;}
  const{error}=await sb.from('matches').update({terrain_id:v}).eq('id',m.id);
  if(error){sel.value=m.terrain_id||'';return showToast(error.message,'err');}
  m.terrain_id=v;showToast(v?'Terrain enregistré':'Terrain retiré','ok');
}
const terOpenMatchDetail=openMatchDetail;
openMatchDetail=function(){const r=terOpenMatchDetail.apply(this,arguments);terDetailMatch();return r;};

// ---------- Annonces : terrain facultatif par créneau (sauf annonce « chez eux » uniquement)
let anTerrains=[];
const terAnRender=anRenderCreneaux;
anRenderCreneaux=function(){
  terAnRender.apply(this,arguments);
  const club=terClubEquipe(anEdit?.team_id);
  if(!club)return;
  if(!terCache[club]){terCharger(club).then(()=>anRenderCreneaux());return;}
  anTerrains=terCache[club];
  if(!anTerrains.length||anEdit.lieu==='exterieur')return;
  document.querySelectorAll('#an-crs .an-cr').forEach((r,i)=>r.insertAdjacentHTML('beforeend',
    `<select class="sel an-ter" data-k="terrain" aria-label="Terrain">${terOptions(anTerrains,anCreneaux[i]?.terrain||'')}</select>`));
};
const terAnCollect=anCollect;
anCollect=function(){
  const avant=anCreneaux;terAnCollect.apply(this,arguments);
  const rows=[...document.querySelectorAll('#an-crs .an-cr')];
  if(!rows.length)return;
  anCreneaux.forEach((c,i)=>{const s=rows[i]?.querySelector('[data-k=terrain]');c.terrain=s?s.value||null:(avant[i]?.terrain||null);});
};

// ---------- Proposer un match (T3) : le club qui reçoit choisit son terrain (facultatif)
// Formulaires : #pr-ter-fg / #pr-terrain (création), #prc-ter-fg / #prc-terrain (contre-proposition).
const terClubDe=teamId=>(typeof rsTeam==='function'&&rsTeam(teamId)?.club_id)||terClubEquipe(teamId);
const terHtmlChamp=p=>`<div class="fg" id="${p}-ter-fg" style="display:none"><label class="fl">Terrain <span style="color:var(--text3);font-weight:400">(facultatif)</span></label><select class="sel" id="${p}-terrain"></select></div>`;
// Affiche le choix si « chez nous » et si le club a des terrains
async function terMajChamp(p,club,chezNous){
  const fg=document.getElementById(p+'-ter-fg'),sel=document.getElementById(p+'-terrain');if(!fg||!sel)return;
  const l=chezNous&&club?await terCharger(club):[];
  const garde=sel.value;sel.innerHTML=terOptions(l,garde);
  fg.style.display=l.length?'':'none';
}
const terValeur=p=>{const fg=document.getElementById(p+'-ter-fg');return fg&&fg.style.display!=='none'&&document.getElementById(p+'-terrain').value||null;};
// Alerte de chevauchement pour une date de proposition (jour + heure, durée selon le format)
function terAlerteProp(terrain,jour,heure,teamId){
  if(!terrain||!jour)return true;
  const d=new Date(`${jour}T${heure||'10:00'}`),t=(typeof rsTeam==='function'&&rsTeam(teamId))||teams.find(x=>x.id===teamId);
  return terAlerte(terrain,d,terFinMatch(d,HALF_MIN[t?.format]));
}
async function terEnregistrerProp(id,terrain){
  if(!id||!terrain)return;
  const{error}=await sb.rpc('proposition_terrain',{p_id:id,p_terrain:terrain});
  if(error)showToast('Proposition envoyée, mais terrain non enregistré : '+error.message.replace(/^.*?:\s*/,''),'err');
}
// Fiche d'une proposition : terrain visible des deux clubs, modifiable par le club qui reçoit
async function terDetailProp(p){
  const el=document.getElementById('pr-terrain-l');if(!el)return;
  const{data,error}=await sb.rpc('proposition_terrain_info',{p_id:p.id});
  if(error||prOuverte?.id!==p.id)return;
  const i=data?.[0]||{};
  if(i.modifiable){
    const club=terClubDe(p.cote==='annonceur'?p.equipe_annonceur_id:p.equipe_proposante_id),l=await terCharger(club);
    if(!l.length)return;
    el.innerHTML=`<div class="ter-det">📍 <select class="sel" onchange="terChangerProp(this)">${terOptions(l,i.terrain_id||'')}</select></div>`;
    el.dataset.v=i.terrain_id||'';
  }else if(i.terrain_nom)el.innerHTML=`<div class="rs-line">📍 Terrain : <b>${esc(i.terrain_nom)}</b></div>`;
}
async function terChangerProp(sel){
  const p=prOuverte,box=document.getElementById('pr-terrain-l'),v=sel.value||null;if(!p)return;
  if(v&&!await terAlerteProp(v,p.jour,fmtHeure(p.heure),p.cote==='annonceur'?p.equipe_annonceur_id:p.equipe_proposante_id)){sel.value=box.dataset.v;return;}
  const{error}=await sb.rpc('proposition_terrain',{p_id:p.id,p_terrain:v});
  if(error){sel.value=box.dataset.v;return showToast(error.message.replace(/^.*?:\s*/,''),'err');}
  box.dataset.v=v||'';showToast(v?'Terrain enregistré':'Terrain retiré','ok');
}
