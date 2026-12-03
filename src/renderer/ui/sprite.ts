// Puts the icon sprite at the start of the page before anything draws (T-0249). The app's entry imports this first.

import { spriteHtml } from '../../shared/icons';

document.body.insertAdjacentHTML('afterbegin', spriteHtml());
