// The story: "Can this be a coincidence?" One chapter per scroll step. All copy is
// original; each chapter's visual proves its claim on screen. `weight` is the
// chapter's share of the story scroll. Keep each text under 35 words.
export const STORY_TITLE = 'Can this be a coincidence?';
export const CHAPTERS = [
  {
    id: 'imaginary', mark: 'i', year: '', weight: 1.0,
    headline: 'The number that does not exist',
    text: 'z = a + ib. The real part a lives on the number line. The imaginary part multiplies i = √−1, a number found nowhere on that line. Together they need a plane.',
    kicker: 'z = a + ib'
  },
  {
    id: 'julia', mark: '1918', year: '1918', weight: 1.15,
    headline: 'Gaston Julia',
    text: 'A French soldier, his face shattered in 1915, works in hospital and in 1918 publishes the theory of repeating z → z² + c. He never saw his sets. There were no computers.',
    kicker: '1918 · Gaston Julia'
  },
  {
    id: 'mandelbrot', mark: '1980', year: '1980', weight: 1.0,
    headline: 'Benoit Mandelbrot',
    text: 'At IBM, with a computer, Mandelbrot plots every c whose orbit stays bounded. A shape appears that no one had seen. Some will call it the thumbprint of God.',
    kicker: '1980 · Benoit Mandelbrot'
  },
  {
    id: 'atlas', mark: '∞', year: '', weight: 1.5,
    headline: 'A map of universes',
    text: 'z → z² + c, from z = 0. Every point of the set is one choice of c, and each c builds its own world: a Julia set. Inside the set the world holds together; outside it shatters into dust.',
    kicker: 'An atlas of worlds',
    hint: 'Move: the cursor is c. Click to enter that world.'
  },
  {
    id: 'feigenbaum', mark: '1975', year: '1975', weight: 1.7,
    headline: 'The DNA of chaos: 4.669…',
    text: 'Mitchell Feigenbaum sees a system split 1 → 2 → 4 → 8 on its way to chaos, each split arriving 4.669 times faster than the last. He changes the formula. Still 4.669. Along this needle, each bulb is 4.669 times smaller than the one before.',
    kicker: '1975 · Mitchell Feigenbaum'
  },
  {
    id: 'pi', mark: '1991', year: '1991', weight: 1.4,
    headline: 'Dave Boll finds π',
    text: 'At the neck, c = −0.75, Boll tries points just above it, c = −0.75 + iε, and counts the steps until escape. The digits of π come out of a formula with no circle in it.',
    kicker: '1991 · Dave Boll'
  },
  {
    id: 'fibonacci', mark: 'φ', year: '', weight: 1.7,
    headline: 'The sunflower',
    text: 'Count the periods of the bulbs around the heart: 1, 2, 3, 5, 8, 13, 21. The largest bulb between two is the sum of their numbers. The same sequence packs a sunflower.',
    kicker: '1 2 3 5 8 13 21'
  },
  {
    id: 'finale', mark: '?', year: '', weight: 1.25,
    headline: 'Coincidence?',
    text: '',
    recap: ['i, a number that does not exist', 'π', '4.669 201…', '1, 2, 3, 5, 8, 13, 21', 'infinitely many worlds', 'all from z → z² + c'],
    final: STORY_TITLE,
    kicker: 'Coincidence?'
  }
];
