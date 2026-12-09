import './title.css';
import { flower, icon } from './icons';
import { scenarioCatalog, titlePortrait } from './scenario-catalog';

export function titleMarkup(signedIn = false) {
  return `
    <main class="title-screen" aria-labelledby="title-heading">
      <div class="title-pattern" aria-hidden="true"></div>
      <div class="title-layout">
        <div class="title-brand">
          ${flower}
          <h1 class="title-logo" id="title-heading" lang="en"><span>Haru</span> <span>no Hi</span></h1>
        </div>
        <div class="title-art" aria-hidden="true">
          <div class="title-window"><img src="${scenarioCatalog.shore.image}" alt="" /></div>
          <img class="title-haru" src="${titlePortrait}" width="704" height="1152" alt="" />
          <div class="title-petals"><i></i><i></i><i></i><i></i></div>
        </div>
        <nav class="title-menu" aria-label="タイトルメニュー">
          <button class="title-start" type="button" data-action="select-scenarios">
            <span>はじめる</span>${icon('chevronRight')}
          </button>
          ${signedIn ? `
            <button type="button" data-action="settings">${icon('settings')}<span>コンフィグ</span></button>` : ''}
        </nav>
      </div>
    </main>`;
}
