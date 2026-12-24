#!/usr/bin/env bash
# Met en ligne une version précise d'IconFlow sur le serveur (Docker Compose), sans jamais lire ni afficher une clé.
#
#   curl -fsSL https://raw.githubusercontent.com/ibracreators-netizen/Claude-code-Iconflow/<commit>/scripts/mise-en-ligne.sh \
#     | bash -s -- <dossier du projet> <commit complet> [adresse du site] [nom du service]
#
# Dans cet ordre :
#   1. télécharge le code de ce commit dans un dossier à part (src-clean-<7 premiers caractères>) ;
#   2. fabrique la nouvelle version à côté de celle qui tourne : le site reste en ligne et rien n'a encore changé ;
#   3. garde une copie du docker-compose.yml et de l'ancienne version, puis bascule (quelques secondes de coupure) ;
#   4. vérifie que le site répond. Sinon, l'ancienne version est remise toute seule.
#
# Une seule ligne du docker-compose.yml change : « context: ». Variables, clés, volumes et base de données ne sont pas
# touchés, et rien n'est supprimé. Revenir en arrière plus tard : la même commande avec l'ancien commit.
# La sortie de Docker peut citer un bout de clé : elle va dans un fichier réservé à root, jamais à l'écran.

DEPOT=ibracreators-netizen/Claude-code-Iconflow
PROJET=${1:-} VERSION=${2:-} SITE=${3:-https://studio.iconflow.fr} SERVICE=${4:-studio}
COURT=${VERSION:0:7} BRUT=/dev/null TEMPO= COMPOSE_NEUF= BASCULE= CONTENEUR= IMAGE= ANCIENNE_IMAGE= COPIE= ANCIEN= NOUVEAU= SITE_AVANT=

dire() { printf '%s\n' "$*"; }
code_http() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$1" </dev/null; }
# Un extrait du détail peut être montré après un échec : tout ce qui ressemble à une clé en est retiré.
masquer() { grep -viE 'variable is not set|interpolat|environment' | sed -E 's/(eyJ|sb_[a-z]+_|sbp_|whsec_|sk_|re_|pit-|GOCSPX-)[A-Za-z0-9._-]{6,}/[masqué]/g; s/[A-Za-z0-9_+=-]{28,}/[masqué]/g'; }
ligne_context() { sed -nE 's#^[[:space:]]*context:[[:space:]]*(/[^[:space:]]*/src-clean-[0-9a-f]{7,40}(-[0-9]+)?)[[:space:]]*$#\1#p' "$1"; }

nettoyer() {
  if [ -n "$TEMPO" ] && [ -d "$TEMPO" ]; then rm -rf -- "$TEMPO"; fi
  if [ -n "$COMPOSE_NEUF" ]; then rm -f -- "$COMPOSE_NEUF"; fi
}
# L'application répond-elle ? D'abord dans son conteneur, puis à son adresse publique (si elle répondait avant).
repond() {
  local fin=$((SECONDS + 90)) id
  while [ $SECONDS -lt $fin ]; do
    id=$(docker compose ps -aq "$SERVICE" 2>/dev/null </dev/null | head -n1)
    # Elle s'arrête dès qu'elle démarre : inutile d'attendre, l'ancienne version doit revenir vite.
    if [ -n "$id" ] && [ "$(docker inspect --format '{{.RestartCount}}' "$id" 2>/dev/null || echo 0)" -ge 3 ]; then return 1; fi
    if [ -n "$id" ] && docker exec "$id" node -e "fetch('http://127.0.0.1:3000/login',{redirect:'manual'}).then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))" >/dev/null 2>&1 </dev/null; then
      if [ "$SITE_AVANT" != 200 ] || [ "$(code_http "$SITE/login")" = 200 ]; then return 0; fi
    fi
    sleep 2
  done
  return 1
}
revenir() {
  dire "Je remets l'ancienne version."
  cat "$COPIE" > docker-compose.yml
  docker tag "$ANCIENNE_IMAGE" "$IMAGE" >> "$BRUT" 2>&1
  docker compose up -d --no-build --force-recreate "$SERVICE" >> "$BRUT" 2>&1 </dev/null
  if repond; then dire "L'ancienne version est de nouveau en ligne."; else dire "ATTENTION : l'ancienne version ne répond pas encore. Préviens Claude tout de suite."; fi
}
echec() {
  dire ""; dire "ÉCHEC : $*"
  if [ -n "$BASCULE" ]; then docker compose logs --no-color --no-log-prefix --tail 12 "$SERVICE" >> "$BRUT" 2>&1 </dev/null; fi
  if [ -s "$BRUT" ]; then dire "Dernières lignes du détail :"; grep -v '^[[:space:]]*$' "$BRUT" | tail -n 20 | cut -c1-240 | masquer; dire ""; fi
  if [ -n "$BASCULE" ]; then revenir; else dire "Rien n'a changé : le site tourne toujours sur la version d'avant."; fi
  nettoyer; exit 1
}

livrer() {
  dire "Mise en ligne d'IconFlow · version $COURT"
  [ "$(id -u)" = 0 ] || echec "Il faut être connecté en root sur le serveur."
  [[ $VERSION =~ ^[0-9a-f]{40}$ ]] || echec "Le numéro de version doit être le commit complet (40 caractères)."
  [ -f "$PROJET/docker-compose.yml" ] || echec "Le dossier « $PROJET » ne contient pas de docker-compose.yml."
  cd "$PROJET" || echec "Le dossier « $PROJET » ne s'ouvre pas."
  PROJET=$(pwd)
  local outil
  for outil in docker curl tar; do command -v $outil >/dev/null || echec "Il manque l'outil « $outil » sur ce serveur."; done
  docker compose version >/dev/null 2>&1 || echec "Docker Compose ne répond pas."
  if command -v flock >/dev/null; then exec 9>.mise-en-ligne.lock; flock -n 9 || { dire ""; dire "Une autre mise en ligne est déjà en cours : attends qu'elle se termine. Cette commande n'a rien fait."; exit 1; }; fi
  BRUT=$PROJET/.mise-en-ligne-$COURT.log; : > "$BRUT" && chmod 600 "$BRUT" || echec "Je ne peux pas écrire dans « $PROJET »."

  # Ce qui tourne maintenant.
  ANCIEN=$(ligne_context docker-compose.yml)
  [ "$(printf '%s\n' "$ANCIEN" | grep -c .)" = 1 ] && [ "$(dirname "$ANCIEN")" = "$PROJET" ] || echec "Je ne trouve pas la ligne « context: $PROJET/src-clean-… » dans docker-compose.yml."
  CONTENEUR=$(docker compose ps -q "$SERVICE" 2>> "$BRUT" </dev/null | head -n1)
  [ -n "$CONTENEUR" ] || echec "L'application « $SERVICE » ne tourne pas dans ce projet."
  IMAGE=$(docker inspect --format '{{.Config.Image}}' "$CONTENEUR") || echec "Le conteneur actuel ne se lit pas."
  ANCIENNE_IMAGE=${IMAGE%%:*}:$(basename "$ANCIEN")
  SITE_AVANT=$(code_http "$SITE/login")
  dire "En ligne maintenant : $(basename "$ANCIEN") (page de connexion : $SITE_AVANT)"
  local libre; libre=$(df -Pk "$(docker info --format '{{.DockerRootDir}}' 2>/dev/null)" 2>/dev/null | awk 'NR==2 {print int($4/1048576)}')
  [ "${libre:-0}" -ge 8 ] || echec "Il reste ${libre:-0} Go sur le serveur : il en faut au moins 8."

  dire "1/4  Je télécharge le code."
  TEMPO=$(mktemp -d "$PROJET/.arrivee-XXXXXX") || echec "Je ne peux pas créer de dossier dans « $PROJET »."
  curl -fsSL --retry 3 -m 180 "https://codeload.github.com/$DEPOT/tar.gz/$VERSION" -o "$TEMPO/code.tgz" >> "$BRUT" 2>&1 </dev/null || echec "Le code de la version $COURT ne se télécharge pas depuis GitHub."
  tar -tzf "$TEMPO/code.tgz" 2>> "$BRUT" | sed -n 1p | grep -q -- "-$VERSION/" || echec "Le code reçu n'est pas celui de la version $COURT."
  mkdir "$TEMPO/code" && chmod 755 "$TEMPO/code" && tar -xzf "$TEMPO/code.tgz" -C "$TEMPO/code" --strip-components=1 >> "$BRUT" 2>&1 || echec "Le code reçu ne s'ouvre pas."
  # La recette de construction s'accroche à cette ligne de next.config.ts.
  [ "$(grep -c '^const nextConfig: NextConfig = {' "$TEMPO/code/next.config.ts" 2>/dev/null)" = 1 ] || echec "La ligne attendue manque dans next.config.ts : cette version ne peut pas être construite ici."
  NOUVEAU=$PROJET/src-clean-$COURT
  if [ -e "$NOUVEAU" ] && ! diff -rq --exclude=.git "$TEMPO/code" "$NOUVEAU" >> "$BRUT" 2>&1; then NOUVEAU=$NOUVEAU-$(date +%Y%m%d%H%M%S); fi
  [ -e "$NOUVEAU" ] || mv "$TEMPO/code" "$NOUVEAU" || echec "Le dossier de la nouvelle version ne se crée pas."

  # Le nouveau docker-compose.yml est préparé à côté : une seule ligne change.
  COMPOSE_NEUF=$PROJET/.docker-compose.neuf.yml
  cp -p docker-compose.yml "$COMPOSE_NEUF" && sed -E "s#^([[:space:]]*context:[[:space:]]*)$ANCIEN([[:space:]]*)\$#\1$NOUVEAU\2#" docker-compose.yml > "$COMPOSE_NEUF" || echec "Le nouveau docker-compose.yml ne s'écrit pas."
  local changees; changees=$(diff docker-compose.yml "$COMPOSE_NEUF" | grep -c '^[<>]')
  [ "$(ligne_context "$COMPOSE_NEUF")" = "$NOUVEAU" ] && { [ "$changees" = 2 ] || [ "$ANCIEN" = "$NOUVEAU" ]; } || echec "Le changement de version toucherait autre chose que la ligne « context: »."

  dire "2/4  Je fabrique la nouvelle version (3 à 10 minutes). Le site reste en ligne."
  docker tag "$(docker inspect --format '{{.Image}}' "$CONTENEUR")" "$ANCIENNE_IMAGE" >> "$BRUT" 2>&1 || echec "Je n'arrive pas à garder une copie de l'ancienne version."
  BUILDKIT_PROGRESS=plain docker compose -f "$COMPOSE_NEUF" build "$SERVICE" >> "$BRUT" 2>&1 </dev/null &
  local fabrique=$! debut=$SECONDS
  while kill -0 $fabrique 2>/dev/null; do
    sleep 1; if [ $(((SECONDS - debut) % 30)) = 0 ]; then dire "     toujours en cours ($(((SECONDS - debut) / 60)) min $(((SECONDS - debut) % 60)) s)"; fi
  done
  wait $fabrique || { docker tag "$ANCIENNE_IMAGE" "$IMAGE" >> "$BRUT" 2>&1; echec "La nouvelle version ne se construit pas."; }

  dire "3/4  Je bascule (quelques secondes de coupure)."
  COPIE=$PROJET/docker-compose.yml.pre-$COURT-$(date +%Y%m%d-%H%M%S)
  cp -p docker-compose.yml "$COPIE" || echec "La copie de docker-compose.yml ne s'écrit pas."
  BASCULE=oui
  cat "$COMPOSE_NEUF" > docker-compose.yml || echec "docker-compose.yml ne s'écrit pas."
  docker compose up -d --no-build --force-recreate "$SERVICE" >> "$BRUT" 2>&1 </dev/null || echec "La nouvelle version ne démarre pas."

  dire "4/4  Je vérifie que le site répond."
  repond || echec "La nouvelle version ne répond pas."
  nettoyer
  dire ""
  dire "C'EST EN LIGNE."
  dire "Version     : $VERSION"
  dire "Avant       : $(basename "$ANCIEN") (gardée sur le serveur)"
  dire "build.context: $(ligne_context docker-compose.yml)"
  dire "Copie du docker-compose.yml : $(basename "$COPIE")"
  dire "Pages       : /login $(code_http "$SITE/login") · /studio $(code_http "$SITE/studio") · /marketing $(code_http "$SITE/marketing") · /finance $(code_http "$SITE/finance")"
  dire "Conteneur   : $(docker ps --filter "id=$(docker compose ps -q "$SERVICE" 2>/dev/null </dev/null | head -n1)" --format '{{.Names}} · {{.Status}}')"
}

# Le travail continue même si la fenêtre du terminal se ferme : l'écran ne fait que suivre le journal.
main() {
  local journal; journal=$(mktemp /tmp/mise-en-ligne-XXXXXX.txt) || exit 1
  ( trap '' HUP; livrer ) > "$journal" 2>&1 &
  local travail=$!
  tail -n +1 -f --pid=$travail "$journal"
  wait $travail
}
main
