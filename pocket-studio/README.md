# Pocket Studio sur Mac, avec Pletor

Installe [Pocket Studio](https://github.com/aion88/pocket-studio-public) sur un Mac et fait passer Nano Banana 3 par l'API de Pletor au lieu de Comfy.

```bash
bash installer.sh
```

- `installer.sh` vérifie le Mac, télécharge Pocket Studio dans `~/pocket-studio`, applique le patch, range la clé Pletor dans le trousseau et ouvre l'outil. Il se relance sans risque.
- `pletor.patch` ajoute le branchement Pletor. Sans clé Pletor, l'outil marche avec Comfy comme avant.

Il faut macOS 14+, Node.js 18+, Blender, Claude Code connecté, et un plan Pletor payant (l'API y est réservée).

L'app Pletor appelée s'appelle `pocket-studio-nb3` : une entrée texte `prompt`, une entrée `images` (1 à 14), les réglages `resolution` et `aspect_ratio`, une sortie `image`. Pour en utiliser une autre : `PLETOR_APP=autre-app ./lancer`.

## Licence

Required Notice: Copyright 2026 Cynthia Ortu

Pocket Studio, et donc `pletor.patch` qui en reprend des extraits, est sous [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0). Tout usage commercial demande une licence séparée à l'autrice.
