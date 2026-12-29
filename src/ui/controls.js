/**
 * The controls screen, built from config/controls.js.
 */
import { CONTROLS } from '../config/controls.js';
import { byId, element } from '../core/dom.js';

export function buildControlsScreen() {
  byId('kl').replaceChildren(
    ...CONTROLS.map(({ title, rows }) => {
      const section = element('section');
      section.append(element('h3', '', title));
      for (const [keys, pad, action] of rows) {
        const row = element('div', 'kr');
        row.append(element('kbd', '', keys), element('span', '', action), element('i', '', pad));
        section.append(row);
      }
      return section;
    }),
  );
}
