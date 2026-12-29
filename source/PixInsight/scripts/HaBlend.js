asRunTool( {
   intro: "Adds hydrogen-alpha light to a normal colour picture, so red nebulae glow. Starlight is taken out of the Ha image first, which stops the whole picture from turning pink.",
   suffix: "HaRGB",
   inputs: [
      { key: "image", label: "Colour image", kind: "color", tip: "Your RGB picture." },
      { key: "ha", label: "Ha image", kind: "mono", match: /(^|_)(ha|h|halpha|h_alpha)(_|\d|$)/i, tip: "The hydrogen-alpha image, lined up with the colour picture." }
   ],
   check: v => asIsLinear( asFit( asRead( v.image ), 600 ) ) != asIsLinear( asFit( asRead( v.ha ), 600 ) ) ? "One image is stretched and the other is not. Use two unstretched images (best) or two stretched ones." : null,
   extras: [ { key: "glow", label: "Pure Ha glow" } ],
   params: [
      { key: "amount", label: "Ha strength", min: 0, max: 3, def: 0.4, tip: "How much extra glow is added. Raise it for a faint nebula." },
      { key: "clean", label: "Starlight removal", min: 0.5, max: 1.5, def: 1, tip: "Raise it if stars or the sky turn red. Lower it if faint nebula is missing." },
      { key: "pink", label: "Pink tint", min: 0, max: 0.6, def: 0.08, tip: "Real hydrogen also glows a little in blue. This turns deep red into a natural pinkish red." }
   ],
   prepare: q => {
      let R = q.image.c[0], H = q.ha.c[0], a = asStats( R ), b = asStats( H );
      // Stars show how strong ordinary starlight is in the Ha image.
      let s = asStarColour( { w: q.ha.w, h: q.ha.h, c: [ H, R, H ] } );
      return { r: asFitBackground( R, q.image.w, q.image.h, 2 ), h: asFitBackground( H, q.ha.w, q.ha.h, 2 ), scale: s ? s.gain[0] : a.sig / b.sig, count: s ? s.count : 0 };
   },
   apply: ( q, v, m, geo ) => {
      let [ r, g, b ] = q.image.c, { w, h } = q.image;
      // Sky glow is ignored here, so that a tilted sky is not mistaken for Ha.
      let H = asSubtractBackground( q.ha.c[0], w, h, m.h, geo ), S = asSubtractBackground( r, w, h, m.r, geo ), n = r.length, G = new Float32Array( n );
      for ( let i = 0; i < n; ++i )
         G[i] = Math.max( 0, ( H[i] - m.h.level ) * m.scale - v.clean * Math.max( 0, S[i] - m.r.level ) );
      let s = asNoise( q.ha ) * m.scale;
      let R = new Float32Array( n ), B = new Float32Array( n );
      for ( let i = 0; i < n; ++i )
      {
         G[i] *= asSmooth( G[i], 0.5 * s, 3 * s + 1e-9 );
         R[i] = asClamp( r[i] + v.amount * G[i] * ( 1 - r[i] ), 0, 1 );
         B[i] = asClamp( b[i] + v.pink * v.amount * G[i] * ( 1 - b[i] ), 0, 1 );
      }
      return { main: { w: q.image.w, h: q.image.h, c: [ R, g, B ] }, glow: asMono( q.image.w, q.image.h, G ) };
   },
   report: m => m.count ? "Starlight measured from " + m.count + " stars." : "There are too few clean stars, so the starlight level is an estimate. Check the Starlight removal slider."
} );
