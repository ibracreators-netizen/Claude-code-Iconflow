#!/usr/bin/env bash
# Ajoute la clé d'un ou deux comptes Whop (lecture seule) à IconFlow, depuis le terminal du serveur.
#
#   curl -fsSL https://raw.githubusercontent.com/ibracreators-netizen/Claude-code-Iconflow/<commit>/scripts/ajouter-whop.sh \
#     -o /tmp/whop.sh && bash /tmp/whop.sh [dossier du projet] [adresse du site] [nom du service]
#
# Dans cet ordre : demande chaque clé (rien ne s'affiche), l'essaie auprès de Whop et donne le nom du compte, garde une copie du
# fichier .env, y range WHOP_API_KEY et WHOP_API_KEY_2 sans toucher aux autres lignes, puis relance l'application sans la reconstruire.
# Une clé déjà enregistrée se garde en touchant Entrée. Si l'application ne répond pas, tout est remis comme avant. Les clés ne passent
# ni à l'écran, ni dans un journal, ni dans la liste des commandes en cours ; elles ne partent que chez Whop. docker-compose.yml n'est
# pas modifié.

PROJET=${1:-/docker/studio-test} SITE=${2:-https://studio.iconflow.fr} SERVICE=${3:-studio}
API=https://api.whop.com/api/v1 VERSION=2026-12-23 CLE1= CLE2= COMPTE= NOM= CODE= COPIE=
umask 077
dire() { printf '%s\n' "$*"; }
arret() { dire ""; dire "ARRÊT : $*"; dire "Rien n'a changé."; exit 1; }
code_http() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$1" </dev/null; }
# Ce qu'un copier-coller ajoute parfois : marques de collage du terminal, espaces, guillemets, « Bearer », nom de la variable.
propre() { printf '%s' "$1" | sed -E $'s/\x1b\\[20[01]~//g' | tr -d '[:space:][:cntrl:]"'"'" | sed -E 's/^(export)?WHOP_API_KEY(_2)?=//; s/^Bearer//'; }
# L'en-tête passe par l'entrée de curl, pas par ses arguments : la clé ne se voit pas dans la liste des commandes en cours.
whop() { printf 'header = "Authorization: Bearer %s"\n' "$1" | curl -s -m 20 -K - -H "Api-Version-Date: $VERSION" -w '\n%{http_code}' "$API$2"; }
champ() { printf '%s' "$1" | tr -d '\n' | grep -oE "\"$2\"[[:space:]]*:[[:space:]]*\"([^\"\\\\]|\\\\.)*\"" | head -n1 | sed -E 's/^"[^"]*"[[:space:]]*:[[:space:]]*"//; s/"$//; s/\\(["\\\/])/\1/g' | tr -d '[:cntrl:]'; }
# À qui est cette clé. 401 : refusée. 403 : acceptée, mais sans le droit de lire le compte.
connexion() {
  local rep; rep=$(whop "$1" /accounts/me); CODE=${rep##*$'\n'}; rep=${rep%$'\n'*}
  COMPTE=$(champ "$rep" id) NOM=$(champ "$rep" title); [[ $COMPTE == biz_* ]] || COMPTE=
  [[ $CODE == 20? || $CODE == 403 ]]
}
droit() { local rep; rep=$(whop "$1" "$2"); [ "${rep##*$'\n'}" != 403 ]; }
enregistree() { sed -nE "s/^[[:space:]]*(export[[:space:]]+)?$1[[:space:]]*=[[:space:]]*//p" .env | tail -n1 | tr -d '[:space:]"'"'"; }
nomme() { if [ -n "$NOM" ]; then printf 'compte « %s »' "$NOM"; else printf 'compte %s' "${COMPTE:-dont la clé ne donne pas le nom}"; fi; }

# demander <rang> <clé déjà enregistrée> : la clé acceptée par Whop dans REPONSE (vide : pas de compte à ce rang).
demander() {
  local brut essai=0 quoi="premier" choix; REPONSE=
  [ "$1" = 2 ] && quoi="deuxième"
  if [ -n "$2" ]; then
    if connexion "$2"; then dire "Ton $quoi Whop est déjà enregistré : $(nomme)."; choix="Touche Entrée pour le garder, ou colle une nouvelle clé : "
    elif [ "$CODE" = 401 ]; then dire "La clé enregistrée pour ton $quoi Whop ne marche plus."; choix="Colle la nouvelle clé : "
    else arret "Whop ne répond pas (code $CODE). Réessaie dans quelques minutes."; fi
  elif [ "$1" = 2 ]; then choix="Clé de ton deuxième Whop (touche Entrée si tu ne l'as pas encore) : "
  else choix="Clé de ton premier Whop : "; fi
  local garder=$2; [ "$CODE" = 401 ] && garder=
  while :; do
    # Une touche Entrée de trop après le collage précédent ne répond pas à la question suivante.
    while IFS= read -rs -t 0.2 brut < /dev/tty; do :; done
    printf '%s' "$choix" > /dev/tty; IFS= read -rs brut < /dev/tty || arret "La saisie a été coupée."
    printf '\n' > /dev/tty; REPONSE=$(propre "$brut")
    if [ -z "$REPONSE" ]; then
      if [ -n "$garder" ]; then REPONSE=$garder; connexion "$garder"; dire "  Gardé."; return; fi
      if [ "$1" = 2 ]; then COMPTE= NOM=; dire "  Pas de deuxième compte pour l'instant."; return; fi
      dire "  Rien reçu. Colle la clé, puis touche Entrée."; continue
    fi
    if ! [[ $REPONSE =~ ^[A-Za-z0-9._~+/=-]{8,1000}$ ]]; then dire "  Cette clé contient un caractère inattendu. Recopie-la depuis Whop."; continue; fi
    dire "  Reçu : ${#REPONSE} caractères. Je vérifie auprès de Whop."
    if connexion "$REPONSE"; then dire "  Whop accepte la clé : $(nomme)."; return; fi
    if [ "$CODE" != 401 ]; then arret "Whop ne répond pas (code $CODE). Réessaie dans quelques minutes."; fi
    essai=$((essai + 1)); [ $essai -ge 3 ] && arret "Trois clés refusées. Crée une nouvelle clé dans Whop, puis relance la commande."
    dire "  Whop refuse cette clé. Copie-la en entier (elle ne s'affiche qu'une fois, à sa création), puis recommence."
  done
}
# Les droits de lecture dont l'application se sert. Un droit manquant se dit, sans bloquer.
droits() {
  local manque=
  # Sans lui, Whop ne dit pas à quel compte est la clé : deux comptes ne se distinguent plus dans l'application.
  [ "$CODE" != 403 ] || manque="company:basic:read"
  droit "$1" "/payments?first=1" || manque="${manque:+$manque et }payment:basic:read"
  droit "$1" "/payouts?first=1${COMPTE:+&account_id=$COMPTE}" || manque="${manque:+$manque et }payout:withdrawal:read"
  [ -z "$manque" ] || dire "  Il lui manque : $manque. Je l'enregistre quand même : ajoute-le à la clé dans Whop ensuite."
}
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

dire "Relier Whop à IconFlow"; dire ""
[ -f "$PROJET/docker-compose.yml" ] || arret "Je ne trouve pas « $PROJET ». Tu es sans doute dans le terminal de l'application : tape « exit », touche Entrée, puis colle la même commande."
[ "$(id -u)" = 0 ] || arret "Il faut être connecté en root sur le serveur."
[ -r /dev/tty ] || arret "Lance cette commande directement dans un terminal."
cd "$PROJET" && [ -f .env ] || arret "Le fichier des variables (.env) manque dans « $PROJET »."
docker compose version >/dev/null 2>&1 && [ -n "$(conteneur)" ] || arret "L'application « $SERVICE » ne tourne pas dans ce projet."
if command -v flock >/dev/null; then exec 9>.mise-en-ligne.lock; flock -n 9 || arret "Une mise en ligne est en cours. Réessaie dans quelques minutes."; fi
AVANT=$(code_http "$SITE/login")

dire "Colle la clé, puis touche Entrée. Rien ne s'affiche pendant la saisie : c'est normal."; dire ""
demander 1 "$(enregistree WHOP_API_KEY)"; CLE1=$REPONSE PREMIER=$COMPTE BILAN=$(nomme); droits "$CLE1"; dire ""
demander 2 "$(enregistree WHOP_API_KEY_2)"; CLE2=$REPONSE
if [ -n "$CLE2" ]; then
  if [ "$CLE2" = "$CLE1" ] || { [ -n "$COMPTE" ] && [ "$COMPTE" = "$PREMIER" ]; }; then dire "  C'est le même compte que le premier : je n'en garde qu'un."; CLE2=
  else BILAN="$BILAN et $(nomme)"; droits "$CLE2"; fi
fi

trap '' HUP INT
COPIE=$PROJET/.env.avant-whop-$(date +%Y%m%d-%H%M%S)
cat .env > "$COPIE" || arret "La copie des réglages ne s'écrit pas."
neuf=$(grep -vE '^[[:space:]]*(export[[:space:]]+)?WHOP_API_KEY(_2)?[[:space:]]*=' .env)
{ printf '%s\nWHOP_API_KEY=%s\n' "$neuf" "$CLE1"; [ -z "$CLE2" ] || printf 'WHOP_API_KEY_2=%s\n' "$CLE2"; } > .env || revenir "Les réglages ne s'écrivent pas."
dire ""; dire "Clé enregistrée. Je relance l'application (quelques secondes de coupure)."
relancer || revenir "L'application ne redémarre pas."
repond || revenir "L'application ne répond pas."
docker exec "$(conteneur)" sh -c 'test -n "$WHOP_API_KEY"' >/dev/null 2>&1 </dev/null || revenir "L'application n'a pas reçu la clé."
dire ""; dire "C'EST ENREGISTRÉ : $BILAN."
dire "Tu peux fermer le terminal et le dire à Claude."
