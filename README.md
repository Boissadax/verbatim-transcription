# Verbatim

Transcription d'enregistrements audio longs (une heure et plus) avec identification automatique des
intervenants. Chaque voix est repérée, et il suffit de lui donner un nom pour qu'il s'applique à toute la
transcription.

## Ce que fait l'application

- **Fichiers longs et lourds** : jusqu'à 2 Go (MP3, M4A, WAV, OGG, Opus, FLAC, MP4, MOV…). Le fichier part
  directement du navigateur vers le stockage, par morceaux, avec reprise des morceaux en échec.
- **Qui parle** : la transcription arrive découpée par intervenant, avec le temps de parole de chacun.
- **Nommer les voix** : un bouton permet d'écouter un extrait de chaque voix, puis on saisit le nom — il est
  appliqué partout. On peut aussi cliquer sur un nom directement dans le texte.
- **Corriger** : réattribuer un passage à un autre intervenant, fusionner deux intervenants, corriger le texte.
- **Réécouter** : un clic sur un mot lance la lecture à cet instant ; le mot en cours est surligné.
- **Exporter** : copie, `.txt`, `.md`, sous-titres `.srt` / `.vtt`, `.json`.
- **Reprise** : une fois le fichier envoyé, on peut fermer la page ; la transcription réapparaît au retour.

## Comment ça marche

```
Navigateur ──(1) envoi direct par morceaux──▶ Vercel Blob (stockage temporaire)
     │
     ├──(2) POST /api/transcripts ──▶ fonction Vercel ──▶ AssemblyAI (transcription + diarisation)
     │
     └──(3) GET /api/transcripts/:id (toutes les quelques secondes) ──▶ résultat
```

Vercel n'a pas de GPU et limite la durée et la taille des requêtes de ses fonctions : un modèle de
reconnaissance vocale performant ne peut pas y tourner directement. L'application s'appuie donc sur
[AssemblyAI](https://www.assemblyai.com) (modèle `assemblyai-stt-3-7`, avec repli sur `universal-2` pour les
langues qu'il ne couvre pas), dont le traitement est asynchrone : aucune fonction Vercel ne reste ouverte
pendant la transcription, ce qui permet de traiter des enregistrements de plusieurs heures.

Les transcriptions et l'audio sont conservés **dans le navigateur** (IndexedDB). Il n'y a pas de base de
données : rien n'est partagé entre appareils.

## Déploiement sur Vercel

1. **Clé AssemblyAI** — créez un compte sur [assemblyai.com](https://www.assemblyai.com) et copiez votre clé
   API depuis le tableau de bord.
2. **Importer le projet** — sur [vercel.com/new](https://vercel.com/new), importez ce dépôt GitHub. Les
   réglages par défaut (Next.js) conviennent.
3. **Stockage** — dans le projet Vercel, onglet **Storage** → **Create Database** → **Blob**. Un store
   **privé** est recommandé (un store public fonctionne aussi). Connectez-le au projet : la variable
   `BLOB_READ_WRITE_TOKEN` est ajoutée automatiquement.
4. **Variables d'environnement** — dans **Settings → Environment Variables**, ajoutez :
   - `ASSEMBLYAI_API_KEY` : votre clé AssemblyAI ;
   - `APP_PASSWORD` : un code d'accès de votre choix (vivement recommandé, voir ci-dessous).
5. **Redéployer** — onglet **Deployments** → **Redeploy**, pour que les variables soient prises en compte.

> **Pourquoi un code d'accès ?** Sans `APP_PASSWORD`, toute personne qui connaît l'adresse de votre site peut
> lancer des transcriptions facturées sur votre compte AssemblyAI.

### Variables d'environnement

| Variable | Obligatoire | Rôle |
| --- | --- | --- |
| `ASSEMBLYAI_API_KEY` | oui | Clé API AssemblyAI. |
| `BLOB_READ_WRITE_TOKEN` | oui | Jeton du store Vercel Blob (ajouté par Vercel). |
| `APP_PASSWORD` | recommandé | Code d'accès demandé à l'ouverture. |
| `ASSEMBLYAI_SPEECH_MODELS` | non | Modèles par ordre de priorité, séparés par des virgules. Défaut : `assemblyai-stt-3-7,universal-2`. |
| `ASSEMBLYAI_BASE_URL` | non | `https://api.eu.assemblyai.com` pour un traitement dans l'Union européenne. |
| `BLOB_ACCESS` | non | `private` ou `public`. Par défaut, le type du store est détecté automatiquement. |

## Développement local

```bash
npm install
```

```bash
cp .env.example .env.local
```

Renseignez `.env.local` (le jeton Blob se récupère avec `vercel env pull` ou dans l'onglet Storage), puis :

```bash
npm run dev
```

## Confidentialité

- Le fichier audio est déposé dans Vercel Blob le temps de la transcription, puis **supprimé** dès qu'elle
  est terminée. En filet de sécurité, il expire de lui-même au bout d'un jour.
- Avec un store privé, AssemblyAI reçoit un lien signé à durée limitée ; avec un store public, l'URL du
  fichier, non devinable.
- Supprimer une transcription dans l'application l'efface aussi des serveurs d'AssemblyAI.
- L'audio est transmis à AssemblyAI pour être transcrit : consultez leurs conditions avant d'y envoyer des
  enregistrements sensibles, et recueillez l'accord des personnes enregistrées lorsque la loi l'exige.

## Limites connues

- L'historique vit dans le navigateur : il ne suit pas d'un appareil à l'autre et disparaît si l'on efface
  les données du site. Exportez ce que vous voulez conserver.
- Pendant l'envoi du fichier, la page doit rester ouverte (ensuite, ce n'est plus nécessaire).
- La séparation des voix est automatique : sur un enregistrement bruité ou quand les voix se chevauchent,
  quelques passages peuvent être mal attribués — d'où les outils de réattribution et de fusion.

## Structure

```
app/
  page.tsx                  interface (accueil + vue transcription)
  api/upload                jeton d'envoi direct vers Vercel Blob
  api/transcripts           lancement d'une transcription
  api/transcripts/[id]      état / résultat / suppression
  api/audio                 suppression du fichier temporaire
  api/config, api/auth      configuration et code d'accès
components/                 Uploader, HistoryList, TranscriptView, LockScreen
lib/
  store.ts                  file d'attente : envoi → transcription → reprise
  db.ts                     stockage local (IndexedDB)
  export.ts                 exports txt / md / srt / vtt / json
  server/                   appels AssemblyAI, Vercel Blob, contrôle d'accès
```
