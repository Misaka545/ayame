// The opening scene of the Android app.
//
// Android shows アヤメ (res/drawable*/splash_mark.png) while the app starts.
// This scene picks up from that exact frame, so there is no jump: the mark
// rises and the name writes itself out below it, then the scene fades into
// the app, which has been rendering underneath.
// Tapping skips it. With reduced motion it only fades.
//
// Resolves once the scene's first frame is on screen: the app is started
// after that, so its start-up work can't hold the scene's first frame back.
import './openingScene.css';

const NAME = 'Ayame';
// Matches the animation timings in openingScene.css.
const DURATION_MS = 2100;
const REDUCED_DURATION_MS = 900;

export function playOpeningScene() {
  if (document.querySelector('.opening')) return Promise.resolve();
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const scene = document.createElement('div');
  scene.className = `opening${reduced ? ' opening-reduced' : ''}`;
  scene.setAttribute('aria-hidden', 'true');
  scene.innerHTML = `
    <div class="opening-stage">
      <div class="opening-mark">アヤメ</div>
      <div class="opening-rule"></div>
      <div class="opening-name">${[...NAME]
        .map((ch, i) => `<span style="--i:${i}">${ch}</span>`)
        .join('')}</div>
    </div>`;

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    scene.remove();
  };
  const skip = () => {
    if (done) return;
    scene.classList.add('opening-skip');
    setTimeout(finish, 250);
  };

  scene.addEventListener('pointerdown', skip, { once: true });
  document.body.appendChild(scene);
  setTimeout(finish, reduced ? REDUCED_DURATION_MS : DURATION_MS);
  // Two frames: the first lays the scene out, the second has it painted.
  // (The timer covers a page that starts hidden, where frames don't run.)
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
    setTimeout(resolve, 250);
  });
}
