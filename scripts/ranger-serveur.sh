#!/usr/bin/env bash
# Range la configuration du serveur, sans changer ce que l'application reçoit :
#   1. les clés écrites en clair dans docker-compose.yml passent dans .env (fichier réservé à root) ;
#   2. l'application est surveillée (healthcheck) ;
#   3. docker-compose.yml et ses anciennes copies ne sont plus lisibles que par root.
#
#   bash ranger-serveur.sh [dossier du projet] [adresse du site] [nom du service]
#
# Avant de basculer, la configuration que Docker applique est calculée avec les nouveaux fichiers et comparée à celle d'avant, valeur par
# valeur : le healthcheck est la seule différence admise, sinon rien n'est touché. Après, si le site ne répond pas, tout est remis comme avant.
# N'affiche que des noms, jamais une valeur. Relancé, il ne refait rien. Il lui faut docker (avec compose) et jq.

PROJET=${1:-/docker/studio-test} SITE=${2:-https://studio.iconflow.fr} SERVICE=${3:-studio}
SECRET='(KEY|SECRET|TOKEN|PASSWORD|PASSE)' TEMPO= COPIES= QUAND=$(date +%Y%m%d-%H%M%S)
umask 077
dire() { printf '%s\n' "$*"; }
masquer() { sed -uE 's/(eyJ|sb_[a-z]+_|sbp_|whsec_|sk_|re_|pit-|GOCSPX-|iclosed_|apik_|biz_)[A-Za-z0-9._-]{6,}/[masqué]/g; s/[A-Za-z0-9_+=-]{36,}/[masqué]/g'; }
nettoyer() { [ -z "$TEMPO" ] || rm -rf -- "$TEMPO"; }
arret() { dire ""; dire "ARRÊT : $*"; dire "Rien n'a changé."; nettoyer; exit 1; }
code_http() { curl -s -o /dev/null -m 10 -w '%{http_code}' "$1" </dev/null; }
conteneur() { docker compose ps -q "$SERVICE" 2>/dev/null </dev/null | head -n1; }
recu() { docker inspect --format '{{json .Config.Env}}' "$1" | jq -cS 'sort'; }
sante() { docker inspect --format '{{if .State.Health}}{{.State.Health.Status}}{{else}}aucune{{end}}' "$1" 2>/dev/null; }
# L'application répond dans son conteneur, Docker la dit en bonne santé (si elle est surveillée), et le site répond à son adresse.
repond() {
  local fin=$((SECONDS + ${ATTENTE:-90})) id s
  while [ $SECONDS -lt $fin ]; do
    id=$(conteneur); s=$(sante "$id")
    if [ -n "$id" ] && { [ "$s" = healthy ] || [ "$s" = aucune ]; } && docker exec "$id" node -e "fetch('http://127.0.0.1:3000/login',{redirect:'manual'}).then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))" >/dev/null 2>&1 </dev/null \
      && { [ "$SITE_AVANT" != 200 ] || [ "$(code_http "$SITE/login")" = 200 ]; }; then return 0; fi
    sleep 1
  done
  return 1
}
revenir() {
  dire ""; dire "ÉCHEC : $*"; dire "Je remets les fichiers d'avant."
  cat "$COPIES/docker-compose.yml" > docker-compose.yml; cat "$COPIES/env" > .env
  docker compose up -d --no-build "$SERVICE" >/dev/null 2>&1 </dev/null
  if repond; then dire "L'application tourne de nouveau comme avant."; else dire "ATTENTION : l'application ne répond pas encore."; fi
  nettoyer; exit 1
}

ranger() {
  local o; for o in docker jq curl; do command -v $o >/dev/null || arret "Il manque l'outil « $o »."; done
  [ "$(id -u)" = 0 ] || arret "Il faut être root."
  cd "$PROJET" 2>/dev/null && [ -f docker-compose.yml ] && [ -f .env ] || arret "« $PROJET » ne contient pas docker-compose.yml et .env."
  if command -v flock >/dev/null; then exec 9>.mise-en-ligne.lock; flock -n 9 || arret "Une mise en ligne est en cours. Réessaie dans quelques minutes."; fi
  local AVANT BRUT ID ENV_AVANT; AVANT=$(docker compose config --format json 2>/dev/null) && BRUT=$(docker compose config --no-interpolate --no-env-resolution --format json 2>/dev/null) || arret "docker-compose.yml ne se lit pas."
  ID=$(conteneur); [ -n "$ID" ] || arret "L'application « $SERVICE » ne tourne pas."
  ENV_AVANT=$(recu "$ID") SITE_AVANT=$(code_http "$SITE/login")
  dire "Rangement de $PROJET (page de connexion : $SITE_AVANT)"

  TEMPO=$(mktemp -d "$PROJET/.rangement-XXXXXX") || arret "Je ne peux pas écrire dans « $PROJET »."
  cat docker-compose.yml > "$TEMPO/docker-compose.yml"; cat .env > "$TEMPO/.env"

  # 1. Les clés en clair du YAML vers .env. Une valeur aux caractères spéciaux se met entre apostrophes, que Docker lit telles quelles.
  # « environment: » s'écrit en liste (- NOM=valeur) ou en table (NOM: valeur) : les deux se lisent.
  local table='def table: . // {} | if type == "array" then map(select(contains("=")) | capture("^(?<key>[^=]+)=(?<value>.*)$"; "s")) | from_entries else . end; '
  local CLES k v n; CLES=$(jq -r --arg s "$SERVICE" --arg secret "$SECRET" "$table"'.services[$s].environment | table | to_entries[] | select(.key | test("^NEXT_PUBLIC_") | not) | select(.key | test($secret)) | select((.value // "" | tostring) | . != "" and (test("^\\$\\{?[A-Za-z_]") | not)) | .key' <<<"$BRUT") || arret "Les variables de docker-compose.yml ne se lisent pas."
  for k in $CLES; do
    # « $ » sort doublé de « docker compose config ».
    v=$(jq -r --arg s "$SERVICE" --arg k "$k" '.services[$s].environment[$k] | gsub("\\$\\$"; "$")' <<<"$AVANT")
    case $v in *"'"*|*$'\n'*) arret "La valeur de $k contient un caractère que je ne sais pas ranger.";; esac
    [[ $v =~ ^[A-Za-z0-9._~+/=-]+$ ]] || v="'$v'"
    n=$(grep -cE "^[[:space:]]+(-[[:space:]]*)?[\"']?$k[\"']?[[:space:]]*[:=]" "$TEMPO/docker-compose.yml"); [ "$n" = 1 ] || arret "$k est écrite $n fois dans docker-compose.yml : je ne choisis pas à ta place."
    sed -i -E "/^[[:space:]]+(-[[:space:]]*)?[\"']?$k[\"']?[[:space:]]*[:=]/d" "$TEMPO/docker-compose.yml"
    sed -i -E "/^[[:space:]]*(export[[:space:]]+)?$k[[:space:]]*=/d" "$TEMPO/.env"
    [ -z "$(tail -c1 "$TEMPO/.env")" ] || printf '\n' >> "$TEMPO/.env"
    printf '%s=%s\n' "$k" "$v" >> "$TEMPO/.env"
  done

  # 2. Le healthcheck, juste après « restart: ». start_interval : Traefik n'envoie personne vers une application pas encore déclarée en bonne
  # santé ; sans lui, chaque redémarrage couperait le site trente secondes, le temps du premier contrôle.
  local SURVEILLE=; if [ "$(jq -r --arg s "$SERVICE" '.services[$s].healthcheck == null' <<<"$BRUT")" = true ]; then
    n=$(grep -cE '^[[:space:]]+restart:' "$TEMPO/docker-compose.yml"); [ "$n" = 1 ] || arret "Je ne trouve pas où placer le healthcheck ($n lignes « restart: »)."
    awk '{ print } /^[ ]+restart:/ { match($0, /^ +/); m = substr($0, 1, RLENGTH)
      print m "healthcheck:"
      print m "  test: [\"CMD\", \"node\", \"-e\", \"fetch('"'"'http://127.0.0.1:3000/login'"'"',{redirect:'"'"'manual'"'"',signal:AbortSignal.timeout(4000)}).then(r=>process.exit(r.status===200?0:1),()=>process.exit(1))\"]"
      print m "  interval: 30s"; print m "  timeout: 5s"; print m "  retries: 3"; print m "  start_period: 60s"; print m "  start_interval: 1s" }' "$TEMPO/docker-compose.yml" > "$TEMPO/neuf.yml" && mv "$TEMPO/neuf.yml" "$TEMPO/docker-compose.yml"
    SURVEILLE=oui
  fi

  # 3. La preuve, avant de toucher à quoi que ce soit : même configuration appliquée, healthcheck à part.
  local APRES; APRES=$(docker compose --project-directory "$TEMPO" -f "$TEMPO/docker-compose.yml" config --format json 2>/dev/null) || arret "Le nouveau docker-compose.yml ne serait pas valide."
  local sauf='del(.name, .services[$s].healthcheck) | del(.networks[]?.name)'
  [ "$(jq -cS --arg s "$SERVICE" "$sauf" <<<"$AVANT")" = "$(jq -cS --arg s "$SERVICE" "$sauf" <<<"$APRES")" ] || arret "La configuration changerait ailleurs que prévu."
  [ -z "$SURVEILLE" ] || [ "$(jq -r --arg s "$SERVICE" '.services[$s].healthcheck.test[0] + " " + .services[$s].healthcheck.start_interval' <<<"$APRES")" = "CMD 1s" ] || arret "Le healthcheck ne s'écrit pas comme prévu."
  dire "Vérifié : l'application recevra exactement les mêmes variables."

  if [ -z "$CLES" ] && [ -z "$SURVEILLE" ]; then dire "Déjà rangé : aucune clé en clair, healthcheck en place."
  else
    COPIES=$PROJET/.avant-rangement-$QUAND; mkdir -m 700 "$COPIES" && cat docker-compose.yml > "$COPIES/docker-compose.yml" && cat .env > "$COPIES/env" || arret "La copie des fichiers d'avant ne s'écrit pas."
    # .env d'abord : à aucun moment une clé ne manque aux deux endroits.
    cat "$TEMPO/.env" > .env && cat "$TEMPO/docker-compose.yml" > docker-compose.yml || revenir "Les nouveaux fichiers ne s'écrivent pas."
    docker compose up -d --no-build "$SERVICE" >/dev/null 2>&1 </dev/null || revenir "L'application ne redémarre pas."
    repond || revenir "L'application ne répond pas."
    [ "$(recu "$(conteneur)")" = "$ENV_AVANT" ] || revenir "L'application n'a pas reçu les mêmes variables."
    for k in $CLES; do dire "$k : sortie de docker-compose.yml, rangée dans .env"; done
    [ -z "$SURVEILLE" ] || dire "healthcheck : ajouté, santé « $(sante "$(conteneur)") »"
  fi
  chmod 600 docker-compose.yml .env; find . -maxdepth 1 \( -name 'docker-compose.yml?*' -o -name '.env?*' \) -type f -perm /077 -exec chmod 600 {} +
  dire "docker-compose.yml, .env et leurs copies : lisibles par root seulement"
  nettoyer; dire ""; dire "C'EST RANGÉ. Page de connexion : $(code_http "$SITE/login")"
}
trap '' HUP; ranger 2>&1 | masquer; exit "${PIPESTATUS[0]}"
