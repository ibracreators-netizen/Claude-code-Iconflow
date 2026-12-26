#!/usr/bin/env bash
# Remplace les clés d'IconFlow depuis le terminal du serveur : à faire quand une clé a pu être vue (capture d'écran, message).
#
#   curl -fsSL https://raw.githubusercontent.com/ibracreators-netizen/Claude-code-Iconflow/<commit>/scripts/changer-cles.sh \
#     -o /tmp/cles.sh && bash /tmp/cles.sh [dossier du projet] [adresse du site] [nom du service]
#
# Pour chaque clé : où en créer une nouvelle, puis on la colle (rien ne s'affiche). Elle est essayée auprès de son service avant d'être
# gardée. Entrée tout court : la clé actuelle reste. Les deux clés qui ne servent qu'à IconFlow se refont toutes seules. Ensuite : copie des
# fichiers, écriture dans .env (la clé publique aussi dans docker-compose.yml, où la construction la lit), redémarrage, puis un vrai passage
# du planificateur, pour s'assurer que l'application lit sa base avec la nouvelle clé. Sinon, tout est remis comme avant.
# Rien ne passe à l'écran, dans un journal ou dans la liste des commandes en cours ; une clé ne part que chez son propre service.
# Les ANCIENNES clés ne sont pas coupées ici : cela se fait chez chaque service, une fois le site reconstruit avec la nouvelle clé publique.

PROJET=${1:-/docker/studio-test} SITE=${2:-https://studio.iconflow.fr} SERVICE=${3:-studio}
CODE= REPONSE= COPIES= AVANT= URL= ; declare -A NEUVES=()
umask 077
dire() { printf '%s\n' "$*"; }
arret() { dire ""; dire "ARRÊT : $*"; dire "Rien n'a changé."; exit 1; }
code_http() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$1" </dev/null; }
# Ce qu'un copier-coller ajoute parfois : marques de collage du terminal, espaces, guillemets, « Bearer », « NOM= ».
propre() { printf '%s' "$1" | sed -E $'s/\x1b\\[20[01]~//g' | tr -d '[:space:][:cntrl:]"'"'" | sed -E 's/^(export)?[A-Z_]{6,}=//; s/^Bearer//'; }
conteneur() { docker compose ps -q "$SERVICE" 2>/dev/null </dev/null | head -n1; }
# La valeur que l'application a reçue. Ne s'affiche jamais : elle ne sert qu'à comparer.
recue() { docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$(conteneur)" 2>/dev/null | sed -n "s/^$1=//p" | head -n1; }

# Les en-têtes et les champs passent par l'entrée de curl, pas par ses arguments : une clé ne se voit pas dans la liste des programmes.
supabase() { CODE=$(printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\n' "$1" "$1" | curl -s -o /dev/null -m 20 -K - -w '%{http_code}' "$URL$2"); [[ $CODE == 20? ]]; }
essai_secrete() { supabase "$1" "/auth/v1/admin/users?page=1&per_page=1" && supabase "$1" "/rest/v1/profiles?select=id&limit=1"; }
essai_publique() { supabase "$1" "/auth/v1/health"; }
# Google juge d'abord le client, puis le jeton : avec un faux jeton, « invalid_grant » veut dire que le code secret est bon.
essai_google() {
  local rep; rep=$(printf 'data-urlencode = "client_id=%s"\ndata-urlencode = "client_secret=%s"\ndata-urlencode = "grant_type=refresh_token"\ndata-urlencode = "refresh_token=essai"\n' "$(recue GOOGLE_CLIENT_ID)" "$1" | curl -s -m 20 -K - -w '\n%{http_code}' https://oauth2.googleapis.com/token)
  CODE=${rep##*$'\n'}; case $rep in *invalid_grant*) return 0;; *invalid_client*|*unauthorized_client*) CODE=401;; esac; return 1
}
essai_iclosed() { CODE=$(printf 'header = "Authorization: Bearer %s"\n' "$1" | curl -s -o /dev/null -m 20 -K - -w '%{http_code}' "https://public.api.iclosed.io/v1/contacts?limit=1"); [[ $CODE == 20? ]]; }

# demander <NOM> <ce que la clé doit commencer par> <fonction d'essai> : la nouvelle clé acceptée va dans NEUVES[NOM] ; Entrée la passe.
demander() {
  local nom=$1 debut=$2 essai=$3 brut rates=0 vieille; vieille=$(recue "$nom")
  while :; do
    # Une touche Entrée de trop après le collage précédent ne répond pas à la question suivante.
    while IFS= read -rs -t 0.2 brut < /dev/tty; do :; done
    printf '     Nouvelle clé (Entrée pour passer) : ' > /dev/tty; IFS= read -rs brut < /dev/tty || arret "La saisie a été coupée."
    printf '\n' > /dev/tty; REPONSE=$(propre "$brut")
    if [ -z "$REPONSE" ]; then dire "     Passée : la clé actuelle reste."; return; fi
    if ! [[ $REPONSE =~ ^[A-Za-z0-9._~+/=-]{16,1000}$ ]]; then dire "     Cette clé est trop courte ou contient un caractère inattendu. Recopie-la en entier."; continue; fi
    if [ "$REPONSE" = "$vieille" ]; then dire "     C'est la clé actuelle. Il en faut une nouvelle."; continue; fi
    if [ -n "$debut" ] && [[ $REPONSE != "$debut"* ]]; then
      case $REPONSE in
        eyJ*) dire "     C'est une ancienne clé Supabase. Il faut celle qui commence par $debut";;
        *) dire "     Ce n'est pas la bonne : il faut celle qui commence par $debut";;
      esac; continue
    fi
    dire "     Reçu : ${#REPONSE} caractères. Je vérifie."
    if $essai "$REPONSE"; then NEUVES[$nom]=$REPONSE; dire "     Acceptée."; return; fi
    case $CODE in 401|403) ;; *) arret "Le service ne répond pas (code $CODE). Réessaie dans quelques minutes.";; esac
    rates=$((rates + 1)); [ $rates -ge 3 ] && arret "Trois clés refusées. Crée une nouvelle clé, puis relance la commande."
    dire "     Refusée. Copie-la en entier, puis recommence."
  done
}

relancer() { docker compose up -d --no-build --force-recreate "$SERVICE" >/dev/null 2>&1 </dev/null; }
repond() {
  local fin=$((SECONDS + ${ATTENTE:-90})) id s
  while [ $SECONDS -lt $fin ]; do
    id=$(conteneur); s=$(docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}healthy{{end}}' "$id" 2>/dev/null)
    if [ "$s" = healthy ] && docker exec "$id" node -e "fetch('http://127.0.0.1:3000/login',{redirect:'manual'}).then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))" >/dev/null 2>&1 </dev/null && { [ "$AVANT" != 200 ] || [ "$(code_http "$SITE/login")" = 200 ]; }; then return 0; fi
    sleep 1
  done
  return 1
}
# Un passage du planificateur, comme chaque minute : l'application ouvre sa base avec la clé service. Sans planificateur, rien à vérifier ainsi.
lit_la_base() {
  [ -n "$(recue CRON_SECRET)" ] || return 0
  docker exec "$(conteneur)" node -e "fetch('http://127.0.0.1:3000/api/marketing/cron',{method:'POST',headers:{authorization:'Bearer '+process.env.CRON_SECRET.trim()},signal:AbortSignal.timeout(60000)}).then(r=>r.json()).then(j=>process.exit(j.inbox&&j.inbox.ran?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1 </dev/null
}
revenir() {
  dire ""; dire "ÉCHEC : $*"; dire "Je remets les clés d'avant."
  cat "$COPIES/env" > .env; cat "$COPIES/docker-compose.yml" > docker-compose.yml; relancer
  if repond; then dire "L'application tourne de nouveau comme avant."; else dire "ATTENTION : l'application ne répond pas encore. Préviens Claude tout de suite."; fi
  exit 1
}

dire "Changer les clés d'IconFlow"; dire ""
[ -f "$PROJET/docker-compose.yml" ] || arret "Je ne trouve pas « $PROJET ». Tu es sans doute dans le terminal de l'application : tape « exit », touche Entrée, puis colle la même commande."
[ "$(id -u)" = 0 ] || arret "Il faut être connecté en root sur le serveur."
[ -r /dev/tty ] || arret "Lance cette commande directement dans un terminal."
cd "$PROJET" && [ -f .env ] || arret "Le fichier des variables (.env) manque dans « $PROJET »."
docker compose version >/dev/null 2>&1 && [ -n "$(conteneur)" ] || arret "L'application « $SERVICE » ne tourne pas dans ce projet."
if command -v flock >/dev/null; then exec 9>.mise-en-ligne.lock; flock -n 9 || arret "Une mise en ligne est en cours. Réessaie dans quelques minutes."; fi
# Une clé écrite dans docker-compose.yml l'emporterait sur .env : la changer ici n'aurait aucun effet.
for nom in SUPABASE_SERVICE_ROLE_KEY GOOGLE_CLIENT_SECRET ICLOSED_API_KEY MCP_TOKEN_SECRET MARKETING_OPTIN_SECRET; do ! grep -qE "^[[:space:]]+(-[[:space:]]*)?[\"']?$nom[\"']?[[:space:]]*[:=]" docker-compose.yml || arret "$nom est encore écrite dans docker-compose.yml. Préviens Claude : il faut d'abord ranger le serveur."; done
AVANT=$(code_http "$SITE/login") URL=$(recue NEXT_PUBLIC_SUPABASE_URL)
[[ $URL == https://*.supabase.co ]] || arret "L'adresse Supabase de l'application est inattendue."

dire "Colle chaque nouvelle clé, puis touche Entrée. Rien ne s'affiche pendant la saisie : c'est normal."
dire "Entrée tout court : la clé actuelle reste."; dire ""
dire "1/4  Supabase, clé secrète (elle commence par sb_secret_)"; dire "     supabase.com, ton projet, Settings, API Keys, Secret keys"
demander SUPABASE_SERVICE_ROLE_KEY sb_secret_ essai_secrete; dire ""
dire "2/4  Supabase, clé publique (elle commence par sb_publishable_)"; dire "     Même page, Publishable key"
demander NEXT_PUBLIC_SUPABASE_ANON_KEY sb_publishable_ essai_publique; dire ""
if [ -n "$(recue GOOGLE_CLIENT_SECRET)" ]; then
  dire "3/4  Google, code secret du client OAuth"; dire "     console.cloud.google.com, API et services, Identifiants, ton client, Ajouter un code secret"
  demander GOOGLE_CLIENT_SECRET "" essai_google; dire ""
fi
if [ -n "$(recue ICLOSED_API_KEY)" ]; then
  dire "4/4  iClosed"; dire "     iClosed, Settings, Developer, API Keys"
  demander ICLOSED_API_KEY "" essai_iclosed; dire ""
fi
# Clés internes : elles signent la connexion de Claude (MCP) et l'ancien formulaire. Personne n'a à les connaître.
printf 'Refaire aussi les deux clés internes d'"'"'IconFlow ? Entrée = oui, n = non : ' > /dev/tty; IFS= read -r choix < /dev/tty || arret "La saisie a été coupée."
INTERNES=; if ! [[ $choix =~ ^[[:space:]]*[nN] ]]; then
  for nom in MCP_TOKEN_SECRET MARKETING_OPTIN_SECRET; do [ -n "$(recue $nom)" ] || continue; NEUVES[$nom]=$(head -c 48 /dev/urandom | base64 | tr -d '\n=' | tr '+/' '-_'); [ ${#NEUVES[$nom]} -ge 60 ] || arret "Je n'arrive pas à fabriquer une clé."; INTERNES=oui; done
fi
[ ${#NEUVES[@]} -gt 0 ] || { dire ""; dire "Aucune nouvelle clé : je n'ai rien changé."; exit 0; }

trap '' HUP INT
COPIES=$PROJET/.avant-cles-$(date +%Y%m%d-%H%M%S)
mkdir -m 700 "$COPIES" && cat .env > "$COPIES/env" && cat docker-compose.yml > "$COPIES/docker-compose.yml" || arret "La copie des réglages ne s'écrit pas."
env=$(cat .env) yaml=$(cat docker-compose.yml; printf x); yaml=${yaml%x}
for nom in "${!NEUVES[@]}"; do
  if [ $nom = NEXT_PUBLIC_SUPABASE_ANON_KEY ]; then
    vieille=$(recue $nom); [ ${#vieille} -ge 20 ] || arret "La clé publique actuelle ne se lit pas."
    [[ $yaml == *"$vieille"* || $env == *"$vieille"* ]] || arret "Je ne trouve pas la clé publique actuelle dans les réglages."
    yaml=${yaml//"$vieille"/"${NEUVES[$nom]}"} env=${env//"$vieille"/"${NEUVES[$nom]}"}
  else env=$(grep -vE "^[[:space:]]*(export[[:space:]]+)?$nom[[:space:]]*=" <<<"$env"; printf '%s=%s\n' "$nom" "${NEUVES[$nom]}"); fi
done
printf '%s\n' "$env" > .env && printf '%s' "$yaml" > docker-compose.yml || revenir "Les réglages ne s'écrivent pas."
docker compose config -q >/dev/null 2>&1 </dev/null || revenir "Les nouveaux réglages ne se lisent pas."
dire ""; dire "Clés enregistrées. Je relance l'application (quelques secondes de coupure), puis je vérifie qu'elle lit sa base."
relancer || revenir "L'application ne redémarre pas."
repond || revenir "L'application ne répond pas."
for nom in "${!NEUVES[@]}"; do [ "$(recue $nom)" = "${NEUVES[$nom]}" ] || revenir "L'application n'a pas reçu $nom."; done
lit_la_base || revenir "L'application n'arrive pas à lire sa base avec la nouvelle clé."

dire ""; dire "C'EST CHANGÉ :"
[ -z "${NEUVES[SUPABASE_SERVICE_ROLE_KEY]}" ] || dire "  Supabase, clé secrète"
[ -z "${NEUVES[NEXT_PUBLIC_SUPABASE_ANON_KEY]}" ] || dire "  Supabase, clé publique (le site la prendra à sa prochaine construction)"
[ -z "${NEUVES[GOOGLE_CLIENT_SECRET]}" ] || dire "  Google"
[ -z "${NEUVES[ICLOSED_API_KEY]}" ] || dire "  iClosed"
[ -z "$INTERNES" ] || dire "  Les deux clés internes"
dire ""; dire "NE COUPE PAS ENCORE les anciennes clés. Dis à Claude : « clés changées »."
