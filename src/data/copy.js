// All site copy, in one place. Original text.
export const SITE = {
  name: 'Deeper',
  tagline: 'There is no down. Only deeper.',
  equation: 'z → z² + c',
  thesis: [
    'Iterate z → z² + c from zero. Keep every c whose orbit never leaves.',
    'The boundary is infinitely long, and it contains itself.'
  ],
  hints: {
    scroll: 'Scroll to descend',
    cursor: 'Move the cursor. The line is the orbit of the point beneath it.',
    julia: 'Drag to choose c. Every point of the set owns a Julia set.',
    explore: 'Drag to pan · wheel to zoom · double-tap to dive · keys: arrows, + −, R'
  },
  sections: {
    story: { kicker: 'Can this be a coincidence?', title: 'Can this be a coincidence?' },
    descent: { kicker: '08 · The Descent', title: 'Scrolling is zooming' },
    explore: { kicker: '09 · Free Explore', title: 'Take the controls' }
  },
  julia: 'Fix c and iterate every starting point z instead: that is the Julia set of c. The Mandelbrot set is the index of all connected Julia sets.',
  explore: 'Precision follows depth: single float, then emulated doubles, then perturbation around a high-precision reference orbit computed in a worker.',
  footer: [
    { id: 'about', label: 'About', landmark: 'whole', href: '#about' },
    { id: 'source', label: 'Source', landmark: 'seahorse', href: 'https://github.com/' },
    { id: 'landmarks', label: 'Landmarks', landmark: 'spiral', href: '#landmarks' },
    { id: 'share', label: 'Share', landmark: 'satellite', href: '#share' }
  ],
  about: 'Deeper is a real-time WebGL study of the Mandelbrot set. Everything on screen is computed as you scroll: no video, no pre-rendered frames. Built with Three.js, custom GLSL and a BigInt worker.',
  colophon: 'Type is rendered as a signed-distance-field atlas built at load time. Audio is an original organ piece generated in the browser: a held pedal note, slow chords, a soft ticking figure and one singing line, through a long reverb. No recordings.'
};
