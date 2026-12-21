# Claude-code-Iconflow

Espace de travail Iconflow piloté par Claude Code.

## Site IconFlow V2 (cette branche)

Site vitrine statique, sans étape de build : HTML, CSS et JavaScript simples.

| Fichier | Rôle |
|---|---|
| `index.html` | Page d'accueil (hero, créas, témoignages, méthode, offre, FAQ, réservation) |
| `Portfolio.html` | Toutes les créas, avec filtres par format |
| `mentions-legales.html`, `cgv.html`, `confidentialite.html` | Pages légales |
| `css/site.css` | Tout le design (couleurs et polices en variables en haut du fichier) |
| `js/creas.js` | Liste des créas : une ligne par vidéo YouTube ou image |
| `js/site.js` | Comportements : menu, carrousel, lecteur, FAQ, calendrier |
| `assets/` | Logo, visuels, avis Trustpilot, images d'attente des vidéos |

### Modifier le contenu

- **Ajouter une créa** : une ligne dans `js/creas.js` (elle apparaît sur l'accueil et dans le portfolio).
- **Changer un texte** : directement dans le fichier `.html` concerné.
- **Changer une couleur ou une police** : variables `:root` en haut de `css/site.css`.
- **Lien de réservation** : chercher `app.iclosed.io` dans les fichiers `.html`.

### Voir le site en local

```bash
python3 -m http.server 8000
```

Puis ouvrir `http://localhost:8000`.

### Services externes utilisés

Google Fonts (polices), YouTube (vidéos du portfolio et témoignages), Wistia (vidéos du hero), iClosed (prise de rendez-vous).

## Autres branches

- Branche `legacy/studio` : export complet du code actuel de studio.iconflow.fr (version ChatGPT Sites, v39 — commit projet 02e8804e), déposé tel quel pour référence et reprise de la logique métier.
- Schéma Supabase : voir `supabase/schema.sql` sur `legacy/studio` (structure seule, sans données).

Aucune clé privée ni donnée client dans ce dépôt.
