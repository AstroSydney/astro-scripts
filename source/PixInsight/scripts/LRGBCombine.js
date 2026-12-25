asRunTool( {
   intro: "Builds a colour picture from your red, green and blue images, then adds the sharp detail of the luminance (L) image. It balances the colours and stretches the result for you.",
   suffix: "LRGB",
   showsStretched: true,
   name: () => "LRGB",
   inputs: [
      { key: "r", label: "Red", kind: "mono", match: /(^|_)(r|red)(_|\d|$)/i, tip: "The red filter image." },
      { key: "g", label: "Green", kind: "mono", match: /(^|_)(g|green)(_|\d|$)/i, tip: "The green filter image." },
      { key: "b", label: "Blue", kind: "mono", match: /(^|_)(b|blue)(_|\d|$)/i, tip: "The blue filter image." },
      { key: "l", label: "Luminance", kind: "mono", optional: true, match: /(^|_)(l|lum|luminance)(_|\d|$)/i, tip: "The luminance image. Leave it empty to make a plain RGB picture." }
   ],
   params: [
      { key: "lum", label: "Luminance detail", min: 0, max: 1, def: 0.85, tip: "How much of the brightness and detail comes from the L image." },
      { key: "bright", label: "Brightness", min: 0.06, max: 0.35, def: 0.16, tip: "Background brightness of the finished picture. Not used when your images are already stretched." },
      { key: "stars", label: "Natural star colour", min: 0, max: 1, def: 1, tip: "Adjusts the colours so that the average star is white." },
      { key: "sat", label: "Colour strength", min: 0, max: 3, def: 1.4, tip: "Adding luminance weakens colour, so a little above 1 usually looks right." },
      { key: "smooth", label: "Smooth colour noise", min: 0, max: 6, def: 1.5, tip: "Softens blotchy colour without touching the detail." }
   ],
   prepare: q => {
      let im = { w: q.r.w, h: q.r.h, c: [ q.r.c[0], q.g.c[0], q.b.c[0] ] };
      return { linear: asIsLinear( im ), lumLinear: q.l ? asIsLinear( q.l ) : false, level: im.c.map( a => asSky( a, im.w, im.h ) ), stars: asStarColour( im ), im: im, L: q.l };
   },
   apply: ( q, v, m, geo ) => {
      let im = { w: q.r.w, h: q.r.h, c: [ q.r.c[0], q.g.c[0], q.b.c[0] ] }, to = ( m.level[0] + m.level[1] + m.level[2] ) / 3;
      let gain = m.stars ? m.stars.gain.map( g => asLerp( 1, g, v.stars ) ) : [ 1, 1, 1 ];
      im = asBalance( im, m.level, gain, to );
      if ( m.linear )
      {
         // The curve is measured on the full picture, so close-ups match.
         let k = v.bright + "/" + v.stars;
         if ( m.key != k ) { m.key = k; m.curve = asStretchFor( asBalance( m.im, m.level, gain, to ), v.bright ); }
         im = asApplyStretch( im, m.curve, 0.5 );
      }
      let old = asLuma( im );
      if ( v.smooth > 0 )
      {
         let s = v.smooth * geo.scale;
         im = { w: im.w, h: im.h, c: im.c.map( a => {
            let d = new Float32Array( a.length );
            for ( let i = 0; i < d.length; ++i ) d[i] = a[i] - old[i];
            d = asBlur( d, im.w, im.h, s );
            for ( let i = 0; i < d.length; ++i ) d[i] = asClamp( d[i] + old[i], 0, 1 );
            return d;
         } ) };
      }
      if ( q.l )
      {
         let L = q.l, sky = m.linear ? v.bright : to;
         if ( m.lumLinear ) L = asApplyStretch( L, asStretchFor( m.L, sky ) );
         else
         {
            let s = asStats( m.L.c[0] ).med, o = new Float32Array( old.length );
            for ( let i = 0; i < o.length; ++i ) o[i] = asClamp( L.c[0][i] - s + sky, 0, 1 );
            L = asMono( im.w, im.h, o );
         }
         let mix = new Float32Array( old.length );
         for ( let i = 0; i < mix.length; ++i ) mix[i] = asLerp( old[i], L.c[0][i], v.lum );
         im = asRelight( im, asLuma( im ), mix );
      }
      return { main: asSaturate( im, v.sat ) };
   },
   before: q => ( { w: q.r.w, h: q.r.h, c: [ q.r.c[0], q.g.c[0], q.b.c[0] ] } ),
   report: m => m.stars ? "Colour measured from " + m.stars.count + " clean stars." : "There are too few clean stars to measure star colour, so only the sky was balanced."
} );
