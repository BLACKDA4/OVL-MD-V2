<h1 align="center">OVL-MD-V2</h1>

<p align="center">
    <img alt="OVL" src="https://files.catbox.moe/gxcb9p.jpg">
</p>

<p align="center">
    Un bot WhatsApp multi-appareil. N'oubliez pas de laisser une ⭐ (star) pour le projet.
</p>

<p align="center">
    <a href="https://opensource.org/licenses/MIT">
        <img src="https://img.shields.io/badge/License-MIT-green.svg?style=flat-square" alt="MIT License" />
    </a>
    <a href="https://github.com/WhiskeySockets/Baileys">
        <img src="https://img.shields.io/badge/Baileys-Web%20API-orange?style=flat-square" alt="Using Baileys Web API" />
    </a>
    <a href="https://github.com/BLACKDA4/OVL-MD-V2/stargazers">
        <img src="https://img.shields.io/github/stars/BLACKDA4/OVL-MD-V2?style=flat-square" alt="Stars" />
    </a>
    <a href="https://github.com/BLACKDA4/OVL-MD-V2/network/members">
        <img src="https://img.shields.io/github/forks/BLACKDA4/OVL-MD-V2?style=flat-square" alt="Forks" />
    </a>
</p>

---

<details>
  <summary>🚀 Déploiement de OVL-MD-V2</summary>

### 🧬 Étape 1 : Fork du dépôt GitHub  
[![Fork GitHub](https://img.shields.io/badge/Fork%20le%20Repo-100000?style=for-the-badge&logo=github&logoColor=white)](https://github.com/BLACKDA4/OVL-MD-V2/fork)

---

### 🔐 Étape 2 : Générer une SESSION ID

📌 **Conserve la Session-ID dans un endroit sécurisé.** 

[![Obtenir SESSION-ID](https://img.shields.io/badge/Obtenir%20SESSION--ID-0A0A0A?style=for-the-badge&logo=key&logoColor=white)](https://ovl-web.koyeb.app/)  

---

### 🗄️ Étape 3 : Créer une base de données  (au choix)
[![Créer Base de Données](https://img.shields.io/badge/Supabase-Base%20de%20donn%C3%A9es-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)

### 🚀 Étape 4 : Méthodes de déploiement

#### <img src="https://img.shields.io/badge/Heroku-430098?style=for-the-badge&logo=heroku&logoColor=white" height="28" />
- Créez un compte : [Lien Heroku](https://signup.heroku.com/)
- Déploiement rapide : [Déployer sur Heroku](https://dashboard.heroku.com/new?template=https://github.com/BLACKDA4/OVL-MD-V2)

#### <img src="https://img.shields.io/badge/Render-12100E?style=for-the-badge&logo=render&logoColor=white" height="28" />
- Déploiement recommandé via le dépôt [`BLACKDA4/Dokerfile-ovl`](https://github.com/BLACKDA4/Dokerfile-ovl) : créez un **Web Service** depuis `Dockerfile`, puis renseignez les variables d'environnement ci-dessous (dont `SESSION_ID` et `NUMERO_OWNER`).

#### <img src="https://img.shields.io/badge/Render-12100E?style=for-the-badge&logo=render&logoColor=white" height="28" />
- Créez un compte : [Lien Render](https://dashboard.render.com/register)
- Déploiement rapide : [Déployer sur Render](https://dashboard.render.com/web/new)

#### <img src="https://img.shields.io/badge/Koyeb-000000?style=for-the-badge&logo=koyeb&logoColor=white" height="28" />
- Créez un compte : [Lien Koyeb](https://app.koyeb.com/auth/signup)
- Déploiement rapide : [Déployer sur Koyeb](https://app.koyeb.com/deploy?type=git&name=ovl-md&repository=https%3A%2F%2Fgithub.com%2FBLACKDA4%2FOVL-MD-V2&branch=main&builder=dockerfile&instance_type=free&env%5BPREFIXE%5D=.&env%5BNOM_OWNER%5D=Ainz&env%5BNUMERO_OWNER%5D=226xxxxxxxx&env%5BMODE%5D=public&env%5BSESSION_ID%5D=&env%5BSTICKER_PACK_NAME%5D=%E1%B4%8F%E1%B4%A0%CA%9F-%E1%B4%8D%E1%B4%85-%E1%B4%A0%F0%9D%9F%B8&env%5BSTICKER_AUTHOR_NAME%5D=%E1%B4%80%C9%AA%C9%B4%E1%B4%A2%F0%9F%94%85%E2%9C%A8&env%5BNOM_BOT%5D=%F0%9F%A4%96+OVL-MD+BOT+V2)

#### <img src="https://img.shields.io/badge/Panel-grey?style=for-the-badge&logo=windows-terminal&logoColor=white" height="28" />
- Créez un serveur
- Ajoutez le fichier `index.js` ou `main.js`
- Démarrez le bot

#### <img src="https://img.shields.io/badge/GitHub%20Actions-2088FF?style=for-the-badge&logo=github-actions&logoColor=white" height="28" />
- Ajoutez un fichier `.env`
- Créez le fichier `.github/workflows/deploy.yml`

</details>

---

<details>
  <summary>📝 Fichier index.js ou main.js pour déploiement sur panel</summary>

```js
const { spawnSync, spawn } = require('child_process');
const { existsSync, mkdirSync, writeFileSync } = require('fs');

// Ajoutez ici vos variables d'environnement
const env_file = ``;

if (!env_file.trim()) {
  console.error("❌ 'env_file' est vide. Veuillez renseigner vos variables d'environnement avant de lancer le script.");
  process.exit(1);
}

let crashCount = 0;
const crashLimit = 5;
let lastCrashTime = Date.now();
const crashResetDelay = 30000;

function setupProject() {
  if (!existsSync('ovl')) {
    const clone = spawnSync('git', ['clone', 'https://github.com/BLACKDA4/OVL-MD-V2', 'ovl'], { stdio: 'inherit' });
    if (clone.status !== 0) process.exit(1);
  }

  if (!existsSync('ovl/.env')) {
    mkdirSync('ovl', { recursive: true });
    writeFileSync('ovl/.env', env_file);
    console.log("✅ Fichier .env créé avec succès.");
  }

  const install = spawnSync('npm', ['install'], { cwd: 'ovl', stdio: 'inherit' });
  if (install.status !== 0) process.exit(1);
}

function validateSetup() {
  if (!existsSync('ovl/package.json')) {
    process.exit(1);
  }

  const check = spawnSync('npm', ['ls'], { cwd: 'ovl', stdio: 'ignore' });

  if (check.status !== 0) {
    const reinstall = spawnSync('npm', ['install'], { cwd: 'ovl', stdio: 'inherit' });
    if (reinstall.status !== 0) {
      process.exit(1);
    }
  }
}

function launchApp() {
  const pm2 = spawn('npx', ['pm2', 'start', 'Ovl.js', '--name', 'ovl-md', '--attach'], {
    cwd: 'ovl',
    stdio: ['pipe', 'pipe', 'pipe'],
  });

  let restartAttempts = 0;

  pm2.stdout?.on('data', (chunk) => {
    const output = chunk.toString();
    console.log(output);
    if (output.includes('Connexion') || output.includes('ready')) {
      restartAttempts = 0;
    }
  });

  pm2.stderr?.on('data', (chunk) => {
    const output = chunk.toString();
    if (output.includes('restart')) {
      restartAttempts++;
      if (restartAttempts > 3) {
        spawnSync('npx', ['pm2', 'delete', 'ovl-md'], { cwd: 'ovl', stdio: 'inherit' });
        startNodeFallback();
      }
    }
  });

  pm2.on('exit', () => {
    startNodeFallback();
  });

  pm2.on('error', () => {
    startNodeFallback();
  });
}

function startNodeFallback() {
  const child = spawn('node', ['Ovl.js'], { cwd: 'ovl', stdio: 'inherit' });

  child.on('exit', (code) => {
    const now = Date.now();
    if (now - lastCrashTime > crashResetDelay) crashCount = 0;
    crashCount++;
    lastCrashTime = now;

    if (crashCount > crashLimit) {
      return;
    }

    startNodeFallback();
  });
}

setupProject();
validateSetup();
launchApp();
```

</details>

---

<details>
  <summary>⚙️ Fichier .github/workflows/deploy.yml</summary>

```yaml
name: OVL-MD Bot CI

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]
  schedule:
    - cron: '0 */5 * * *'

jobs:
  build:
    runs-on: ubuntu-latest
    strategy:
      matrix:
        node-version: [20.x]
    steps:
      - uses: actions/checkout@v3
      - uses: actions/setup-node@v3
        with:
          node-version: ${{ matrix.node-version }}
      - run: |
          sudo apt update
          sudo apt install -y ffmpeg
          npm i
      - run: timeout 18300s npm run Ovl
```

</details>

---

<details>
  <summary>🔐 Exemple de fichier .env</summary>

```env
PREFIXE=.
NOM_OWNER=Ainz
NUMERO_OWNER=226xxxxxxxx
MODE=public
SESSION_ID=
STICKER_PACK_NAME=ᴏᴠʟ-ᴍᴅ-ᴠ𝟸
STICKER_AUTHOR_NAME=ᴀɪɴᴢ🔅✨
NOM_BOT=🤖 OVL-MD BOT V2
AI_PROVIDER=openrouter
AI_API_KEY=sk-or-v1-xxxx
AI_MODEL=nvidia/nemotron-3.5-lightning:free
# Alternative Gemini (clé gratuite sur https://aistudio.google.com/apikey) :
# AI_PROVIDER=gemini
# AI_API_KEY=AQ....
# AI_MODEL=gemini-flash-lite-latest
AI_ENABLE_TOOLS=true
# Optionnel (YouTube sur Render ; sans ces variables, repli audio SoundCloud
# et vidéo PeerTube automatique quand YouTube est bloqué) :
# YTDLP_COOKIES=
# YTDLP_PROXY=
# INVIDIOUS_API_URL=   # optionnel, instance(s) Invidious de secours (défaut: invidious.darkness.services puis yt.chocolatemoo53.com)
# PIPED_API_URL=
# COBALT_API_URL=
```

</details>

---

### 🤖 Chatbot agent & musique (correctifs)

- **`.play` / `.song`** (et `.video`, `.yta`, `.ytv`) : utilise `yt-dlp` (installé par le `Dockerfile`, téléchargé automatiquement au besoin), avec runtime JavaScript Node, rotation automatique des `player_client` YouTube et cache de la stratégie qui fonctionne.
  - **Render / IP datacenter bloquée** (`Sign in to confirm you're not a bot`) : YouTube exige souvent des cookies ou une IP moins suspecte. Options (dans l'ordre) :
    1. **Cookies YouTube** : connectez-vous à YouTube dans une fenêtre de navigation privée, exportez un `cookies.txt` (format Netscape), puis collez son contenu (brut ou base64) dans `YTDLP_COOKIES` sur Render — ou montez le fichier et pointez `YTDLP_COOKIES_FILE`. Utilisez de préférence un compte dédié : YouTube fait tourner les cookies, il faudra les réexporter de temps en temps.
    2. **Proxy résidentiel** : `YTDLP_PROXY=http://user:pass@hote:port`.
    3. **Secours automatique audio — SoundCloud (sans clé ni cookies)** : YouTube bloque désormais aussi les requêtes InnerTube directes depuis les IP Render (HTTP 403) et les instances Invidious/Piped publiques sont hors service ou bloquées. Le bot récupère donc l'audio sur **SoundCloud** via son **API publique interne** : recherche `/search/tracks` (~0,5 s) avec le `client_id` public extrait du site (mis en cache 12 h), puis téléchargement direct du flux HLS AAC (`audio/mp4`, envoyé tel quel à WhatsApp pour éviter une conversion ffmpeg lente), avec repli `yt-dlp scsearch` si l'API échoue. Les morceaux téléchargés sont gardés en cache mémoire borné (15 min, ~80 Mo max) pour les redemandes. La légende indique `🌐 Source : SoundCloud`.
    4. **Secours automatique vidéo — PeerTube via SepiaSearch (sans clé ni cookies)** : pour `.video` et `.ytv`, le bot interroge l'index public **SepiaSearch** (`sepiasearch.org`), classe les vidéos par pertinence du titre **et proximité de durée avec la vidéo demandée**, essaie jusqu'à 3 résultats (certaines instances renvoient 403), lit l'API publique de l'instance PeerTube pour choisir un fichier MP4 ≈ 360p déjà sous ~13,5 Mo (sinon le plus petit disponible, puis recompression ffmpeg si nécessaire), avec un délai global borné (~25 s) pour ne jamais bloquer la commande. La légende indique `🌐 Source : PeerTube`. Le contenu est une vidéo PeerTube correspondant à la recherche (elle peut différer de la vidéo YouTube d'origine) puisque YouTube reste inaccessible depuis Render. Dailymotion reste tenté en dernier recours.
    5. **Optimisation de la latence (correctif « 6-7 minutes »)** : les métadonnées YouTube passent désormais par un **chemin rapide** (recherche HTML YouTube ou oEmbed/watch HTML, ~1-2 s, avec caches) avant tout lancement de `yt-dlp` ; le téléchargement fait une **course parallèle** entre la source alternative (SoundCloud/PeerTube, ~2-10 s) et `yt-dlp` (une seule stratégie). Après un blocage anti-bot détecté, `yt-dlp` est mis en pause **1 heure** et un seul test en arrière-plan est autorisé à la fois ; les secours Invidious/Piped/Cobalt sont limités à 15 s puis désactivés 30 min en cas d'échec. Résultat mesuré : `.play` en ~5-6 s (au lieu de 6-7 min) et `.video` en ~9-11 s.
    6. **Secours Invidious / Piped / Cobalt (optionnels)** : si les sources alternatives échouent, le bot essaie encore Invidious (`INVIDIOUS_API_URL`, défaut `invidious.darkness.services` puis `yt.chocolatemoo53.com`), Piped (`PIPED_API_URL`) puis Cobalt (`COBALT_API_URL` + éventuel `COBALT_API_KEY`) si configurés, avec un plafond de 15 s. Ces services publics sont actuellement inutilisables depuis Render (403/forbidden/instances mortes), mais restent disponibles si vous hébergez la vôtre.
    7. `YTDLP_FORCE_IPV4=true` peut aider si l'IPv6 du serveur est signalée ; `YTDLP_DEBUG=true` affiche le détail des erreurs dans les logs Render ; les logs `[SoundCloud]`, `[PeerTube]`, `[Dailymotion]`, `[YouTube]` et `[Invidious]` indiquent la source, la taille et la durée de chaque téléchargement.
- **`.chatbot on|off|pm|gc|all`** : active le chatbot **agent** :
  - **Configuration recommandée** : deux fournisseurs gratuits au choix via `AI_PROVIDER` et la même clé `AI_API_KEY` :
    - **Gemini** (`AI_PROVIDER=gemini`) : clé **gratuite** sur [aistudio.google.com/apikey](https://aistudio.google.com/apikey) (commence souvent par `AQ.` ou `AIza...`). Le bot utilise l'API OpenAI-compatible de Google (`https://generativelanguage.googleapis.com/v1beta/openai`) et choisit automatiquement un modèle disponible dans la liste live `/models` (défaut rapide : `gemini-flash-lite-latest`, surchargeable via `AI_MODEL`). Les anciens modèles (`gemini-2.0-flash`, `gemini-2.5-flash`…) peuvent renvoyer 404 pour les nouveaux comptes : le bot passe au suivant sans bloquer.
    - **OpenRouter** (`AI_PROVIDER=openrouter`) : clé **gratuite** sur [openrouter.ai/keys](https://openrouter.ai/keys). Modèle par défaut : `nvidia/nemotron-3.5-lightning:free` (rapide, 20 req/min et 50 req/jour gratuitement sans achat de crédits). La liste des modèles gratuits est récupérée dynamiquement (`/models`) avec une liste statique de secours ; configurable via `AI_MODEL`.
  - **Correction des erreurs 404** : quand le fournisseur répond `No endpoints found that support tool use` ou refuse les outils, le bot retente immédiatement **le même modèle sans outils**, puis essaie les autres modèles (liste live + secours), et bascule enfin sur Pollinations. Les logs Render `[Chatbot]` indiquent chaque modèle/statut/erreur pour diagnostiquer.
  - **Recherche & actualité** : sur OpenRouter, l'agent dispose de l'outil de recherche web `openrouter:web_search`. Sur Gemini, il passe par les commandes `google` / `search` via `run_bot_command` pour vérifier les informations récentes.
  - **Déclenchement des commandes** : via function calling, l'IA peut lancer elle-même les commandes autorisées (`play`, `meteo`, `wiki`, `google`, `img`, `lyrics`, `translate`, `ping`, etc.) et reformuler le résultat. Les commandes Owner/Admin sont exclues par liste blanche.
  - **Sans clé** : fallback Pollinations gratuit, limité à 1 réponse / 45 s par IP.
  - Désactiver les outils : `AI_ENABLE_TOOLS=false`. Endpoint compatible OpenAI personnalisé : `AI_BASE_URL` (défaut : OpenRouter, ou l'API Gemini si `AI_PROVIDER=gemini`).

### 🧠 Commandes IA (`.gpt`, `.copilot`, `.gemini`, `.llama`, `.claude`, `.blackbox`, `.dalle`)

Toutes les commandes IA passent par le module partagé `lib/ai.js` et le fournisseur configuré (`AI_PROVIDER` + `AI_API_KEY`) : liste live des modèles, repli automatique sur les autres modèles disponibles puis Pollinations.

| Commande | Rôle | Modèle par défaut (OpenRouter / Gemini) |
|---|---|---|
| `.gpt` | réponse rapide | `nvidia/nemotron-3.5-lightning:free` / `gemini-flash-lite-latest` |
| `.copilot` | question polyvalente | `google/gemma-4-31b-it:free` / `gemini-flash-lite-latest` |
| `.gemini` | question Gemini | `google/gemma-4-26b-a4b-it:free` / `gemini-flash-lite-latest` |
| `.llama` | modèle léger | `liquid/lfm-3-1.7b:free` / `gemini-flash-lite-latest` |
| `.claude` | réponses longues | `z-ai/glm-5.3:free` / `gemini-3.8-flash` |
| `.blackbox` | recherche web | `nvidia/nemotron-3-ultra-550b-a55b:free` (outil web OpenRouter) / `gemini-3.8-flash` |
| `.dalle` | image | Pollinations Image (sans clé) |

Chaque modèle est surchargeable par `AI_MODEL_GPT`, `AI_MODEL_COPILOT`, etc. Un basculement automatique vers les modèles de secours et Pollinations (et une reprise sans outils en cas de refus des outils) est intégré via `lib/ai.js`.

### 🧰 Nouvelles commandes utilitaires (sans clé API)

Fichier : `cmd/UtilitairesPlus.js`. Toutes fonctionnent sans clé ni compte et sans dépendance payante.

| Commande | Alias | Rôle |
|---|---|---|
| `.calcul` | `.calc`, `.math` | Calculatrice sûre (sans `eval`) : `+ - * / % ^`, parenthèses, `sqrt`, `abs`, `sin`, `cos`, `tan`, `log`, `ln`, `exp`, `pi`, `e`. Ex. `.calcul 12*(3+4)/2` |
| `.devise` | `.devises` | Conversion de devises en temps réel (Frankfurter puis open.er-api). Ex. `.devise 100 EUR USD`, `.devise 50 USD en EUR` |
| `.heure` | `.horloge` | Heure locale d'une ville via géocodage Open-Meteo. Ex. `.heure Paris` (sans argument : heure UTC) |
| `.rappel` | `.minuteur` | Rappel programmé dans la discussion, envoie un message via le bot. Ex. `.rappel 10m Sortir le poulet`, `.rappel 1h30 Réunion` (max 24 h) |
| `.rappels` | — | Liste les rappels actifs de la discussion avec le temps restant |
| `.annulerrappel` | `.delrappel` | Annule un rappel par son numéro. Ex. `.annulerrappel 1` |
| `.raccourcir` | `.short`, `.raccourci` | Raccourcit une URL (is.gd, repli TinyURL). Ex. `.raccourcir https://exemple.com/page` |
| `.dico` | `.definition` | Définition française d'un mot (Wiktionnaire, repli Wikipédia si limite de requêtes). Ex. `.dico ordinateur` |
| `.actu` | `.actualites`, `.news` | 5 dernières actualités sur un sujet (Google News RSS, sans clé). Ex. `.actu technologie` |

#### Conversion, calculs & dates (`cmd/UtilitairesPlus2.js`)

| Commande | Alias | Rôle |
|---|---|---|
| `.unites` | `.convertir`, `.convert`, `.conversion` | Conversion d’unités : longueur, masse, volume, température, vitesse, données, temps. Ex. `.unites 10 km mi`, `.unites 100 f c` |
| `.tva` | — | Calcul TVA HT ⇄ TTC (taux 20 % par défaut). Ex. `.tva 100`, `.tva 120 ttc`, `.tva 100 5.5` |
| `.pourcent` | `.pourcentage` | Pourcentages : `.pourcent 20 150` (20 % de 150), `.pourcent 30 sur 150`, `.pourcent de 100 à 150` (variation) |
| `.imc` | `.bmi` | Indice de masse corporelle + catégorie. Ex. `.imc 70 175` |
| `.age` | `.naissance` | Âge et prochain anniversaire depuis une date. Ex. `.age 15/08/1995` |
| `.date` | — | Date/heure UTC actuelle ou infos sur une date. Ex. `.date 25/12/2026` |

#### Réseau, web & texte

| Commande | Alias | Rôle |
|---|---|---|
| `.ip` | `.monip`, `.ipinfo` | Infos sur ton IP ou une IP (ipwho.is). Ex. `.ip 8.8.8.8` |
| `.dns` | `.resolve` | Résolution DNS (A, AAAA, MX, TXT, NS, CNAME…). Ex. `.dns example.com MX` |
| `.traduire` | `.trad`, `.traduction` | Traduction automatique (MyMemory). Ex. `.traduire anglais Bonjour`, `.traduire en espagnol Salut`, `.traduire fr>en Texte` |
| `.crypto` | `.coin`, `.cryptos` | Cours crypto EUR/USD + variation 24 h ou top 10. Ex. `.crypto bitcoin`, `.crypto` |
| `.serie` | `.series`, `.tvmaze` | Infos série TV (TVMaze). Ex. `.serie breaking bad` |
| `.base64` | `.b64` | Encodage/décodage Base64. Ex. `.base64 salut`, `.base64 -d c2FsdXQ=` |
| `.morse` | `.morsecode` | Encodage/décodage Morse. Ex: `.morse SOS`, `.morse -d ... --- ...` |
| `.binaire` | `.bin`, `.binary` | Texte ⇄ binaire. Ex. `.binaire salut`, `.binaire -d 01110011…` |
| `.cesar` | `.decalage` | Chiffre de César. Ex. `.cesar 3 bonjour`, `.cesar -3 ireorxu` |
| `.rot13` | — | Applique ROT13. Ex. `.rot13 bonjour` |
| `.hash` | — | Empreintes MD5, SHA-1 et SHA-256. Ex. `.hash bonjour` |
| `.uuid` | — | Génère 1 à 10 UUID v4. Ex. `.uuid 3` |
| `.motdepasse` | `.passgen`, `.password` | Mot de passe aléatoire sécurisé (8-64 caractères). Ex. `.motdepasse 20` |

#### Hasard & jeux

| Commande | Alias | Rôle |
|---|---|---|
| `.hasard` | `.random`, `.choix`, `.choisir` | Nombre aléatoire ou choix dans une liste. Ex. `.hasard 1 100`, `.hasard pizza \| sushi \| burger` |
| `.des` | `.dice`, `.de` | Lance des dés. Ex. `.des`, `.des 20`, `.des 2d6` |
| `.pile` | `.piece`, `.coinflip` | Pile ou face |
| `.pendu` | — | Jeu du pendu par discussion. Ex. `.pendu` pour lancer, `.pendu a` pour une lettre, `.pendu stop` pour abandonner |

#### Correctifs & nouvelles commandes (`cmd/UtilitairesPlus3.js`)

**Commandes existantes réparées** (elles renvoyaient une erreur 401 ou le texte inchangé) :

| Commande | Nouvelle source (sans clé) | Exemple |
|---|---|---|
| `.meteo` | Open-Meteo : météo actuelle + prévisions 4 jours + lever/coucher du soleil | `.meteo Paris`, `.meteo Douala` |
| `.wiki` | Wikipédia FR (recherche + résumé REST + image) | `.wiki Paris` |
| `.imdb` | Suggestions IMDb (affiche, titre, année, type, acteurs, lien) | `.imdb inception`, `.imdb breaking bad` |
| `.lyrics` | LRCLIB (paroles complètes, hyphens `artiste - titre`) | `.lyrics queen - bohemian rhapsody` |
| `.translate` (alias `.trt`) | MyMemory : la traduction fonctionne enfin (`en`, `anglais`, `fr>en`, `fr en`) | `.translate en Bonjour le monde` |

**Nouvelles commandes** :

| Commande | Alias | Rôle |
|---|---|---|
| `.whois` | `.rdap` | Infos d’enregistrement d’un domaine via RDAP : registraire, dates, expiration, statuts, DNS, DNSSEC. Ex. `.whois github.com` |
| `.certificat` | `.ssl`, `.tls` | Certificat TLS : émetteur, validité, jours restants, domaines couverts. Ex. `.certificat github.com` |
| `.entetes` | `.headers`, `.http` | Vérifie une URL : code HTTP, temps de réponse, redirections, type, serveur, HSTS/CSP… Ex. `.entetes https://example.com` |
| `.jwt` | `.jwtdecode` | Décode un JWT : en-tête, payload, dates d’émission/expiration. Ex. `.jwt eyJhbGci…` |
| `.hex` | `.hexa` | Texte → hexadécimal, `-d` pour décoder. Ex. `.hex salut`, `.hex -d 73616c7574` |
| `.urlencode` | `.urlenc`, `.encodeurl` | Encode pour une URL (`-d` pour décoder). Ex. `.urlencode salut les amis !` |
| `.urldecode` | `.urldec`, `.decodeurl` | Décode une chaîne URL. Ex. `.urldecode salut%20les%20amis` |
| `.romain` | `.chiffreromain` | Nombre → chiffres romains (1-3999), `-d` pour l’inverse. Ex. `.romain 1994`, `.romain -d MCMXCIV` |
| `.lettres` | `.enlettres` | Nombre en toutes lettres en français (jusqu’à 999 999 999 999, décimales et négatifs). Ex. `.lettres 1234` |
| `.couleur` | `.color` | Convertit HEX/RGB/HSL/nom de couleur en HEX, RGB, HSL, CMJN + complémentaire, avec aperçu PNG. Ex. `.couleur #ff6600`, `.couleur rouge` |
| `.fuseau` | `.timezone` | Horloge mondiale et conversion de fuseaux (sans réseau). Ex. `.fuseau Paris Tokyo`, `.fuseau 18:30 Paris Tokyo`, `.fuseau new york, londres` |
| `.cocktail` | `.cocktails` | Recette de cocktail traduite en français (TheCocktailDB). Ex. `.cocktail mojito` (sans nom = au hasard) |
| `.pokemon` | `.pokedex` | Fiche Pokémon en français : types, taille, poids, stats, talents, description + image (PokeAPI). Ex. `.pokemon pikachu`, `.pokemon 25` (sans nom = aléatoire) |
| `.pays` | `.country` | Fiche pays : capitale, population, région, revenu + drapeau (Banque mondiale + flagcdn). Ex. `.pays France`, `.pays japon`, `.pays sn` |

### 🔐 Sécurité

- `eval_exec` (`$` shell / `>` JS) est **désactivé par défaut** ; activer uniquement avec `ENABLE_DEV_EVAL=true`.
- Les clés tierces (OMDb, ACRCloud, Google Search, Tenor, OpenWeatherMap) ne sont plus codées en dur : renseignez `OMDB_API_KEY`, `ACRCLOUD_ACCESS_KEY`, `ACRCLOUD_ACCESS_SECRET`, `GOOGLE_SEARCH_API_KEY`, `GOOGLE_SEARCH_CX`, `TENOR_API_KEY`, `OPENWEATHER_API_KEY` si vous utilisez ces commandes.
- `yt-dlp` est installé par le `Dockerfile` **et** téléchargé automatiquement au premier appel s'il est absent (fonctionne même sans rebuild Docker).

### 🌍 Rejoins la Communauté OVL

[![WhatsApp Support](https://img.shields.io/badge/Support%20WhatsApp-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://chat.whatsapp.com/BP1oOMh0QvR7H3vvO9bRYK)
[![Telegram Channel](https://img.shields.io/badge/Canal%20Telegram-229ED9?style=for-the-badge&logo=telegram&logoColor=white)](https://t.me/ovlmd_tlg)
[![WhatsApp Channel](https://img.shields.io/badge/Channel%20WhatsApp-25D366?style=for-the-badge&logo=whatsapp&logoColor=white)](https://whatsapp.com/channel/0029VayTmvxHltYGCm0J7P0A)

Partage, pose tes questions, et reste à jour avec toutes les nouveautés du projet !

---

### 👨‍💻 Développeur Principal
- **Ainz**
---
### 🙌 Remerciements
- Haibo_lugh – pour son soutien et aide dans la gestion du bot au support.
- Nathan Harmone – pour ses tutoriels YouTube.
- Dr Djibi – pour son soutien.
---
### 📄 Licence

Distribué sous la licence MIT. Voir le fichier [LICENSE](./LICENSE) pour plus d’informations.
