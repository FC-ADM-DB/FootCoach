# FootLink (dépôt Footcoach)

App web de gestion des clubs de foot de jeunes (Belgique francophone) : effectif, convocations, match en direct, calendrier du club, « Trouver un match » entre clubs, tournois. Site : footlink.be. Tout en français.

## Stack
- HTML/CSS/JS sans build ni npm : `index.html`, `app.js` (cœur), un fichier par module (`plateforme.js` = admin, `demandes.js`, `propositions.js`, `tournois.js`…), `styles.css`.
- Hébergé sur Vercel (branche `main` = production, chaque branche a un aperçu). `.vercelignore` exclut `supabase/`, `.claude/`, `CLAUDE.md`.
- Base Supabase. `app.js` choisit la base selon le mode démo (`SB_DEMO`).
- Test local : `python3 -m http.server 8000` à la racine.

## Bases Supabase
- **FootCoach** `oejcfjthamzgnudofcwi` = PRODUCTION (vraies données d'enfants).
- **FootLink** `shdmzyfdzczhwibwnvdn` = DÉMO / test.
- FootDelegue = ancien projet en pause, ne pas utiliser.

## Règles de travail
- Migrations : fichier `supabase/AAAA-MM-JJ-<code>-<sujet>.sql` + son `-ANNULER.sql`, en `begin; … commit;`. Toujours appliquer et tester sur la DÉMO avant la PRODUCTION. Lire la définition en production (`pg_get_functiondef`) avant de modifier une fonction : la prod peut différer du dépôt.
- Tester les droits dans une transaction annulée (`do $$ … raise exception $$`) en simulant un utilisateur (`request.jwt.claims` + `set local role authenticated`).
- Ajouter les cas dans `supabase/tests/tests-securite.sql`.
- Fonctions admin : `security definer`, commencent par `perform exiger_admin_plateforme();`, `revoke … from public, anon` puis `grant … to authenticated`.
- E-mails : `notif_ajouter(destinataires uuid[], type, titre, texte)` remplit la file `notifications`, envoyée par l'Edge Function `notifier`.
- Confidentialité : aucune donnée de joueur (enfant) hors du club ; l'admin plateforme ne voit que des compteurs. Pages publiques sans prénom d'enfant.
- Code : passer par une branche + pull request ; ne fusionner dans `main` qu'avec l'accord de David.

## Admin plateforme (plateforme.js)
Menu du compte → Gestion des clubs : À vérifier · Demandes · Tous les clubs · Utilisateurs · Niveaux. Fonctions : `admin_clubs`, `admin_stats`, `admin_utilisateurs` (P2), `admin_demandes`, `admin_demande_traiter`, `admin_refuser_club` (P3). Une demande d'accès de parent ne peut être acceptée que par le club (il relie l'enfant).
