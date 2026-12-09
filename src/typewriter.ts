const LETTER_INTERVAL_MS = 34;
const CAPTION_PAGE_PAUSE_MS = 450;
const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', { granularity: 'grapheme' }) : undefined;

function lettersIn(text: string): string[] {
  return segmenter ? Array.from(segmenter.segment(text), ({ segment }) => segment) : Array.from(text);
}

export function typeLine(line: HTMLElement, onComplete: () => void) {
  const text = line.textContent ?? '';
  const letters = lettersIn(text);
  if (letters.length < 2) return;

  const visible = document.createTextNode(letters[0]);
  const remaining = document.createElement('span');
  remaining.className = 'dialogue-tail';
  remaining.textContent = letters.slice(1).join('');
  line.replaceChildren(visible, remaining);

  const started = performance.now();
  let shown = 1;
  let frame: number | undefined;

  function cancel() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
  }

  function reveal(): boolean {
    if (frame === undefined) return false;
    cancel();
    line.textContent = text;
    onComplete();
    return true;
  }

  function draw(now: number) {
    const count = Math.max(1, 1 + Math.floor((now - started) / LETTER_INTERVAL_MS));
    if (count >= letters.length) {
      reveal();
      return;
    }
    if (count > shown) {
      visible.appendData(letters.slice(shown, count).join(''));
      remaining.textContent = letters.slice(count).join('');
      shown = count;
    }
    frame = requestAnimationFrame(draw);
  }

  frame = requestAnimationFrame(draw);
  return { cancel, reveal, duration: (letters.length - 1) * LETTER_INTERVAL_MS };
}

export function typeCaption(reducedMotion: MediaQueryList) {
  let line: HTMLElement | null = null;
  let page = '';
  let timer: number | undefined;
  const waiting: string[] = [];

  function paint(text: string) {
    if (line) line.textContent = text ? '「' + text + '」' : '';
  }

  function overflows() {
    return line && line.scrollHeight > line.clientHeight;
  }

  function schedule() {
    if (timer === undefined && line && waiting.length) {
      timer = window.setTimeout(draw, reducedMotion.matches ? 0 : LETTER_INTERVAL_MS);
    }
  }

  function draw() {
    timer = undefined;
    if (!line) return;
    while (waiting.length) {
      const letter = waiting[0];
      if (!page && !letter.trim()) {
        waiting.shift();
        continue;
      }
      const next = page + letter;
      paint(next);
      if (page && overflows()) {
        paint(page);
        timer = window.setTimeout(() => {
          page = '';
          paint(page);
          draw();
        }, CAPTION_PAGE_PAUSE_MS);
        return;
      }
      page = next;
      waiting.shift();
      if (!reducedMotion.matches) break;
    }
    schedule();
  }

  const resize = new ResizeObserver(() => {
    if (!overflows()) return;
    const fitting = lettersIn(page);
    const overflow: string[] = [];
    while (fitting.length > 1 && overflows()) {
      overflow.push(fitting.pop()!);
      paint(fitting.join(''));
    }
    page = fitting.join('');
    waiting.unshift(...overflow.reverse());
    schedule();
  });

  return {
    append(text: string) {
      waiting.push(...lettersIn(text));
      schedule();
    },
    attach(target: HTMLElement | null) {
      if (target === line) return;
      resize.disconnect();
      clearTimeout(timer);
      timer = undefined;
      line = target;
      if (!line) return;
      paint(page);
      resize.observe(line);
      schedule();
    },
  };
}
