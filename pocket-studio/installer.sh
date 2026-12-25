#!/usr/bin/env bash
# Installe Pocket Studio sur un Mac, avec Nano Banana 3 par Pletor au lieu de Comfy.
# Relançable sans risque : chaque étape déjà faite est sautée.
set -euo pipefail
ICI="$(cd "$(dirname "$0")" && pwd)"
DEST="${POCKET_DIR:-$HOME/pocket-studio}"
SOURCE="https://github.com/aion88/pocket-studio-public"
VERSION="4449fd220d6d1187dac0b3a43fd3db2930ea3d9d"   # version sur laquelle le branchement Pletor a été testé
API="https://api.pletor.ai/api/public/v2/apps/pocket-studio-nb3"

ok()   { printf '  ✓ %s\n' "$1"; }
stop() { printf '\n✗ %s\n' "$1" >&2; exit 1; }
oui()  { local r; read -r -p "  $1 (o/n) " r; [ "$r" = "o" ] || [ "$r" = "O" ]; }
brew_ou_stop() { # $1 = nom affiché, $2 = lien, puis les arguments de brew
  local nom="$1" lien="$2"; shift 2
  if command -v brew >/dev/null && [ ! -t 0 ]; then stop "$nom manque. Avec l'accord de la personne : brew install $*   puis relance ce script."
  elif command -v brew >/dev/null && oui "$nom manque. L'installer avec Homebrew ?"; then brew install "$@"
  else stop "$nom manque. Installe-le depuis $lien puis relance ce script."; fi
}

echo "Pocket Studio, par Cynthia Ortu. Licence PolyForm Noncommercial : usage commercial = licence à demander à l'autrice."
echo; echo "1. Vérification du Mac"
[ "$(uname -s)" = "Darwin" ] || stop "Ce script est pour macOS."
[ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ] || stop "Il faut macOS 14 ou plus (ici : $(sw_vers -productVersion))."
ok "macOS $(sw_vers -productVersion)"
xcode-select -p >/dev/null 2>&1 || { xcode-select --install || true; stop "Installe les outils Apple dans la fenêtre qui s'ouvre, puis relance ce script."; }
ok "outils Apple"
node_ok() { command -v node >/dev/null && [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 18 ]; }
node_ok || brew_ou_stop "Node.js 18+" "https://nodejs.org" node
node_ok || stop "Node.js 18 ou plus n'est pas celui utilisé par ton terminal (ici : $(node --version 2>/dev/null || echo aucun))."
ok "Node.js $(node --version)"
blender_ok() { [ -d "${APPS_DIR:-/Applications}/Blender.app" ] || command -v blender >/dev/null; }
blender_ok || brew_ou_stop "Blender" "https://www.blender.org/download/" --cask blender
ok "Blender"
command -v claude >/dev/null || stop "Claude Code manque. Installe-le depuis https://claude.com/claude-code, lance « claude » une fois pour te connecter, puis relance ce script."
claude auth status >/dev/null 2>&1 || stop "Claude Code n'est pas connecté : lance « claude », connecte-toi, puis relance ce script."
ok "Claude Code connecté"

echo; echo "2. Pocket Studio dans $DEST"
if [ -f "$DEST/server.js" ] && grep -q PLETOR_APP "$DEST/server.js"; then ok "déjà installé"
elif [ -e "$DEST" ]; then stop "$DEST existe déjà et n'est pas cette version. Renomme-le, ou choisis un autre dossier : POCKET_DIR=~/autre-dossier bash installer.sh"
else
  TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
  git clone -q "$SOURCE" "$TMP/app"
  git -C "$TMP/app" checkout -q "$VERSION"
  git -C "$TMP/app" apply "$ICI/pletor.patch"
  mv "$TMP/app" "$DEST"
  ok "téléchargé, branchement Pletor ajouté"
fi
[ -x "$DEST/tools/detoure" ] || swiftc -O "$DEST/tools/detoure.swift" -o "$DEST/tools/detoure"
ok "outil de détourage compilé"

echo; echo "3. Clé Pletor (rangée dans le trousseau du Mac, jamais affichée)"
cle_test() { # lecture seule, ne coûte aucun crédit ; la clé passe par l'entrée standard, pas par la ligne de commande
  printf 'X-Api-Key: %s\n' "$(security find-generic-password -s pletor-api-key -w 2>/dev/null)" | curl -s -m 20 -o /dev/null -w '%{http_code}' -H @- "$API" || true
}
if ! security find-generic-password -s pletor-api-key >/dev/null 2>&1; then
  [ -t 0 ] || stop "Il manque la clé Pletor. À taper toi-même dans l'app Terminal (rien ne s'affiche, c'est normal) : security add-generic-password -U -a \"\$USER\" -s pletor-api-key -w   puis relance ce script."
  echo "  Crée une clé dans Pletor : Settings > API Keys. Colle-la ci-dessous (rien ne s'affiche, c'est normal), deux fois."
  security add-generic-password -U -a "$(id -un)" -s pletor-api-key -w
fi
case "$(cle_test)" in
  200) ok "clé acceptée par Pletor" ;;
  401) stop "Pletor refuse cette clé. Remplace-la : security add-generic-password -U -a \"\$USER\" -s pletor-api-key -w   puis relance ce script." ;;
  403|404) stop "La clé marche, mais elle ne voit pas l'app « pocket-studio-nb3 ». Crée la clé dans le même espace Pletor que l'app." ;;
  *) stop "Pletor ne répond pas comme prévu. Vérifie ta connexion et relance ce script." ;;
esac

echo; echo "4. Lancement"
cd "$DEST" && ./lancer
sleep 1
curl -s -m 10 "http://127.0.0.1:${PORT:-5180}/api/models" | grep -q '"pletor":true' || stop "Le serveur n'a pas démarré. Détail : ${TMPDIR:-/tmp}/pocket-studio.log"
ok "Ouvert sur http://127.0.0.1:${PORT:-5180}"
echo; echo "Les prochaines fois : cd \"$DEST\" && ./lancer"
