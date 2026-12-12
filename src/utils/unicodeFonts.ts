export interface UnicodeFontStyle {
  id: string;
  name: string;
  tag: string;
  category: 'bold' | 'social' | 'decorative';
  transform: (text: string) => string;
}

const DOUBLE_STRUCK_EXCEPTIONS: Record<string, string> = {
  C: '\u2102',
  H: '\u210D',
  N: '\u2115',
  P: '\u2119',
  Q: '\u211A',
  R: '\u211D',
  Z: '\u2124',
};

const SMALL_CAPS_MAP: Record<string, string> = {
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ǫ', r: 'ʀ',
  s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
};

const DARK_CIRCLE_DIGITS = ['⓿', '❶', '❷', '❸', '❹', '❺', '❻', '❼', '❽', '❾'];

// Reverse lookup table so pasting already-styled Unicode fonts still converts cleanly
const UNICODE_TO_ASCII_MAP: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  const addRange = (startCp: number, baseCharCode: number, count: number) => {
    for (let i = 0; i < count; i++) {
      map[String.fromCodePoint(startCp + i)] = String.fromCharCode(baseCharCode + i);
    }
  };

  // Uppercase blocks (A-Z)
  [0x1d400, 0x1d434, 0x1d468, 0x1d49c, 0x1d4d0, 0x1d504, 0x1d538, 0x1d56c, 0x1d5a0, 0x1d5d4, 0x1d608, 0x1d63c, 0x1d670, 0xff21, 0x1f150, 0x1f170].forEach(
    cp => addRange(cp, 65, 26)
  );
  // Lowercase blocks (a-z)
  [0x1d41a, 0x1d44e, 0x1d482, 0x1d4b6, 0x1d4ea, 0x1d51e, 0x1d552, 0x1d586, 0x1d5ba, 0x1d5ee, 0x1d622, 0x1d656, 0x1d68a, 0xff41].forEach(
    cp => addRange(cp, 97, 26)
  );
  // Digit blocks (0-9)
  [0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec, 0x1d7f6, 0xff10].forEach(
    cp => addRange(cp, 48, 10)
  );

  // Common BMP mathematical exceptions
  Object.entries(DOUBLE_STRUCK_EXCEPTIONS).forEach(([ascii, sym]) => {
    map[sym] = ascii;
  });
  map['\u210E'] = 'h';
  DARK_CIRCLE_DIGITS.forEach((sym, i) => {
    map[sym] = String(i);
  });

  return map;
})();

export function normalizeToPlainAscii(input: string): string {
  // Strip combining marks (underline/strike) before normalizing codepoints
  const noMarks = input.replace(/[\u0332\u0336]/g, '');
  let out = '';
  for (const ch of noMarks) {
    out += UNICODE_TO_ASCII_MAP[ch] ?? ch;
  }
  return out;
}

function mapAlphaNum(
  input: string,
  upperStart: number,
  lowerStart: number,
  digitStart?: number,
  exceptions?: Record<string, string>
): string {
  const plain = normalizeToPlainAscii(input);
  let out = '';
  for (const ch of plain) {
    if (exceptions && exceptions[ch]) {
      out += exceptions[ch];
      continue;
    }
    const code = ch.charCodeAt(0);
    if (code >= 65 && code <= 90) {
      out += String.fromCodePoint(upperStart + (code - 65));
    } else if (code >= 97 && code <= 122) {
      out += String.fromCodePoint(lowerStart + (code - 97));
    } else if (digitStart !== undefined && code >= 48 && code <= 57) {
      out += String.fromCodePoint(digitStart + (code - 48));
    } else {
      out += ch;
    }
  }
  return out;
}

function withCombiningMark(text: string, mark: string): string {
  let out = '';
  for (const ch of text) {
    if (/\s/.test(ch)) {
      out += ch;
    } else {
      out += ch + mark;
    }
  }
  return out;
}

export const UNICODE_FONT_STYLES: UnicodeFontStyle[] = [
  {
    id: 'bold-sans',
    name: 'Bold Sans-Serif',
    tag: 'Best for Meta Ads & Instagram',
    category: 'bold',
    transform: text => mapAlphaNum(text, 0x1d5d4, 0x1d5ee, 0x1d7ec),
  },
  {
    id: 'bold-serif',
    name: 'Bold Serif',
    tag: 'Classic Headline Bold',
    category: 'bold',
    transform: text => mapAlphaNum(text, 0x1d400, 0x1d41a, 0x1d7ce),
  },
  {
    id: 'bold-italic-sans',
    name: 'Bold Italic Sans',
    tag: 'Dynamic Ad Callout',
    category: 'bold',
    transform: text => mapAlphaNum(text, 0x1d63c, 0x1d656, 0x1d7ec),
  },
  {
    id: 'bold-italic-serif',
    name: 'Bold Italic Serif',
    tag: 'Editorial & Quotes',
    category: 'bold',
    transform: text => mapAlphaNum(text, 0x1d468, 0x1d482, 0x1d7ce),
  },
  {
    id: 'bold-script',
    name: 'Bold Script / Cursive',
    tag: 'Aesthetic Bio & Captions',
    category: 'social',
    transform: text => mapAlphaNum(text, 0x1d4d0, 0x1d4ea, 0x1d7ce),
  },
  {
    id: 'bold-fraktur',
    name: 'Bold Gothic / Fraktur',
    tag: 'Statement Headings',
    category: 'decorative',
    transform: text => mapAlphaNum(text, 0x1d56c, 0x1d586, 0x1d7ce),
  },
  {
    id: 'double-struck',
    name: 'Double-Struck Bold',
    tag: 'Outline Display Font',
    category: 'social',
    transform: text => mapAlphaNum(text, 0x1d538, 0x1d552, 0x1d7d8, DOUBLE_STRUCK_EXCEPTIONS),
  },
  {
    id: 'monospace',
    name: 'Monospace Bold',
    tag: 'Clean Technical / Typewriter',
    category: 'social',
    transform: text => mapAlphaNum(text, 0x1d670, 0x1d68a, 0x1d7f6),
  },
  {
    id: 'fullwidth',
    name: 'Fullwidth Wide Bold',
    tag: 'Wide Banner Spacing',
    category: 'social',
    transform: text => {
      const plain = normalizeToPlainAscii(text);
      let out = '';
      for (const ch of plain) {
        const code = ch.charCodeAt(0);
        if (code >= 0x21 && code <= 0x7e) {
          out += String.fromCodePoint(0xff01 + (code - 0x21));
        } else if (ch === ' ') {
          out += '\u3000';
        } else {
          out += ch;
        }
      }
      return out;
    },
  },
  {
    id: 'bold-underline',
    name: 'Bold + Underline',
    tag: 'Offer & CTA Highlight',
    category: 'bold',
    transform: text => withCombiningMark(mapAlphaNum(text, 0x1d5d4, 0x1d5ee, 0x1d7ec), '\u0332'),
  },
  {
    id: 'bold-strike',
    name: 'Bold + Strikethrough',
    tag: 'Sale Price / Comparison',
    category: 'decorative',
    transform: text => withCombiningMark(mapAlphaNum(text, 0x1d5d4, 0x1d5ee, 0x1d7ec), '\u0336'),
  },
  {
    id: 'circled-negative',
    name: 'Dark Circle Badges',
    tag: 'Tag & Hook Badges',
    category: 'decorative',
    transform: text => {
      const plain = normalizeToPlainAscii(text);
      let out = '';
      for (const ch of plain) {
        const upper = ch.toUpperCase();
        const code = upper.charCodeAt(0);
        if (code >= 65 && code <= 90) {
          out += String.fromCodePoint(0x1f150 + (code - 65));
        } else if (code >= 48 && code <= 57) {
          out += DARK_CIRCLE_DIGITS[code - 48];
        } else {
          out += ch;
        }
      }
      return out;
    },
  },
  {
    id: 'squared-negative',
    name: 'Dark Square Badges',
    tag: 'Headline Block Badges',
    category: 'decorative',
    transform: text => {
      const plain = normalizeToPlainAscii(text);
      let out = '';
      for (const ch of plain) {
        const upper = ch.toUpperCase();
        const code = upper.charCodeAt(0);
        if (code >= 65 && code <= 90) {
          out += String.fromCodePoint(0x1f170 + (code - 65));
        } else if (code >= 48 && code <= 57) {
          out += String.fromCodePoint(0x1d7ec + (code - 48));
        } else {
          out += ch;
        }
      }
      return out;
    },
  },
  {
    id: 'small-caps',
    name: 'Small Caps Style',
    tag: 'Subheadings & Bios',
    category: 'social',
    transform: text => {
      const plain = normalizeToPlainAscii(text);
      let out = '';
      for (const ch of plain) {
        if (ch >= 'a' && ch <= 'z') {
          out += SMALL_CAPS_MAP[ch] ?? ch;
        } else if (ch >= 'A' && ch <= 'Z') {
          out += String.fromCodePoint(0x1d5d4 + (ch.charCodeAt(0) - 65));
        } else {
          out += ch;
        }
      }
      return out;
    },
  },
];
