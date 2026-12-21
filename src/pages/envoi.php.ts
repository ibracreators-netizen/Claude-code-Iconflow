/*
 * Génère dist/envoi.php : le petit script d'envoi par e-mail du formulaire
 * d'éligibilité (fonctionne sur l'hébergement web Hostinger).
 * Ses réglages viennent de src/config/site.ts → formulaire.
 */
import type { APIRoute } from 'astro';
import { site } from '../config/site';

const php = (v: string) => "'" + v.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const tableau = (o: Record<string, string>) =>
  '[' + Object.entries(o).map(([k, v]) => `${php(k)} => ${php(v)}`).join(', ') + ']';

export const GET: APIRoute = () => {
  const f = site.formulaire;
  const destinataire = f.destinataire || site.email;
  const budgets = Object.fromEntries(site.budgets.map((b) => [b.valeur, b.nom]));
  const paliers = Object.fromEntries(site.offre.paliers.map((p) => [p.id, p.nom]));

  const source = `<?php
// Fichier généré à partir de src/config/site.ts — ne pas le modifier ici.
declare(strict_types=1);

$ACTIF        = ${f.scriptPhp ? 'true' : 'false'};
$DESTINATAIRE = ${php(destinataire)};
$EXPEDITEUR   = ${php(f.expediteur)};
$SITE         = ${php(site.nom)};
$BUDGETS      = ${tableau(budgets)};
$PALIERS      = ${tableau(paliers)};

$json = strpos($_SERVER['HTTP_ACCEPT'] ?? '', 'application/json') !== false;

function repondre(int $code, bool $ok, string $message): void {
    global $json, $SITE;
    http_response_code($code);
    header('X-Robots-Tag: noindex');
    header('Cache-Control: no-store');
    if ($json) {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['ok' => $ok, 'message' => $message], JSON_UNESCAPED_UNICODE);
    } else {
        header('Content-Type: text/html; charset=utf-8');
        $m = htmlspecialchars($message, ENT_QUOTES, 'UTF-8');
        echo '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
           . '<title>' . $SITE . '</title><body style="font-family:system-ui,sans-serif;background:#f6f4ec;color:#0e0f0c;max-width:36em;margin:15vh auto;padding:0 24px;line-height:1.5">'
           . '<p style="font-size:1.25rem">' . $m . '</p><p><a href="/eligibilite/" style="color:#0a7534">Retour au formulaire</a> · <a href="/" style="color:#0a7534">Accueil</a></p></body></html>';
    }
    exit;
}

function champ(string $nom, int $max): string {
    $v = $_POST[$nom] ?? '';
    if (!is_string($v)) { return ''; }
    $v = trim(preg_replace('/[\\x00-\\x1F\\x7F]+/u', ' ', $v) ?? '');
    return mb_substr($v, 0, $max, 'UTF-8');
}

if (!$ACTIF) { repondre(404, false, 'Ce service est désactivé.'); }
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { repondre(405, false, 'Méthode non autorisée.'); }

// Anti-spam : le champ piège doit rester vide. On répond « merci » sans rien envoyer.
if (champ('societe_web', 50) !== '') { repondre(200, true, 'Merci. Votre demande a bien été envoyée.'); }

$nom     = champ('nom', 120);
$marque  = champ('marque', 120);
$siteWeb = champ('site', 200);
$email   = champ('email', 200);
$budget  = champ('budget', 40);
$palier  = champ('palier', 40);
$produit = champ('produit', 200);
$pub     = champ('pub', 400);
$accord  = champ('accord', 10);

$erreurs = [];
if ($nom === '')     { $erreurs[] = 'nom'; }
if ($marque === '')  { $erreurs[] = 'marque'; }
if ($siteWeb === '' || strpos($siteWeb, '.') === false) { $erreurs[] = 'site'; }
if (!filter_var($email, FILTER_VALIDATE_EMAIL))         { $erreurs[] = 'e-mail'; }
if (!isset($BUDGETS[$budget]))                          { $erreurs[] = 'budget'; }
if ($palier !== '' && !isset($PALIERS[$palier]))        { $palier = ''; }
if ($accord !== 'oui')                                  { $erreurs[] = 'accord'; }
if ($erreurs) {
    repondre(422, false, 'Certains champs sont manquants ou invalides : ' . implode(', ', $erreurs) . '.');
}

if ($DESTINATAIRE === '' || !filter_var($DESTINATAIRE, FILTER_VALIDATE_EMAIL)) {
    repondre(500, false, 'Le formulaire n’est pas encore relié à une adresse e-mail.');
}

$lignes = [
    'Nom : ' . $nom,
    'Marque : ' . $marque,
    'Site : ' . $siteWeb,
    'E-mail : ' . $email,
    'Budget pub par jour : ' . $BUDGETS[$budget],
    'Palier envisagé : ' . ($palier !== '' ? $PALIERS[$palier] : 'non précisé'),
    'Produit à mettre en avant : ' . ($produit !== '' ? $produit : 'non précisé'),
    'Pub qui marche : ' . ($pub !== '' ? $pub : 'non précisé'),
    '',
    'Consentement RGPD : oui, le ' . date('d/m/Y à H:i'),
];
$sujet = 'Demande d’éligibilité — ' . $marque;
$entetes = [
    'From: ' . $SITE . ' <' . $EXPEDITEUR . '>',
    'Reply-To: ' . $email,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
];

$envoye = @mail(
    $DESTINATAIRE,
    mb_encode_mimeheader($sujet, 'UTF-8', 'B'),
    implode("\\r\\n", $lignes),
    implode("\\r\\n", $entetes),
    '-f' . $EXPEDITEUR
);

if (!$envoye) { repondre(500, false, 'L’envoi n’a pas abouti. Réessayez dans un instant.'); }
repondre(200, true, 'Merci. Votre demande a bien été envoyée.');
`;

  return new Response(source, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
