/*
 * Lecteur YouTube sans cookie, créé à la demande (jamais au chargement de la page).
 * Si YouTube refuse la lecture (vidéo retirée, intégration bloquée, accès refusé),
 * `siErreur` est appelé : la page affiche alors autre chose qu'un écran noir.
 */
const ORIGINE = 'https://www.youtube-nocookie.com';
const suivis = new Map<HTMLIFrameElement, () => void>();

window.addEventListener('message', (e) => {
  if (e.origin !== ORIGINE || typeof e.data !== 'string') return;
  for (const [cadre, siErreur] of suivis) {
    if (!cadre.isConnected) {
      suivis.delete(cadre);
      continue;
    }
    if (e.source !== cadre.contentWindow) continue;
    let message: { event?: string } | null = null;
    try {
      message = JSON.parse(e.data);
    } catch {
      return;
    }
    if (message?.event === 'onError') {
      suivis.delete(cadre);
      siErreur();
    }
    return;
  }
});

interface Reglages {
  titre: string;
  lecture: boolean; // démarrer tout de suite
  muet?: boolean;
  boucle?: boolean;
  siErreur: () => void;
}

export function lecteurYoutube(id: string, { titre, lecture, muet = false, boucle = false, siErreur }: Reglages) {
  const cadre = document.createElement('iframe');
  const reglages = new URLSearchParams({
    autoplay: lecture ? '1' : '0',
    playsinline: '1',
    rel: '0',
    enablejsapi: '1',
    origin: location.origin,
  });
  if (muet) reglages.set('mute', '1');
  if (boucle) {
    reglages.set('loop', '1');
    reglages.set('playlist', id);
  }
  cadre.src = `${ORIGINE}/embed/${id}?${reglages}`;
  cadre.title = titre;
  cadre.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  cadre.allowFullscreen = true;
  cadre.referrerPolicy = 'strict-origin-when-cross-origin';
  // Une fois le lecteur chargé, on lui demande de signaler ses erreurs
  cadre.addEventListener('load', () => {
    suivis.set(cadre, siErreur);
    const dire = (o: object) => cadre.contentWindow?.postMessage(JSON.stringify({ ...o, id: 1, channel: 'widget' }), ORIGINE);
    dire({ event: 'listening' });
    dire({ event: 'command', func: 'addEventListener', args: ['onError'] });
  });
  return cadre;
}

export const lienYoutube = (id: string) => `https://www.youtube.com/watch?v=${id}`;
