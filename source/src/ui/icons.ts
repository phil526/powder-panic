// Small pictures for the arcade buttons (Rush Hour's style). Inline SVG, drawn here.

const NAVY = '#12203f', RED = '#e4002b';
const svg = (body: string, box = '0 0 24 24') => `<svg viewBox="${box}" aria-hidden="true">${body}</svg>`;

/** A snowboard, tipped up off a ground line with motion ticks (the jump). */
const board = svg(`
  <g transform="rotate(-16 16 14)">
    <rect x="3" y="15" width="26" height="5" rx="2.5" fill="${RED}" stroke="${NAVY}" stroke-width="2.2"/>
    <rect x="9" y="12" width="4" height="4" rx="1" fill="${NAVY}"/><rect x="19" y="12" width="4" height="4" rx="1" fill="${NAVY}"/>
  </g>
  <path d="M3 28 H30" stroke="${NAVY}" stroke-width="2.2" stroke-linecap="round"/>
  <path d="M6 7 q4 -5 10 -5 M20 3 q4 1 7 4" fill="none" stroke="${NAVY}" stroke-width="2" stroke-linecap="round"/>`, '0 0 32 30');

export const ICON = {
  play: svg(`<path d="M6 3.2 L20.5 12 L6 20.8 Z" fill="${RED}" stroke="${NAVY}" stroke-width="2.2" stroke-linejoin="round"/>`),
  book: svg(`<path d="M12 6 C9 3.6 5 3.6 2.5 5 V19 C5 17.6 9 17.6 12 20 C15 17.6 19 17.6 21.5 19 V5 C19 3.6 15 3.6 12 6 Z M12 6 V20" fill="none" stroke="${NAVY}" stroke-width="2.4" stroke-linejoin="round"/>`),
  gear: svg(`<path d="M10.3 2 h3.4 l.5 2.6 1.9 .8 2.2 -1.5 2.4 2.4 -1.5 2.2 .8 1.9 2.6 .5 v3.4 l-2.6 .5 -.8 1.9 1.5 2.2 -2.4 2.4 -2.2 -1.5 -1.9 .8 -.5 2.6 h-3.4 l-.5 -2.6 -1.9 -.8 -2.2 1.5 -2.4 -2.4 1.5 -2.2 -.8 -1.9 -2.6 -.5 v-3.4 l2.6 -.5 .8 -1.9 -1.5 -2.2 2.4 -2.4 2.2 1.5 1.9 -.8 Z" fill="${NAVY}"/><circle cx="12" cy="12" r="3.6" fill="#ffd62e"/>`),
  again: svg(`<g fill="none" stroke="${RED}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M19.5 9 A8 8 0 0 0 5 8.5"/><path d="M4.5 15 A8 8 0 0 0 19 15.5"/><path d="M5.2 3.6 V8.6 H10.2"/><path d="M18.8 20.4 V15.4 H13.8"/></g>`),
  home: svg(`<path d="M3 11.5 L12 3.5 L21 11.5 M5.5 10 V20 H10 V14.5 H14 V20 H18.5 V10" fill="none" stroke="${NAVY}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`),
  back: svg(`<path d="M14 5 L7 12 L14 19" fill="none" stroke="${NAVY}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`),
  cup: svg(`<path d="M7 3 H17 V8 A5 5 0 0 1 7 8 Z M7 4.5 H3.5 A3.5 3.5 0 0 0 7 9 M17 4.5 H20.5 A3.5 3.5 0 0 1 17 9 M12 13 V17 M8 20 H16 V17.5 H8 Z" fill="#ffd62e" stroke="#b96f00" stroke-width="1.6" stroke-linejoin="round"/>`),
  jump: board,
  /** Two chevrons pointing down the mountain: tuck for speed. */
  tuck: svg(`<path d="M5 4 L14 13 L5 22 M15 4 L24 13 L15 22" fill="none" stroke="${NAVY}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>`, '0 0 29 26'),
};
