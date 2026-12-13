<script>
  // Thin shell: the canvas, the scroll space, a hidden semantic layer and the
  // preloader. Everything else is rendered in WebGL by the Experience.
  import { onMount } from 'svelte';
  import { gsap } from 'gsap';
  import { ScrollTrigger } from 'gsap/ScrollTrigger';
  import { Experience, SCROLL_SCREENS } from './engine/Experience.js';
  import { SITE } from './data/copy.js';
  import { landmarks } from './data/landmarks.js';
  import { CHAPTERS, STORY_TITLE } from './data/chapters.js';

  let canvas;
  let progress = $state(0);
  let stage = $state('starting');
  let ready = $state(false);
  let entered = $state(false);
  let failed = $state('');
  let muted = $state(false);
  let exp;
  const motionParam = new URLSearchParams(location.search).get('motion');
  const reduced = motionParam ? motionParam === 'reduced' : (typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches);

  onMount(async () => {
    gsap.registerPlugin(ScrollTrigger);
    const gl2 = canvas.getContext('webgl2');
    if (!gl2) { failed = 'This experience needs WebGL 2.'; return; }
    try {
      exp = new Experience(canvas, {
        reducedMotion: reduced,
        onProgress: (p, s) => { progress = p; stage = s; },
        onReady: () => { ready = true; },
        onState: (s) => { if ('muted' in s) muted = s.muted; }
      });
      await exp.init();
      window.__deeper = exp;
    } catch (e) {
      console.error(e);
      failed = 'Could not start the renderer: ' + (e?.message || e);
      return;
    }
    ScrollTrigger.create({
      trigger: '#scroll-space', start: 'top top', end: 'bottom bottom',
      onUpdate: (self) => exp.setScroll(self.progress)
    });
    exp.setScroll(window.scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight));
  });

  function enter(sound) {
    if (!ready || entered) return;
    entered = true;
    muted = !sound;
    exp.enter({ sound: sound && !reduced });
    canvas.focus();
  }
  function toggleSound() { exp?.toggleSound(); }
  function share() { exp?.share(); }
</script>

<canvas class="stage" bind:this={canvas} tabindex="0" aria-label="Interactive rendering of the Mandelbrot set. Scroll to zoom in."></canvas>

<div id="scroll-space" class="scroll-space" style={`height:${SCROLL_SCREENS * 100}vh`} aria-hidden="true"></div>

<!-- Hidden semantic layer: real headings, text and controls for assistive tech and crawlers. -->
<main class="semantic sr" aria-live="off">
  <h1>{SITE.name}. {SITE.tagline}</h1>
  <section id="story"><h2>{STORY_TITLE}</h2>
    <p>{SITE.thesis.join(' ')}</p>
    <ol>{#each CHAPTERS as ch, i}<li id={'chapter-' + i}><h3>{ch.year ? ch.year + ' · ' : ''}{ch.headline}</h3>
      {#if ch.text}<p>{ch.text}</p>{/if}
      {#if ch.recap}<p>{ch.recap.join(' → ')}. {ch.final}</p>{/if}
    </li>{/each}</ol>
  </section>
  <section id="descent"><h2>{SITE.sections.descent.title}</h2>
    <ol>{#each landmarks as k}<li><strong>{k.name}</strong>: c = {k.re} + {k.im}i, zoom 10^{k.zoom.toFixed(2)}. {k.blurb}</li>{/each}</ol>
  </section>
  <section id="explore"><h2>{SITE.sections.explore.title}</h2><p>{SITE.explore}</p>
    <nav><ul>{#each SITE.footer as f}<li><a href={f.href}>{f.label}</a></li>{/each}</ul></nav>
  </section>
  <section id="about"><h2>About</h2><p>{SITE.about}</p><p>{SITE.colophon}</p></section>
</main>

<div class="a11y-controls">
  <button type="button" onclick={toggleSound} aria-pressed={!muted}>{muted ? 'Turn sound on' : 'Turn sound off'}</button>
  <button type="button" onclick={share}>Copy a link to this view</button>
</div>

{#if failed}
  <div class="nowebgl"><p>{failed}<br />The Mandelbrot set still exists; it is just not rendering here.</p></div>
{:else}
  <div class="preloader" class:hidden={entered} aria-hidden={entered}>
    <div class="box">
      <div class="title">{SITE.name.toUpperCase()}</div>
      <div>{ready ? 'ready' : stage}</div>
      <div class="bar" role="progressbar" aria-valuenow={Math.round(progress * 100)} aria-valuemin="0" aria-valuemax="100"><i style={`width:${progress * 100}%`}></i></div>
      {#if ready}
        <div class="enter">
          <button type="button" onclick={() => enter(true)}>Enter with sound</button>
          <button type="button" onclick={() => enter(false)}>Enter silent</button>
        </div>
        <p class="note">{STORY_TITLE} Scroll to read; scrolling up replays the chapters in reverse.</p>
      {/if}
    </div>
  </div>
{/if}
