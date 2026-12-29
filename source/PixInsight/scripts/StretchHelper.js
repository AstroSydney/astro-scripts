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
   prepare: q => {
      let im = q.image, f = asCleanFrame( [ im ] );
      return { level: im.c.map( a => asSky( a, im.w, im.h ) ), frame: { x: f.x0 / im.w, y: f.y0 / im.h, w: f.w / im.w, h: f.h / im.h } };
   },
   apply: ( q, v, m ) => {
      let im = q.image;
      if ( im.c.length == 3 && v.neutral )
         im = asBalance( im, m.level, null, Math.max( ...m.level ) );
      return { main: asApplyStretch( im, asStretchFor( im, v.target, v.clip ), v.keep ) };
   },
   report: ( m, v, r ) => {
      if ( !r ) return "";
      // Empty edges left by stacking are always black, so they are not counted.
      let f = m.frame, t = [], trim = f.w * f.h < 0.998;
      if ( trim ) r = asCrop( r, Math.ceil( f.x * r.w ) + 1, Math.ceil( f.y * r.h ) + 1, Math.floor( f.w * r.w ) - 3, Math.floor( f.h * r.h ) - 3 );
      let c = asClipped( r );
      if ( c.lo > 0.002 ) t.push( "<b>Careful:</b> " + ( c.lo * 100 ).toFixed( 1 ) + "% of the picture is pure black. Raise Shadow safety." );
      if ( c.hi > 0.004 ) t.push( "<b>Careful:</b> " + ( c.hi * 100 ).toFixed( 1 ) + "% of the picture is pure white. Lower Sky brightness or raise Keep star colour." );
      if ( !t.length ) t.push( "Shadows and highlights are safe." );
      if ( trim ) t.push( "The black edges come from stacking. Guided clean-up trims them." );
      return t.join( "<br/>" );
   }
} );
