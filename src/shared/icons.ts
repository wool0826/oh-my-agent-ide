// The app's icons (T-0249): one sprite of <symbol>s the window puts in its page at start, drawn with `sym(id)` or
// `<use href="#id">`. Every icon lives here, so a pack changes in one file.
//
// Pack A, thin line (approved in T-0247): a 24 grid, a 1.5 stroke in currentColor, round ends and joins, corners of 2,
// no fills. The shapes marked `Lucide <name>` are Lucide's (lucide-static 0.460.0, ISC; see THIRD_PARTY_NOTICES.md),
// the rest are the mock-up's.

/*! @license Icon shapes marked `Lucide <name>` below: Lucide (lucide-static 0.460.0), ISC License.
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
*/

import { ICON_ALIAS } from './iconRoles';

/** The pack's line: every symbol's shapes inherit it. */
export const PACK = { grid: 24, stroke: 1.5 } as const;
const LINE = `fill="none" stroke="currentColor" stroke-width="${PACK.stroke}" stroke-linecap="round" stroke-linejoin="round"`;

/** One icon: its shapes, and a frame cut from the 24 grid for the few that keep a narrow one. */
export type Icon = { body: string; box?: string };

export const ICONS: Record<string, Icon> = {
  's-down': { body: '<path d="M12 17V3"/><path d="m6 11 6 6 6-6"/><path d="M19 21H5"/>' },  // Lucide arrow-down-to-line
  's-term': { body: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7.5 9.5l3 2.5-3 2.5M13 15h3.5"/>' },
  's-edit': { body: '<path d="M15.5 4.5l4 4-11 11-5 1 1-5z"/><path d="M13.5 6.5l4 4"/>' },
  's-key': { body: '<path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>' },  // Lucide keyboard
  's-alert': { body: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>' },  // Lucide circle-alert
  's-pr': { body: '<circle cx="6.5" cy="5.5" r="2.25"/><circle cx="6.5" cy="18.5" r="2.25"/><circle cx="17.5" cy="18.5" r="2.25"/><path d="M6.5 7.75v8.5M17.5 16.25V10a3.5 3.5 0 0 0-3.5-3.5h-2.5"/><path d="M13.5 4L11 6.5 13.5 9"/>' },
  's-check': { body: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>' },  // Lucide circle-check
  's-doc': { body: '<path d="M6 5a2 2 0 0 1 2-2h6l4.5 4.5V19a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M14 3v4.5h4.5"/>' },
  's-image': { body: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>' },  // Lucide image
  's-box': { body: '<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7"/><path d="m7.5 4.27 9 5.15"/>' },  // Lucide package
  's-cpu': { body: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/><path d="M10 3.5v3M14 3.5v3M10 17.5v3M14 17.5v3M3.5 10h3M3.5 14h3M17.5 10h3M17.5 14h3"/>' },
  's-pulse': { body: '<path d="M3 12h3.5l2.5-6 4.5 12 2.5-6H21"/>' },
  's-bot': { body: '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>' },  // Lucide bot
  's-chat': { body: '<path d="M5 4.5h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-8l-4.5 3.5v-3.5H5a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z"/>' },
  's-arch': { body: '<rect width="20" height="5" x="2" y="3" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>' },  // Lucide archive
  's-folder': { body: '<path d="M3 7a2 2 0 0 1 2-2h4.2l2.3 2.5H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>' },
  's-bolt': { body: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>' },  // Lucide zap
  's-sparkle': { body: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/>' },  // Lucide sparkles
  's-up': { body: '<path d="M12 19.5v-15M6 10.5l6-6 6 6"/>' },
  's-stop': { body: '<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>' },
  's-gear': { body: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>' },  // Lucide settings
  's-x': { body: '<path d="M6 6l12 12M18 6L6 18"/>' },
  's-refresh': { body: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>' },  // Lucide rotate-cw
  's-back': { body: '<path d="M15 6l-6 6 6 6"/>', box: '6 3 12 18' },
  's-chev': { body: '<path d="M9 6l6 6-6 6"/>', box: '6 3 12 18' },
  's-person': { body: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>' },  // Lucide user
  's-import': { body: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>' },  // Lucide download
  's-export': { body: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>' },  // Lucide upload
  's-trash': { body: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>' },  // Lucide trash-2
  's-undo': { body: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>' },  // Lucide undo-2
  's-arrow': { body: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>' },  // Lucide arrow-right
  's-sun': { body: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>' },  // Lucide sun
  's-moon': { body: '<path d="M19.7 13.9A7.9 7.9 0 0 1 10.1 4.3a8 8 0 1 0 9.6 9.6z"/>' },
  's-coffee': { body: '<path d="M10 2v2"/><path d="M14 2v2"/><path d="M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"/><path d="M6 2v2"/>' },  // Lucide coffee
  's-bell': { body: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2H5z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/>' },
  's-merge': { body: '<circle cx="18" cy="18" r="3"/><circle cx="6" cy="6" r="3"/><path d="M6 21V9a9 9 0 0 0 9 9"/>' },  // Lucide git-merge
  's-loop': { body: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>' },  // Lucide repeat
  's-updown': { body: '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>', box: '5.25 3 13.5 18' },  // Lucide chevrons-up-down
  // A tick and a cross for 9–10px glyphs (steps, setup): a 10-unit cut of the grid, so the line keeps its weight (I9).
  's-tick-xs': { body: '<path d="M8.8 12.3l2.1 2.1 4.2-4.6"/>', box: '7 7 10 10' },
  's-x-xs': { body: '<path d="M9.4 9.4l5.2 5.2M14.6 9.4l-5.2 5.2"/>', box: '7 7 10 10' },
  's-tick': { body: '<path d="M4.5 12.5l5 5 10-11"/>' },
  's-copy': { body: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5v-3a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>' },
  's-cut': { body: '<circle cx="6" cy="6" r="3"/><path d="M8.12 8.12 12 12"/><path d="M20 4 8.12 15.88"/><circle cx="6" cy="18" r="3"/><path d="M14.8 14.8 20 20"/>' },  // Lucide scissors
  's-paste': { body: '<path d="M11 14h10"/><path d="M16 4h2a2 2 0 0 1 2 2v1.344"/><path d="m17 18 4-4-4-4"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 1.793-1.113"/><rect x="8" y="2" width="8" height="4" rx="1"/>' },  // Lucide clipboard-paste
  's-branch': { body: '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>' },  // Lucide git-branch
  's-minus': { body: '<path d="M5 12h14"/>' },  // Lucide minus
  's-mic': { body: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>' },  // Lucide mic
  's-plus': { body: '<path d="M12 5v14M5 12h14"/>' },
  's-fit': { body: '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/>' },  // Lucide scan
  's-play': { body: '<polygon points="6 3 20 12 6 21 6 3"/>' },  // Lucide play
  's-textsize': { body: '<path d="M21 14h-5"/><path d="M16 16v-3.5a2.5 2.5 0 0 1 5 0V16"/><path d="M4.5 13h6"/><path d="m3 16 4.5-9 4.5 9"/>' },  // Lucide a-large-small
  's-more': { body: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>' },  // Lucide ellipsis
  's-speaker': { body: '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>' },  // Lucide volume-2
  's-side-q': { body: '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>' },  // Lucide messages-square
  's-lock': { body: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>' },  // Lucide lock
  's-phone': { body: '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>' },  // Lucide smartphone
  's-reply': { body: '<polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>' },  // Lucide reply
  's-fwd': { body: '<polyline points="15 17 20 12 15 7"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>' },  // Lucide forward
  's-mark': { body: '<path d="M8 3.5h8a2 2 0 0 1 2 2v15l-6-4.5-6 4.5v-15a2 2 0 0 1 2-2z"/>' },
  's-mark-on': { body: '<path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z"/><path d="m9 10 2 2 4-4"/>' },  // Lucide bookmark-check
  's-pin': { body: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>' },  // Lucide pin
  's-side-l': { body: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M9 4.5v15"/>' },
  's-side-r': { body: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M15 4.5v15"/>' },
  // The Files tab's kinds of file and its preview states (T-0300).
  's-globe': { body: '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>' },  // Lucide globe
  's-code': { body: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>' },  // Lucide code
  's-table': { body: '<path d="M12 3v18"/><rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/>' },  // Lucide table
  's-pdf': { body: '<path d="M6 5a2 2 0 0 1 2-2h6l4.5 4.5V19a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M14 3v4.5h4.5"/><path d="M9 17.5v-5h1.5a1.5 1.5 0 0 1 0 3H9"/><path d="M15 12.5v5"/>' },
  's-eyeoff': { body: '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>' },  // Lucide eye-off
  's-spin': { body: '<path d="M12 3a9 9 0 1 1-9 9"/>' },
  's-toc': { body: '<path d="M4 6h16"/><path d="M8 12h12"/><path d="M8 18h12"/><path d="M4 12h.01"/><path d="M4 18h.01"/>' },
  's-search': { body:'<circle cx="11" cy="11" r="6.5"/><path d="M15.7 15.7l4.8 4.8"/>' },
  // One meaning an icon (T-0398, shared/iconRoles.ts): the Board view, Memory, sleep after the work, a page outside the
  // app, a schedule and a drag grip got shapes of their own.
  's-board': { body: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 7v7"/><path d="M12 7v4"/><path d="M16 7v9"/>' },  // Lucide square-kanban
  's-brain': { body: '<path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z"/><path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z"/><path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4"/><path d="M17.599 6.5a3 3 0 0 0 .399-1.375"/><path d="M6.003 5.125A3 3 0 0 0 6.401 6.5"/><path d="M3.477 10.896a4 4 0 0 1 .585-.396"/><path d="M19.938 10.5a4 4 0 0 1 .585.396"/><path d="M6 18a4 4 0 0 1-1.967-.516"/><path d="M19.967 17.484A4 4 0 0 1 18 18"/>' },  // Lucide brain
  // Sleep when done: a screen with its work ticked off, a Z at its corner (T-0725). Its long edges fall on whole pixels at 16px.
  's-sleep': { body: '<path d="M12.75 5.25h-8.5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h15.5a2 2 0 0 0 2-2V12"/><path d="M12 17.25v4.5M7.5 21.75h9"/><path d="m5.25 11.25 3 3 4.5-4.5"/><path d="M16.5 2.25h5.25l-5.25 6h5.25"/>' },
  's-external': { body: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>' },  // Lucide external-link
  's-grip': { body: '<circle cx="9" cy="12" r="1"/><circle cx="9" cy="5" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="19" r="1"/>' },  // Lucide grip-vertical
  'e-closed': { body: '<circle cx="6" cy="6" r="3"/><path d="M6 9v12"/><path d="m21 3-6 6"/><path d="m21 9-6-6"/><path d="M18 11.5V15"/><circle cx="18" cy="18" r="3"/>' },  // Lucide git-pull-request-closed
  'e-queued': { body: '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.172a2 2 0 0 0-.586-1.414L12 12l-4.414 4.414A2 2 0 0 0 7 17.828V22"/><path d="M7 2v4.172a2 2 0 0 0 .586 1.414L12 12l4.414-4.414A2 2 0 0 0 17 6.172V2"/>' },  // Lucide hourglass
  'e-ci': { body: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>' },  // Lucide wrench
  'e-bubble': { body: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>' },  // Lucide message-square
  's-pace': { body: '<polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/>' },  // Lucide trending-up
  'e-clock': { body: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>' },  // Lucide clock
  'e-failed': { body: '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>' },  // Lucide circle-x
  'e-cancel': { body: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>' },  // Lucide ban
  'e-question': { body: '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>' },  // Lucide circle-help
  'e-compact': { body: '<path d="m7 20 5-5 5 5"/><path d="m7 4 5 5 5-5"/>' },  // Lucide chevrons-down-up
  'e-repo': { body: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 9h18"/>' },  // Lucide panel-top
  'e-pause': { body: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>' },  // Lucide pause
  'e-stack': { body: '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>' },  // Lucide layers
  'e-then': { body: '<polyline points="15 10 20 15 15 20"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>' },  // Lucide corner-down-right
  // A fork in the road, as a line in the ask colour, no disc under it (T-0260, the mock-up's, after Lucide split).
  'g-ask': { body: '<path d="M15.75 3.75h4.5v4.5"/><path d="M6.75 3.75h-4.5v4.5"/><path d="M11.25 20.25v-5.8a4 4 0 0 0-1.172-2.872L2.25 3.75"/><path d="m14.25 9.75 6-6"/>' },
  'g-run': { body: '<circle cx="12" cy="12" r="10" opacity=".25"/><path d="M12 2a10 10 0 0 1 10 10"/>' },
  'g-star': { body: '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>' },  // Lucide star
  'g-doc': { body: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>' },  // Lucide file-text
  'g-idle': { body: '<circle cx="12" cy="12" r="10"/>' },
};

// The ids that draw another id's shape (shared/iconRoles.ts): the same symbol, written once.
for (const [id, to] of Object.entries(ICON_ALIAS)) ICONS[id] = ICONS[to]!;

export const iconBox = (i: Icon) => i.box ?? `0 0 ${PACK.grid} ${PACK.grid}`;

/** The hidden sprite with every icon, for the start of the page's body. */
export function spriteHtml() {
  const symbols = Object.entries(ICONS).map(([id, i]) => `<symbol id="${id}" viewBox="${iconBox(i)}" ${LINE}>${i.body}</symbol>`);
  return `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${symbols.join('')}</defs></svg>`;
}
