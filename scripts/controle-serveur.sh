#!/usr/bin/env bash
# Contrôle du serveur, en lecture seule : docker-compose.yml, healthcheck, variables NEXT_PUBLIC_*, et où se trouvent les clés.
#
#   bash controle-serveur.sh [dossier du projet] [nom du service]
#
# N'affiche que des noms et des oui/non : jamais une valeur, même en partie. Ne modifie, ne relance et ne supprime rien.
# Il lui faut docker (avec compose) et jq.

PROJET=${1:-/docker/studio-test} SERVICE=${2:-studio}
# Dernier filet : si une valeur se glissait malgré tout dans une ligne, elle serait effacée avant l'écran.
masquer() { sed -uE 's/(eyJ|sb_[a-z]+_|sbp_|whsec_|sk_|re_|pit-|GOCSPX-|iclosed_|apik_|biz_)[A-Za-z0-9._-]{6,}/[masqué]/g; s/[A-Za-z0-9_+=-]{36,}/[masqué]/g'; }
titre() { printf '\n== %s\n' "$*"; }
dire() { printf '%s\n' "$*"; }
SECRET='(KEY|SECRET|TOKEN|PASSWORD|PASSE)' # une variable qui porte un de ces mots, hors NEXT_PUBLIC_*, est une clé

# Les valeurs passent par l'entrée des commandes, jamais par leurs arguments : elles ne se voient pas dans la liste des programmes en cours.
contient() { docker exec -i "$1" sh -c "grep -rqF -f /dev/stdin $2 2>/dev/null" >/dev/null 2>&1; }
# Le rôle écrit dans une ancienne clé Supabase (un jeton en trois morceaux), ou le type d'une nouvelle.
type_de_cle() {
  case $1 in sb_publishable_*) echo "nouvelle clé publique"; return;; sb_secret_*) echo "nouvelle clé SECRÈTE"; return;; "") echo "vide"; return;; esac
  local m; m=$(printf '%s' "$1" | cut -d. -f2 -s | tr '_-' '/+'); while [ $((${#m} % 4)) != 0 ] && [ -n "$m" ]; do m="$m="; done
  case $(printf '%s' "$m" | base64 -d 2>/dev/null | jq -r '.role // empty' 2>/dev/null) in anon) echo "ancienne clé publique (anon)";; service_role) echo "ancienne clé SECRÈTE (service_role)";; *) echo "type inconnu";; esac
}
reference_de() { local m; m=$(printf '%s' "$1" | cut -d. -f2 -s | tr '_-' '/+'); while [ $((${#m} % 4)) != 0 ] && [ -n "$m" ]; do m="$m="; done; printf '%s' "$m" | base64 -d 2>/dev/null | jq -r '.ref // empty' 2>/dev/null; }

controler() {
  local o; for o in docker jq; do command -v $o >/dev/null || { dire "Il manque l'outil « $o »."; return 1; }; done
  cd "$PROJET" 2>/dev/null && [ -f docker-compose.yml ] || { dire "Pas de docker-compose.yml dans « $PROJET »."; return 1; }
  dire "Contrôle de $PROJET, service « $SERVICE » : lecture seule, aucune valeur affichée."

  titre "Fichier docker-compose.yml"
  if docker compose config -q >/dev/null 2>&1; then dire "syntaxe : VALIDE"; else dire "syntaxe : ERREUR"; docker compose config -q 2>&1 | grep -v 'variable is not set' | head -n 4 | cut -c1-200; fi
  # Résolu : ce que Docker applique vraiment. Brut : ce qui est écrit dans le YAML.
  local RESOLU BRUT; RESOLU=$(docker compose config --format json 2>/dev/null); BRUT=$(docker compose config --no-interpolate --no-env-resolution --format json 2>/dev/null)
  [ -n "$RESOLU" ] && [ -n "$BRUT" ] || { dire "Le fichier ne se lit pas."; return 1; }
  jq -r '.services | to_entries[] | "service \(.key) : " + ([ (if .value.build then "construit sur le serveur" else "image toute faite" end), (if .value.build.dockerfile_inline then "recette dans le YAML" else empty end), "redémarrage \(.value.restart // "non")", "healthcheck " + (if .value.healthcheck and (.value.healthcheck.disable | not) then "oui" else "NON" end), "ports \(.value.ports // [] | length)", "volumes \(.value.volumes // [] | length)", "réseau \(.value.network_mode // "du projet")", (if ((.value.labels // {}) | tostring | test("traefik")) then "derrière Traefik" else empty end) ] | join(", "))' <<<"$RESOLU"
  dire "fichier .env déclaré (env_file) : $(grep -cE '^[[:space:]]*env_file:' docker-compose.yml) fois"
  dire "code construit : $(sed -nE 's#^[[:space:]]*context:[[:space:]]*(.*/)?([^/[:space:]]+)[[:space:]]*$#\2#p' docker-compose.yml | head -n3 | tr '\n' ' ')"

  titre "Variables écrites dans le YAML (noms seulement)"
  # « environment: » et « args: » s'écrivent en liste (- NOM=valeur) ou en table (NOM: valeur) : les deux se lisent.
  local table='def table: . // {} | if type == "array" then map(select(contains("=")) | capture("^(?<key>[^=]+)=(?<value>.*)$"; "s")) | from_entries else . end; '
  jq -r --arg s "$SERVICE" --arg secret "$SECRET" "$table"'.services[$s] as $x | [($x.environment | table | to_entries[] | {n: .key, v: (.value // "" | tostring), w: "exécution"}), ($x.build.args | table | to_entries[] | {n: .key, v: (.value // "" | tostring), w: "construction"})] | sort_by(.n)[] | "\(.n) (\(.w)) : " + (if (.v | test("^\\$\\{?[A-Za-z_]")) then "renvoie à .env" elif .v == "" then "sans valeur" elif (.n | test("^NEXT_PUBLIC_")) then "écrite dans le YAML, publique" elif (.n | test($secret)) then "CLÉ ÉCRITE EN CLAIR DANS LE YAML" else "écrite dans le YAML" end)' <<<"$BRUT"
  # Écrite aux deux endroits : celle du YAML l'emporte, changer .env n'aurait aucun effet.
  local x; for x in $(jq -r --arg s "$SERVICE" "$table"'.services[$s].environment | table | to_entries[] | select((.value // "" | tostring) | test("^\\$\\{?[A-Za-z_]") | not) | .key' <<<"$BRUT"); do grep -qE "^[[:space:]]*(export[[:space:]]+)?$x[[:space:]]*=" .env 2>/dev/null && dire "$x : aussi dans .env, mais c'est la valeur du YAML qui compte"; done

  titre "Variables de .env (noms seulement)"
  if [ -f .env ]; then
    dire "droits du fichier : $(stat -c '%a' .env)"
    sed -nE 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z_][A-Za-z0-9_]*)[[:space:]]*=[[:space:]]*(.*)$/\2\t\3/p' .env | awk -F'\t' '{ n[$1]++; v[$1]=$2 } END { for (k in n) print k (v[k]=="" || v[k]=="\"\"" ? " : VIDE" : "") (n[k]>1 ? " : écrite " n[k] " fois" : "") }' | sort
  else dire "pas de fichier .env"; fi

  local ID; ID=$(docker compose ps -q "$SERVICE" 2>/dev/null | head -n1)
  [ -n "$ID" ] || { dire "L'application ne tourne pas."; return 1; }
  local ENVS; ENVS=$(docker inspect --format '{{json .Config.Env}}' "$ID" | jq -c 'map(capture("^(?<k>[^=]+)=(?<v>.*)$"; "s")) | from_entries? // (map({(.k): .v}) | add)')
  valeur() { jq -r --arg k "$1" '.[$k] // ""' <<<"$ENVS"; }

  titre "Ce que l'application a reçu"
  dire "état : $(docker inspect --format '{{.State.Status}}, relancée {{.RestartCount}} fois, santé {{if .State.Health}}{{.State.Health.Status}}{{else}}non surveillée{{end}}, utilisateur {{if .Config.User}}{{.Config.User}}{{else}}root{{end}}' "$ID")"
  dire "docker $(docker version --format '{{.Server.Version}}' 2>/dev/null), compose $(docker compose version --short 2>/dev/null)"
  docker ps --format '{{.Image}}' | grep -i traefik | sort -u | sed 's/^/aiguilleur : /'
  jq -r --arg secret "$SECRET" 'keys[] | select(test($secret)) | select(test("^NEXT_PUBLIC_") | not)' <<<"$ENVS" | sed 's/^/clé reçue : /'

  titre "Variables publiques : construction, exécution et site"
  local n a v p
  for n in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY NEXT_PUBLIC_APP_URL; do
    a=$(jq -r --arg s "$SERVICE" --arg n "$n" '.services[$s].build.args[$n] // ""' <<<"$RESOLU") v=$(valeur "$n")
    p=non; [ -n "$a" ] && printf '%s\n' "$a" | contient "$ID" .next && p=oui
    dire "$n : construction $([ -n "$a" ] && echo oui || echo NON), identique à l'exécution $([ -n "$a" ] && [ "$a" = "$v" ] && echo oui || echo NON), présente dans le code construit $p"
  done
  jq -r --arg s "$SERVICE" '.services[$s].build.args // {} | keys[] | select(test("^NEXT_PUBLIC_") | not)' <<<"$RESOLU" | sed 's/^/AUTRE argument de construction : /'
  local URL CLE HOTE; URL=$(valeur NEXT_PUBLIC_SUPABASE_URL) CLE=$(valeur NEXT_PUBLIC_SUPABASE_ANON_KEY); HOTE=${URL#https://}; HOTE=${HOTE%%.*}
  dire "clé publique Supabase : $(type_de_cle "$CLE")$(p=$(reference_de "$CLE"); [ -z "$p" ] || { [ "$p" = "$HOTE" ] && echo ", du même projet que l'adresse" || echo ", D'UN AUTRE PROJET que l'adresse"; })"
  dire "clé service Supabase : $(type_de_cle "$(valeur SUPABASE_SERVICE_ROLE_KEY)")"
  dire "adresse du site : $([ "$(valeur NEXT_PUBLIC_APP_URL)" = "https://studio.iconflow.fr" ] && echo "https://studio.iconflow.fr" || echo "AUTRE que https://studio.iconflow.fr")"

  titre "Clés là où elles ne doivent pas être"
  local IMG HIST k val dans; IMG=$(docker inspect --format '{{.Image}}' "$ID"); HIST=$(docker history --no-trunc --format '{{.CreatedBy}}' "$IMG" 2>/dev/null; docker image inspect --format '{{json .Config}}' "$IMG" 2>/dev/null)
  local vues=0 mauvaises=0
  for k in $(jq -r --arg secret "$SECRET" 'keys[] | select(test($secret)) | select(test("^NEXT_PUBLIC_") | not)' <<<"$ENVS"); do
    val=$(valeur "$k"); [ ${#val} -ge 8 ] || continue; vues=$((vues + 1)) dans=
    printf '%s\n' "$val" | contient "$ID" .next/static && dans="$dans le code envoyé au navigateur,"
    printf '%s\n' "$val" | contient "$ID" public && dans="$dans les fichiers publics,"
    grep -qF -f <(printf '%s\n' "$val") <<<"$HIST" && dans="$dans l'image,"
    [ -z "$dans" ] || { mauvaises=$((mauvaises + 1)); dire "$k :$dans À CORRIGER"; }
  done
  dire "$vues clés cherchées, $mauvaises trouvée(s) dans le navigateur ou l'image"

  titre "Copies gardées sur le serveur"
  local f; for f in docker-compose.yml .env; do dire "$f : droits $(stat -c '%a' "$f" 2>/dev/null)"; done
  dire "copies de docker-compose.yml : $(find . -maxdepth 1 -name 'docker-compose.yml?*' | wc -l), dont lisibles par d'autres comptes : $(find . -maxdepth 1 -name 'docker-compose.yml?*' -perm /077 | wc -l)"
  dire "copies de .env : $(find . -maxdepth 1 -name '.env?*' | wc -l), dont lisibles par d'autres comptes : $(find . -maxdepth 1 -name '.env?*' -perm /077 | wc -l)"
  dire ""; dire "CONTRÔLE TERMINÉ. Rien n'a été modifié."
}
controler 2>&1 | masquer
