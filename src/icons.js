const paths = {
  settings:
    'M3 7h3m4 0h11M3 17h10m4 0h4 M10.3 7a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 1 1 4.6 0 M17.3 17a2.3 2.3 0 1 1-4.6 0 2.3 2.3 0 1 1 4.6 0',
  help: 'M8.6 8.3C8.6 3.5 16 3.5 16 8c0 3.5-4 3.2-4 6.5M12 18.7v.2',
  left: 'M14.7 5 7.7 12l7 7',
  right: 'M9.3 5l7 7-7 7',
  chevron: 'm6 9 6 6 6-6',
  note: 'M9 17V5l12-2v12M9 17.5A3.5 2.8 0 1 1 2 17.5 3.5 2.8 0 0 1 9 17.5ZM21 15.5A3.5 2.8 0 1 1 14 15.5 3.5 2.8 0 0 1 21 15.5Z',
  touch:
    'M10 13.2Q12 12.7 12 6Q12 12.7 14 13.2Q12 14.1 10 13.2Z M12 4.4a.8.8 0 1 0 0-1.6.8.8 0 1 0 0 1.6 M9 12.7C2 13.9 9 16.6 16 14.7Q20 13.6 15 12.7 M8.3 10.9C-1 11.6-1.2 17.5 12 17.5S25 11.6 15.7 10.9',
  motion:
    'M15 2 9 22 M16.1 14.2C3 22-5.7 15.6 9 9.2C22 3.5 27 8.1 19 12.6 M18.8 13.5a1.3 1.3 0 1 1-2.6 0 1.3 1.3 0 1 1 2.6 0',
  camera:
    'M3 7h4l1.6-2.5h6.8L17 7h4q1.6 0 1.6 1.6v9q0 1.8-1.8 1.8H3.2q-1.8 0-1.8-1.8v-9Q1.4 7 3 7ZM16.6 13a4.6 4.6 0 1 1-9.2 0 4.6 4.6 0 1 1 9.2 0M4 4.8h2',
  speaker: 'M3 9h4l5-4v14l-5-4H3zM16 9a4.4 4.4 0 0 1 0 6m3-9a8.5 8.5 0 0 1 0 12',
  muted: 'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
  close: 'm6 6 12 12M6 18 18 6',
  check: 'm4.5 12.5 5 5L20 6.5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  share: 'M12 15V2m-4 4 4-4 4 4M7 9H4v12h16V9h-3',
  minus: 'M5 12h14',
  plus: 'M5 12h14M12 5v14',
}
export function icon(name) {
  return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${['touch', 'motion', 'camera'].includes(name) ? 0.88 : 1.35}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`
}
export function loadIcons() {
  for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon)
}
