asRunTool( {
   intro: "Makes stars smaller, calmer and more colourful, so the nebula or galaxy stands out. Use it on a stretched image. A starless copy gives the cleanest result, but it is optional.",
   suffix: "stars",
   starless: "starless",
   inputs: [
      { key: "image", label: "Stretched image", tip: "The picture with its stars." },
      { key: "starless", label: "Starless copy", optional: true, match: /starless/i, tip: "The same picture without stars. Leave it empty to use the built-in method, which suits small and medium stars." }
   ],
   check: v => {
      if ( asIsLinear( asFit( asRead( v.image ), 600 ) ) ) return "This image has not been stretched yet. Run Stretch helper first.";
      return !asNoView( v.starless ) && v.starless.image.isColor != v.image.image.isColor ? "The starless copy must be the same type (colour or black and white) as the image." : null;
   },
   extras: [ { key: "starsonly", label: "Stars only" }, { key: "nostars", label: "Without stars" } ],
   params: [
      { key: "shrink", label: "Shrink stars", min: 0, max: 1, def: 0.4, tip: "Pulls in the soft edges of stars." },
      { key: "level", label: "Star brightness", min: 0, max: 1.5, def: 1, tip: "1 leaves the brightness as it is. 0 removes the stars." },
      { key: "sat", label: "Star colour", min: 0, max: 3, def: 1.4, tip: "1 leaves the colours as they are." },
      { key: "size", label: "Largest star size", min: 2, max: 30, digits: 0, def: 9, tip: "For the built-in method only. The radius in pixels of the largest stars to change." }
   ],
   prepare: q => ( { noise: Math.max( 0.002, asNoise( q.image, q.image.c.length == 3 ? 1 : 0 ) ) } ),
   apply: ( q, v, m, geo ) => {
      let im = q.image, { w, h } = im, n = w * h, C = im.c.length;
      let base = q.starless ? q.starless.c : im.c.map( a => asWithoutStars( a, w, h, v.size * geo.scale ) );
      let S = im.c.map( ( a, k ) => {
         let o = new Float32Array( n ), b = base[k];
         for ( let i = 0; i < n; ++i ) o[i] = asClamp( ( a[i] - b[i] ) / Math.max( 0.001, 1 - b[i] ), 0, 1 );
         return o;
      } );
      let lo = 2 * m.noise, hi = 6 * m.noise, mid = 0.5 + 0.4 * v.shrink, only = asNew( w, h, C );
      for ( let i = 0; i < n; ++i )
      {
         let top = 0, avg = 0;
         for ( let k = 0; k < C; ++k ) { top = Math.max( top, S[k][i] ); avg += S[k][i] / C; }
         if ( top <= 0 ) continue;
         // Faint ripples are noise or fine nebula detail, so they stay put.
         let t = asSmooth( top, lo, hi ), f = asLerp( 1, asMtf( mid, top ) / top * v.level, t ), s = asLerp( 1, v.sat, t );
         for ( let k = 0; k < C; ++k ) only.c[k][i] = asClamp( ( avg + ( S[k][i] - avg ) * s ) * f, 0, 1 );
      }
      return { main: { w: w, h: h, c: base.map( ( b, k ) => asScreen( b, only.c[k] ) ) }, starsonly: only, nostars: { w: w, h: h, c: base } };
   }
} );
