asRunTool( {
   intro: "Turns the dark image that comes out of stacking into one you can see. Compare three strengths side by side, click your favourite, then fine-tune it.",
   suffix: "stretched",
   showsStretched: true,
   inputs: [ { key: "image", label: "Stacked image", tip: "The stacked image, before any stretching." } ],
   variants: () => [ { label: "Gentle", set: { target: 0.10 } }, { label: "Medium", set: { target: 0.17 } }, { label: "Strong", set: { target: 0.26 } } ],
   check: v => asIsLinear( asFit( asRead( v.image ), 600 ) ) ? null : "This image already looks stretched. Choose the image as it was straight after stacking.",
   params: [
      { key: "target", label: "Sky brightness", min: 0.04, max: 0.4, def: 0.17, tip: "How bright the background sky becomes. Higher values show fainter detail, but also more noise." },
      { key: "clip", label: "Shadow safety", min: 1.5, max: 6, def: 2.8, tip: "Higher values keep more of the faintest shadows. Lower values give a darker, punchier sky." },
      { key: "keep", label: "Keep star colour", min: 0, max: 1, def: 0.5, tip: "Stops bright stars and nebula cores from turning white. Colour images only." },
      { key: "neutral", label: "Make the sky a neutral grey", type: "check", def: true, tip: "Evens out the background colour before stretching. Colour images only." }
   ],
   prepare: q => ( { level: q.image.c.map( a => asSky( a, q.image.w, q.image.h ) ) } ),
   apply: ( q, v, m ) => {
      let im = q.image;
      if ( im.c.length == 3 && v.neutral )
         im = asBalance( im, m.level, null, Math.max( ...m.level ) );
      return { main: asApplyStretch( im, asStretchFor( im, v.target, v.clip ), v.keep ) };
   },
   report: ( m, v, r ) => {
      if ( !r ) return "";
      let c = asClipped( r ), t = [];
      if ( c.lo > 0.002 ) t.push( "<b>Careful:</b> " + ( c.lo * 100 ).toFixed( 1 ) + "% of the picture is pure black. Raise Shadow safety." );
      if ( c.hi > 0.004 ) t.push( "<b>Careful:</b> " + ( c.hi * 100 ).toFixed( 1 ) + "% of the picture is pure white. Lower Sky brightness or raise Keep star colour." );
      return t.length ? t.join( "<br/>" ) : "Shadows and highlights are safe.";
   }
} );
