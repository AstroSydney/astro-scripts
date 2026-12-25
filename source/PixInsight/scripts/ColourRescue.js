asRunTool( {
   intro: "Fixes the common colour problems of one-shot colour cameras: city glow, a tinted sky and a green cast. It then uses the stars in your own picture to bring back natural colour.",
   suffix: "colour",
   inputs: [ { key: "image", label: "Colour image", kind: "color", tip: "Best used straight after stacking, before stretching." } ],
   params: [
      { key: "glow", label: "Remove sky glow", min: 0, max: 1, def: 1, tip: "Removes smooth city-light glow. Lower it if a large nebula starts to fade." },
      { key: "order", label: "Glow shape", type: "choice", items: [ "Simple slope", "Curved (usual)", "Complex" ], def: 1, tip: "Use Complex only when the glow has several bright corners. It can remove faint nebula." },
      { key: "stars", label: "Natural star colour", min: 0, max: 1, def: 1, tip: "Adjusts the colours so that the average star is white." },
      { key: "green", label: "Remove green", min: 0, max: 1, def: 0.7, tip: "Very little in deep space is truly green, so extra green is usually unwanted." },
      { key: "sat", label: "Colour strength", min: 0.5, max: 2, def: 1, tip: "1 leaves the colours as they are." }
   ],
   measured: [ "order" ],
   prepare: ( q, v ) => {
      let im = q.image, bg = im.c.map( a => asFitBackground( a, im.w, im.h, v.order + 1 ) );
      return { bg: bg, stars: asStarColour( im ) };
   },
   apply: ( q, v, m, geo ) => {
      let im = q.image;
      im = { w: im.w, h: im.h, c: im.c.map( ( a, k ) => asSubtractBackground( a, im.w, im.h, m.bg[k], geo, v.glow ) ) };
      let level = m.bg.map( b => b.level ), to = ( level[0] + level[1] + level[2] ) / 3;
      let gain = m.stars ? m.stars.gain.map( g => asLerp( 1, g, v.stars ) ) : null;
      return { main: asSaturate( asGreen( asBalance( im, level, gain, to ), v.green ), v.sat ) };
   },
   report: m => m.stars ? "Colour measured from " + m.stars.count + " clean stars." : "There are too few clean stars to measure star colour, so only the sky was balanced."
} );
