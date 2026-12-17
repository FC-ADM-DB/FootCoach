// Base Supabase : production, sauf sur le lien de démonstration (branche « demo » sur
// Vercel : foot-coach-git-demo-…) qui utilise la base de test FootLink (données
// fictives). Les deux clés sont des clés PUBLIQUES (la sécurité est dans la base).
const SB_DEMO=/^foot-coach-git-demo-/.test(location.hostname);
const SB_URL=SB_DEMO?'https://shdmzyfdzczhwibwnvdn.supabase.co':'https://oejcfjthamzgnudofcwi.supabase.co';
const SB_KEY=SB_DEMO?'sb_publishable_rXiHRcgsFm6TwzFapFckQA_shM52ilJ':'sb_publishable_nhiVzYaIgNOqYkWyjsz7CQ_pkYNMYBx';
const sb=supabase.createClient(SB_URL,SB_KEY);
// Lien « mot de passe oublié » ouvert : la session de récupération connecte la personne,
// il faut ENCORE lui faire choisir un nouveau mot de passe (sinon l'ancien reste valable
// et elle ne sait pas comment se reconnecter la fois suivante).
sb.auth.onAuthStateChange(ev=>{if(ev==='PASSWORD_RECOVERY')setTimeout(()=>openModal('modal-mdp'),300);});
if(SB_DEMO)document.addEventListener('DOMContentLoaded',()=>{const b=document.createElement('div');b.className='demo-banner';b.textContent='🧪 DÉMO — base de test, données fictives';document.body.appendChild(b);});

// STATE
let U=null,UP=null,teams=[],CT=null,players=[];
let matches=[],CM=null,mdMode=false,kioskMode=false;
let selColor_='#00d68f',selPoste=null,editPid=null;
let convs={},MP={},subLog=[],goals=[];
let chronoOn=false,chronoS=0,halfN=1,chronoIv=null,chronoStartedAt=null,halfDuration=30;
let matchListInterval=null,matchListTick=0,matchDetailInterval=null;
let sNous=0,sEux=0,goalAdv=false;
let isAdmin=false;
let pendingSync=false;   // true si le dernier saveState() n'a pas (encore) atteint Supabase
let lastSubSnapshot=null; // permet d'annuler le dernier remplacement (erreur de manipulation)
let halfTimePending=false; // vrai entre "Mi-temps" et le Start suivant : reset des temps différé
let initialBenchCount=0; // nb de remplaçants au coup d'envoi, figé (pas le nb courant qui varie)
let gkInRotation=false; // le gardien compte-t-il dans le calcul de cadence de rotation ?

const POSTES_MAP={'8v8':[{n:1,l:'Gardien'},{n:2,l:'Arr. droit'},{n:3,l:'Mil. C'},{n:5,l:'Arr. gauche'},{n:6,l:'Mil. C'},{n:7,l:'Att. droit'},{n:9,l:'Att. central'},{n:11,l:'Att. gauche'}],'5v5':[{n:1,l:'Gardien'},{n:2,l:'Déf. droit'},{n:3,l:'Déf. gauche'},{n:6,l:'Milieu'},{n:9,l:'Attaquant'}],
  '11v11':[{n:1,l:'Gardien'},{n:2,l:'Arr. droit'},{n:3,l:'Arr. gauche'},{n:4,l:'Déf. central'},{n:5,l:'Déf. central'},{n:6,l:'Milieu déf.'},{n:7,l:'Ailier droit'},{n:8,l:'Milieu'},{n:9,l:'Avant-centre'},{n:10,l:'Meneur'},{n:11,l:'Ailier gauche'}]};
// Durées par défaut ; écrasées par la table « formats » de la base quand elle est chargée (loadRefs).
const HALF_MIN={'5v5':25,'8v8':30,'11v11':35};
const COLORS=['#00d68f','#4d9fff','#ffb830','#c084fc','#fb923c','#ff5c7c'];
const pCol=p=>COLORS[(p.prenom.charCodeAt(0)||0)%COLORS.length];
const pInit=p=>((p.prenom[0]||'')+(p.nom[0]||'')).toUpperCase();
const fmt=s=>String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0');
const plabel=(n,f)=>((POSTES_MAP[f||CT?.format||'8v8']||[]).find(p=>p.n===n)?.l)||`#${n}`;

// Poste layout: percent x,y on terrain (0-100), per orientation. Portrait: bottom=notre but, haut=adversaire.
// Landscape: droite=notre but, gauche=adversaire.
const POSTE_LAYOUT_DEFAULTS={
  '8v8':{
    portrait:{1:{x:50,y:88},2:{x:80,y:72},3:{x:50,y:68},5:{x:20,y:72},6:{x:50,y:50},7:{x:80,y:28},9:{x:50,y:22},11:{x:20,y:28}},
    landscape:{1:{x:90,y:50},2:{x:72,y:22},3:{x:50,y:35},5:{x:72,y:78},6:{x:50,y:65},7:{x:26,y:22},9:{x:14,y:50},11:{x:26,y:78}}
  },
  '5v5':{
    portrait:{1:{x:50,y:88},2:{x:75,y:68},3:{x:25,y:68},6:{x:50,y:48},9:{x:50,y:25}},
    landscape:{1:{x:90,y:50},2:{x:70,y:22},3:{x:70,y:78},6:{x:48,y:50},9:{x:18,y:50}}
  },
  '11v11':{
    portrait:{1:{x:50,y:90},2:{x:85,y:72},4:{x:62,y:76},5:{x:38,y:76},3:{x:15,y:72},6:{x:50,y:58},8:{x:72,y:46},10:{x:28,y:46},7:{x:84,y:26},9:{x:50,y:18},11:{x:16,y:26}},
    landscape:{1:{x:92,y:50},2:{x:76,y:14},4:{x:78,y:38},5:{x:78,y:62},3:{x:76,y:86},6:{x:62,y:50},8:{x:50,y:28},10:{x:50,y:72},7:{x:26,y:14},9:{x:16,y:50},11:{x:26,y:86}}
  }
};
function clonePosteLayout(fmt){const d=POSTE_LAYOUT_DEFAULTS[fmt]||POSTE_LAYOUT_DEFAULTS['8v8'];return{portrait:{...d.portrait},landscape:{...d.landscape}};}
// Format sans postes (Festifoot) : liste vide, le Live n'est alors pas proposé (formatHasLive).
function getPostes(fmt){return (POSTES_MAP[fmt||CT?.format||'8v8']||[]).map(p=>p.n);}
function currentOrientation(){return landscapeMode?'landscape':'portrait';}

// Current match live state (modifiable per match)
let posteLayout={portrait:{},landscape:{}};   // {posteN:{x,y}} par orientation
let assignment={};                             // {posteN: playerId|null}
let selected=null;                             // null | {type:'bench',playerId} | {type:'field',poste}
let landscapeMode=false;
let matchStarted=false;
let formations=[],defaultFormation=null;       // formations de terrain sauvegardées (localStorage, par équipe)
let markerDrag=null;                           // état transitoire du glisser d'un repère de poste

// ============ AUTH ============
async function init(){const{data:{session}}=await sb.auth.getSession();if(session)await loadApp(session.user);}
// Champs remplis automatiquement par le navigateur (identifiants enregistrés) : Chrome /
// Edge ne transmettent leur valeur à la page qu'après une première action de l'utilisateur.
// Au premier clic, les champs paraissaient remplis mais étaient lus vides (« Remplis tous
// les champs ») : il fallait cliquer deux fois. On relit après un court instant.
async function lireChamps(ids){
  let v=ids.map(id=>document.getElementById(id).value);
  if(v.some(x=>!x)){await new Promise(r=>setTimeout(r,150));v=ids.map(id=>document.getElementById(id).value);}
  return v;
}
async function doLogin(){
  let [e,p]=await lireChamps(['li-email','li-pwd']);e=e.trim();
  const btn=document.getElementById('btn-li');
  if(!e||!p)return showAErr('Remplis tous les champs.');
  btn.disabled=true;btn.textContent='…';
  try {
    const {data,error} = await sb.auth.signInWithPassword({email:e,password:p});
    if(error) return showAErr(error.message);
    await loadApp(data.user);
  } catch(err) {
    showAErr(err?.message || 'Connexion impossible. Vérifie ta connexion.');
  } finally {
    btn.disabled=false;btn.textContent='Se connecter';
  }
}
async function doRegister(){
  const pn=document.getElementById('rp').value.trim(),nn=document.getElementById('rn').value.trim();
  let [e,p]=await lireChamps(['re','rpw']);e=e.trim();
  const btn=document.getElementById('btn-reg');
  if(!pn||!nn||!e||!p)return showAErr('Remplis tous les champs.');
  if(p.length<8)return showAErr('8 caractères minimum.');
  if(!document.getElementById('r-cgu').checked)return showAErr('Accepte les conditions d\'utilisation et la politique de confidentialité.');
  btn.disabled=true;btn.textContent='…';
  try {
    // Date d'acceptation des conditions gardée avec le compte (preuve de l'accord, RGPD)
    const {error} = await sb.auth.signUp({email:e,password:p,options:{data:{prenom:pn,nom:nn,cgu_acceptees:new Date().toISOString()}}});
    if(error) return showAErr(error.message);
    const el=document.getElementById('aerr');el.textContent='Compte créé ! Vérifie ton email.';el.style.color='';el.classList.add('show','ok');
  } catch(err) {
    showAErr(err?.message || 'Création impossible. Vérifie ta connexion.');
  } finally {
    btn.disabled=false;btn.textContent='Créer mon compte';
  }
}
// Message d'erreur (rouge) ; les messages de succès ajoutent la classe « ok » (vert)
function showAErr(m){const el=document.getElementById('aerr');el.textContent=m;el.style.color='';el.classList.remove('ok');el.classList.add('show');}
function toggleForm(){const il=document.getElementById('form-login').style.display!=='none';document.getElementById('form-login').style.display=il?'none':'block';document.getElementById('form-reg').style.display=il?'block':'none';document.getElementById('form-reset').style.display='none';document.getElementById('aerr').classList.remove('show');}
function showResetForm(){document.getElementById('form-login').style.display='none';document.getElementById('form-reg').style.display='none';document.getElementById('form-reset').style.display='block';document.getElementById('aerr').classList.remove('show');}
function showLoginForm(){document.getElementById('form-login').style.display='block';document.getElementById('form-reg').style.display='none';document.getElementById('form-reset').style.display='none';document.getElementById('aerr').classList.remove('show');}
// Touche Entrée dans les écrans de connexion : les champs ne sont pas dans un <form>, le
// navigateur ne savait pas quel bouton déclencher (il fallait cliquer « Se connecter »).
document.addEventListener('keydown',ev=>{
  if(ev.key!=='Enter'||ev.isComposing)return;
  const champ=ev.target.closest?.('#form-login,#form-reg,#form-reset,#modal-mdp');
  if(!champ||ev.target.tagName!=='INPUT')return;
  ev.preventDefault();
  ({'form-login':doLogin,'form-reg':doRegister,'form-reset':doResetPassword,'modal-mdp':enregistrerNouveauMdp})[champ.id]();
});
async function enregistrerNouveauMdp(){
  const a=document.getElementById('mdp-1').value,b=document.getElementById('mdp-2').value;
  // Même règle qu'à l'inscription (8 caractères)
  if(a.length<8)return showToast('Au moins 8 caractères','err');
  if(a!==b)return showToast('Les deux mots de passe sont différents','err');
  const{error}=await sb.auth.updateUser({password:a});
  if(error)return showToast(error.message,'err');
  document.getElementById('mdp-1').value='';document.getElementById('mdp-2').value='';
  closeModal('modal-mdp');showToast('Nouveau mot de passe enregistré','ok');
}
async function doResetPassword(){
  const e=(await lireChamps(['reset-email']))[0].trim();
  const btn=document.getElementById('btn-reset');
  if(!e) return showAErr('Email requis.');
  btn.disabled=true;btn.textContent='Envoi...';
  try {
    let response;
    if(typeof sb.auth.resetPasswordForEmail==='function'){
      // supabase-js v2 : (email, options) — l'ancien appel passait {email} comme adresse.
      // Retour sur l'adresse actuelle de l'app (footlink.be, vercel.app ou démo).
      response=await sb.auth.resetPasswordForEmail(e,{redirectTo:location.origin+location.pathname});
    } else if(sb.auth.api && typeof sb.auth.api.resetPasswordForEmail==='function'){
      response=await sb.auth.api.resetPasswordForEmail(e);
    } else {
      return showAErr('Impossible de réinitialiser : méthode manquante.');
    }
    const {data,error}=response;
    if(error) return showAErr(error.message);
    const el=document.getElementById('aerr');el.textContent='Email envoyé ! Vérifie ta boîte mail.';el.style.color='';el.classList.add('show','ok');
  } catch(err) {
    showAErr(err?.message || "Impossible d’envoyer l’email. Vérifie ta connexion.");
  } finally {
    btn.disabled=false;btn.textContent='Réinitialiser le mot de passe';
  }
}
async function loadApp(user){U=user;document.getElementById('screen-auth').classList.remove('active');document.getElementById('screen-app').classList.add('active');await loadProfile();await Promise.all([loadRefs(),loadMyClubs(),typeof loadPlatformAdmin==='function'?loadPlatformAdmin():null]);await loadTeams();renderHome();}

// ============ RÉFÉRENTIELS & CLUBS (modèle multi-clubs, phases A1/A2) ============
// Catégories, formats, niveaux, provinces : lus en base (configurables). Si la lecture
// échoue, l'app garde ses valeurs intégrées (POSTES_MAP, HALF_MIN, liste U8–U13).
let refs={categories:[],formats:[],niveaux:[],provinces:[]};
async function loadRefs(){
  try{
    const [c,f,n,p]=await Promise.all([
      sb.from('categories').select('*').order('ordre'),
      sb.from('formats').select('*').order('ordre'),
      sb.from('niveaux').select('*').order('ordre').order('libelle'),
      sb.from('provinces').select('id,nom').order('nom')]);
    refs={categories:c.data||[],formats:f.data||[],niveaux:n.data||[],provinces:p.data||[]};
    refs.formats.forEach(x=>{if(x.duree_mt)HALF_MIN[x.code]=x.duree_mt;});
  }catch(e){}
}
const formatInfo=code=>refs.formats.find(f=>f.code===code);
const formatLabel=code=>formatInfo(code)?.libelle||code||'';
// Festifoot : pas de Live (calendrier + présences seulement). Inconnu = Live (historique).
const formatHasLive=code=>{const f=formatInfo(code);return f?f.live!==false:!!POSTES_MAP[code];};
const formatPlayers=code=>formatInfo(code)?.nb_joueurs||(code==='5v5'?5:code==='11v11'?11:8);

// Clubs dont je suis CQ ou coordinateur : [{club_id, role, clubs:{…}}]
let myClubs=[];
async function loadMyClubs(){
  if(!U)return;
  try{
    const{data,error}=await sb.from('club_members').select('role,club_id,clubs(*)').eq('profile_id',U.id);
    myClubs=error?[]:(data||[]);
  }catch(e){myClubs=[];}
}
const isClubStaff=cid=>!!cid&&myClubs.some(c=>c.club_id===cid);
const isClubCQ=cid=>!!cid&&myClubs.some(c=>c.club_id===cid&&c.role==='cq');
const myTeamRole=t=>t?.team_members?.find(m=>m.profile_id===U?.id)?.role||'';
// Encadrement d'une équipe : entraîneur/délégué de l'équipe OU CQ/coordinateur de son club
const isTeamStaff=t=>!!t&&(isStaffRole(myTeamRole(t))||isClubStaff(t.club_id));
// Gérer l'effectif et les accès (ajouter / retirer joueurs et membres). Retour de test du
// 2026-11-20 : dans un club, « c'est le coordinateur qui gère » → CQ / coordinateurs seulement ;
// équipe sans club (entraîneur indépendant), son encadrement. Même règle que la base
// (can_manage_team, migration R1) : l'interface ne montre que ce que la base acceptera.
const canManageTeam=t=>!!t&&(t.club_id?isClubStaff(t.club_id):isTeamStaff(t));
// Créer une équipe : CQ / coordinateur (dans son club), ou quelqu'un qui n'a aucune équipe de
// club (nouveau compte, entraîneur indépendant). Parent ou entraîneur d'un club : non.
const canCreateTeam=()=>!!U&&(myClubs.length>0||!teams.some(t=>t.club_id));
// Libellé de mon rôle pour une équipe (rôle d'équipe, sinon rôle de club)
// Le rôle de club (CQ / coordinateur) prime : David, CQ, s'affichait « Entraîneur »
function myRoleLabel(t){
  const c=myClubs.find(x=>x.club_id===t?.club_id);
  if(c)return c.role==='cq'?'CQ':'Coordinateur';
  const r=myTeamRole(t);return r?(ROLE_LABEL[r]||r):'';
}
const clubOf=cid=>myClubs.find(c=>c.club_id===cid)?.clubs||null;
async function loadProfile(){const{data}=await sb.from('profiles').select('*').eq('id',U.id).single();if(data){UP=data;document.getElementById('wname').textContent=`Bonjour ${data.prenom} !`;}renderNavUser();}

// ============ NAVIGATION (en-tête, barre latérale iPad, menu compte) ============
// Le bouton équipe et l'avatar existent en deux exemplaires (en-tête iPhone + barre
// latérale iPad/PC) : on les remplit par classe .js-* pour ne pas dupliquer la logique.
// Rôles d'équipe : anciens noms (admin/member, avant la migration A2) et nouveaux
// (entraineur/delegue/parent). Entraîneur et délégué ont les mêmes droits.
const STAFF_ROLES=['admin','entraineur','delegue'];
const isStaffRole=r=>STAFF_ROLES.includes(r);
const ROLE_LABEL={admin:'Entraîneur',entraineur:'Entraîneur',member:'Délégué',delegue:'Délégué',parent:'Parent'};
// Valeur affichée dans le sélecteur d'accès. On écrit toujours admin/member :
// avant A2 ce sont les seuls noms connus, après A2 la base les convertit.
const roleSeg=r=>(r==='admin'||r==='entraineur')?'admin':(r==='member'||r==='delegue')?'member':r==='parent'?'parent':'none';
function fillAll(sel,fn){document.querySelectorAll(sel).forEach(fn);}
// Logo d'équipe : image réduite stockée en data URL dans teams.logo. N'accepte que des
// data URL d'image base64 (injectées dans du HTML, donc rien d'autre ne doit passer).
function safeLogo(t){const l=t?.logo;return typeof l==='string'&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(l)?l:null;}
// Contenu du carré d'équipe : le logo s'il existe, sinon la catégorie sur la couleur.
function teamSqInner(t){const l=safeLogo(t);return l?`<img class="team-logo" src="${l}" alt="">`:`<span class="js-team-cat">${t?.categorie||''}</span>`;}
function teamSqBg(t){return safeLogo(t)?'transparent':(t?.couleur||'#00d68f');}
function renderNavTeam(){
  if(clubVue){
    const c=clubOf(clubVue)||{},l=safeLogo(c);
    fillAll('.js-team-sq',el=>{el.style.background=l?'transparent':'var(--bg3)';el.innerHTML=l?`<img class="team-logo" src="${l}" alt="">`:'<span>🏟</span>';});
    fillAll('.js-team-name',el=>el.textContent=c.nom||'Club');
    fillAll('.js-team-sub',el=>el.textContent='Tout le club');
    return;
  }
  fillAll('.js-team-sq',el=>{el.style.background=teamSqBg(CT);el.innerHTML=teamSqInner(CT);});
  fillAll('.js-team-name',el=>el.textContent=CT?.nom||'Choisir une équipe');
  fillAll('.js-team-sub',el=>el.textContent=CT?`${CT.categorie} · ${CT.format}`:'');
}
function renderNavUser(){
  const ini=UP?(((UP.prenom||'')[0]||'')+((UP.nom||'')[0]||'')).toUpperCase():(U?.email?.[0]||'?').toUpperCase();
  const name=UP?`${UP.prenom||''} ${UP.nom||''}`.trim():(U?.email||'');
  fillAll('.js-user-ini',el=>el.textContent=ini);
  fillAll('.js-user-name',el=>el.textContent=name);
  const rc=clubVue&&myClubs.find(c=>c.club_id===clubVue);
  fillAll('.js-user-role',el=>el.textContent=CT?(myRoleLabel(CT)||'Membre'):rc?(rc.role==='cq'?'CQ':'Coordinateur'):'');
  const adm=document.getElementById('umenu-admin');
  if(adm)adm.style.display=(U&&myAdminTeams().length)?'flex':'none';
}
function openUserMenu(){
  const md=document.getElementById('umenu-md');
  if(md)md.textContent=mdMode?'Quitter le mode Match Day':'Mode Match Day';
  // Page publique des scores : celle du club de l'équipe courante (à ses couleurs)
  const sc=document.getElementById('umenu-scores');
  const slug=CT?.clubs?.slug||(clubVue&&clubOf(clubVue)?.slug);
  if(sc)sc.href='scores.html'+(slug?'?club='+encodeURIComponent(slug):'');
  document.getElementById('umenu').classList.add('open');
}
function closeUserMenu(e){if(!e||e.target===document.getElementById('umenu'))document.getElementById('umenu').classList.remove('open');}

// ============ TEAMS ============
const ageEquipe=t=>parseInt(String(t?.categorie||'').replace(/\D/g,''))||99;
const ordreEquipes=(a,b)=>ageEquipe(a)-ageEquipe(b)||String(a.nom||'').localeCompare(String(b.nom||''),'fr',{numeric:true});
async function loadTeams(){
  // Toutes les équipes visibles (la base filtre : mes équipes + celles des clubs dont je
  // suis CQ/coordinateur). team_members est filtré sur moi seul, sans exclure les équipes
  // où je n'ai pas de rôle d'équipe (avant : « !inner » les cachait aux CQ/coordinateurs).
  const{data}=await sb.from('teams').select('*,team_members(profile_id,role),clubs(id,nom,logo,slug,verifie)').eq('team_members.profile_id',U.id).order('nom');
  // Tri par âge (U6, U7… U17) puis par nom : l'ordre alphabétique de la base mettait
  // U6 après U17 (sélecteur d'équipe, calendrier du club)
  teams=(data||[]).sort(ordreEquipes);renderTeamsList();renderTsw();
  // CQ / coordinateur : on démarre sur la vue club (aucune équipe imposée) ; loadTeams est
  // aussi rappelé après une modification du club, il ne doit pas quitter la vue club.
  if(clubVue&&isClubStaff(clubVue))selClub(clubVue);
  else if(CT){const u=teams.find(t=>t.id===CT.id);if(u)selTeam(u);}
  else if(myClubs.length)selClub(myClubs[0].club_id);
  else if(teams.length>0)selTeam(teams[0]);
  majAccueilNouveau();
}
// Compte sans aucun rôle (ni équipe, ni club) : l'accueil était presque vide, sans dire
// quoi faire. On explique les chemins : être ajouté par son club, lien parent, créer son
// équipe sans club (entraîneur indépendant, ajouté le 2026-11-20), créer son club.
function majAccueilNouveau(){
  const sans=!!U&&!teams.length&&!myClubs.length;
  document.body.classList.toggle('sans-role',sans);
  const el=document.getElementById('accueil-nouveau');if(!el)return;
  if(!sans){el.innerHTML='';return;}
  // Compte admin plateforme sans club (ex. compte dédié FootLink) : accès direct à la gestion
  if(typeof isPlatformAdmin!=='undefined'&&isPlatformAdmin){
    el.innerHTML=`<div class="an-t">Administration FootLink 🛡</div>
      <div class="an-s">Ce compte n'encadre aucune équipe : il sert à gérer la plateforme.</div>
      <div class="an-c"><div class="an-h">Clubs, vérifications, niveaux, chiffres</div>
        <button class="badd" onclick="goPage('plateforme')">Ouvrir la gestion des clubs</button></div>`;
    return;
  }
  const mail=esc(U.email||UP?.email||'');
  el.innerHTML=`<div class="an-t">Bienvenue sur FootLink 👋</div>
    <div class="an-s">Ton compte est prêt, mais il n'est relié à aucun club ni aucune équipe pour l'instant. Choisis ta situation :</div>
    <div id="da-mes"></div>
    <div class="an-c"><div class="an-h">🏟 Je fais partie d'un club qui utilise FootLink</div>
      <div class="an-p">Demande l'accès directement : le club (CQ ou coordinateur) valide ta demande et tu reçois un e-mail.</div>
      <button class="badd" onclick="daOuvrir('club')">Demander l'accès à mon club</button>
      <div class="an-p" style="margin:10px 0 6px">Ou donne ton adresse au responsable du club, qui t'ajoutera lui-même :</div>
      <div class="an-mail"><b>${mail}</b><button class="bsec" onclick="copierMonEmail()">Copier</button></div>
      <button class="bsec" onclick="rechargerAcces()">J'ai été ajouté(e) : actualiser</button></div>
    <div class="an-c"><div class="an-h">👪 Je suis parent d'un joueur</div>
      <div class="an-p">Demande l'accès en indiquant le prénom de ton enfant : l'encadrement de l'équipe te relie à lui. Si l'entraîneur t'a envoyé un <b>lien d'invitation</b>, ouvre-le simplement une fois connecté(e).</div>
      <button class="badd" onclick="daOuvrir('parent')">Demander l'accès comme parent</button></div>
    <div class="an-c"><div class="an-h">🧢 Je suis entraîneur, mon club n'utilise pas FootLink</div>
      <div class="an-p">Crée ton équipe et gère-la toi-même (joueurs, matchs, Live, temps de jeu). Elle reste privée : sans club, pas de recherche de match entre clubs.</div>
      <button class="badd" onclick="openTeamModal()">Créer mon équipe</button></div>
    <div class="an-c"><div class="an-h">🏟 Je veux inscrire mon club</div>
      <div class="an-p">Crée la fiche de ton club : tu en deviens le responsable (CQ). Nous vérifions chaque nouveau club avant qu'il puisse publier des annonces ou des tournois.</div>
      <button class="badd" onclick="goPage('club')">Créer mon club</button></div>
    <div class="an-q">Une question ? <a href="mailto:contact@footlink.be">contact@footlink.be</a></div>`;
}
async function copierMonEmail(){
  try{await navigator.clipboard.writeText(U.email);showToast('Adresse copiée','ok');}catch(e){showToast(U.email,'ok');}
}
async function rechargerAcces(){
  await loadMyClubs();await loadTeams();renderHome();
  showToast(teams.length||myClubs.length?'Accès trouvé : bienvenue !':'Pas encore d\'accès : demande à ton club de t\'ajouter avec ton adresse','ok');
}
// Vue club (CQ / coordinateur) : aucune équipe sélectionnée (CT=null), clubVue = id du
// club. L'accueil montre le club (matchs de toutes ses équipes, calendrier, annonces) ;
// les pages liées à une équipe (effectif, matchs, stats, messages) en font choisir une.
let clubVue=null;
function selClub(cid){
  clubVue=cid;CT=null;isAdmin=false;players=[];matches=[];
  document.body.classList.add('club-vue');
  document.body.classList.remove('parent-mode');
  const adminBtn=document.getElementById('admin-btn');
  if(adminBtn)adminBtn.style.display='none';
  document.getElementById('hdr-dot').style.background='#00d68f';
  // Annonces et calendrier suivent le club choisi (toutes ses équipes)
  if(typeof rsTeamId!=='undefined')rsTeamId='tous';
  if(typeof calClub!=='undefined')calClub=cid;
  clubPageId=cid;
  renderNavTeam();renderNavUser();renderTsw();
  renderPlayers();renderMatchesList();updateStats();renderHomeMatches();
}
function switchClub(cid){
  const changed=clubVue!==cid;
  selClub(cid);closeTsw();
  if(!changed)return;
  if(kioskMode)toggleKiosk();
  if(CM)closeMatchDetail();
  goPage('home');renderHome();
}
// Pages liées à une équipe, en vue club : choisir l'équipe (du club affiché) puis y aller
function choisirEquipeHtml(icone,texte,page){
  const eqs=teams.filter(t=>!clubVue||t.club_id===clubVue);
  return `<div class="empty" style="padding-bottom:10px"><div class="empty-i">${icone}</div><div class="empty-t">Choisis une équipe</div><div class="empty-s">${texte}</div></div>
    <div class="ce-liste">${eqs.map(t=>`<div class="topt" onclick="switchTeam('${t.id}');goPage('${page}')"><div class="team-sq" style="background:${teamSqBg(t)}">${teamSqInner(t)}</div><div style="flex:1;min-width:0"><div class="topt-name">${esc(t.nom)}</div><div class="topt-sub">${esc(t.categorie)} · ${esc(formatLabel(t.format))}</div></div></div>`).join('')}</div>`;
}
// Accueil de la vue club : chiffres du club et prochains matchs de toutes ses équipes
async function renderClubHome(){
  const cid=clubVue,el=document.getElementById('home-next');
  const eqs=teams.filter(t=>t.club_id===cid);
  // Sinon la liste de l'équipe précédente restait affichée (et cliquable) pendant le chargement
  if(el.dataset.vue!==cid){el.innerHTML='<div class="spin"></div>';el.dataset.vue=cid;}
  document.getElementById('cs-eq').textContent=eqs.length;
  document.getElementById('home-next-t').textContent='Prochains matchs du club';
  if(!eqs.length){el.innerHTML=`<div class="empty" style="padding:22px 0"><div class="empty-i">🏆</div><div class="empty-t">Aucune équipe dans ce club</div></div>`;document.getElementById('cs-m').textContent='0';document.getElementById('cs-j').textContent='0';return;}
  const hier=new Date(Date.now()-864e5).toISOString();
  const[{data},{data:js}]=await Promise.all([
    sb.from('matches').select('id,team_id,date,adversaire,lieu,statut').in('team_id',eqs.map(t=>t.id)).neq('statut','termine').gte('date',hier).order('date'),
    sb.from('players').select('team_id').in('team_id',eqs.map(t=>t.id)).eq('actif',true)
  ]);
  if(clubVue!==cid)return;   // l'utilisateur a changé de club / d'équipe entre-temps
  const auj=new Date();auj.setHours(0,0,0,0);
  const up=(data||[]).filter(m=>m.statut==='en_cours'||new Date(m.date)>=auj);
  document.getElementById('cs-m').textContent=up.length;
  document.getElementById('cs-j').textContent=(js||[]).length;
  if(!up.length){el.innerHTML=`<div class="empty" style="padding:22px 0"><div class="empty-i">📅</div><div class="empty-t">Aucun match prévu</div></div>`;return;}
  el.innerHTML=up.slice(0,6).map(m=>{
    const t=teams.find(x=>x.id===m.team_id)||{};
    const d=new Date(m.date).toLocaleDateString('fr-BE',{weekday:'long',day:'2-digit',month:'long'});
    const h=new Date(m.date).toLocaleTimeString('fr-BE',{hour:'2-digit',minute:'2-digit'});
    const pill=m.statut==='en_cours'?'<span class="pill pg">En cours</span>':'<span class="pill pb">Prévu</span>';
    return `<div class="mc" onclick="clubOuvrirMatch('${m.team_id}','${m.id}')"><div class="mc-top"><span class="mc-vs"><span class="mc-eq" style="background:${t.couleur||'#00d68f'}">${esc(t.categorie||'')}</span>${esc(t.nom||'')} vs ${esc(m.adversaire)}</span>${pill}</div><div class="mc-meta"><span>${d} · ${h}</span><span>${m.lieu==='domicile'?'🏠':'✈️'}</span></div></div>`;
  }).join('');
}
async function clubOuvrirMatch(tid,mid){
  switchTeam(tid);goPage('match');
  await loadMatches();openMatchDetail(mid);
}
function selTeam(t){
  clubVue=null;document.body.classList.remove('club-vue');
  CT = t;
  isAdmin = isTeamStaff(t);
  const adminBtn=document.getElementById('admin-btn');
  if(adminBtn)adminBtn.style.display=canManageTeam(t)?'inline-flex':'none';
  // Tuile de l'accueil : l'entraîneur / délégué d'un club ne gère plus l'effectif (R1)
  const effSub=document.getElementById('home-eff-sub');if(effSub)effSub.textContent=canManageTeam(t)?'Gérer joueurs':'Voir les joueurs';
  document.getElementById('hdr-tname').textContent = CT?.nom || 'Choisir une équipe';
  document.getElementById('hdr-dot').style.background = CT?.couleur || '#00d68f';
  renderNavTeam();renderNavUser();
  renderTsw();
  // refresh team-related data (no await to avoid blocking)
  loadPlayers();
  loadMatches();
}

function majBoutonsEquipe(){
  const ok=canCreateTeam();
  document.querySelectorAll('#btn-add-team,.tsw-add').forEach(b=>b.style.display=ok?'':'none');
}
function renderTeamsList(){
  const el=document.getElementById('teams-list');
  majBoutonsEquipe();
  if(!teams.length){el.innerHTML=`<div class="empty"><div class="empty-i">🏆</div><div class="empty-t">Aucune équipe</div><div class="empty-s">Crée ta première équipe</div></div>`;return;}
  el.innerHTML=teams.map(t=>{
    const staff=isTeamStaff(t);
    return `<div class="card" onclick="switchTeam('${t.id}');goPage('home')">
      <div style="display:flex;align-items:center;gap:9px;margin-bottom:8px">
        <div style="width:38px;height:38px;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:600;background:${safeLogo(t)?'transparent':t.couleur+'22'};color:${t.couleur}">${safeLogo(t)?`<img class="team-logo" src="${safeLogo(t)}" alt="">`:t.nom.slice(0,2).toUpperCase()}</div>
        <div style="flex:1"><div style="font-size:14px;font-weight:600">${esc(t.nom)}</div><div style="font-size:12px;color:var(--text2)">${esc(t.clubs?.nom||t.categorie)} · ${esc(formatLabel(t.format))}</div></div>
        ${staff?`<button onclick="editTeam('${t.id}',event)" class="bsec" style="font-size:12px;padding:5px 9px">Modifier</button>`:''}
        ${isClubStaff(t.club_id)||(!t.club_id&&staff)?`<button onclick="deleteTeam('${t.id}',event)" class="bred" style="font-size:12px;padding:5px 9px">Supprimer</button>`:''}
      </div>
      <div style="display:flex;gap:5px"><span class="pill pg">${esc(t.categorie)}</span><span class="pill pb">${esc(formatLabel(t.format))}</span><span class="pill pgr">${esc(myRoleLabel(t)||'—')}</span></div>
    </div>`;
  }).join('');
}
async function deleteTeam(id,e){
  if(e && e.stopPropagation) e.stopPropagation();
  const team = teams.find(t=>t.id===id);
  if(!team) return;
  // Supprimer une équipe d'un club est réservé au CQ / coordinateur de ce club
  // (même règle que la base : can_delete_team) ; sans club, l'encadrement suffit.
  if(!(isClubStaff(team.club_id)||(!team.club_id&&isTeamStaff(team)))) return showToast('Seuls le CQ et les coordinateurs du club peuvent supprimer une équipe','err');
  if(!await askConfirm(`Supprimer l'équipe "${team?.nom}" ? Cette action est irréversible.`)) return;
  // Fonction Supabase delete_team (vérifie le rôle admin côté base). Avec la sécurité
  // RLS, supprimer d'abord ses propres accès ferait perdre le droit de supprimer l'équipe.
  const r=await sb.rpc('delete_team',{t:id});
  if(r.error&&isMissingFn(r.error)){
    await sb.from('team_members').delete().eq('team_id',id);
    await sb.from('teams').delete().eq('id',id);
  } else if(r.error) return showToast('Suppression refusée par la base','err');
  if(CT?.id===id) CT=null;
  showToast('Équipe supprimée','ok');
  await loadTeams();
}
function renderTsw(){
  const box=document.getElementById('tsw-box');
  if(!teams.length){box.innerHTML=`<div style="padding:13px;text-align:center;color:var(--text2);font-size:13px">Aucune équipe</div>`;return;}
  const row=t=>{
    const on=CT?.id===t.id;
    const n=on?players.length:teamPlayerCounts[t.id];
    const cnt=n===undefined?'':` · ${n} joueur${n>1?'s':''}`;
    return `<div class="topt ${on?'active':''}" style="${on?`border-color:${t.couleur}`:''}" onclick="switchTeam('${t.id}')">
    <div class="team-sq" style="background:${teamSqBg(t)}">${teamSqInner(t)}</div>
    <div style="flex:1;min-width:0"><div class="topt-name">${esc(t.nom)}</div><div class="topt-sub">${esc(t.categorie)}${cnt}</div></div>
    ${on?'<span class="topt-check">✓</span>':''}
  </div>`;};
  // Regroupement par club (en-tête avec logo et nom) ; les équipes sans club à la fin.
  const groups={};teams.forEach(t=>{(groups[t.club_id||'']=groups[t.club_id||'']||[]).push(t);});
  const keys=Object.keys(groups).sort((a,b)=>(a==='')-(b===''));
  box.innerHTML=keys.map(k=>{
    const c=k?(groups[k][0].clubs||clubOf(k)):null;
    const head=keys.length>1||k?`<div class="tsw-club">${c&&safeLogo(c)?`<img class="team-logo" src="${safeLogo(c)}" alt="">`:'<span>🏟</span>'}<span>${esc(c?.nom||(k?'Club':'Sans club'))}</span></div>`:'';
    // CQ / coordinateur : « Tout le club » en tête des équipes du club
    const on=clubVue===k;
    const tout=k&&isClubStaff(k)?`<div class="topt ${on?'active':''}" onclick="switchClub('${k}')">
      <div class="team-sq" style="background:var(--bg3)"><span>🏟</span></div>
      <div style="flex:1;min-width:0"><div class="topt-name">Tout le club</div><div class="topt-sub">Calendrier, annonces et matchs de toutes les équipes</div></div>
      ${on?'<span class="topt-check">✓</span>':''}</div>`:'';
    return head+tout+groups[k].map(row).join('');
  }).join('');
}
// Nombre de joueurs par équipe pour la feuille "Mes équipes". Requête séparée et
// tolérante aux erreurs : elle ne doit jamais empêcher le chargement des équipes.
let teamPlayerCounts={};
async function loadTeamPlayerCounts(){
  if(!teams.length)return;
  try{
    const{data,error}=await sb.from('players').select('team_id').in('team_id',teams.map(t=>t.id)).eq('actif',true);
    if(error||!data)return;
    teamPlayerCounts={};teams.forEach(t=>teamPlayerCounts[t.id]=0);
    data.forEach(r=>{teamPlayerCounts[r.team_id]=(teamPlayerCounts[r.team_id]||0)+1;});
    renderTsw();
  }catch(e){}
}
// Changer d'équipe ramène à l'accueil de la nouvelle équipe : sinon la page affichée
// (ex. un match U10 ouvert) restait celle de l'ancienne équipe. Le match ouvert est
// fermé comme avec "← Retour" (son état est déjà sauvegardé côté serveur).
function switchTeam(id){
  const t=teams.find(t=>t.id===id);if(!t)return;
  const changed=CT?.id!==t.id;
  selTeam(t);closeTsw();
  if(!changed)return;
  if(kioskMode)toggleKiosk();
  if(CM)closeMatchDetail();
  goPage('home');renderHome();
}
function openTsw(){renderTsw();loadTeamPlayerCounts();document.getElementById('tsw').classList.add('open');}
function closeTsw(e){if(!e||e.target===document.getElementById('tsw'))document.getElementById('tsw').classList.remove('open');}
// La même fenêtre sert à créer (editTid=null) et à modifier une équipe.
let editTid=null;
function setTeamModalMode(t){
  editTid=t?t.id:null;
  document.getElementById('mt-title').textContent=t?'Modifier l\'équipe':'Nouvelle équipe';
  document.getElementById('t-save').textContent=t?'Enregistrer':'Créer';
  selColor_=t?.couleur||'#00d68f';
  document.getElementById('t-nom').value=t?.nom||'';
  fillTeamSelects();
  document.getElementById('t-cat').value=t?.categorie||'U10';
  const f=document.getElementById('t-fmt');f.value=t?.format||'8v8';f.disabled=false;
  document.getElementById('t-niv').value=t?.niveau_id||'';
  document.getElementById('t-niv-new').style.display='none';
  document.getElementById('t-fmt-note').style.display='none';
  document.querySelectorAll('.copt').forEach(el=>el.classList.toggle('on',el.dataset.c===selColor_));
  selLogo_=safeLogo(t);logoChanged=false;renderLogoPreview();
  document.getElementById('t-public').checked=!!t?.scores_publics;
}
// Listes de la fenêtre équipe depuis les référentiels (catégories, formats, niveaux).
// Sans référentiels chargés, les options intégrées au HTML restent en place.
function fillTeamSelects(){
  if(refs.categories.length)document.getElementById('t-cat').innerHTML=refs.categories.map(c=>`<option value="${esc(c.code)}">${esc(c.libelle)}</option>`).join('');
  if(refs.formats.length)document.getElementById('t-fmt').innerHTML=refs.formats.map(f=>`<option value="${esc(f.code)}">${esc(f.libelle)}${f.duree_mt?` (2×${f.duree_mt} min)`:f.live===false?' (sans Live)':''}</option>`).join('');
  const canAdd=myClubs.length>0;
  document.getElementById('t-niv').innerHTML=`<option value="">—</option>`+refs.niveaux.map(n=>`<option value="${n.id}">${esc(n.libelle)}</option>`).join('')+(canAdd?`<option value="__new">+ Ajouter un niveau…</option>`:'');
}
// Changer de catégorie propose son format par défaut (sauf format verrouillé par des matchs)
function onTeamCatChange(){
  const f=document.getElementById('t-fmt');if(f.disabled)return;
  const c=refs.categories.find(c=>c.code===document.getElementById('t-cat').value);
  if(c?.format_defaut)f.value=c.format_defaut;
}
function onTeamNivChange(){
  const v=document.getElementById('t-niv').value;
  document.getElementById('t-niv-new').style.display=v==='__new'?'flex':'none';
  if(v==='__new')document.getElementById('t-niv-nom').focus();
}
// Nouveau niveau dans la liste commune (CQ / coordinateurs ; l'admin fusionne les doublons)
async function addNiveau(){
  const lib=document.getElementById('t-niv-nom').value.trim();
  if(!lib)return showToast('Nom du niveau requis','err');
  const exist=refs.niveaux.find(n=>n.libelle.toLowerCase()===lib.toLowerCase());
  if(exist){document.getElementById('t-niv').value=exist.id;document.getElementById('t-niv-new').style.display='none';return showToast('Ce niveau existe déjà, il est sélectionné','ok');}
  const{data,error}=await sb.from('niveaux').insert({libelle:lib,cree_par:U.id}).select().single();
  if(error)return showToast('Ajout refusé (réservé aux CQ et coordinateurs)','err');
  refs.niveaux.push(data);fillTeamSelects();
  document.getElementById('t-niv').value=data.id;document.getElementById('t-niv-new').style.display='none';
  document.getElementById('t-niv-nom').value='';
  showToast('Niveau ajouté','ok');
}
// Club de la prochaine équipe créée (depuis la page Club) ; sinon la base choisit
// automatiquement le club si je suis CQ/coordinateur d'un seul club.
let newTeamClubId=null;
// Logo choisi dans la fenêtre équipe. logoChanged : on n'envoie la colonne "logo" à
// Supabase que si l'utilisateur l'a modifiée (l'app marche même sans cette colonne).
let selLogo_=null,logoChanged=false;
function renderLogoPreview(){
  const p=document.getElementById('t-logo-prev');
  p.innerHTML=selLogo_?`<img class="team-logo" src="${selLogo_}" alt="">`:'<span>Aucun</span>';
  document.getElementById('t-logo-del').style.display=selLogo_?'inline-flex':'none';
}
function setTeamLogo(dataUrl){selLogo_=dataUrl;logoChanged=true;renderLogoPreview();}
// Réduit l'image à 160px max (PNG, garde la transparence) : ~10-40 Ko au lieu de
// plusieurs Mo, pour rester léger en base et à l'affichage.
function pickTeamLogo(input){
  const file=input.files&&input.files[0];input.value='';
  if(!file)return;
  if(!file.type.startsWith('image/'))return showToast('Choisis une image','err');
  const url=URL.createObjectURL(file);const img=new Image();
  img.onload=()=>{
    const max=160,r=Math.min(1,max/Math.max(img.width,img.height));
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*r));c.height=Math.max(1,Math.round(img.height*r));
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);
    URL.revokeObjectURL(url);
    setTeamLogo(c.toDataURL('image/png'));
  };
  img.onerror=()=>{URL.revokeObjectURL(url);showToast('Image illisible','err');};
  img.src=url;
}
function openTeamModal(clubId){
  if(!clubId&&!canCreateTeam())return showToast('Les équipes du club sont créées par le CQ ou un coordinateur','err');
  setTeamModalMode(null);newTeamClubId=clubId||null;openModal('modal-team');}
async function editTeam(id,e){
  if(e&&e.stopPropagation)e.stopPropagation();
  const t=teams.find(t=>t.id===id);if(!t)return;
  if(!isTeamStaff(t))return showToast('Accès réservé à l\'encadrement','err');
  setTeamModalMode(t);openModal('modal-team');
  // Format verrouillé dès qu'il existe des matchs : leurs postes enregistrés (1,2,3,6,9
  // en 5v5 / 1,2,3,5,6,7,9,11 en 8v8) ne correspondraient plus au nouveau format.
  const{count}=await sb.from('matches').select('id',{count:'exact',head:true}).eq('team_id',id);
  if(editTid===id&&count>0){
    document.getElementById('t-fmt').disabled=true;
    const note=document.getElementById('t-fmt-note');
    note.textContent=`Format verrouillé : l'équipe a déjà ${count} match${count>1?'s':''} (leurs postes dépendent du format).`;
    note.style.display='block';
  }
}
function selColor(el){selColor_=el.dataset.c;document.querySelectorAll('.copt').forEach(o=>o.classList.remove('on'));el.classList.add('on');}
// Colonne teams.logo absente (migration Supabase pas encore faite) : message explicite.
function isMissingLogoCol(err){return !!err&&/logo|scores_publics|publication_ok|niveau_id|club_id/i.test((err.message||'')+(err.details||''))&&(err.code==='PGRST204'||err.code==='42703'||/column/i.test(err.message||''));}
async function saveTeam(){
  const nom=document.getElementById('t-nom').value.trim(),cat=document.getElementById('t-cat').value,fmt=document.getElementById('t-fmt').value;
  if(!nom)return showToast('Donne un nom','err');
  if(editTid){
    const upd={nom,categorie:cat,couleur:selColor_};
    if(!document.getElementById('t-fmt').disabled)upd.format=fmt;
    if(logoChanged)upd.logo=selLogo_;
    // N'envoie scores_publics que s'il change (l'app marche sans la colonne).
    const pub=document.getElementById('t-public').checked;
    if(pub!==!!teams.find(t=>t.id===editTid)?.scores_publics)upd.scores_publics=pub;
    const niv=parseInt(document.getElementById('t-niv').value)||null;
    if(niv!==(teams.find(t=>t.id===editTid)?.niveau_id||null))upd.niveau_id=niv;
    // .select() : avec les règles de sécurité Supabase, une modification refusée ne
    // renvoie pas d'erreur mais 0 ligne — on le détecte pour ne pas afficher "OK" à tort.
    const{data,error}=await sb.from('teams').update(upd).eq('id',editTid).select();
    if(isMissingLogoCol(error))return showToast('Une colonne manque dans Supabase : exécute le dernier script SQL (dossier supabase/)','err');
    if(error||!data?.length)return showToast('Modification refusée par la base (droits Supabase)','err');
    closeModal('modal-team');showToast('Équipe modifiée !','ok');
    await loadTeams();renderNavTeam();
    return;
  }
  const{data:sd}=await sb.from('seasons').select('id').order('debut',{ascending:false}).limit(1).single();
  const row={nom,categorie:cat,format:fmt,couleur:selColor_,saison_id:sd?.id};
  if(logoChanged&&selLogo_)row.logo=selLogo_;
  if(document.getElementById('t-public').checked)row.scores_publics=true;
  const nivNew=parseInt(document.getElementById('t-niv').value)||null;
  if(nivNew)row.niveau_id=nivNew;
  if(newTeamClubId)row.club_id=newTeamClubId;
  const{data:t,error}=await sb.from('teams').insert(row).select().single();
  if(isMissingLogoCol(error))return showToast('Une colonne manque dans Supabase : exécute le dernier script SQL (dossier supabase/)','err');
  if(error)return showToast('Erreur création','err');
  await sb.from('team_members').insert({team_id:t.id,profile_id:U.id,role:'admin'});
  closeModal('modal-team');showToast('Équipe créée !','ok');await loadTeams();selTeam(t);goPage('teams');
}

// ============ PLAYERS ============
async function loadPlayers(){
  if(!CT)return;
  const{data,error}=await sb.from('players').select('*').eq('team_id',CT.id).eq('actif',true).order('prenom');
  if(error){showToast('Erreur chargement joueurs : '+error.message,'err');}
  players=data||[];renderPlayers();updateStats();
}
function renderPlayers(){
  const el=document.getElementById('players-list');
  // Ajouter / retirer des joueurs : CQ / coordinateurs pour une équipe de club (R1)
  const gere=canManageTeam(CT);
  const add=document.getElementById('btn-add-player');if(add)add.style.display=gere?'':'none';
  if(!CT){el.innerHTML=clubVue?choisirEquipeHtml('👥','L\'effectif est propre à chaque équipe','players'):`<div class="empty"><div class="empty-i">👥</div><div class="empty-t">Aucune équipe</div></div>`;return;}
  if(!players.length){el.innerHTML=`<div class="empty"><div class="empty-i">👶</div><div class="empty-t">Effectif vide</div><div class="empty-s">${gere?'Ajoute tes joueurs':'Les joueurs sont ajoutés par le CQ ou un coordinateur du club'}</div></div>`;return;}
  el.innerHTML=players.map(p=>{
    const col=pCol(p);
    return `<div class="pr-row">
      <div class="pinit" style="background:${col}22;color:${col}">${pInit(p)}</div>
      <div style="flex:1;min-width:0">
        <div class="pn">${p.prenom} ${p.nom}</div>
        <div class="ps">${p.numero_poste?plabel(p.numero_poste):'Poste non défini'}${p.date_naissance?' · '+new Date(p.date_naissance).toLocaleDateString('fr-BE',{day:'2-digit',month:'2-digit',year:'numeric'}):''}</div>
      </div>
      ${p.numero_poste?`<div class="pnum">${p.numero_poste}</div>`:''}
      ${typeof isParentOnly==='function'&&isParentOnly(CT)?'':`<div class="bico" onclick="editPlayer('${p.id}',event)" style="margin-right:3px">✎</div>
      ${gere?`<div class="bico" onclick="delPlayer('${p.id}',event)">✕</div>`:''}`}
    </div>`;
  }).join('');
}
function openPlayerModal(){
  if(!CT)return showToast('Sélectionne une équipe','err');
  if(!canManageTeam(CT))return showToast('Les joueurs sont ajoutés par le CQ ou un coordinateur du club','err');
  editPid=null;document.getElementById('mp-title').textContent='Nouveau joueur';document.getElementById('btn-sp').textContent='Ajouter';
  ['p-pn','p-nn','p-dob'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('p-pub').checked=false;
  selPoste=null;renderPM();openModal('modal-player');
}
function editPlayer(id,e){
  e.stopPropagation();const p=players.find(pl=>pl.id===id);if(!p)return;
  editPid=id;document.getElementById('mp-title').textContent='Modifier';document.getElementById('btn-sp').textContent='Enregistrer';
  document.getElementById('p-pn').value=p.prenom;document.getElementById('p-nn').value=p.nom;document.getElementById('p-dob').value=p.date_naissance||'';
  document.getElementById('p-pub').checked=!!p.publication_ok;
  selPoste=p.numero_poste||null;renderPM();openModal('modal-player');
}
function clearPoste(){selPoste=null;renderPM();}
function renderPM(){
  document.getElementById('pm-modal').innerHTML=(POSTES_MAP[CT?.format||'8v8']).map(p=>
    `<button class="pb-btn ${selPoste===p.n?'on':''}" onclick="selP(${p.n})"><span class="pbn">${p.n}</span>${p.l}</button>`
  ).join('');
}
function selP(n){selPoste=n;renderPM();}
async function savePlayer(){
  const pn=document.getElementById('p-pn').value.trim(),nn=document.getElementById('p-nn').value.trim(),dob=document.getElementById('p-dob').value;
  if(!pn||!nn)return showToast('Prénom et nom obligatoires','err');
  // publication_ok n'est envoyé que s'il change (l'app marche sans la colonne).
  const pub=document.getElementById('p-pub').checked;
  if(editPid){
    const upd={prenom:pn,nom:nn,numero_poste:selPoste||null,date_naissance:dob||null};
    if(pub!==!!players.find(p=>p.id===editPid)?.publication_ok)upd.publication_ok=pub;
    const{error}=await sb.from('players').update(upd).eq('id',editPid);
    if(isMissingLogoCol(error))return showToast('Une colonne manque dans Supabase : exécute le dernier script SQL (dossier supabase/)','err');
    if(error)return showToast('Erreur','err');
    closeModal('modal-player');showToast(`${pn} modifié !`,'ok');
  } else {
    const row={team_id:CT.id,prenom:pn,nom:nn,numero_poste:selPoste||null,date_naissance:dob||null};
    if(pub)row.publication_ok=true;
    const{error}=await sb.from('players').insert(row);
    if(isMissingLogoCol(error))return showToast('Une colonne manque dans Supabase : exécute le dernier script SQL (dossier supabase/)','err');
    if(error)return showToast('Erreur','err');
    closeModal('modal-player');showToast(`${pn} ajouté !`,'ok');
  }
  await loadPlayers();
}
async function delPlayer(id,e){
  e.stopPropagation();const p=players.find(pl=>pl.id===id);
  if(!await askConfirm(`Supprimer ${p?.prenom} ${p?.nom} ?`))return;
  // .select() : un refus de la base (R1 : effectif géré par le club) ne renvoie pas
  // toujours d'erreur ; on ne doit pas afficher « Retiré » à tort.
  const{data,error}=await sb.from('players').update({actif:false}).eq('id',id).select('id');
  if(error||!data?.length)return showToast('Retrait refusé : l\'effectif est géré par le CQ ou un coordinateur du club','err');
  showToast('Retiré','ok');await loadPlayers();
}

// ============ MATCHES ============
async function loadMatches(){
  if(!CT)return;
  const{data}=await sb.from('matches').select('*').eq('team_id',CT.id).order('date',{ascending:false});
  matches=data||[];renderMatchesList();renderHomeMatches();updateStats();
}
function getMatchChrono(m){
  if(!m.timeline_json)return 0;
  if(m.timeline_json.chronoOn && m.timeline_json.chronoStartedAt){
    return Math.floor((Date.now()-m.timeline_json.chronoStartedAt)/1000);
  }
  return m.timeline_json.chronoS||0;
}
function renderMatchesList(){
  const el=document.getElementById('matches-list');
  if(!CT&&clubVue){el.innerHTML=choisirEquipeHtml('📅','Les matchs se gèrent équipe par équipe (les prochains matchs du club sont sur l\'accueil)','match');return;}
  // Parent : pas d'invitation à « créer un match » (retour de test du 2026-11-20)
  if(!matches.length){el.innerHTML=`<div class="empty"><div class="empty-i">📅</div><div class="empty-t">Aucun match</div><div class="empty-s">${isTeamStaff(CT)?'Crée ton premier match':'Les matchs de l\'équipe apparaîtront ici'}</div></div>`;return;}
  el.innerHTML=matches.map(m=>{
    const d=new Date(m.date).toLocaleDateString('fr-BE',{weekday:'short',day:'2-digit',month:'2-digit'});
    const h=new Date(m.date).toLocaleTimeString('fr-BE',{hour:'2-digit',minute:'2-digit'});
    let sc='–',cls='';
    if(m.score_nous!==null&&m.score_eux!==null){sc=`${m.score_nous}–${m.score_eux}`;cls=m.score_nous>m.score_eux?'win':m.score_nous<m.score_eux?'lose':'draw';}
    const stMap={prevu:'pb Prévu',en_cours:'pg En cours',termine:'pgr Terminé'};
    const[spCls,spTxt]=(stMap[m.statut]||'pgr ?').split(' ');
    const liveInfo = m.statut==='en_cours' ? `<div class="mc-live-info"><span class="mc-chrono">${fmt(getMatchChrono(m))}</span><span class="pill pg" style="font-size:10px;padding:2px 7px">En direct</span></div>` : '';
    return `<div class="mc ${m.statut==='en_cours'?'mc-live':''}" onclick="openMatchDetail('${m.id}')">
      <div class="mc-top"><span class="mc-vs">vs ${m.adversaire}</span><span style="display:flex;align-items:center;gap:8px"><span class="mc-sc ${cls}">${sc}</span>${isAdmin?`<button class="mc-del" onclick="deleteMatch('${m.id}',event)" aria-label="Supprimer le match" title="Supprimer le match">🗑</button>`:''}</span></div>
      ${liveInfo}
      <div class="mc-meta"><span>${d} · ${h}</span><span>${m.lieu==='domicile'?'🏠':'✈️'}</span><span class="pill ${spCls}" style="font-size:10px;padding:2px 7px">${spTxt}</span></div>
    </div>`;
  }).join('');
}
function renderHomeMatches(){
  const el=document.getElementById('home-next');
  if(clubVue)return renderClubHome();
  el.dataset.vue='';
  document.getElementById('home-next-t').textContent='Prochains matchs';
  // matches est trié du plus récent au plus ancien : sans re-tri, l'accueil montrait les
  // 3 matchs prévus les plus LOINTAINS au lieu des 3 prochains.
  const up=matches.filter(m=>m.statut==='prevu').sort((a,b)=>new Date(a.date)-new Date(b.date)).slice(0,3);
  if(!up.length){el.innerHTML=`<div class="empty" style="padding:22px 0"><div class="empty-i">📅</div><div class="empty-t">Aucun match prévu</div></div>`;return;}
  el.innerHTML=up.map(m=>{
    const d=new Date(m.date).toLocaleDateString('fr-BE',{weekday:'long',day:'2-digit',month:'long'});
    const h=new Date(m.date).toLocaleTimeString('fr-BE',{hour:'2-digit',minute:'2-digit'});
    return `<div class="mc" onclick="goPage('match')"><div class="mc-top"><span class="mc-vs">vs ${m.adversaire}</span><span class="pill pb">Prévu</span></div><div class="mc-meta"><span>${d} · ${h}</span><span>${m.lieu==='domicile'?'🏠':'✈️'}</span></div></div>`;
  }).join('');
}
// datetime-local travaille en heure locale sans fuseau ; toISOString() renvoie de l'UTC.
// Les mélanger décale l'heure affichée/enregistrée de son décalage horaire (ex: +1h/+2h
// en Belgique) — d'où l'écart entre l'heure encodée et l'heure visible ensuite.
function toLocalInputValue(d){
  const pad=n=>String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function openMatchCreateModal(){
  if(!CT)return showToast('Sélectionne une équipe','err');
  document.getElementById('m-adv').value='';
  document.getElementById('m-half').value=HALF_MIN[CT.format]||30;
  const now=new Date();now.setMinutes(0);document.getElementById('m-date').value=toLocalInputValue(now);
  openModal('modal-mc');
}
async function saveMatch(){
  const adv=document.getElementById('m-adv').value.trim();
  const dateLocal=document.getElementById('m-date').value;
  const lieu=document.getElementById('m-lieu').value;
  const half=parseInt(document.getElementById('m-half').value)||HALF_MIN[CT.format]||30;
  if(!adv||!dateLocal||!half)return showToast('Remplis tous les champs','err');
  const date=new Date(dateLocal).toISOString();
  // Terrain facultatif (match à domicile) : un chevauchement donne une alerte, pas un blocage (terrains.js)
  const terrain=lieu==='domicile'&&document.getElementById('m-terrain')?.value||null;
  if(terrain&&!await terAlerte(terrain,new Date(dateLocal),terFinMatch(new Date(dateLocal),half)))return;
  const{error}=await sb.from('matches').insert({team_id:CT.id,adversaire:adv,date,lieu,statut:'prevu',timeline_json:{halfDuration:half},terrain_id:terrain});
  if(error)return showToast('Erreur','err');
  closeModal('modal-mc');showToast('Match créé !','ok');await loadMatches();
}

// ============ MATCH DETAIL ============
async function openMatchDetail(id){
  CM=matches.find(m=>m.id===id);if(!CM)return;
  document.getElementById('det-title').textContent=`vs ${CM.adversaire}`;
  document.getElementById('det-sub').textContent=new Date(CM.date).toLocaleDateString('fr-BE',{weekday:'long',day:'2-digit',month:'long',hour:'2-digit',minute:'2-digit'});
  const stMap={prevu:['pb','Prévu'],en_cours:['pg','En cours'],termine:['pgr','Terminé']};
  const[cls,txt]=stMap[CM.statut]||['pgr','?'];
  const sp=document.getElementById('det-status');sp.className='pill '+cls;sp.textContent=txt;
  document.getElementById('match-list-view').style.display='none';
  document.getElementById('match-detail-view').style.display='flex';
  // Festifoot (format sans Live) : calendrier et présences seulement, pas d'onglet Live.
  const liveTab=document.querySelector('.mtab[data-step="live"]');if(liveTab)liveTab.style.display=formatHasLive(CT?.format)?'':'none';

  // Si une sauvegarde précédente n'a pas atteint Supabase (coupure réseau sur le
  // terrain), on repart de cette version locale plus récente plutôt que de la
  // version (périmée) du serveur.
  const pending=CM.statut!=='termine'?loadPendingLocal(CM.id):null;
  if(pending){
    CM.timeline_json=pending.timeline_json;
    CM.score_nous=pending.score_nous;CM.score_eux=pending.score_eux;
    CM.statut=pending.statut||CM.statut;
    pendingSync=true;
  } else {
    pendingSync=false;
  }
  updateSyncBadge();

  // Restaure dès que timeline_json contient une vraie composition (MP non vide),
  // quel que soit le statut. Avant, seul "en_cours"/"termine" restaurait : un match
  // encore "prevu" avec des joueurs déjà placés sur le terrain (avant le coup d'envoi)
  // perdait ce placement à chaque réouverture, alors qu'il était bien sauvegardé.
  if(CM.timeline_json && Object.keys(CM.timeline_json.MP||{}).length){
    const tl=CM.timeline_json;
    halfDuration=tl.halfDuration||HALF_MIN[CT?.format||'8v8'];
    chronoOn=tl.chronoOn===true;
    chronoStartedAt=tl.chronoStartedAt||null;
    if(chronoOn && chronoStartedAt){
      chronoS=Math.floor((Date.now()-chronoStartedAt)/1000);
    } else {
      chronoS=tl.chronoS||0;
    }
    halfN=tl.halfN||1;
    sNous=CM.score_nous||0;sEux=CM.score_eux||0;
    subLog=tl.subLog||[];goals=tl.goals||[];
    MP=tl.MP||{};
    // ensure bench tracking keys exist
    Object.keys(MP).forEach(k=>{MP[k].benchSeconds=MP[k].benchSeconds||0;MP[k].benchSince=(MP[k].benchSince!==undefined?MP[k].benchSince:null)});
    matchStarted=tl.matchStarted||false;
    halfTimePending=tl.halfTimePending===true;
    initialBenchCount=tl.initialBenchCount||0;
    loadPosteLayoutFromTimeline(tl);
  } else {
    posteLayout=getStartingPosteLayout();
    assignment={};
    chronoS=0;halfN=1;
    halfDuration=HALF_MIN[CT?.format||'8v8'];
    sNous=CM.score_nous||0;sEux=CM.score_eux||0;
    subLog=[];goals=[];
    MP={};
    matchStarted=false;
  }
  selected=null;
  loadFormationsForTeam();
  document.getElementById('live-time').textContent=fmt(chronoS);
  document.getElementById('live-badge').textContent=halfN===2?'MT 2':'MT 1';
  document.getElementById('live-badge').style.cssText=halfN===2?'background:var(--amber-bg);color:var(--amber);':'';
  document.getElementById('sc-nous').textContent=sNous;
  document.getElementById('sc-eux').textContent=sEux;
  document.getElementById('sc-eux-lbl').textContent=CM.adversaire.slice(0,12);
  document.getElementById('sc-nous-lbl').textContent=CT.nom.slice(0,10);
  document.getElementById('match-delete-btn').style.display=isAdmin?'inline-flex':'none';
  document.getElementById('match-delete-live-btn').style.display=isAdmin?'block':'none';
  document.getElementById('match-parents-row').style.display=isAdmin?'flex':'none';
  document.getElementById('match-parents-off-btn').style.display=CM.lien_parents?'inline-flex':'none';
  document.getElementById('match-end-btn').style.display=CM.statut==='en_cours'?'inline-flex':'none';
  const chronoBtn=document.getElementById('btn-chrono');
  if(CM.statut==='termine'){
    if(chronoBtn){chronoBtn.textContent='Match terminé';chronoBtn.style.background='var(--bg3)';chronoBtn.disabled=true;}
  } else {
    if(chronoBtn){
      chronoBtn.disabled=false;
      if(!chronoOn){chronoBtn.textContent='▶ Start';chronoBtn.style.background='var(--green)';}
    }
  }
  if(!players.length) await loadPlayers();
  await loadConvs();
  if(chronoOn){
    const btn=chronoBtn;
    if(btn){btn.textContent='⏸ Pause';btn.style.background='var(--amber)';}
    startChronoInterval();
  }
  if(matchDetailInterval)clearInterval(matchDetailInterval);
  if(CM.statut!=='termine'||pendingSync){
    matchDetailInterval=setInterval(refreshActiveMatch,2000);
  }
  if(CM.statut==='termine') switchTab('res');
  else switchTab('conv');
}
// ============ POSTE LAYOUT (formation) ============
function getStartingPosteLayout(){
  // formation par défaut de l'équipe si elle existe, sinon la disposition standard
  const fmt=CT?.format||'8v8';
  loadFormationsForTeam();
  const layout=clonePosteLayout(fmt);
  if(defaultFormation && defaultFormation.layout){
    layout[defaultFormation.orientation]={...layout[defaultFormation.orientation],...defaultFormation.layout};
  }
  return layout;
}
function loadPosteLayoutFromTimeline(tl){
  const fmt=CT?.format||'8v8';
  if(tl.posteLayout){
    posteLayout=clonePosteLayout(fmt);
    posteLayout.portrait={...posteLayout.portrait,...(tl.posteLayout.portrait||{})};
    posteLayout.landscape={...posteLayout.landscape,...(tl.posteLayout.landscape||{})};
    assignment=tl.assignment||{};
  } else if(tl.fieldPositions){
    // migration de l'ancien format (tableau à index fixe avec x,y,playerId)
    posteLayout=clonePosteLayout(fmt);
    assignment={};
    tl.fieldPositions.forEach(p=>{
      if(p.n===undefined)return;
      posteLayout.portrait[p.n]={x:p.x,y:p.y};
      assignment[p.n]=p.playerId||null;
    });
  } else {
    posteLayout=getStartingPosteLayout();
    assignment={};
  }
}
function loadFormationsForTeam(){
  if(!CT)return;
  try{formations=JSON.parse(localStorage.getItem('fc_formations_'+CT.id)||'[]');}catch(e){formations=[];}
  try{defaultFormation=JSON.parse(localStorage.getItem('fc_default_formation_'+CT.id)||'null');}catch(e){defaultFormation=null;}
  try{gkInRotation=localStorage.getItem('fc_gk_rotation_'+CT.id)==='1';}catch(e){gkInRotation=false;}
}
function toggleGkRotation(){
  gkInRotation=document.getElementById('gk-in-rotation').checked;
  if(CT)try{localStorage.setItem('fc_gk_rotation_'+CT.id,gkInRotation?'1':'0');}catch(e){}
  renderField();
}
function saveFormation(){
  if(!CT)return;
  document.getElementById('fn-name').value='Formation '+(formations.length+1);
  openModal('modal-formation-name');
}
function confirmSaveFormation(){
  if(!CT)return;
  const name=document.getElementById('fn-name').value.trim();
  if(!name)return showToast('Donne un nom','err');
  const orientation=currentOrientation();
  formations.push({name,orientation,layout:{...posteLayout[orientation]}});
  localStorage.setItem('fc_formations_'+CT.id,JSON.stringify(formations));
  closeModal('modal-formation-name');
  showToast('Formation sauvegardée','ok');
  renderFormationsBar();
}
function applyFormation(idx){
  const f=formations[idx];if(!f)return;
  posteLayout[f.orientation]={...posteLayout[f.orientation],...f.layout};
  renderField();
  showToast(`Formation "${f.name}" appliquée`,'ok');
}
async function deleteFormation(idx,e){
  e&&e.stopPropagation&&e.stopPropagation();
  const f=formations[idx];if(!f)return;
  if(!await askConfirm(`Supprimer la formation "${f.name}" ?`))return;
  formations.splice(idx,1);
  localStorage.setItem('fc_formations_'+CT.id,JSON.stringify(formations));
  if(defaultFormation && defaultFormation.name===f.name && defaultFormation.orientation===f.orientation){
    defaultFormation=null;localStorage.removeItem('fc_default_formation_'+CT.id);
  }
  renderFormationsBar();
}
function setDefaultFormation(idx,e){
  e&&e.stopPropagation&&e.stopPropagation();
  const f=formations[idx];if(!f)return;
  defaultFormation=f;
  localStorage.setItem('fc_default_formation_'+CT.id,JSON.stringify(f));
  showToast(`"${f.name}" définie par défaut`,'ok');
  renderFormationsBar();
}
function resetToDefaultFormation(){
  const fmt=CT?.format||'8v8';
  const orientation=currentOrientation();
  if(defaultFormation && defaultFormation.orientation===orientation){
    posteLayout[orientation]={...clonePosteLayout(fmt)[orientation],...defaultFormation.layout};
  } else {
    posteLayout[orientation]=clonePosteLayout(fmt)[orientation];
  }
  renderField();saveState();
  showToast('Disposition réinitialisée','ok');
}
function renderFormationsBar(){
  const el=document.getElementById('formations-bar');
  if(!el)return;
  if(!formations.length){el.innerHTML='<span style="font-size:11px;color:var(--text3)">Aucune formation sauvegardée</span>';return;}
  el.innerHTML=formations.map((f,i)=>{
    const isDefault=defaultFormation&&defaultFormation.name===f.name&&defaultFormation.orientation===f.orientation;
    return `<div class="form-chip">
      <span onclick="setDefaultFormation(${i},event)" title="Définir par défaut" style="cursor:pointer;color:${isDefault?'var(--amber)':'var(--text3)'}">★</span>
      <span onclick="applyFormation(${i})" style="cursor:pointer">${f.name}</span>
      <span onclick="deleteFormation(${i},event)" style="cursor:pointer;color:var(--text3);padding:0 2px">✕</span>
    </div>`;
  }).join('');
}
function closeMatchDetail(){
  document.getElementById('match-list-view').style.display='block';
  document.getElementById('match-detail-view').style.display='none';
  if(matchDetailInterval){clearInterval(matchDetailInterval);matchDetailInterval=null;}
  CM=null;chronoS=0;halfN=1;sNous=0;sEux=0;MP={};subLog=[];goals=[];posteLayout={portrait:{},landscape:{}};assignment={};selected=null;matchStarted=false;chronoOn=false;chronoStartedAt=null;clearInterval(chronoIv);chronoIv=null;
  setLiveActive(false);
}
// Lien public « suivi du match » pour les parents (page match-parents.html, sans compte).
// Créé côté base par match_lien_parents (encadrement seulement), révocable.
async function shareParentsLink(){
  if(!CM)return;
  const{data,error}=await sb.rpc('match_lien_parents',{p_match:CM.id});
  if(error||!data)return showToast('Lien impossible à créer (SQL P1 installé ?)','err');
  CM.lien_parents=data;document.getElementById('match-parents-off-btn').style.display='inline-flex';
  const url=location.origin+'/match-parents.html?l='+data;
  const texte=`Suis le match ${CT?.nom||''} vs ${CM.adversaire} en direct dans FootLink (sans compte) :`;
  try{if(navigator.share){await navigator.share({title:'Suivi du match',text:texte,url});return;}}
  catch(e){if(e.name==='AbortError')return;}
  try{await navigator.clipboard.writeText(texte+' '+url);showToast('Lien copié : colle-le dans WhatsApp','ok');}
  catch(e){await askConfirm('Lien de suivi pour les parents :\n\n'+url);}
}
async function revokeParentsLink(){
  if(!CM||!await askConfirm('Désactiver le lien de suivi ? Les parents qui l\'ont reçu ne verront plus le match.'))return;
  const{error}=await sb.rpc('match_lien_parents',{p_match:CM.id,p_revoquer:true});
  if(error)return showToast('Désactivation refusée','err');
  CM.lien_parents=null;document.getElementById('match-parents-off-btn').style.display='none';
  showToast('Lien désactivé','ok');
}
async function deleteMatch(id,e){
  if(e&&e.stopPropagation) e.stopPropagation();
  if(!isAdmin)return showToast('Accès admin requis','err');
  const m=matches.find(x=>x.id===id);
  if(!m)return;
  if(!await askConfirm(`Supprimer le match vs ${m.adversaire} ?`))return;
  await sb.from('convocations').delete().eq('match_id',id);
  await sb.from('match_players').delete().eq('match_id',id);
  // .select() : sans ligne renvoyée, la base a refusé (droits) — il ne faut pas annoncer un succès
  const{data:del,error:delErr}=await sb.from('matches').delete().eq('id',id).select('id');
  if(delErr||!del?.length)return showToast('Suppression refusée par la base'+(delErr?' : '+delErr.message:''),'err');
  clearPendingLocal(id);
  showToast('Match supprimé','ok');
  if(CM?.id===id){closeMatchDetail();}
  await loadMatches();
}

function switchTab(tab){
  ['conv','live','tl','res'].forEach(t=>document.getElementById('tab-'+t).style.display=t===tab?'block':'none');
  renderMatchSteps(tab);
  setLiveActive(tab==='live');
  if(tab==='live'){ensureComposition();renderField();renderFormationsBar();}
  if(tab==='tl'){renderTimeline();renderGoals();}
  if(tab==='res')renderResume();
}
// Nav v2 — fil en 3 étapes (Convocation · Live · Bilan). La Timeline n'est plus un
// onglet : elle s'ouvre depuis le Bilan, donc 'tl' allume l'étape Bilan.
// Étape "faite" : avant l'étape affichée, ou déjà franchie selon le statut du match.
function renderMatchSteps(tab){
  const order=['conv','live','res'];
  const cur=order.indexOf(tab==='tl'?'res':tab);
  const reached=CM?.statut==='termine'?2:CM?.statut==='en_cours'?1:0;
  document.querySelectorAll('.mtab').forEach(el=>{
    const i=order.indexOf(el.dataset.step);
    el.classList.toggle('active',i===cur);
    el.classList.toggle('done',i!==cur&&(i<cur||i<reached));
  });
}
// Le bouton Start de l'en-tête (iPhone) recopie le vrai #btn-chrono : toggleChrono() et
// l'ouverture d'un match ne modifient que ce dernier (texte ▶ Start / ⏸ Pause et couleur).
function syncTopChronoBtn(){
  const src=document.getElementById('btn-chrono'),dst=document.getElementById('btn-chrono-top');
  if(!src||!dst)return;
  dst.textContent=src.textContent;dst.style.background=src.style.background;dst.disabled=src.disabled;
}
(function(){
  const src=document.getElementById('btn-chrono');
  if(src&&window.MutationObserver)new MutationObserver(syncTopChronoBtn).observe(src,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['style','disabled']});
  syncTopChronoBtn();
})();
function setLiveActive(on){
  document.getElementById('screen-app').classList.toggle('live-active',!!on);
  if(on)watchOrientation(); else stopWatchOrientation();
}
let orientationMQ=null;
function watchOrientation(){
  if(orientationMQ)return;
  orientationMQ=window.matchMedia('(orientation: landscape)');
  landscapeMode=orientationMQ.matches;
  const onChange=()=>{landscapeMode=orientationMQ.matches;if(document.getElementById('tab-live').style.display==='block'){renderField();renderFormationsBar();}};
  orientationMQ.addEventListener?orientationMQ.addEventListener('change',onChange):orientationMQ.addListener(onChange);
  orientationMQ._onChange=onChange;
}
function stopWatchOrientation(){
  if(!orientationMQ)return;
  orientationMQ.removeEventListener?orientationMQ.removeEventListener('change',orientationMQ._onChange):orientationMQ.removeListener(orientationMQ._onChange);
  orientationMQ=null;
}

function toggleKiosk(){
  if(!CM){showToast('Ouvre un match d\'abord','err');return;}
  kioskMode=!kioskMode;
  const screen=document.getElementById('kiosk-screen');
  if(kioskMode){
    if(CM.statut==='prevu'){showToast('Commence le match pour utiliser le kiosk','err');kioskMode=false;return;}
    screen.style.display='flex';
    renderKiosk();
  } else {
    screen.style.display='none';
  }
}

function renderKiosk(){
  if(!CM)return;
  document.getElementById('kiosk-title').textContent=`${CT?.nom||'Équipe'} vs ${CM.adversaire}`;
  document.getElementById('kiosk-sub').textContent=`${CM.statut==='termine'?'Match terminé':CM.statut==='en_cours'?'Match en cours':'Prévu'}`;
  document.getElementById('kiosk-our-name').textContent=CT?.nom.slice(0,10)||'Nous';
  document.getElementById('kiosk-adversaire').textContent=CM.adversaire;
  document.getElementById('kiosk-score-nous').textContent=sNous;
  document.getElementById('kiosk-score-eux').textContent=sEux;
  document.getElementById('kiosk-meta').innerHTML=`<span>${CM.lieu==='domicile'?'🏠 Domicile':'✈️ Extérieur'}</span><span>Mi-${halfN}</span><span>${fmt(chronoS)}</span>`;
  const el=document.getElementById('kiosk-goals');
  if(!goals.length){el.innerHTML='<div style="color:var(--text2);font-size:13px">Aucun but enregistré</div>';return;}
  el.innerHTML=goals.map(g=>`<div class="but-row"><span class="but-min">${butMin(g)}</span><div style="flex:1"><span style="font-size:13px;font-weight:600">${g.scorer}</span>${g.assist?`<div style="font-size:11px;color:var(--text2)">↳ passe : ${g.assist}</div>`:''}</div><span class="pill ${g.adv?'pr':'pg'}" style="font-size:10px">${g.adv?'Concédé':'Marqué'}</span></div>`).join('');
}

// ============ CONVOCATIONS ============
// convRep : dernière réponse d'un parent (A3) par joueur, affichée sous le nom
let convRep={};
async function loadConvs(){
  if(!CM)return;
  if(!players.length){renderConvs();return;}
  const{data}=await sb.from('convocations').select('*').eq('match_id',CM.id);
  convs={};convRep={};(data||[]).forEach(c=>{convs[c.player_id]=c.statut;if(c.reponse_parent)convRep[c.player_id]=c;});
  players.forEach(p=>{if(!convs[p.id])convs[p.id]='inconnu';});
  renderConvs();
}
function renderConvs(){
  const cl=document.getElementById('conv-list');
  if(!players.length){
    cl.innerHTML=`<div class="empty"><div class="empty-i">👶</div><div class="empty-t">Effectif vide pour "${CT?.nom||'?'}"</div><div class="empty-s">Ajoute des joueurs dans l'onglet Joueurs</div></div>`;
    document.getElementById('start-match-area').innerHTML='';
    return;
  }
  cl.innerHTML=players.map(p=>{
    const st=convs[p.id]||'inconnu';
    const presentDisabled = !isAdmin && st!=='present';
    return `<div class="cv">
      <div class="pinit" style="width:30px;height:30px;border-radius:8px;font-size:11px;background:${pCol(p)}22;color:${pCol(p)}">${pInit(p)}</div>
      <div style="flex:1;font-size:13px;font-weight:500">${p.prenom} ${p.nom}${convRep[p.id]?`<div class="pa-rep-badge">👪 Parent : ${({present:'présent',absent:'absent',incertain:'incertain'})[convRep[p.id].reponse_parent]} · ${new Date(convRep[p.id].reponse_le).toLocaleDateString('fr-BE',{day:'numeric',month:'short'})}</div>`:''}</div>
      <div style="display:flex;gap:3px">
        <button class="cvb ${st==='present'?'ap':''} ${presentDisabled?'disabled':''}" onclick="setConv('${p.id}','present')" ${presentDisabled?'disabled':''}>✓</button>
        <button class="cvb ${st==='incertain'?'ai':''}" onclick="setConv('${p.id}','incertain')">?</button>
        <button class="cvb ${st==='absent'?'aa':''}" onclick="setConv('${p.id}','absent')">✗</button>
      </div>
    </div>`;
  }).join('');
  const area=document.getElementById('start-match-area');
  const maxOn=formatPlayers(CT?.format);
  const presents=players.filter(p=>convs[p.id]==='present');
  if(!formatHasLive(CT?.format)){
    area.innerHTML=`<div style="background:var(--bg3);border-radius:var(--rsm);padding:12px;text-align:center;color:var(--text2);font-size:13px">${presents.length} joueur${presents.length>1?'s':''} présent${presents.length>1?'s':''} · ${esc(formatLabel(CT?.format))} : pas de suivi Live, les présences suffisent</div>`;
  } else if(CM.statut==='termine'){
    area.innerHTML=`<div style="background:var(--bg3);border-radius:var(--rsm);padding:12px;text-align:center;color:var(--text2);font-size:13px">Match terminé — voir l'onglet Résumé</div>`;
  } else if(CM.statut==='en_cours'){
    area.innerHTML=`<button class="bp" onclick="switchTab('live')" style="margin-top:0">▶ Reprendre le match en cours</button>`;
  } else {
    const canStart=presents.length>=maxOn;
    const hasComposition = Object.keys(MP||{}).length>0;
    area.innerHTML=`<div style="background:var(--bg3);border-radius:var(--rsm);padding:10px 12px;margin-bottom:10px;font-size:12px;color:${canStart?'var(--green)':'var(--amber)'}">
      ${presents.length} joueur${presents.length>1?'s':''} disponible${presents.length>1?'s':''} · minimum ${maxOn} requis pour un ${CT?.format||'8v8'}
    </div>
    ${hasComposition?`<button class="bp" onclick="startMatch()" style="margin-top:0" ${canStart?'':'disabled'}>▶ Démarrer le match</button>`:`<button class="bp" onclick="validateComposition()" style="margin-top:0" ${canStart?'':'disabled'}>✓ Valider la composition</button>`}`;
  }
}

// Construit/actualise MP à partir des joueurs marqués "présent" (uniquement —
// "incertain"/non renseigné ne compte plus comme disponible). Reflète en continu
// l'état réel des convocations : un joueur toujours convoqué garde sa position et son
// temps de jeu déjà enregistrés ; un joueur retiré des convocations est retiré de MP
// et de son poste sur le terrain.
function ensureComposition(){
  if(!CM||CM.statut==='termine'||matchStarted)return;
  const presentIds=players.filter(p=>convs[p.id]==='present').map(p=>p.id);
  const presentSet=new Set(presentIds);
  const currentIds=Object.keys(MP);
  const same=presentIds.length===currentIds.length && currentIds.every(id=>presentSet.has(id));
  if(same)return;
  const newMP={};
  presentIds.forEach(id=>{
    newMP[id]=MP[id]||{onField:false,playSeconds:0,enteredAt:null,segments:[],poste:players.find(p=>p.id===id)?.numero_poste||null,benchSeconds:0,benchSince:0};
  });
  MP=newMP;
  Object.keys(assignment).forEach(poste=>{
    if(assignment[poste] && !presentSet.has(assignment[poste])) assignment[poste]=null;
  });
  if(!Object.keys(posteLayout.portrait).length && !Object.keys(posteLayout.landscape).length){
    posteLayout=getStartingPosteLayout();
  }
  // Sans ceci, MP n'existe qu'en mémoire locale : le polling live (refreshActiveMatch,
  // 2s) trouve le serveur toujours vide, le considère "plus à jour" et écrase MP —
  // les joueurs affichés sur le banc disparaissaient donc après un très court instant.
  saveState();
}
function validateComposition(){
  if(!CM) return;
  if(CM.statut==='termine') return showToast('Match terminé — impossible','err');
  const maxOn=formatPlayers(CT.format);
  const presents=players.filter(p=>convs[p.id]==='present');
  if(presents.length<maxOn) return showToast(`Minimum ${maxOn} joueurs requis`,'err');
  ensureComposition();
  matchStarted=false;
  saveState();
  showToast('Composition validée — place les joueurs dans l\'onglet Live','ok');
  renderConvs();
}
async function setConv(pid,st){
  if(!isAdmin && st==='present'){
    return showToast('Seul un administrateur peut convoquer un joueur.','err');
  }
  convs[pid]=st;renderConvs();
  await sb.from('convocations').upsert({match_id:CM.id,player_id:pid,statut:st},{onConflict:'match_id,player_id'});
}

// ============ START MATCH ============
function startMatch(){
  if(CM.statut==='termine') return showToast('Ce match est terminé, impossible de le redémarrer.','err');
  // Si le match a déjà été démarré (ex: bouton pressé une 2e fois, ou par réflexe faute
  // de trouver "Terminer le match"), on ne touche plus à rien — cette remise à zéro
  // écrasait un match déjà en cours (chronoS remis à 0 en pleine 2ème mi-temps).
  if(matchStarted){switchTab('live');return;}
  const maxOn=formatPlayers(CT.format);
  const presents=players.filter(p=>convs[p.id]==='present');
  if(presents.length<maxOn) return showToast(`Minimum ${maxOn} joueurs requis`,'err');
  ensureComposition();
  sNous=0;sEux=0;chronoS=0;halfN=1;subLog=[];goals=[];matchStarted=false;
  document.getElementById('sc-nous').textContent='0';document.getElementById('sc-eux').textContent='0';
  document.getElementById('sc-eux-lbl').textContent=CM.adversaire.slice(0,12);
  document.getElementById('sc-nous-lbl').textContent=CT.nom.slice(0,10);
  const sp=document.getElementById('det-status');sp.className='pill pg';sp.textContent='En cours';
  // Passe par saveState() (snapshot complet + retry) au lieu d'un update brut qui
  // remplaçait tout timeline_json par {halfDuration} seul — ça effaçait MP/posteLayout/
  // assignment déjà sauvegardés par les placements faits avant le démarrage.
  CM.statut='en_cours';
  saveState();
  switchTab('live');
}

// ============ CHRONO ============
function startChronoInterval(){
  if(chronoIv)clearInterval(chronoIv);
  chronoIv=setInterval(()=>{
    chronoS++;
    document.getElementById('live-time').textContent=fmt(chronoS);
    if(kioskMode)renderKiosk();
    if(!markerDrag)renderField();
    syncCurrentMatchInMemory();
    if(document.getElementById('match-list-view').style.display==='block')renderMatchesList();
  },1000);
}
function toggleChrono(){
  if(CM?.statut==='termine') return showToast('Ce match est terminé.','err');
  const btn=document.getElementById('btn-chrono');
  // Coup d'envoi : l'onglet Live est accessible directement par le fil d'étapes, sans
  // passer par « Démarrer le match » (qui vérifie les convocations) — on pouvait donc
  // lancer un match sans aucun joueur convoqué. Même contrôle ici.
  if(!chronoOn&&!matchStarted){
    const maxOn=formatPlayers(CT?.format),n=players.filter(p=>convs[p.id]==='present').length;
    if(n<maxOn){showToast(`Convoque au moins ${maxOn} joueurs avant de démarrer (${n} présent${n>1?'s':''})`,'err');switchTab('conv');return;}
  }
  if(!chronoOn){
    if(halfTimePending){
      // Le vrai reset de mi-temps a lieu ici (pas au clic sur "Mi-temps") : freezeTimes()
      // clôture proprement les temps de jeu/banc en cours sur la base du chrono de fin
      // de 1ère mi-temps, puis chronoS repart à 0 pour la 2ème.
      freezeTimes();
      chronoS=0;
      halfTimePending=false;
      document.getElementById('live-time').textContent='00:00';
    }
    // Recule le point de départ du temps déjà écoulé (chronoS) : un spectateur calcule
    // le temps via Date.now()-chronoStartedAt, donc sans ce recul, chaque reprise après
    // pause repartait de zéro pour lui (le temps semblait "se réinitialiser").
    const firstStart=!matchStarted; // distingue le vrai coup d'envoi d'une reprise après pause
    chronoOn=true;chronoStartedAt=Date.now()-chronoS*1000;matchStarted=true;
    btn.textContent='⏸ Pause';btn.style.background='var(--amber)';
    Object.keys(MP).forEach(id=>{
      const mp=MP[id];
      if(mp.onField&&mp.enteredAt===null)mp.enteredAt=chronoS;
      if(!mp.onField && (mp.benchSince===null || mp.benchSince===undefined)) mp.benchSince=chronoS;
      // Mémorise qui était sur le terrain au coup d'envoi, pour l'afficher dans le Résumé.
      if(firstStart){
        mp.starter=mp.onField===true;
        // Un joueur qui débute sur le banc en est déjà à son 1er passage, pas 0.
        if(!mp.onField)mp.subCount=1;
      }
    });
    if(firstStart){
      // Figé au coup d'envoi : le repère de rotation doit rester basé sur l'effectif de
      // départ, pas sur le nombre de remplaçants dispo à l'instant T (qui varie).
      initialBenchCount=Object.values(MP).filter(mp=>!mp.onField).length;
    }
    startChronoInterval();
    saveState();
    // "Terminer le match" n'était affiché/masqué qu'à l'ouverture du match (openMatchDetail),
    // jamais réévalué ensuite : démarrer directement depuis Live sans repasser par
    // "Démarrer le match" dans Convocs le laissait invisible en permanence, forçant un
    // détour par Convocs qui, lui, réinitialisait chronoS en pleine mi-temps 2 (d'où le
    // "compteur revenu à 0"). On le réaffiche ici, au vrai moment où le match démarre.
    document.getElementById('match-end-btn').style.display='inline-flex';
    const spEnd=document.getElementById('det-status');
    if(spEnd){spEnd.className='pill pg';spEnd.textContent='En cours';}
  } else {
    chronoOn=false;chronoStartedAt=null;
    btn.textContent='▶ Start';btn.style.background='var(--green)';
    // Pause = arrête juste le chrono. On NE gèle PAS les temps de jeu ici :
    // ça viderait "Depuis" à chaque Start/Pause alors que le joueur n'a pas bougé.
    clearInterval(chronoIv);renderField();saveState();
  }
}
async function resetTimers(){
  if(!await askConfirm('Réinitialiser tous les chronos (temps de jeu, temps de banc, historique) ? La composition et la disposition sur le terrain sont conservées.'))return;
  if(chronoOn)toggleChrono();
  chronoS=0;halfN=1;subLog=[];goals=[];matchStarted=false;
  Object.keys(MP).forEach(id=>{
    const mp=MP[id];
    mp.playSeconds=0;mp.segments=[];mp.benchSeconds=0;mp.stintCarry=0;
    mp.enteredAt=mp.onField?0:null;
    mp.benchSince=mp.onField?null:0;
  });
  document.getElementById('live-time').textContent='00:00';
  document.getElementById('live-badge').textContent='MT 1';
  document.getElementById('live-badge').style.cssText='';
  renderField();renderGoals();saveState();
  showToast('Chronos réinitialisés','ok');
}
function currentPosteOf(id){
  const entry=Object.entries(assignment).find(([,pid])=>pid===id);
  return entry?entry[0]:null;
}
function freezeTimes(){
  Object.keys(MP).forEach(id=>{
    const mp=MP[id];
    if(mp.enteredAt!==null&&mp.onField){mp.segments.push({from:mp.enteredAt,to:chronoS,half:halfN,poste:currentPosteOf(id)});mp.playSeconds+=chronoS-mp.enteredAt;mp.enteredAt=null;}
    mp.stintCarry=0;
    if(mp && !mp.onField && mp.benchSince!==null){mp.benchSeconds=(mp.benchSeconds||0)+(chronoS-mp.benchSince);mp.benchSince=null}
  });
}
function switchHalf(){
  if(CM?.statut==='termine') return showToast('Ce match est terminé.','err');
  if(chronoOn)toggleChrono();
  // Le vrai reset (chrono à 0, temps de jeu/banc rebasés) n'a lieu qu'au prochain Start
  // (voir toggleChrono) : entre-temps, tous les temps affichés restent figés sur leurs
  // valeurs de fin de 1ère mi-temps au lieu de retomber à zéro immédiatement.
  halfN=2;
  halfTimePending=true;
  document.getElementById('live-badge').textContent='MT 2';
  document.getElementById('live-badge').style.cssText='background:var(--amber-bg);color:var(--amber)';
  renderField();saveState();showToast('2ème mi-temps ! Les temps se remettront à jour au prochain Start','ok');
}
function liveSecs(id){const mp=MP[id];if(!mp)return 0;return Math.max(0,mp.playSeconds+(mp.enteredAt!==null?chronoS-mp.enteredAt:0));}
function getBenchSeconds(id){const mp=MP[id];if(!mp)return 0;let secs=(mp.benchSeconds||0);if(mp.benchSince!==null&&mp.benchSince!==undefined)secs+=chronoS-mp.benchSince;return Math.max(0,secs);}
// "Depuis" : durée du passage en cours (remise à zéro à chaque changement terrain/banc), distinct du total ci-dessus.
// stintCarry = temps déjà passé sur le terrain dans ce passage AVANT un changement de
// poste (swapPostes rouvre un segment, donc enteredAt repart de chronoS) : sans lui,
// "Depuis" retombait à 0 dès qu'on changeait un joueur de place sur le terrain.
function stintSecs(id){const mp=MP[id];if(!mp)return 0;if(mp.onField)return mp.enteredAt!==null?Math.max(0,(mp.stintCarry||0)+chronoS-mp.enteredAt):(mp.stintCarry||0);return mp.benchSince!==null&&mp.benchSince!==undefined?Math.max(0,chronoS-mp.benchSince):0;}
// Temps de jeu cumulé par poste occupé (segments passés + le passage en cours), trié
// du plus joué au moins joué. Les segments d'avant l'ajout du suivi par poste n'ont
// pas de champ "poste" et sont ignorés plutôt que faussement regroupés.
function postesBreakdown(id){
  const mp=MP[id];if(!mp)return[];
  const totals={};
  (mp.segments||[]).forEach(seg=>{
    if(seg.poste===undefined||seg.poste===null)return;
    totals[seg.poste]=(totals[seg.poste]||0)+Math.max(0,seg.to-seg.from);
  });
  if(mp.onField&&mp.enteredAt!==null){
    const poste=currentPosteOf(id);
    if(poste!==null)totals[poste]=(totals[poste]||0)+Math.max(0,chronoS-mp.enteredAt);
  }
  return Object.entries(totals).map(([poste,secs])=>({poste,secs})).sort((a,b)=>b.secs-a.secs);
}
function syncCurrentMatchInMemory(){if(!CM)return;const idx=matches.findIndex(m=>m.id===CM.id);if(idx!==-1){matches[idx]={...matches[idx],score_nous:sNous,score_eux:sEux,statut:CM.statut};}}
function chgScore(who,d){
  if(who==='nous'){sNous=Math.max(0,sNous+d);document.getElementById('sc-nous').textContent=sNous;CM&&(CM.score_nous=sNous);} else {sEux=Math.max(0,sEux+d);document.getElementById('sc-eux').textContent=sEux;CM&&(CM.score_eux=sEux);}
  syncCurrentMatchInMemory();saveState();
  if(document.getElementById('tab-res').style.display==='block')renderResume();
}

// ============ TERRAIN : formation + remplacements ============
function pitchSvgMarkup(landscape){
  if(landscape){
    return `<rect width="420" height="300" fill="rgba(255,255,255,0.03)" rx="12"/>
    <rect x="10" y="10" width="400" height="280" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.5"/>
    <line x1="210" y1="10" x2="210" y2="290" stroke="rgba(255,255,255,0.35)" stroke-width="1"/>
    <circle cx="210" cy="150" r="45" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1"/>
    <rect x="10" y="75" width="55" height="150" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>
    <rect x="355" y="75" width="55" height="150" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>
    <rect x="0" y="133" width="6" height="34" fill="rgba(255,255,255,0.5)" rx="2"/>
    <rect x="414" y="133" width="6" height="34" fill="rgba(255,255,255,0.7)" rx="2"/>
    <text x="20" y="150" text-anchor="middle" font-size="7" fill="rgba(255,255,255,0.4)" font-family="DM Sans,sans-serif" transform="rotate(-90 20 150)">Adversaire</text>
    <text x="400" y="150" text-anchor="middle" font-size="7" fill="rgba(255,255,255,0.7)" font-family="DM Sans,sans-serif" transform="rotate(-90 400 150)">Notre but</text>`;
  }
  return `<rect width="300" height="420" fill="rgba(255,255,255,0.03)" rx="12"/>
  <rect x="10" y="10" width="280" height="400" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.5"/>
  <line x1="10" y1="210" x2="290" y2="210" stroke="rgba(255,255,255,0.35)" stroke-width="1"/>
  <circle cx="150" cy="210" r="35" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1"/>
  <circle cx="150" cy="210" r="2" fill="rgba(255,255,255,0.6)"/>
  <rect x="85" y="10" width="130" height="50" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>
  <rect x="110" y="10" width="80" height="22" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>
  <rect x="85" y="360" width="130" height="50" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>
  <rect x="110" y="388" width="80" height="22" fill="none" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>
  <circle cx="150" cy="45" r="2" fill="rgba(255,255,255,0.5)"/>
  <circle cx="150" cy="375" r="2" fill="rgba(255,255,255,0.5)"/>
  <rect x="133" y="0" width="34" height="6" fill="rgba(255,255,255,0.6)" rx="2"/>
  <rect x="133" y="414" width="34" height="6" fill="rgba(255,255,255,0.7)" rx="2"/>
  <text x="150" y="5" text-anchor="middle" font-size="7" fill="rgba(255,255,255,0.4)" font-family="DM Sans,sans-serif">Adversaire</text>
  <text x="150" y="419" text-anchor="middle" font-size="7" fill="rgba(255,255,255,0.7)" font-family="DM Sans,sans-serif">Notre but</text>`;
}

function renderField(){
  const wrap=document.getElementById('terrain-wrap');
  const svg=document.getElementById('terrain-svg');
  const container=document.getElementById('field-players');
  const orientation=currentOrientation();
  wrap.classList.toggle('landscape',landscapeMode);
  document.querySelector('.live-body')?.classList.toggle('landscape',landscapeMode);
  if(svg.dataset.orient!==orientation){
    svg.setAttribute('viewBox',landscapeMode?'0 0 420 300':'0 0 300 420');
    svg.innerHTML=pitchSvgMarkup(landscapeMode);
    svg.dataset.orient=orientation;
  }
  const rect=svg.getBoundingClientRect();
  const W=rect.width,H=rect.height;
  container.innerHTML='';
  container.style.cssText=`position:absolute;top:0;left:0;width:${W}px;height:${H}px;pointer-events:none`;
  const fmtKey=CT?.format||'8v8';
  const postes=getPostes(fmtKey);
  const layout=posteLayout[orientation]||{};

  const benchPlayersRaw=players.filter(p=>MP[p.id]&&MP[p.id].onField===false);
  benchPlayersRaw.forEach(p=>{p._benchSecs=stintSecs(p.id);});
  const benchPlayers=benchPlayersRaw.sort((a,b)=>b._benchSecs-a._benchSecs);

  // Les N joueurs sur le terrain ayant le plus joué (N = nombre de remplaçants
  // disponibles) ressortent en bleu : ce sont les candidats prioritaires à faire
  // sortir, à apparier avec les N remplaçants prêts à entrer. Si d'autres joueurs sont
  // à ±30s du Nème (quasi ex æquo), ils ressortent aussi, même au-delà de N.
  // Gardien (poste 1) hors rotation (case "Gardien inclus" décochée) : jamais proposé.
  const onFieldIds=Object.entries(assignment).filter(([n,id])=>id&&(gkInRotation||Number(n)!==1)).map(([,id])=>id);
  const mostPlayedFieldIds=new Set();
  if(benchPlayers.length>0 && onFieldIds.length){
    const sortedByPlay=[...onFieldIds].sort((a,b)=>liveSecs(b)-liveSecs(a));
    const cutoffIdx=Math.min(benchPlayers.length,sortedByPlay.length)-1;
    const threshold=liveSecs(sortedByPlay[cutoffIdx]);
    sortedByPlay.forEach(id=>{if(liveSecs(id)>=threshold-30)mostPlayedFieldIds.add(id);});
  }

  postes.forEach(n=>{
    const pos=layout[n]||{x:50,y:50};
    const x=W*pos.x/100,y=H*pos.y/100;
    const playerId=assignment[n]||null;
    const p=playerId?players.find(pl=>pl.id===playerId):null;
    const isSel=selected&&selected.type==='field'&&selected.poste===n;
    const isMostPlayed=p&&mostPlayedFieldIds.has(p.id);

    const bubble=document.createElement('div');
    bubble.className='player-bubble'+(isSel?' selected':'')+(isMostPlayed?' most-played':'');
    bubble.style.cssText=`left:${x}px;top:${y}px;pointer-events:auto`;
    bubble.dataset.poste=n;bubble.dataset.type='field';
    if(p){
      const subCount=MP[p.id]?.subCount||0;
      const isStarter=MP[p.id]?.starter===true;
      bubble.innerHTML=`${subCount?`<div class="bb-subcount" title="${subCount} fois sur le banc">${subCount}</div>`:''}${isStarter?`<div class="bb-starter" title="Titulaire">★</div>`:''}<div class="bb-out" onclick="benchPlayerFromField(${n},event)" title="Mettre sur le banc">↓</div>
        <div style="font-size:13px;font-weight:600">${p.prenom} ${p.nom.charAt(0)}.</div>
        <div class="bb-timers"><span class="bb-since">Depuis ${fmt(stintSecs(p.id))}</span><span class="bb-total">Jeu ${fmt(liveSecs(p.id))}</span></div>`;
    } else {
      bubble.innerHTML=`<span style="color:var(--text3)">libre</span>`;
      bubble.style.borderStyle='dashed';bubble.style.borderColor='rgba(255,255,255,.2)';bubble.style.background='rgba(255,255,255,.03)';
    }
    bubble.addEventListener('click',(e)=>{if(e.target.closest('.bb-out'))return;onFieldTap(n);});
    container.appendChild(bubble);

    const marker=document.createElement('div');
    marker.className='poste-marker';
    marker.style.cssText=`left:${x}px;top:${y}px;pointer-events:auto;background:${p?'var(--bg)':'rgba(255,255,255,.06)'}`;
    marker.textContent=n;
    startMarkerDrag(marker,n);
    container.appendChild(marker);
  });

  if(!container.dataset.pitchClickBound){
    container.dataset.pitchClickBound='1';
    container.addEventListener('click',(e)=>{
      if(!selected||e.target!==container)return;
      const fmtNow=CT?.format||'8v8';
      snapToNearestPoste(e,container.clientWidth,container.clientHeight,getPostes(fmtNow),posteLayout[currentOrientation()]||{});
    });
  }

  // Repère simple pour cadencer les rotations : durée du match / nombre total de
  // joueurs convoqués (terrain + banc), gardien exclu par défaut (case à cocher).
  const rotHint=document.getElementById('rotation-hint');
  const gkChk=document.getElementById('gk-in-rotation');
  if(gkChk)gkChk.checked=gkInRotation;
  if(rotHint){
    const totalMin=(halfDuration||HALF_MIN[CT?.format||'8v8'])*2;
    const gkId=assignment[1]||null;
    const totalCount=Object.keys(MP).length-(!gkInRotation&&gkId&&MP[gkId]?1:0);
    rotHint.textContent=totalCount?`⏱ Rotation conseillée : ~toutes les ${Math.round(totalMin/totalCount)} min (${totalCount} joueurs${gkInRotation?'':' (hors gardien)'} · ${totalMin} min de match)`:'';
  }
  const benchArea=document.getElementById('bench-bubbles');
  benchArea.innerHTML='';
  if(!benchPlayers.length){benchArea.innerHTML='<span style="font-size:12px;color:var(--text3)">Aucun remplaçant</span>';}
  else benchPlayers.forEach(p=>{
    const isSel=selected&&selected.type==='bench'&&selected.playerId===p.id;
    const subCount=MP[p.id]?.subCount||0;
    const isStarter=MP[p.id]?.starter===true;
    const bubble=document.createElement('div');
    bubble.className='player-bubble bench'+(isSel?' selected':'');
    bubble.style.cssText=`position:relative;transform:none`;
    bubble.dataset.playerId=p.id;bubble.dataset.type='bench';
    // Même bulle que sur le terrain (nom, puis "Banc" à la place de "Depuis", puis Jeu).
    bubble.innerHTML=`${subCount?`<div class="bb-subcount" title="${subCount} fois sur le banc">${subCount}</div>`:''}${isStarter?`<div class="bb-starter" title="Titulaire">★</div>`:''}
      <div style="font-size:13px;font-weight:600">${p.prenom} ${p.nom.charAt(0)}.</div>
      <div class="bb-timers"><span class="bb-since bb-bench">Banc ${fmt(stintSecs(p.id))}</span><span class="bb-total">Jeu ${fmt(liveSecs(p.id))}</span></div>`;
    bubble.addEventListener('click',()=>onBenchTap(p.id));
    benchArea.appendChild(bubble);
  });
  renderLiveSubLog();
}
function renderLiveSubLog(){
  const el=document.getElementById('live-sub-log');
  if(!el)return;
  const subs=subLog.filter(e=>e.type!=='swap'&&!(e.in||'').startsWith('Positions échangées'));
  if(!subs.length){el.innerHTML='<div style="font-size:11px;color:var(--text3)">Aucun remplacement</div>';return;}
  el.innerHTML=subs.slice().reverse().map(e=>`<div class="sublog-row">
    <span class="sublog-t">${fmt(e.t)}</span>
    ${e.poste!==undefined?`<span class="pill pb" style="font-size:9px;flex-shrink:0">#${e.poste}</span>`:''}
    <span class="sublog-out">↑ ${e.out}</span>
    <span style="color:var(--text3);flex-shrink:0">→</span>
    <span class="sublog-in">↓ ${e.in}</span>
  </div>`).join('');
}

// --- Sélection unifiée : null | {type:'bench',playerId} | {type:'field',poste} ---
function onFieldTap(poste){
  if(!selected){
    if(assignment[poste])selected={type:'field',poste};
    return renderField();
  }
  if(selected.type==='bench')return assignBenchToPoste(selected.playerId,poste);
  if(selected.type==='field'){
    if(selected.poste===poste){selected=null;return renderField();}
    return swapPostes(selected.poste,poste);
  }
}
function onBenchTap(playerId){
  if(selected&&selected.type==='bench'&&selected.playerId===playerId){selected=null;return renderField();}
  if(selected&&selected.type==='field')return assignBenchToPoste(playerId,selected.poste);
  selected={type:'bench',playerId};
  renderField();
}
function snapToNearestPoste(e,W,H,postes,layout){
  const rect=e.currentTarget.getBoundingClientRect();
  const px=(e.clientX-rect.left)/W*100,py=(e.clientY-rect.top)/H*100;
  let best=null,bestD=Infinity;
  postes.forEach(n=>{const pos=layout[n]||{x:50,y:50};const d=Math.hypot(pos.x-px,pos.y-py);if(d<bestD){bestD=d;best=n;}});
  if(best!==null)onFieldTap(best);
}

// Garde une copie de l'état juste avant un remplacement, pour pouvoir l'annuler en cas
// d'erreur de manipulation (un seul niveau — la dernière action seulement).
function snapshotForUndo(){
  lastSubSnapshot={MP:JSON.parse(JSON.stringify(MP)),assignment:{...assignment},subLog:subLog.slice()};
}
function undoLastSub(){
  if(!lastSubSnapshot)return showToast('Rien à annuler','err');
  MP=lastSubSnapshot.MP;assignment=lastSubSnapshot.assignment;subLog=lastSubSnapshot.subLog;
  lastSubSnapshot=null;selected=null;
  renderField();saveState();
  showToast('Dernier changement annulé','ok');
}
function assignBenchToPoste(playerId,poste){
  const outId=assignment[poste]||null;
  const mpIn=MP[playerId];
  if(!mpIn)return;
  snapshotForUndo();
  if(outId){
    const mpOut=MP[outId];
    if(mpOut&&mpOut.enteredAt!==null){mpOut.segments.push({from:mpOut.enteredAt,to:chronoS,half:halfN,poste});mpOut.playSeconds+=chronoS-mpOut.enteredAt;mpOut.enteredAt=null;}
    if(mpOut){mpOut.onField=false;mpOut.benchSince=chronoS;mpOut.stintCarry=0;}
  }
  mpIn.onField=true;mpIn.stintCarry=0;
  if(mpIn.benchSince!==null&&mpIn.benchSince!==undefined){mpIn.benchSeconds=(mpIn.benchSeconds||0)+(chronoS-mpIn.benchSince);mpIn.benchSince=null;}
  mpIn.enteredAt=chronoS;
  assignment[poste]=playerId;
  selected=null;
  if(matchStarted){
    const pOut=outId?players.find(p=>p.id===outId):null;
    const pIn=players.find(p=>p.id===playerId);
    subLog.push({type:'sub',t:chronoS,half:halfN,poste,out:pOut?(pOut.prenom+' '+pOut.nom):'—',in:(pIn?.prenom||'?')+' '+(pIn?.nom||'')});
    showToast(pOut?`${pIn?.prenom} entre pour ${pOut.prenom}`:`${pIn?.prenom} entre en jeu`,'ok');
    // Ne compte que les fois où le joueur part sur le banc (pas quand il entre en jeu).
    if(outId&&MP[outId])MP[outId].subCount=(MP[outId].subCount||0)+1;
  }
  renderField();saveState();
}
function swapPostes(posteA,posteB){
  const idA=assignment[posteA]||null,idB=assignment[posteB]||null;
  // Clôture le segment en cours à l'ancien poste et en rouvre un au nouveau : sans ça,
  // le temps de jeu resterait attribué au poste de départ après l'échange.
  if(matchStarted){
    if(idA&&MP[idA]&&MP[idA].enteredAt!==null){
      const mp=MP[idA];
      mp.segments.push({from:mp.enteredAt,to:chronoS,half:halfN,poste:posteA});
      mp.stintCarry=(mp.stintCarry||0)+chronoS-mp.enteredAt;
      mp.playSeconds+=chronoS-mp.enteredAt;mp.enteredAt=chronoS;
    }
    if(idB&&MP[idB]&&MP[idB].enteredAt!==null){
      const mp=MP[idB];
      mp.segments.push({from:mp.enteredAt,to:chronoS,half:halfN,poste:posteB});
      mp.stintCarry=(mp.stintCarry||0)+chronoS-mp.enteredAt;
      mp.playSeconds+=chronoS-mp.enteredAt;mp.enteredAt=chronoS;
    }
  }
  const tmp=assignment[posteA]||null;
  assignment[posteA]=assignment[posteB]||null;
  assignment[posteB]=tmp;
  selected=null;
  if(matchStarted){
    const a=players.find(p=>p.id===assignment[posteA]),b=players.find(p=>p.id===assignment[posteB]);
    subLog.push({type:'swap',t:chronoS,half:halfN,out:'',in:`Positions échangées${a&&b?' : '+a.prenom+' ↔ '+b.prenom:''}`});
  }
  renderField();saveState();showToast('Positions échangées','ok');
}
function benchPlayerFromField(poste,e){
  e&&e.stopPropagation&&e.stopPropagation();
  const outId=assignment[poste];if(!outId)return;
  snapshotForUndo();
  const mpOut=MP[outId];
  if(mpOut&&mpOut.enteredAt!==null){mpOut.segments.push({from:mpOut.enteredAt,to:chronoS,half:halfN,poste});mpOut.playSeconds+=chronoS-mpOut.enteredAt;mpOut.enteredAt=null;}
  if(mpOut){mpOut.onField=false;mpOut.benchSince=chronoS;mpOut.stintCarry=0;}
  assignment[poste]=null;selected=null;
  if(matchStarted){
    const pOut=players.find(p=>p.id===outId);
    subLog.push({type:'sub',t:chronoS,half:halfN,poste,out:pOut?(pOut.prenom+' '+pOut.nom):'—',in:'banc'});
    showToast(`${pOut?.prenom||'Joueur'} va sur le banc`,'ok');
    if(mpOut)mpOut.subCount=(mpOut.subCount||0)+1;
  }
  renderField();saveState();
}

// --- Glisser un repère de poste (redessine la formation, ne touche pas à l'affectation) ---
function startMarkerDrag(el,poste){
  let startX,startY,startPos,pointerId=null,dragging=false;
  const onMove=e=>{
    if(e.pointerId!==pointerId)return;
    if(!el.isConnected){onUp(e);return;}
    const dx=e.clientX-startX,dy=e.clientY-startY;
    if(!dragging&&Math.hypot(dx,dy)>6){dragging=true;markerDrag=true;}
    if(dragging){
      const container=el.parentElement;
      const wrap=container.getBoundingClientRect();
      let px=startPos.x+(dx/wrap.width)*100,py=startPos.y+(dy/wrap.height)*100;
      px=Math.max(3,Math.min(97,px));py=Math.max(3,Math.min(97,py));
      const orientation=currentOrientation();
      posteLayout[orientation][poste]={x:px,y:py};
      // Repositionne le marker + sa bulle joueur directement (pas de renderField ici :
      // ça recréerait le DOM et casserait la référence `el` suivie par ce drag).
      const left=(wrap.width*px/100)+'px',top=(wrap.height*py/100)+'px';
      el.style.left=left;el.style.top=top;
      const bubble=container.querySelector(`.player-bubble[data-type="field"][data-poste="${poste}"]`);
      if(bubble){bubble.style.left=left;bubble.style.top=top;}
    }
  };
  const onUp=e=>{
    if(e.pointerId!==pointerId)return;
    window.removeEventListener('pointermove',onMove);
    window.removeEventListener('pointerup',onUp);
    window.removeEventListener('pointercancel',onUp);
    if(dragging){renderField();saveState();}
    else onFieldTap(poste);
    dragging=false;markerDrag=null;pointerId=null;
  };
  el.addEventListener('pointerdown',e=>{
    if(e.pointerType==='mouse'&&e.button!==0)return;
    e.preventDefault();e.stopPropagation();
    pointerId=e.pointerId;dragging=false;
    startX=e.clientX;startY=e.clientY;
    startPos={...(posteLayout[currentOrientation()][poste]||{x:50,y:50})};
    window.addEventListener('pointermove',onMove);
    window.addEventListener('pointerup',onUp);
    window.addEventListener('pointercancel',onUp);
  });
}

// ============ GOALS ============
function openGoalModal(adv){
  goalAdv=adv;
  document.getElementById('mg-title').textContent=adv?'But concédé 🔴':'But marqué ⚽';
  const sc=document.getElementById('g-scorer'),as=document.getElementById('g-assist');
  if(adv){sc.innerHTML='<option>Adversaire</option>';as.innerHTML='<option value="">—</option>';} 
  else{
    const opts=players.filter(p=>MP[p.id]).map(p=>`<option value="${p.id}">${p.prenom} ${p.nom}</option>`).join('');
    sc.innerHTML=opts;as.innerHTML='<option value="">Aucun</option>'+opts;
  }
  document.getElementById('g-min').value=Math.floor(chronoS/60)||'';
  openModal('modal-goal');
}
async function saveGoal(){
  const sid=document.getElementById('g-scorer').value;
  const aid=document.getElementById('g-assist').value;
  const scorer=goalAdv?CM.adversaire:(players.find(p=>p.id===sid)?.prenom+' '+(players.find(p=>p.id===sid)?.nom||'')||'?');
  const a=aid&&!goalAdv?players.find(p=>p.id===aid):null;
  closeModal('modal-goal');
  recordGoal(goalAdv,scorer,a?a.prenom+' '+a.nom:null,goalAdv?null:sid,a?aid:null);
}
// Minute d'un but : le chrono repart à 0 à chaque mi-temps → « 2e MT 10' » (sinon 7', 21', 10'…)
const butMin=g=>{const m=g.min!==undefined?g.min:Math.floor((g.t||0)/60);return (g.half>1?g.half+'e MT ':'')+m+"'";};
function recordGoal(adv,scorer,assist,scorerId,assistId,tBut){
  const t=tBut??chronoS,min=Math.floor(t/60);
  const poste=scorerId?currentPosteOf(scorerId):null;
  // pid : identifiant du buteur, utilisé par la page publique pour vérifier son
  // autorisation de publication du prénom (players.publication_ok).
  // aid : identifiant du passeur décisif (comme pid, pour des stats par joueur fiables)
  goals.push({t,min,scorer,assist:assist||null,adv,half:halfN,poste,pid:adv?null:(scorerId||null),aid:adv?null:(assistId||null)});
  if(adv){sEux++;document.getElementById('sc-eux').textContent=sEux;} else {sNous++;document.getElementById('sc-nous').textContent=sNous;}
  renderGoals();syncCurrentMatchInMemory();saveState();showToast('But enregistré !','ok');
}
function openQuickGoalPicker(adv){
  goalAdv=adv;
  if(adv){recordGoal(true,CM.adversaire,null);return;}
  qgT=chronoS;   // minute du but = moment du tap sur ⚽, pas celui du choix du passeur
  document.getElementById('qg-title').textContent='Qui a marqué ?';
  const onField=qgSurTerrain();
  const box=document.getElementById('quick-goal-list');
  if(!onField.length){box.innerHTML='<div style="font-size:12px;color:var(--text3);padding:6px 0">Aucun joueur sur le terrain</div>';}
  else box.innerHTML=onField.map(p=>`<button class="qg-opt" style="border-color:${pCol(p)};color:${pCol(p)}" onclick="quickGoal('${p.id}')">${p.prenom} ${p.nom}</button>`).join('');
  box.innerHTML+=`<button class="qg-opt qg-none" onclick="quickGoal(null)">Sans buteur précis</button>`;
  openModal('modal-quick-goal');
}
let qgT=0,qgButeur=null;
const qgSurTerrain=()=>getPostes(CT?.format||'8v8').map(n=>assignment[n]).filter(Boolean).map(id=>players.find(p=>p.id===id)).filter(Boolean);
// Passe décisive : 2e étape de la même fenêtre, parmi les autres joueurs sur le terrain ;
// « Pas de passe décisive » enregistre le but sans passeur.
function quickGoal(playerId){
  const p=playerId?players.find(pl=>pl.id===playerId):null;
  const autres=p?qgSurTerrain().filter(x=>x.id!==playerId):[];
  if(!p||!autres.length){closeModal('modal-quick-goal');recordGoal(false,p?(p.prenom+' '+p.nom):'But marqué',null,playerId,null,qgT);return;}
  qgButeur=playerId;
  document.getElementById('qg-title').textContent='Passe décisive ?';
  document.getElementById('quick-goal-list').innerHTML=
    `<div class="qg-but">⚽ ${esc(p.prenom+' '+p.nom)}</div>`
    +`<button class="qg-opt qg-none qg-sans" onclick="quickAssist(null)">Pas de passe décisive</button>`
    +autres.map(a=>`<button class="qg-opt" style="border-color:${pCol(a)};color:${pCol(a)}" onclick="quickAssist('${a.id}')">${esc(a.prenom+' '+a.nom)}</button>`).join('');
}
function quickAssist(aid){
  closeModal('modal-quick-goal');
  const p=players.find(pl=>pl.id===qgButeur),a=aid?players.find(pl=>pl.id===aid):null;
  recordGoal(false,p?(p.prenom+' '+p.nom):'But marqué',a?(a.prenom+' '+a.nom):null,qgButeur,aid,qgT);
}
function renderGoals(){
  const el=document.getElementById('goals-list');
  const fp=tlPlayer();
  const list=fp?goals.filter(g=>!g.adv&&(tlMatchesName(g.scorer,fp)||tlMatchesName(g.assist,fp))):goals;
  if(!list.length){el.innerHTML=`<div style="font-size:12px;color:var(--text3);padding:4px 0">${fp?'Aucun but pour '+fp.prenom:'Aucun but enregistré'}</div>`;return;}
  el.innerHTML=list.map(g=>{const time=(g.half>1?g.half+'e MT ':'')+(g.t!==undefined?fmt(g.t):g.min!==undefined?`${g.min}'`:'--');return `<div class="but-row">
    <span class="but-min">${time}</span>
    <span>${g.adv?'🔴':'⚽'}</span>
    <div style="flex:1"><div style="font-size:13px;font-weight:500">${g.scorer}</div>${g.assist?`<div style="font-size:11px;color:var(--text2)">↳ passe : ${g.assist}</div>`:''}</div>
    <span class="pill ${g.adv?'pr':'pg'}" style="font-size:10px">${g.adv?'Concédé':'Marqué'}</span>
  </div>`}).join('');
}

// ============ END MATCH ============
async function endMatch(){
  if(!await askConfirm('Terminer et sauvegarder le match ?'))return;
  if(chronoOn)toggleChrono();freezeTimes();
  CM.statut='termine';
  await saveState();
  const entries=Object.keys(MP).map(pid=>({match_id:CM.id,player_id:pid,titulaire:MP[pid].starter===true,poste_joue:MP[pid].poste,secondes_jeu:MP[pid].playSeconds,segments:MP[pid].segments}));
  sb.from('match_players').upsert(entries,{onConflict:'match_id,player_id'});
  const sp=document.getElementById('det-status');sp.className='pill pgr';sp.textContent='Terminé';
  if(pendingSync){
    showToast('Match terminé, mais pas encore synchronisé (réseau absent) — nouvelle tentative automatique','err');
  } else {
    showToast('Match sauvegardé !','ok');
  }
  await loadMatches();
  switchTab('res');
}
// ============ SAUVEGARDE RÉSILIENTE (résiste aux coupures réseau sur le terrain) ============
// Le match live n'a pas de connexion garantie (terrain sans 4G). Chaque saveState() écrit
// d'abord une copie locale (localStorage) AVANT d'essayer Supabase : si l'écriture réseau
// échoue, rien n'est perdu — le prochain refreshActiveMatch() retentera l'envoi au lieu
// d'écraser l'état local avec la version périmée du serveur (c'était le bug : des
// changements "annulés" après une coupure, et des stats visibles sur un seul appareil).
function pendingKey(matchId){return 'fc_pending_'+matchId;}
function savePendingLocal(matchId,snapshot){
  try{localStorage.setItem(pendingKey(matchId),JSON.stringify(snapshot));}catch(e){}
}
function clearPendingLocal(matchId){
  try{localStorage.removeItem(pendingKey(matchId));}catch(e){}
}
function loadPendingLocal(matchId){
  try{const raw=localStorage.getItem(pendingKey(matchId));return raw?JSON.parse(raw):null;}catch(e){return null;}
}
function updateSyncBadge(){
  const el=document.getElementById('sync-badge');
  if(el)el.style.display=pendingSync?'inline-flex':'none';
}
// saveState() est appelé (sans await) depuis de nombreux endroits du live — placement
// d'un joueur, chrono, mi-temps... Sans file d'attente, deux appels rapprochés peuvent
// partir en parallèle et arriver dans le désordre : le plus ancien, arrivé en dernier,
// écrase alors le plus récent (un placement de joueur pouvait ainsi disparaître).
let saveChain=Promise.resolve();
function saveState(){
  saveChain=saveChain.then(doSaveState,doSaveState);
  return saveChain;
}
async function doSaveState(){
  if(!CM)return;
  syncCurrentMatchInMemory();
  const snapshot={
    score_nous:sNous,
    score_eux:sEux,
    timeline_json:{chronoS,halfN,halfDuration,chronoOn,chronoStartedAt,subLog,goals,MP,posteLayout,assignment,matchStarted,halfTimePending,initialBenchCount},
    // Ne force "en_cours" que si le match a vraiment démarré (chrono lancé au moins
    // une fois). validateComposition() appelle aussi saveState() avant le coup d'envoi
    // (pour ne pas perdre la composition) : sans ce garde-fou, le statut passait en
    // direct dès la validation de la composition, avant même d'avoir démarré.
    statut:CM.statut==='termine'?'termine':(matchStarted?'en_cours':(CM.statut||'prevu'))
  };
  savePendingLocal(CM.id,snapshot);
  pendingSync=true;updateSyncBadge();
  try{
    const{error}=await sb.from('matches').update(snapshot).eq('id',CM.id);
    if(error)throw error;
    pendingSync=false;
    clearPendingLocal(CM.id);
    CM.timeline_json=snapshot.timeline_json;
    CM.score_nous=snapshot.score_nous;CM.score_eux=snapshot.score_eux;CM.statut=snapshot.statut;
    updateSyncBadge();
    if(CM.statut==='termine'&&matchDetailInterval){clearInterval(matchDetailInterval);matchDetailInterval=null;}
  }catch(e){
    // reste en attente : sera retenté par refreshActiveMatch() dès que le réseau revient
    updateSyncBadge();
  }
}

// ============ SCORE EDIT (admin) ============
function openScoreEdit(){
  document.getElementById('se-nous').value=CM.score_nous||0;
  document.getElementById('se-eux').value=CM.score_eux||0;
  openModal('modal-score-edit');
}
async function saveScoreEdit(){
  const sn=parseInt(document.getElementById('se-nous').value)||0;
  const se=parseInt(document.getElementById('se-eux').value)||0;
  sNous=sn;sEux=se;
  // Passe par saveState() (file d'attente + retry) au lieu d'un update brut : celui-ci
  // pouvait arriver avant/après une autre sauvegarde en vol et se faire écraser par une
  // version plus ancienne du score — un des cas du problème de "retour en arrière".
  await saveState();
  closeModal('modal-score-edit');showToast('Score modifié !','ok');
  await loadMatches();
  if(document.getElementById('tab-res').style.display==='block')renderResume();
}

// ============ TIMELINE ============
// matchDetailInterval déclenche refreshActiveMatch() toutes les 2s SANS attendre que
// l'appel précédent soit terminé. En cas de requête lente, deux (ou plus) appels
// pouvaient donc être en vol en même temps — et celui qui finissait EN DERNIER
// écrasait tout (CM=data;), même s'il avait été lancé avant des actions plus
// récentes (start/pause) et ramenait donc une version périmée (chrono à 0 inclus).
// Ce garde-fou fait qu'un seul appel est actif à la fois : les autres sont ignorés,
// le prochain tick (2s plus tard) réessaiera de toute façon.
let refreshInFlight=false;
async function refreshActiveMatch(){
  if(!CM||refreshInFlight)return;
  refreshInFlight=true;
  try{
    if(pendingSync){
      // Des changements locaux n'ont pas encore atteint Supabase : on retente l'envoi
      // au lieu d'aller chercher le serveur, sinon sa version périmée écraserait l'état
      // local plus récent (c'était le bug des changements "annulés").
      await saveState();
      return;
    }
    const {data,error}=await sb.from('matches').select('*').eq('id',CM.id).single();
    if(error||!data) return;
    const sameTimeline = data.timeline_json && CM.timeline_json && JSON.stringify(data.timeline_json)===JSON.stringify(CM.timeline_json);
    if(sameTimeline && data.score_nous===CM.score_nous && data.score_eux===CM.score_eux && data.statut===CM.statut) return;
    CM=data;
  if(CM.timeline_json && (CM.statut==='en_cours' || Object.keys(CM.timeline_json.MP||{}).length)){
    const tl=CM.timeline_json;
    halfDuration=tl.halfDuration||HALF_MIN[CT?.format||'8v8'];
    chronoOn=tl.chronoOn===true;
    chronoStartedAt=tl.chronoStartedAt||null;
    if(chronoOn && chronoStartedAt){
      chronoS=Math.floor((Date.now()-chronoStartedAt)/1000);
    } else {
      chronoS=tl.chronoS||0;
    }
    halfN=tl.halfN||1;
    sNous=CM.score_nous||0;sEux=CM.score_eux||0;
    subLog=tl.subLog||[];goals=tl.goals||[];
    MP=tl.MP||{};
    Object.keys(MP).forEach(k=>{MP[k].benchSeconds=MP[k].benchSeconds||0;MP[k].benchSince=(MP[k].benchSince!==undefined?MP[k].benchSince:null)});
    matchStarted=tl.matchStarted||false;
    halfTimePending=tl.halfTimePending===true;
    initialBenchCount=tl.initialBenchCount||0;
    loadPosteLayoutFromTimeline(tl);
    // Un appareil qui ne fait que regarder (n'a jamais appuyé sur Start) ne recevait
    // le temps à jour qu'au moment où le JSON du match changeait sur le serveur — or
    // il ne change pas à chaque seconde qui passe. Résultat : l'affichage restait figé
    // jusqu'au prochain vrai événement (pause, etc.). On démarre/arrête ici le même
    // ticker local que celui utilisé par l'appareil qui pilote le match (aucune
    // écriture réseau déclenchée par ce ticker, juste l'affichage).
    if(chronoOn){ if(!chronoIv) startChronoInterval(); }
    else if(chronoIv){ clearInterval(chronoIv); chronoIv=null; }
    document.getElementById('live-time').textContent=fmt(chronoS);
    document.getElementById('sc-nous').textContent=sNous;
    document.getElementById('sc-eux').textContent=sEux;
    if(CM.statut==='en_cours'){
      document.getElementById('det-status').className='pill pg';
      document.getElementById('det-status').textContent='En cours';
    }
    document.getElementById('live-badge').textContent=halfN===2?'MT 2':'MT 1';
    if(halfN===2) document.getElementById('live-badge').style.cssText='background:var(--amber-bg);color:var(--amber)';
    else document.getElementById('live-badge').style.cssText='';
  }
    if(document.getElementById('tab-conv').style.display==='block') renderConvs();
    if(document.getElementById('tab-live').style.display==='block') {renderField();renderGoals();}
    if(document.getElementById('tab-tl').style.display==='block') renderTimeline();
    if(document.getElementById('tab-res').style.display==='block') renderResume();
    if(CM.statut==='termine') switchTab('res');
  } finally {
    refreshInFlight=false;
  }
}

// Filtre "un seul joueur" de la timeline (null = tous). Filtre le graphique, les buts
// et les remplacements ; remis à "tous" si le joueur n'est pas dans le match affiché.
let tlFilter=null;
function setTlFilter(id){tlFilter=id||null;renderTimeline();renderGoals();}
function tlPlayer(){return tlFilter?players.find(p=>p.id===tlFilter&&MP[p.id])||null:null;}
function tlMatchesName(txt,p){return !!txt&&txt.includes(`${p.prenom} ${p.nom}`);}
function renderTimeline(){
  const allPresent=players.filter(p=>MP[p.id]);
  if(tlFilter&&!tlPlayer())tlFilter=null;
  const sel=document.getElementById('tl-filter');
  if(sel){
    sel.innerHTML=`<option value="">👥 Tous les joueurs</option>`+allPresent.map(p=>`<option value="${p.id}">${p.prenom} ${p.nom}</option>`).join('');
    sel.value=tlFilter||'';
  }
  const fp=tlPlayer();
  const present=fp?[fp]:allPresent;
  const hS=(halfDuration||HALF_MIN[CT?.format||'8v8'])*60;
  const W=Math.min(380,window.innerWidth-32);
  // Colonne des noms dimensionnée sur le prénom le plus long (au lieu d'un tronquage
  // fixe à 6 caractères qui coupait certains prénoms).
  // Prénom + initiale du nom (comme sur le terrain) : deux "Jules" étaient indiscernables.
  const tlName=p=>`${p.prenom.slice(0,12)} ${(p.nom||'').charAt(0)}.`;
  const maxNameLen=present.length?Math.max(...present.map(p=>tlName(p).length)):6;
  const lW=Math.min(100,Math.max(40,20+maxNameLen*5.5));
  const rowH=26,padT=32,padB=18;
  // Colonne dédiée à droite pour les temps J/B, séparée du graphique — avant, ce texte
  // était dessiné par-dessus la fin des barres de la 2ème MT.
  const rW=44;
  const tW=W-lW-rW;const svgH=padT+present.length*rowH+padB+10;
  const col=CT?.couleur||'#00d68f';const tc='#8ba4c8';const hX=lW+tW/2;
  const xOf=(s,h)=>lW+(h===2?tW/2:0)+Math.min(s,hS)/hS*(tW/2);
  let svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${svgH}" width="100%">`;
  // Légende Jeu/Banc, pour lever l'ambiguïté entre les deux couleurs des barres.
  svg+=`<rect x="0" y="0" width="9" height="9" rx="2" fill="${col}"/><text x="12" y="8" font-size="8" fill="${tc}" font-family="DM Sans,sans-serif">Jeu</text>`;
  svg+=`<rect x="40" y="0" width="9" height="9" rx="2" fill="rgba(255,255,255,0.14)"/><text x="52" y="8" font-size="8" fill="${tc}" font-family="DM Sans,sans-serif">Banc</text>`;
  svg+=`<text x="${lW+tW/4}" y="28" text-anchor="middle" font-size="9" fill="${tc}" font-family="DM Sans,sans-serif">1ère MT</text>`;
  svg+=`<text x="${lW+3*tW/4}" y="28" text-anchor="middle" font-size="9" fill="${tc}" font-family="DM Sans,sans-serif">2ème MT</text>`;
  svg+=`<line x1="${hX}" y1="31" x2="${hX}" y2="${svgH-padB}" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" stroke-dasharray="4,3"/>`;
  [15,30].forEach(m=>[1,2].forEach(h=>{const x=xOf(m*60,h);svg+=`<line x1="${x}" y1="30" x2="${x}" y2="${svgH-padB}" stroke="rgba(255,255,255,0.04)" stroke-width="1"/>`;svg+=`<text x="${x}" y="${svgH-2}" text-anchor="middle" font-size="8" fill="${tc}">${m}'</text>`;}));
  present.forEach((p,i)=>{
    const y=padT+i*rowH;const cy=y+rowH/2;const mp=MP[p.id];
    svg+=`<text x="${lW-4}" y="${cy+4}" text-anchor="end" font-size="10" fill="${tc}" font-family="DM Sans,sans-serif">${tlName(p)}</text>`;
    // Fond = temps sur le banc par défaut ; les segments de jeu sont dessinés par-dessus,
    // donc tout ce qui reste visible en gris clair est bien du temps de banc, pas un trou.
    svg+=`<rect x="${lW}" y="${y+4}" width="${tW}" height="${rowH-8}" rx="3" fill="rgba(255,255,255,0.1)"/>`;
    (mp.segments||[]).forEach(seg=>{const x1=xOf(seg.from,seg.half),x2=xOf(seg.to,seg.half);svg+=`<rect x="${x1}" y="${y+5}" width="${Math.max(x2-x1,2)}" height="${rowH-10}" rx="3" fill="${col}" opacity="0.85"/>`;});
    if(mp.enteredAt!==null&&mp.onField){const x1=xOf(mp.enteredAt,halfN),x2=xOf(chronoS,halfN);svg+=`<rect x="${x1}" y="${y+5}" width="${Math.max(x2-x1,2)}" height="${rowH-10}" rx="3" fill="${col}" opacity="0.4"/>`;}
    const benchS=getBenchSeconds(p.id);
    svg+=`<text x="${W-2}" y="${cy-2}" text-anchor="end" font-size="7" fill="${col}" font-family="DM Mono,monospace">J ${fmt(liveSecs(p.id))}</text>`;
    svg+=`<text x="${W-2}" y="${cy+7}" text-anchor="end" font-size="7" fill="${tc}" font-family="DM Mono,monospace">B ${fmt(benchS)}</text>`;
  });
  svg+=`</svg>`;
  document.getElementById('tl-chart').innerHTML=svg;
  const logEl=document.getElementById('sub-log');
  // Un changement = un bloc : en-tête (heure, MT, poste) puis une ligne par joueur
  // (qui sort / qui entre), au lieu de tout sur une ligne qui s'entassait sur iPhone.
  const log=fp?subLog.filter(e=>tlMatchesName(e.out,fp)||tlMatchesName(e.in,fp)||(e.type==='swap'&&(e.in||'').includes(fp.prenom))):subLog;
  if(!log.length){logEl.innerHTML=`<div style="font-size:12px;color:var(--text3)">${fp?'Aucun changement pour '+fp.prenom:'Aucun remplacement'}</div>`;return;}
  logEl.innerHTML=log.map(e=>`<div class="tl-sub">
    <div class="tl-sub-head">
      <span class="tl-sub-t">${fmt(e.t)}</span>
      <span class="pill pb" style="font-size:10px">MT${e.half}</span>
      ${e.poste!==undefined&&e.poste!==null?`<span class="pill pgr" style="font-size:10px">Poste ${e.poste}</span>`:''}
    </div>
    ${e.type==='swap'
      ?`<div class="tl-sub-line" style="color:var(--blue)">⇄ ${(e.in||'').replace(/^Positions échangées\s*:?\s*/,'')||'Positions échangées'}</div>`
      :`<div class="tl-sub-line" style="color:var(--red)">↑ Sort : ${e.out}</div>
        <div class="tl-sub-line" style="color:var(--green)">↓ ${e.in==='banc'?'Aucun remplaçant (joueur mis sur le banc)':'Entre : '+e.in}</div>`}
  </div>`).join('');
}

// ============ RESUME ============
function renderResume(){
  const el=document.getElementById('resume-content');
  if(!CM)return;
  const fin=CM.statut==='termine';
  const sn=CM.score_nous??sNous,se=CM.score_eux??sEux;
  const res=sn>se?'✅ Victoire':sn<se?'❌ Défaite':'🤝 Nul';
  let html=`<div class="ro-banner">
    <div style="font-size:14px;font-weight:600">${res}</div>
    <div class="ro-score" style="color:${sn>se?'var(--green)':sn<se?'var(--red)':'var(--amber)'}">${sn} – ${se}</div>
    <div style="font-size:12px;color:var(--text2)">vs ${CM.adversaire}</div>
  </div>`;
  if(isAdmin&&fin){html+=`<button onclick="openScoreEdit()" class="bsec" style="width:100%;margin-bottom:12px;font-size:13px">✎ Modifier le score</button>`;}
  if(goals.length){
    html+=`<div style="margin-bottom:12px"><div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:.04em;font-weight:500;margin-bottom:7px">Buts</div>`;
    html+=goals.map(g=>`<div class="but-row"><span class="but-min">${butMin(g)}</span><span>${g.adv?'🔴':'⚽'}</span><div style="flex:1"><div style="font-size:13px;font-weight:500">${g.scorer}${g.poste?` <span class="pill pgr" style="font-size:9px;vertical-align:middle">#${g.poste}</span>`:''}</div>${g.assist?`<div style="font-size:11px;color:var(--text2)">↳ passe : ${g.assist}</div>`:''}</div></div>`).join('');
    html+=`</div>`;
  }
  const mpPlayers=players.filter(p=>MP[p.id]);
  if(mpPlayers.length){
    html+=`<div style="font-size:11px;color:var(--text2);text-transform:uppercase;letter-spacing:.04em;font-weight:500;margin-bottom:7px">Temps de jeu</div>`;
    const sorted=[...mpPlayers].sort((a,b)=>liveSecs(b.id)-liveSecs(a.id));
    const max=Math.max(...sorted.map(p=>liveSecs(p.id)),1);
    html+=sorted.map(p=>{
      const s=liveSecs(p.id), b=getBenchSeconds(p.id), pct=Math.round(s/max*100);
      const starter=MP[p.id]?.starter===true;
      const subCount=MP[p.id]?.subCount||0;
      const postes=postesBreakdown(p.id);
      const postesLine=postes.length?postes.map(pb=>`#${pb.poste} ${fmt(pb.secs)}`).join(' · '):null;
      return `<div style="display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--border)">
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:600;color:${pCol(p)}">${p.prenom} ${p.nom}${starter?' <span class="pill pg" style="font-size:9px;vertical-align:middle">★ Titulaire</span>':''}</div>
          <div style="font-size:11px;color:var(--text2);margin-top:3px">Jeu: ${fmt(s)} · Banc: ${fmt(b)}${subCount?` · ${subCount} fois sur le banc`:''}</div>
          ${postesLine?`<div style="font-size:10px;color:var(--text3);margin-top:2px;font-family:var(--mono)">${postesLine}</div>`:''}
        </div>
        <div style="width:80px;height:6px;background:var(--bg3);border-radius:99px;overflow:hidden;flex-shrink:0"><div style="width:${pct}%;height:100%;background:${CT?.couleur||'#00d68f'};border-radius:99px"></div></div>
      </div>`;
    }).join('');
  }
  el.innerHTML=html;
}

// ============ STATS ============
async function updateStats(){
  document.getElementById('sj').textContent=players.length;
  document.getElementById('sm').textContent=matches.length;
  document.getElementById('sv').textContent=matches.filter(m=>m.score_nous!==null&&m.score_nous>m.score_eux).length;
}
// ============ MEMBRES & ACCÈS ============
// Une fiche par personne, avec pour chaque équipe dont JE suis admin : Aucun / Membre / Admin.
// Ses propres accès ne sont pas modifiables ici (évite de se retirer ses droits par erreur).
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Fonction SQL absente (script de sécurité Supabase pas encore exécuté).
function isMissingFn(err){return !!err&&(err.code==='PGRST202'||err.code==='42883'||/could not find the function/i.test(err.message||''));}
// Équipes dont je gère les accès (« Membres & accès ») : depuis R1, plus l'entraîneur ou
// le délégué d'une équipe de club (la base refuserait ses modifications).
function myAdminTeams(){return teams.filter(canManageTeam);}
// Membres & accès : une ligne compacte par personne (résumé de ses accès), dépliable
// pour modifier ses accès ; recherche, filtre par équipe (sélecteur directement sur
// la ligne) et par rôle — utilisable avec beaucoup de membres. Filtres et fiche
// ouverte gardés entre deux rafraîchissements (setAccess recharge la page).
let accFilter={q:'',team:'',role:''},accOpen=null,accTeams=[];
const ACC_OPTS=[['none','Aucun'],['member','Délégué'],['admin','Entraîneur']];
const ACC_LBL={admin:'Entraîneur',member:'Délégué',parent:'Parent'};
async function renderAdminPage(){
  const panel=document.getElementById('admin-team-members');
  accTeams=myAdminTeams();
  if(!accTeams.length){panel.innerHTML=`<div class="empty"><div class="empty-i">🔒</div><div class="empty-t">Réservé à l'encadrement</div><div class="empty-s">Tu n'encadres aucune équipe</div></div>`;return;}
  const {data,error}=await sb.from('team_members').select('id,team_id,role,profile_id,profiles(id,prenom,nom,email)').in('team_id',accTeams.map(t=>t.id));
  if(error){panel.innerHTML=`<div class="empty"><div class="empty-i">⚠️</div><div class="empty-t">Impossible de charger les membres</div></div>`;return;}
  const people={};
  data.forEach(m=>{
    const p=people[m.profile_id]||(people[m.profile_id]={id:m.profile_id,profile:m.profiles||{},roles:{}});
    p.roles[m.team_id]=roleSeg(m.role);
  });
  accPeople=people;
  if(accFilter.team&&!accTeams.some(t=>t.id===accFilter.team))accFilter.team='';
  const opt=(v,l,cur)=>`<option value="${esc(v)}" ${v===cur?'selected':''}>${esc(l)}</option>`;
  panel.innerHTML=`<div class="acc-help"><b>Entraîneur</b> et <b>délégué</b> ont les mêmes droits : effectif, matchs, Live, accès de l'équipe. Touche une personne pour modifier ses accès.</div>
    <div class="acc-tools">
      <input class="fi" id="acc-q" type="search" placeholder="🔎 Rechercher un nom ou un email" value="${esc(accFilter.q)}" oninput="accFilter.q=this.value;accRenderList()">
      <div class="frow">
        <select class="sel" onchange="accFilter.team=this.value;accRenderList()">${opt('','Toutes les équipes',accFilter.team)}${accTeams.map(t=>opt(t.id,t.nom,accFilter.team)).join('')}</select>
        <select class="sel" onchange="accFilter.role=this.value;accRenderList()">${opt('','Tous les rôles',accFilter.role)}${opt('admin','Entraîneurs',accFilter.role)}${opt('member','Délégués',accFilter.role)}</select>
      </div>
    </div>
    <div class="acc-count" id="acc-count"></div>
    <div id="acc-list"></div>`;
  accRenderList();
}
function accRenderList(){
  const q=accFilter.q.trim().toLowerCase(),T=accFilter.team,R=accFilter.role;
  let list=Object.values(accPeople).sort((a,b)=>(b.id===U.id)-(a.id===U.id)||`${a.profile.prenom||''} ${a.profile.nom||''}`.localeCompare(`${b.profile.prenom||''} ${b.profile.nom||''}`));
  if(q)list=list.filter(p=>`${p.profile.prenom||''} ${p.profile.nom||''} ${p.profile.email||''}`.toLowerCase().includes(q));
  if(T)list=list.filter(p=>p.roles[T]&&p.roles[T]!=='none');
  if(R)list=list.filter(p=>T?p.roles[T]===R:Object.values(p.roles).includes(R));
  document.getElementById('acc-count').textContent=`${list.length} personne${list.length>1?'s':''}${T?' dans '+(accTeams.find(t=>t.id===T)?.nom||''):''}`;
  const el=document.getElementById('acc-list');
  if(!list.length){el.innerHTML=`<div class="empty" style="padding:24px 0"><div class="empty-t">Personne ne correspond</div></div>`;return;}
  const seg=(p,t,me)=>{const cur=p.roles[t.id]||'none';
    return `<div class="acc-seg">${ACC_OPTS.map(([v,l])=>`<button class="${cur===v?'on on-'+v:''}" ${me?'disabled':''} onclick="event.stopPropagation();setAccess('${p.id}','${t.id}','${v}')">${l}</button>`).join('')}</div>`;};
  el.innerHTML=list.map(p=>{
    const me=p.id===U.id,open=accOpen===p.id;
    const name=p.profile.prenom?`${p.profile.prenom} ${p.profile.nom||''}`:'Profil inconnu';
    const ini=esc(((p.profile.prenom||'?')[0]+((p.profile.nom||'')[0]||'')).toUpperCase());
    const acces=accTeams.filter(t=>p.roles[t.id]&&p.roles[t.id]!=='none');
    const resume=acces.map(t=>`<span class="acc-chip ${p.roles[t.id]==='admin'?'e':'d'}">${esc(t.nom)} · ${ACC_LBL[p.roles[t.id]]||''}</span>`).join('')||'<span class="acc-chip">Aucun accès</span>';
    // Filtre par équipe : sélecteur directement sur la ligne (gestion rapide d'une équipe)
    const t=T&&accTeams.find(x=>x.id===T);
    return `<div class="acc-line${open?' open':''}">
      <div class="acc-sum" onclick="accOpen=accOpen==='${p.id}'?null:'${p.id}';accRenderList()">
        <div class="avatar">${ini}</div>
        <div class="acc-who"><div class="admin-name">${esc(name)}${me?' <span class="pill pgr" style="font-size:10px">Vous</span>':''}</div>
          <div class="admin-role">${esc(p.profile.email||'—')}</div>
          ${t?'':`<div class="acc-chips">${resume}</div>`}</div>
        ${t?seg(p,t,me):`<span class="acc-arrow">${open?'▴':'▾'}</span>`}
      </div>
      ${open&&!t?`<div class="acc-detail">
        ${accTeams.map(tt=>`<div class="acc-row"><div class="team-sq acc-sq" style="background:${teamSqBg(tt)}">${teamSqInner(tt)}</div><div class="acc-team">${esc(tt.nom)}</div>${seg(p,tt,me)}</div>`).join('')}
        ${me?'<div class="admin-role" style="padding-top:8px">Tes propres accès se modifient par un autre responsable.</div>':`<button class="bsec acc-pwd" style="margin-top:10px" onclick="resetMemberPassword('${p.id}')">🔑 Réinitialiser le mot de passe</button>`}
      </div>`:''}
    </div>`;
  }).join('');
}
let accPeople={};
// Nouveau mot de passe fixé par un admin (Edge Function create-user, action reset_password).
// Le serveur vérifie que l'appelant a le droit de le faire pour cette personne.
async function resetMemberPassword(profileId){
  const p=accPeople[profileId];if(!p)return;
  const name=p.profile.prenom?`${p.profile.prenom} ${p.profile.nom||''}`.trim():'cette personne';
  const c='abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const a=new Uint32Array(10);crypto.getRandomValues(a);
  const password=[...a].map(n=>c[n%c.length]).join('');
  if(!await askConfirm(`Réinitialiser le mot de passe de ${name} ?\n\nNouveau mot de passe : ${password}\n\nL'ancien ne fonctionnera plus.`))return;
  const {error}=await sb.functions.invoke('create-user',{body:{action:'reset_password',profile_id:profileId,password}});
  if(error){
    let msg='';
    try{msg=(await error.context.json()).error;}catch(e){}
    return showToast(msg||'Réinitialisation impossible','err');
  }
  await askConfirm(`✅ Mot de passe de ${name} réinitialisé.\n\nEmail : ${p.profile.email||'—'}\nNouveau mot de passe : ${password}\n\nNote-le et communique-le à la personne.`);
}
async function setAccess(profileId,teamId,role){
  if(profileId===U.id)return;
  const t=teams.find(t=>t.id===teamId);
  let res;
  if(role==='none'){
    if(!await askConfirm(`Retirer l'accès à l'équipe « ${t?.nom||''} » ?`))return;
    res=await sb.from('team_members').delete().eq('team_id',teamId).eq('profile_id',profileId).select();
  } else {
    res=await sb.from('team_members').upsert({team_id:teamId,profile_id:profileId,role},{onConflict:'team_id,profile_id'}).select();
  }
  // Refus des règles Supabase = pas d'erreur mais 0 ligne touchée : on le signale.
  if(res.error||!res.data?.length)showToast('Modification refusée par la base (droits Supabase)','err');
  else showToast('Accès mis à jour','ok');
  await renderAdminPage();
}
async function openTeamMemberModal(){
  const aTeams=myAdminTeams();
  if(!aTeams.length)return showToast('Accès admin requis','err');
  document.getElementById('tm-email').value='';
  document.getElementById('tm-role').value='member';
  const sel=document.getElementById('tm-team');
  sel.innerHTML=aTeams.map(t=>`<option value="${t.id}">${esc(t.nom)}</option>`).join('');
  if(CT&&aTeams.some(t=>t.id===CT.id))sel.value=CT.id;
  document.getElementById('tm-new-on').checked=false;toggleNewAccount();
  ['tm-prenom','tm-nom'].forEach(id=>document.getElementById(id).value='');
  openModal('modal-member');
}
function toggleNewAccount(){
  const on=document.getElementById('tm-new-on').checked;
  document.getElementById('tm-new').style.display=on?'block':'none';
  if(on&&!document.getElementById('tm-pwd').value)genTmPassword();
}
// Mot de passe provisoire lisible (sans 0/O/1/l/I pour éviter les confusions à la dictée).
function genTmPassword(){
  const c='abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const a=new Uint32Array(10);crypto.getRandomValues(a);
  document.getElementById('tm-pwd').value=[...a].map(n=>c[n%c.length]).join('');
}
// Création d'un compte confirmé via l'Edge Function "create-user" (clé secrète côté serveur).
async function createMemberAccount(email,teamId,role){
  const prenom=document.getElementById('tm-prenom').value.trim(),nom=document.getElementById('tm-nom').value.trim();
  const password=document.getElementById('tm-pwd').value;
  if(!prenom||!nom)return showToast('Prénom et nom requis','err');
  if(password.length<8)return showToast('Mot de passe : 8 caractères minimum','err');
  const {data,error}=await sb.functions.invoke('create-user',{body:{email,password,prenom,nom,team_id:teamId,role}});
  if(error){
    let msg='';
    try{msg=(await error.context.json()).error;}catch(e){}
    if(!msg&&/404|not found|Failed to send/i.test(error.message||''))msg='La fonction create-user n\'est pas encore installée dans Supabase';
    return showToast(msg||'Création du compte impossible','err');
  }
  closeModal('modal-member');
  await renderAdminPage();
  // Fenêtre qui reste affichée (un toast disparaît avant qu'on ait noté le mot de passe).
  await askConfirm(`✅ Compte créé pour ${data?.prenom||prenom}.\n\nEmail : ${email}\nMot de passe : ${password}\n\nNote-le et communique-le à la personne.`);
}
async function saveTeamMember(){
  const email=document.getElementById('tm-email').value.trim().toLowerCase();
  const role=document.getElementById('tm-role').value;
  const teamId=document.getElementById('tm-team').value;
  if(!email)return showToast('Email requis','err');
  if(document.getElementById('tm-new-on').checked)return createMemberAccount(email,teamId,role);
  // find_profile_by_email : fonction Supabase réservée aux admins (les profils des autres
  // ne sont pas lisibles directement). Repli sur l'ancienne requête si elle n'existe pas.
  let profile=null;
  const r=await sb.rpc('find_profile_by_email',{e:email});
  if(r.error&&isMissingFn(r.error)){
    const {data}=await sb.from('profiles').select('id,prenom,nom,email').eq('email',email).maybeSingle();
    profile=data;
  } else profile=Array.isArray(r.data)?r.data[0]:r.data;
  if(!profile){
    document.getElementById('tm-new-on').checked=true;toggleNewAccount();
    return showToast('Aucun compte avec cet email : complète prénom, nom et mot de passe pour le créer','err');
  }
  const {data,error}=await sb.from('team_members').upsert({team_id:teamId,profile_id:profile.id,role},{onConflict:'team_id,profile_id'}).select();
  if(error||!data?.length)return showToast('Impossible d\'ajouter (droits Supabase)','err');
  closeModal('modal-member');
  showToast(`${profile.prenom||'Membre'} ajouté(e)`,'ok');
  await renderAdminPage();
}
async function changeMemberRole(memberId,newRole){
  if(!await askConfirm(`Modifier le rôle de ce membre en ${newRole} ?`))return;
  await sb.from('team_members').update({role:newRole}).eq('id',memberId);
  showToast('Rôle mis à jour','ok');
  await renderAdminPage();
}
async function removeTeamMember(memberId){
  if(!await askConfirm('Retirer ce membre de l\'équipe ?'))return;
  await sb.from('team_members').delete().eq('id',memberId);
  showToast('Membre retiré','ok');
  await renderAdminPage();
}

// ============ MON CLUB (CQ / coordinateurs) ============
// Fiche du club (le CQ la modifie), encadrement du club (CQ et coordinateurs, gérés par
// le CQ), équipes du club. Sans club : formulaire de création (le créateur devient CQ).
// Les droits sont vérifiés par la base (RLS + fonctions) ; l'interface ne fait qu'adapter
// ce qu'elle propose.
let clubPageId=null,clubLogo_=null,clubLogoChanged=false;
// true : affiche le formulaire « Créer un autre club » (pour quelqu'un qui a déjà un club)
let clubCreating=false;
async function renderClubPage(){
  const el=document.getElementById('club-content');
  await loadMyClubs();
  // Entraîneur / délégué d'une équipe déjà dans un club : pas de « Créer mon club » (risque de doublon)
  if(!myClubs.length&&!clubCreating&&CT?.club_id){
    const{data:club}=await sb.from('clubs').select('nom,verifie').eq('id',CT.club_id).maybeSingle();
    el.innerHTML=`<div class="card"><div style="font-size:15px;font-weight:600;margin-bottom:6px">🏟 ${esc(club?.nom||'Club')}${club?.verifie?' <span class="pill pg" style="font-size:10px">✓ vérifié</span>':''}</div>
      <div style="font-size:13px;color:var(--text2);line-height:1.45">L'équipe <b>${esc(CT.nom)}</b> fait partie de ce club. La gestion du club (informations, équipes, membres) est réservée au CQ et aux coordinateurs.</div></div>`;
    return;
  }
  if(!myClubs.length||clubCreating){
    el.innerHTML=`<div class="card club-create">
      ${myClubs.length?`<button class="bsec logo-btn" style="margin-bottom:12px" onclick="clubCreating=false;renderClubPage()">← Retour à mon club</button>`:''}
      <div style="font-size:15px;font-weight:600;margin-bottom:4px">${myClubs.length?'Créer un autre club':'Créer mon club'}</div>
      <div style="font-size:12px;color:var(--text2);margin-bottom:12px">Tu en deviendras le CQ (correspondant qualifié). Le club sera visible des autres clubs après vérification par FootLink.</div>
      <div class="fg"><label class="fl">Nom du club</label><input class="fi" id="cc-nom" placeholder="ex : REH Braives"></div>
      <div class="fg"><label class="fl">Province</label><select class="sel" id="cc-prov"><option value="">—</option>${refs.provinces.map(p=>`<option value="${p.id}">${esc(p.nom)}</option>`).join('')}</select></div>
      <div class="fg"><label class="fl">Adresse du terrain</label><input class="fi" id="cc-adr" placeholder="Rue, numéro, code postal, commune"><div style="font-size:11px;color:var(--text3);margin-top:5px">Obligatoire : sert à calculer la distance avec les autres clubs (« Trouver un match »).</div></div>
      <div class="fg"><label class="fl">Matricule ACFF <span style="color:var(--text3);font-weight:400">(optionnel)</span></label><input class="fi" id="cc-mat" inputmode="numeric"></div>
      <button class="bp" onclick="createClub()">Créer le club</button>
    </div>`;
    return;
  }
  // Club affiché : celui choisi, sinon celui de l'équipe courante, sinon le premier
  if(!clubPageId||!isClubStaff(clubPageId))clubPageId=isClubStaff(clubVue)?clubVue:isClubStaff(CT?.club_id)?CT.club_id:myClubs[0].club_id;
  const cid=clubPageId,cq=isClubCQ(cid);
  const [{data:club},{data:mem}]=await Promise.all([
    sb.from('clubs').select('*').eq('id',cid).single(),
    sb.from('club_members').select('id,role,profile_id,profiles(prenom,nom,email)').eq('club_id',cid)]);
  if(!club){el.innerHTML=`<div class="empty"><div class="empty-i">⚠️</div><div class="empty-t">Club introuvable</div></div>`;return;}
  clubLogo_=safeLogo(club);clubLogoChanged=false;
  const prov=refs.provinces.find(p=>p.id===club.province_id)?.nom;
  const clubTeams=teams.filter(t=>t.club_id===cid);
  const chooser=myClubs.length>1?`<div class="club-chooser">${myClubs.map(c=>`<button class="${c.club_id===cid?'on':''}" onclick="clubPageId='${c.club_id}';renderClubPage()">${esc(c.clubs?.nom||'Club')}</button>`).join('')}</div>`:'';
  const head=`<div class="card club-head">
    <div class="club-logo" style="background:${clubLogo_?'transparent':esc(club.couleur1||'var(--bg3)')}">${clubLogo_?`<img class="team-logo" src="${clubLogo_}" alt="">`:'🏟'}</div>
    <div style="flex:1;min-width:0">
      <div style="font-size:17px;font-weight:700">${esc(club.nom)}</div>
      <div style="font-size:12px;color:var(--text2);margin-top:2px">${esc([prov,club.matricule?'Matricule '+club.matricule:''].filter(Boolean).join(' · ')||'—')}</div>
      <div style="margin-top:6px">${club.verifie?'<span class="pill pg" style="font-size:11px">✓ Club vérifié</span>':'<span class="pill pgr" style="font-size:11px">⏳ En attente de vérification</span>'} <span class="pill pb" style="font-size:11px">${cq?'CQ':'Coordinateur'}</span></div>
    </div></div>`;
  const infos=cq?`<div class="card">
    <div class="club-sec">Informations du club</div>
    <div class="fg"><label class="fl">Nom</label><input class="fi" id="cl-nom" value="${esc(club.nom)}"></div>
    <div class="frow">
      <div class="fg"><label class="fl">Province</label><select class="sel" id="cl-prov"><option value="">—</option>${refs.provinces.map(p=>`<option value="${p.id}" ${p.id===club.province_id?'selected':''}>${esc(p.nom)}</option>`).join('')}</select></div>
      <div class="fg"><label class="fl">Matricule</label><input class="fi" id="cl-mat" value="${esc(club.matricule||'')}" inputmode="numeric"></div>
    </div>
    <div class="fg"><label class="fl">Adresse du terrain</label><input class="fi" id="cl-adr" value="${esc(club.adresse||'')}" placeholder="Rue, numéro, code postal, commune"><div style="font-size:11px;margin-top:5px;color:${club.lat!=null?'var(--green)':'var(--amber)'}">${club.lat!=null?'📍 Position connue (distance calculable)':'⚠️ Position inconnue : enregistre l\'adresse pour la calculer'}</div></div>
    <div class="frow">
      <div class="fg"><label class="fl">Couleur 1</label><input class="fi club-color" type="color" id="cl-c1" value="${esc(club.couleur1||'#fdea2e')}"></div>
      <div class="fg"><label class="fl">Couleur 2</label><input class="fi club-color" type="color" id="cl-c2" value="${esc(club.couleur2||'#b0212f')}"></div>
    </div>
    <div class="fg"><label class="fl">Logo</label><div class="logo-row">
      <div class="logo-prev" id="cl-logo-prev">${clubLogo_?`<img class="team-logo" src="${clubLogo_}" alt="">`:'<span>Aucun</span>'}</div>
      <label class="bsec logo-btn">Choisir une image<input type="file" accept="image/*" onchange="pickClubLogo(this)" hidden></label>
    </div></div>
    <button class="bp" onclick="saveClub()">Enregistrer</button>
  </div>`:'';
  const roleLbl=r=>r==='cq'?'CQ':'Coordinateur';
  const staff=`<div class="card">
    <div class="club-sec">Encadrement du club</div>
    <div style="font-size:12px;color:var(--text2);margin-bottom:8px"><b>CQ</b> : tous les droits sur le club. <b>Coordinateur</b> : gère les équipes du club et la recherche de matchs.</div>
    ${(mem||[]).sort((a,b)=>(a.role>b.role?-1:1)).map(m=>{
      const p=m.profiles||{};const me=m.profile_id===U.id;
      return `<div class="club-mem"><div style="flex:1;min-width:0"><div class="admin-name">${esc((p.prenom||'')+' '+(p.nom||''))}${me?' <span class="pill pgr" style="font-size:10px">Vous</span>':''}</div><div class="admin-role">${esc(p.email||'—')}</div></div>
        <span class="pill ${m.role==='cq'?'pg':'pb'}" style="font-size:11px">${roleLbl(m.role)}</span>
        ${(cq||me)?`<button class="bred club-del" onclick="removeClubMember('${m.id}',${me})">${me?'Quitter':'Retirer'}</button>`:''}</div>`;}).join('')}
    ${cq?`<div class="club-add">
      <input class="fi" id="cm-email" type="email" placeholder="email@club.be">
      <select class="sel" id="cm-role"><option value="coordinateur">Coordinateur</option><option value="cq">CQ</option></select>
      <button class="bsec logo-btn" onclick="addClubMember()">Ajouter</button>
    </div><div style="font-size:11px;color:var(--text3);margin-top:6px">La personne doit avoir un compte FootLink (sinon : Membres &amp; accès → + Personne pour le créer).</div>`:''}
  </div>`;
  const equipes=`<div class="card">
    <div class="club-sec" style="display:flex;align-items:center;justify-content:space-between">Équipes du club <button class="badd" onclick="openTeamModal('${cid}')">+ Équipe</button></div>
    ${clubTeams.length?clubTeams.map(t=>`<div class="club-team" onclick="switchTeam('${t.id}')">
      <div class="team-sq acc-sq" style="background:${teamSqBg(t)}">${teamSqInner(t)}</div>
      <div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:600">${esc(t.nom)}</div><div style="font-size:12px;color:var(--text2)">${esc(t.categorie)} · ${esc(formatLabel(t.format))}${t.niveau_id?' · '+esc(refs.niveaux.find(n=>n.id===t.niveau_id)?.libelle||''):''}</div></div>
      <span style="color:var(--text3)">›</span></div>`).join(''):'<div style="font-size:13px;color:var(--text3)">Aucune équipe pour l\'instant</div>'}
  </div>`;
  el.innerHTML=chooser+head+infos+staff+equipes;
}
async function createClub(){
  const nom=document.getElementById('cc-nom').value.trim();
  if(!nom)return showToast('Nom du club obligatoire','err');
  const prov=parseInt(document.getElementById('cc-prov').value)||null;
  const mat=document.getElementById('cc-mat').value.trim()||null;
  const adr=document.getElementById('cc-adr').value.trim();
  if(!adr)return showToast('Adresse du terrain obligatoire','err');
  // La position (distances) ne bloque jamais : si OpenStreetMap ne trouve pas
  // l'adresse ou ne répond pas, le club est créé et la position pourra être
  // recalculée plus tard en corrigeant l'adresse dans la fiche du club.
  const pos=await geocodeAdresse(adr);
  const{data,error}=await sb.rpc('create_club',{p_nom:nom,p_province_id:prov,p_matricule:mat,p_adresse:adr});
  if(error)return showToast(/matricule|unique|duplicate/i.test(error.message)?'Ce matricule est déjà utilisé par un autre club':'Création impossible : '+error.message,'err');
  if(pos)await sb.from('clubs').update({lat:pos.lat,lng:pos.lng}).eq('id',data);
  clubPageId=data;clubCreating=false;
  showToast(pos?'Club créé — tu en es le CQ (📍 '+pos.label+')':'Club créé — position de l\'adresse non trouvée : corrige-la dans la fiche du club pour les distances',pos?'ok':'err');
  await loadMyClubs();await loadTeams();renderClubPage();
}
function pickClubLogo(input){
  const file=input.files&&input.files[0];input.value='';
  if(!file||!file.type.startsWith('image/'))return showToast('Choisis une image','err');
  const url=URL.createObjectURL(file);const img=new Image();
  img.onload=()=>{
    const max=160,r=Math.min(1,max/Math.max(img.width,img.height));
    const c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.width*r));c.height=Math.max(1,Math.round(img.height*r));
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);
    clubLogo_=c.toDataURL('image/png');clubLogoChanged=true;
    document.getElementById('cl-logo-prev').innerHTML=`<img class="team-logo" src="${clubLogo_}" alt="">`;
  };
  img.onerror=()=>{URL.revokeObjectURL(url);showToast('Image illisible','err');};
  img.src=url;
}
async function saveClub(){
  const nom=document.getElementById('cl-nom').value.trim();
  if(!nom)return showToast('Nom du club obligatoire','err');
  const upd={nom,province_id:parseInt(document.getElementById('cl-prov').value)||null,
    matricule:document.getElementById('cl-mat').value.trim()||null,adresse:document.getElementById('cl-adr').value.trim()||null,
    couleur1:document.getElementById('cl-c1').value,couleur2:document.getElementById('cl-c2').value};
  if(clubLogoChanged)upd.logo=clubLogo_;
  if(!upd.adresse)return showToast('Adresse du terrain obligatoire','err');
  const cur=myClubs.find(c=>c.club_id===clubPageId)?.clubs||{};
  let pos=null;
  if(upd.adresse!==(cur.adresse||'')||cur.lat==null){
    pos=await geocodeAdresse(upd.adresse);
    // Adresse changée mais introuvable : on efface l'ancienne position (elle serait fausse)
    if(pos){upd.lat=pos.lat;upd.lng=pos.lng;}else if(upd.adresse!==(cur.adresse||'')){upd.lat=null;upd.lng=null;}
  }
  const{data,error}=await sb.from('clubs').update(upd).eq('id',clubPageId).select();
  if(error)return showToast(/matricule|unique|duplicate/i.test(error.message)?'Ce matricule est déjà utilisé par un autre club':'Enregistrement refusé','err');
  if(!data?.length)return showToast('Enregistrement refusé (réservé au CQ)','err');
  const geoKo=upd.lat===null||(cur.lat==null&&!pos);
  showToast(geoKo?'Club enregistré — position de l\'adresse non trouvée : vérifie la rue, le code postal et la commune':'Club enregistré'+(pos?' (📍 '+pos.label+')':''),geoKo?'err':'ok');
  await loadMyClubs();await loadTeams();renderClubPage();
}
// Position du terrain à partir de l'adresse (OpenStreetMap / Nominatim, gratuit) :
// sert à calculer la distance entre clubs pour « Trouver un match ». Appelé seulement
// à la création du club ou quand son adresse change (règles d'usage : peu de requêtes).
async function geocodeAdresse(adr){
  try{
    const u='https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=be&accept-language=fr&addressdetails=1&q='+encodeURIComponent(adr);
    const r=await fetch(u,{headers:{'Accept':'application/json'}});
    if(!r.ok)return null;
    const j=(await r.json())[0];if(!j)return null;
    const a=j.address||{};
    return{lat:+j.lat,lng:+j.lon,label:a.village||a.town||a.city||a.municipality||j.display_name.split(',')[0]};
  }catch(e){return null;}
}
async function addClubMember(){
  const email=document.getElementById('cm-email').value.trim().toLowerCase();
  const role=document.getElementById('cm-role').value;
  if(!email)return showToast('Email requis','err');
  const r=await sb.rpc('find_profile_by_email',{e:email});
  const profile=Array.isArray(r.data)?r.data[0]:r.data;
  if(!profile)return showToast('Aucun compte avec cet email : crée-le d\'abord (Membres & accès → + Personne)','err');
  const{data,error}=await sb.from('club_members').insert({club_id:clubPageId,profile_id:profile.id,role}).select();
  if(error)return showToast(/duplicate|unique/i.test(error.message)?'Cette personne a déjà ce rôle':'Ajout refusé (réservé au CQ)','err');
  if(!data?.length)return showToast('Ajout refusé (réservé au CQ)','err');
  showToast(`${profile.prenom||'Personne'} ajouté(e) comme ${role==='cq'?'CQ':'coordinateur'}`,'ok');
  renderClubPage();
}
async function removeClubMember(id,me){
  if(!await askConfirm(me?'Quitter ce rôle dans le club ?':'Retirer cette personne de l\'encadrement du club ?'))return;
  const{data,error}=await sb.from('club_members').delete().eq('id',id).select();
  if(error)return showToast(/au moins un CQ/i.test(error.message)?'Un club doit garder au moins un CQ':'Retrait refusé','err');
  if(!data?.length)return showToast('Retrait refusé','err');
  showToast('Rôle retiré','ok');
  await loadMyClubs();await loadTeams();
  if(me&&!isClubStaff(clubPageId))clubPageId=null;
  renderClubPage();
}
function renderHome(){
  if(UP){
    const h=new Date().getHours(),g=h<12?'Bonjour':h<18?'Bon après-midi':'Bonsoir';
    document.getElementById('wname').textContent=`${g} ${UP.prenom} !`;
    const d=new Date().toLocaleDateString('fr-BE',{weekday:'long',day:'numeric',month:'long'});
    document.getElementById('wsub').textContent=d.charAt(0).toUpperCase()+d.slice(1);
  }
}

function renderStatsPage(){
  const el=document.getElementById('stats-content');
  if(!CT){
    el.innerHTML=clubVue?choisirEquipeHtml('📊','Les statistiques sont propres à chaque équipe','stats'):`<div class="empty"><div class="empty-i">🏆</div><div class="empty-t">Choisis une équipe</div><div class="empty-s">Les statistiques sont liées à l'équipe sélectionnée</div></div>`;
    return;
  }
  const played=matches.filter(m=>m.statut!=='prevu');
  const wins=played.filter(m=>m.score_nous!=null&&m.score_nous>m.score_eux).length;
  const draws=played.filter(m=>m.score_nous!=null&&m.score_nous===m.score_eux).length;
  const losses=played.filter(m=>m.score_nous!=null&&m.score_nous<m.score_eux).length;
  const gf=played.reduce((sum,m)=>sum+(m.score_nous||0),0);
  const ga=played.reduce((sum,m)=>sum+(m.score_eux||0),0);
  const nextMatch=matches.filter(m=>m.statut==='prevu').sort((a,b)=>new Date(a.date)-new Date(b.date))[0];
  const recent=played.slice().sort((a,b)=>new Date(b.date)-new Date(a.date)).slice(0,4);
  // Buteurs et passeurs (encadrement seulement : prénoms des enfants). Joueur retrouvé par
  // son identifiant (pid / aid), sinon par le nom enregistré (anciens buts : prénom seul).
  const bp={};
  if(isTeamStaff(CT)){
    const parNom=n=>{if(!n)return null;const x=n.trim().toLowerCase();return players.find(p=>(p.prenom+' '+p.nom).trim().toLowerCase()===x)||players.find(p=>p.prenom.trim().toLowerCase()===x)||null;};
    const compte=(id,nom,k)=>{const p=(id&&players.find(x=>x.id===id))||parNom(nom);if(!p&&!nom)return;const cle=p?p.id:'n:'+nom;(bp[cle]=bp[cle]||{nom:p?`${p.prenom} ${p.nom||''}`.trim():nom,b:0,p:0})[k]++;};
    played.forEach(m=>(m.timeline_json?.goals||[]).filter(g=>!g.adv).forEach(g=>{
      if(g.pid||g.scorer!=='But marqué')compte(g.pid,g.scorer==='But marqué'?null:g.scorer,'b');
      if(g.aid||g.assist)compte(g.aid,g.assist,'p');
    }));
  }
  const classementBP=Object.values(bp).sort((a,b)=>b.b-a.b||b.p-a.p||a.nom.localeCompare(b.nom));
  el.innerHTML=`
    <div class="stats-grid">
      <div class="stat-card"><div class="stat-num">${played.length}</div><div class="stat-label">Matchs joués</div></div>
      <div class="stat-card"><div class="stat-num">${wins}</div><div class="stat-label">Victoires</div></div>
      <div class="stat-card"><div class="stat-num">${draws}</div><div class="stat-label">Nuls</div></div>
      <div class="stat-card"><div class="stat-num">${losses}</div><div class="stat-label">Défaites</div></div>
      <div class="stat-card"><div class="stat-num">${gf}</div><div class="stat-label">Buts pour</div></div>
      <div class="stat-card"><div class="stat-num">${ga}</div><div class="stat-label">Buts contre</div></div>
    </div>
    ${classementBP.length?`<div class="sh" style="margin-top:8px"><span class="st">Buteurs et passeurs</span></div>
    <div class="bp-cl"><div class="bp-l bp-h"><span>Joueur</span><span>⚽ Buts</span><span>↳ Passes</span></div>
      ${classementBP.map(l=>`<div class="bp-l"><span class="n">${esc(l.nom)}</span><b>${l.b||'–'}</b><b>${l.p||'–'}</b></div>`).join('')}</div>`:''}
    <div class="sh" style="margin-top:8px"><span class="st">Prochain match</span></div>
    ${nextMatch?`<div class="mc"><div class="mc-top"><span class="mc-vs">vs ${nextMatch.adversaire}</span><span class="mc-sc pb">Prévu</span></div><div class="mc-meta"><span>${new Date(nextMatch.date).toLocaleDateString('fr-BE',{weekday:'short',day:'2-digit',month:'2-digit'})} · ${new Date(nextMatch.date).toLocaleTimeString('fr-BE',{hour:'2-digit',minute:'2-digit'})}</span><span>${nextMatch.lieu==='domicile'?'🏠':'✈️'}</span></div></div>`:`<div class="empty"><div class="empty-i">⏳</div><div class="empty-t">Aucun match prévu</div></div>`}
    <div class="sh" style="margin-top:14px"><span class="st">Derniers résultats</span></div>
    <div class="recent-list">
      ${recent.length?recent.map(m=>{
        const d=new Date(m.date);
        const score=m.score_nous!=null?`${m.score_nous}–${m.score_eux}`:'–';
        const outcome=m.score_nous>m.score_eux?'pg':m.score_nous<m.score_eux?'pr':'pb';
        return `<div class="recent-item"><div><div style="font-size:13px;font-weight:600">vs ${m.adversaire}</div><div style="font-size:11px;color:var(--text2)">${d.toLocaleDateString('fr-BE',{day:'2-digit',month:'2-digit'})} · ${m.lieu==='domicile'?'Domicile':'Ext.'}</div></div><div class="result ${outcome}">${score}</div></div>`;
      }).join(''):`<div class="empty"><div class="empty-i">📭</div><div class="empty-t">Pas encore de résultats</div><div class="empty-s">${isTeamStaff(CT)?'Joue un match pour voir l\'historique':'Les résultats apparaîtront ici après le premier match'}</div></div>`}
    </div>`;
}

// ============ NAV ============
function goPage(name){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.ni').forEach(n=>n.classList.remove('active'));
  document.getElementById('page-'+name)?.classList.add('active');
  document.getElementById('nav-'+name)?.classList.add('active');
  // Mode focus Live : seulement si on revient sur un match ouvert dans l'onglet Live
  // (sur iPad on peut changer de page depuis la barre latérale réduite).
  document.getElementById('screen-app').classList.toggle('live-active',name==='match'&&document.getElementById('match-detail-view').style.display!=='none'&&document.getElementById('tab-live').style.display==='block');
  if(matchListInterval){clearInterval(matchListInterval);matchListInterval=null;}
  if(name==='players')loadPlayers();
  if(name==='teams')renderTeamsList();
  if(name==='match'){
    loadMatches();
    matchListTick=0;
    matchListInterval=setInterval(()=>{
      if(document.getElementById('page-match').classList.contains('active')){
        renderMatchesList();
        matchListTick++;
        if(matchListTick%5===0)loadMatches();
      }
    },1000);
  }
  if(name==='admin')renderAdminPage();
  if(name==='club')renderClubPage();
  if(name==='reseau')renderReseauPage();
  if(name==='plateforme')renderPlateforme();
  if(name==='stats')loadMatches().then(()=>renderStatsPage());
}
function goAdmin(){
  renderAdminPage();
  goPage('admin');
}
function toggleMode(){
  mdMode=!mdMode;
  const btn=document.getElementById('mode-btn'),b=document.getElementById('md-banner');
  if(mdMode){btn.textContent='🏠 Bureau';btn.classList.add('on');b.style.display='block';}
  else{btn.textContent='⚽ Match';btn.classList.remove('on');b.style.display='none';}
}
// Déconnexion = rechargement complet de l'app. Avant, seules quelques variables étaient
// vidées : la page affichée restait (fiche de match avec les noms de tous les enfants,
// calendrier du club…) et le compte suivant la voyait — constaté le 2026-11-20 en se
// reconnectant comme parent après un coordinateur (appareil partagé). Le rechargement
// remet aussi à zéro l'état des autres modules (propositions, tournois, parents, timers).
function signOut(){sb.auth.signOut().finally(()=>{location.replace(location.pathname);});}

// ============ MODALS & TOASTS ============
function openModal(id){document.getElementById(id).classList.add('open');}
function closeModal(id){document.getElementById(id).classList.remove('open');}

// Remplace window.confirm() : peu fiable (voire silencieusement no-op, renvoyant
// toujours false) dans une PWA iOS ajoutée à l'écran d'accueil (mode standalone, sans
// chrome navigateur pour héberger la boîte de dialogue native). C'est ce qui faisait
// croire que "le match ne se termine plus" — confirm() renvoyait false sans même
// afficher de dialogue, donc endMatch() s'arrêtait immédiatement au if(!confirm(...)).
let askConfirmResolver=null;
function askConfirm(message){
  return new Promise(resolve=>{
    askConfirmResolver=resolve;
    document.getElementById('confirm-message').textContent=message;
    openModal('modal-confirm');
  });
}
function askConfirmResolve(result){
  closeModal('modal-confirm');
  const resolve=askConfirmResolver;askConfirmResolver=null;
  if(resolve)resolve(result);
}
let tt;
function showToast(msg,type=''){const t=document.getElementById('toast');t.textContent=msg;t.className=`toast show ${type}`;clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('show'),2800);}
document.querySelectorAll('.mo').forEach(o=>o.addEventListener('click',function(e){
  if(e.target!==this)return;
  this.classList.remove('open');
  // modal-confirm attend une réponse via une Promise : un tap sur le fond doit résoudre
  // en "annulé", sinon askConfirm() ne se termine jamais et bloque l'appelant.
  if(this.id==='modal-confirm')askConfirmResolve(false);
}));
document.getElementById('t-cat')?.addEventListener('change',function(){document.getElementById('t-fmt').value=['U8','U9'].includes(this.value)?'5v5':'8v8';});

if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
init();
