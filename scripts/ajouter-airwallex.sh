#!/usr/bin/env bash
# Ajoute la clé Airwallex (lecture seule) à IconFlow, depuis le terminal du serveur, sans passer par l'éditeur de l'hébergeur.
#
#   curl -fsSL https://raw.githubusercontent.com/ibracreators-netizen/Claude-code-Iconflow/<commit>/scripts/ajouter-airwallex.sh \
#     -o /tmp/airwallex.sh && bash /tmp/airwallex.sh [dossier du projet] [adresse du site] [nom du service]
#
# Dans cet ordre : demande les deux valeurs (rien ne s'affiche), les essaie auprès d'Airwallex, garde une copie du fichier .env,
# y range AIRWALLEX_CLIENT_ID et AIRWALLEX_API_KEY sans toucher aux autres lignes, puis relance l'application sans la reconstruire.
# Si elle ne répond pas, tout est remis comme avant. Les valeurs ne passent ni à l'écran, ni dans un journal, ni dans la liste des
# commandes en cours ; elles ne partent que chez Airwallex. docker-compose.yml n'est pas modifié.

PROJET=${1:-/docker/studio-test} SITE=${2:-https://studio.iconflow.fr} SERVICE=${3:-studio}
API=https://api.airwallex.com ID= CLE= JETON= COPIE=
umask 077
dire() { printf '%s\n' "$*"; }
arret() { dire ""; dire "ARRÊT : $*"; dire "Rien n'a changé."; exit 1; }
code_http() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$1" </dev/null; }
# Ce qu'un copier-coller ajoute parfois : marques de collage du terminal, espaces, guillemets.
propre() { printf '%s' "$1" | sed -E $'s/\x1b\\[20[01]~//g' | tr -d '[:space:][:cntrl:]"'"'"; }
demander() {
  local brut; REPONSE=
  while :; do
    printf '%s' "$1" > /dev/tty; IFS= read -rs brut < /dev/tty || arret "La saisie a été coupée."
    printf '\n' > /dev/tty; REPONSE=$(propre "$brut")
    if [ -z "$REPONSE" ]; then dire "  Rien reçu. Colle la valeur, puis touche Entrée."
    elif [[ $REPONSE =~ ^[A-Za-z0-9._~+/=-]{8,400}$ ]]; then dire "  Reçu : ${#REPONSE} caractères."; return
    else dire "  Cette valeur contient un caractère inattendu. Recopie-la depuis Airwallex."; fi
  done
}
# Demande un jeton : rend le code de la réponse. Les en-têtes passent par l'entrée de curl, pas par ses arguments.
connexion() {
  local rep; rep=$(printf 'header = "x-client-id: %s"\nheader = "x-api-key: %s"\n' "$1" "$2" | curl -s -m 20 -X POST -K - -w '\n%{http_code}' "$API/api/v1/authentication/login")
  CODE=${rep##*$'\n'}; JETON=$(printf '%s' "$rep" | sed -nE 's/.*"token"[[:space:]]*:[[:space:]]*"([^"]+)".*/\1/p' | head -n1)
  [[ $CODE == 20? ]] && [ -n "$JETON" ]
}
lecture() { printf 'header = "Authorization: Bearer %s"\n' "$JETON" | curl -s -o /dev/null -m 20 -K - -w '%{http_code}' "$API$1"; }
relancer() { docker compose up -d --no-build --force-recreate "$SERVICE" >/dev/null 2>&1 </dev/null; }
conteneur() { docker compose ps -q "$SERVICE" 2>/dev/null </dev/null | head -n1; }
repond() {
  local fin=$((SECONDS + 90)) id
  while [ $SECONDS -lt $fin ]; do
    id=$(conteneur)
    if [ -n "$id" ] && docker exec "$id" node -e "fetch('http://127.0.0.1:3000/login',{redirect:'manual'}).then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))" >/dev/null 2>&1 </dev/null && { [ "$AVANT" != 200 ] || [ "$(code_http "$SITE/login")" = 200 ]; }; then return 0; fi
    sleep 2
  done
  return 1
}
revenir() {
  dire ""; dire "ÉCHEC : $*"; dire "Je remets les réglages d'avant."
  cat "$COPIE" > .env; relancer
  if repond; then dire "L'application tourne de nouveau comme avant."; else dire "ATTENTION : l'application ne répond pas encore. Préviens Claude tout de suite."; fi
  exit 1
}

dire "Relier Airwallex à IconFlow"; dire ""
[ -f "$PROJET/docker-compose.yml" ] || arret "Je ne trouve pas « $PROJET ». Tu es sans doute dans le terminal de l'application : ouvre celui du serveur (VPS), puis colle la même commande."
[ "$(id -u)" = 0 ] || arret "Il faut être connecté en root sur le serveur."
[ -r /dev/tty ] || arret "Lance cette commande directement dans un terminal."
cd "$PROJET" && [ -f .env ] || arret "Le fichier des variables (.env) manque dans « $PROJET »."
docker compose version >/dev/null 2>&1 && [ -n "$(conteneur)" ] || arret "L'application « $SERVICE » ne tourne pas dans ce projet."
if command -v flock >/dev/null; then exec 9>.mise-en-ligne.lock; flock -n 9 || arret "Une mise en ligne est en cours. Réessaie dans quelques minutes."; fi
AVANT=$(code_http "$SITE/login")

dire "Colle chaque valeur, puis touche Entrée. Rien ne s'affiche pendant la saisie : c'est normal."; dire ""
for essai in 1 2 3; do
  demander "1. Client ID : "; ID=$REPONSE
  demander "2. Clé (API key) : "; CLE=$REPONSE
  dire ""; dire "Je vérifie auprès d'Airwallex."
  if connexion "$ID" "$CLE"; then break; fi
  premier=$CODE
  if [ "$premier" = 000 ] || [[ $premier == 5?? ]] || [ "$premier" = 429 ]; then arret "Airwallex ne répond pas (code $premier). Réessaie dans quelques minutes."; fi
  if connexion "$CLE" "$ID"; then t=$ID; ID=$CLE; CLE=$t; dire "Les deux valeurs étaient inversées : je les remets dans l'ordre."; break; fi
  dire "Airwallex refuse ces deux valeurs (code $premier)."
  [ $essai = 3 ] && arret "Trois essais refusés. Crée une nouvelle clé dans Airwallex, puis relance la commande."
  dire "Vérifie que le Client ID et la clé viennent de la même clé, puis recommence."; dire ""
done
dire "Airwallex accepte la clé."
manque=; [ "$(lecture /api/v1/balances/current)" = 403 ] && manque="« Balances : Read »"
[ "$(lecture '/api/v1/deposits?page_num=0&page_size=10')" = 403 ] && manque="${manque:+$manque et }« Deposits : Read »"
JETON=
if [ -n "$manque" ]; then dire "Il lui manque un droit : $manque. Je l'enregistre quand même : ajoute ce droit dans Airwallex ensuite."; fi

trap '' HUP INT
COPIE=$PROJET/.env.avant-airwallex-$(date +%Y%m%d-%H%M%S)
cat .env > "$COPIE" || arret "La copie des réglages ne s'écrit pas."
neuf=$(grep -vE '^[[:space:]]*(export[[:space:]]+)?AIRWALLEX_(CLIENT_ID|API_KEY)[[:space:]]*=' .env)
printf '%s\nAIRWALLEX_CLIENT_ID=%s\nAIRWALLEX_API_KEY=%s\n' "$neuf" "$ID" "$CLE" > .env || revenir "Les réglages ne s'écrivent pas."
dire "Clé enregistrée. Je relance l'application (quelques secondes de coupure)."
relancer || revenir "L'application ne redémarre pas."
repond || revenir "L'application ne répond pas."
docker exec "$(conteneur)" sh -c 'test -n "$AIRWALLEX_CLIENT_ID" && test -n "$AIRWALLEX_API_KEY"' >/dev/null 2>&1 </dev/null || revenir "L'application n'a pas reçu la clé."
dire ""; dire "C'EST RELIÉ."
dire "Ouvre Finance › Réglages › Banque et touche « Vérifier »."
