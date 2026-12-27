// A link a report names, as a link and as its row on a result card.
import type { ReportLink } from '../../shared/linkify';
import { linkSource } from '../../shared/resultCard';
import { esc, t } from './core';

/** By its short name: "PR #158" as everywhere else, an artifact's title or a page's host with ↗. */
export function reportLinkHtml(l: ReportLink) {
  const name = l.kind === 'pr' ? `PR #${l.name}` : l.name || t('link.artifact');
  return `<a tabindex="0" role="link" data-action="open-url" data-href="${esc(l.url)}" data-tip="${esc(l.url)}">${esc(name)}${l.kind === 'pr' ? '' : ' ↗'}</a>`;
}

export function linkRowHtml(l: ReportLink) {
  const at = linkSource(l);
  return `<span class="lrow">${reportLinkHtml(l)}${at ? `<small>${esc(at)}</small>` : ''}</span>`;
}
