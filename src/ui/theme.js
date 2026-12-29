/**
 * Colours and lettering for everything drawn on a canvas. The page's own copy is at the top of index.html.
 */
export const THEME = {
  ink: '#0d1016',
  panel: '#0d1016a6',
  paint: '#ffffff',
  accent: '#ff2e7e',
  warning: '#ff8a1f',
  nitro: '#35b6ff',
  route: '#1f8bff',
};

const FAMILY = '"Avenir Next Condensed","Roboto Condensed","Arial Narrow",sans-serif';

/** Canvas font strings, `size` pixels tall. */
export const labelFont = size => `700 ${size}px ${FAMILY}`;
export const numberFont = size => `italic 900 ${size}px ${FAMILY}`;
