import arrowRight from 'lucide-static/icons/arrow-right.svg?raw';
import bookmark from 'lucide-static/icons/bookmark.svg?raw';
import bookmarkCheck from 'lucide-static/icons/bookmark-check.svg?raw';
import chevronLeft from 'lucide-static/icons/chevron-left.svg?raw';
import chevronRight from 'lucide-static/icons/chevron-right.svg?raw';
import eye from 'lucide-static/icons/eye.svg?raw';
import eyeOff from 'lucide-static/icons/eye-off.svg?raw';
import folderOpen from 'lucide-static/icons/folder-open.svg?raw';
import history from 'lucide-static/icons/history.svg?raw';
import mic from 'lucide-static/icons/mic.svg?raw';
import micOff from 'lucide-static/icons/mic-off.svg?raw';
import play from 'lucide-static/icons/play.svg?raw';
import settings from 'lucide-static/icons/settings-2.svg?raw';
import volume from 'lucide-static/icons/volume-2.svg?raw';
import x from 'lucide-static/icons/x.svg?raw';

const symbols = {
  arrowRight, bookmark, bookmarkCheck, chevronLeft, chevronRight, eye, eyeOff,
  folderOpen, history, mic, micOff, play, settings, volume, x,
};

export function icon(name: keyof typeof symbols): string {
  return symbols[name].replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
}

export const flower = '<span class="flower" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';
