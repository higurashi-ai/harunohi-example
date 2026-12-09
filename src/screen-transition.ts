const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let transition: ViewTransition | undefined;

export function changeScreen(update: () => void) {
  transition?.skipTransition();
  if (!document.startViewTransition || reducedMotion.matches) {
    transition = undefined;
    update();
    return;
  }
  const next = document.startViewTransition(() => { if (transition === next) update(); });
  transition = next;
  const clear = () => { if (transition === next) transition = undefined; };
  void next.finished.then(clear, clear);
}
