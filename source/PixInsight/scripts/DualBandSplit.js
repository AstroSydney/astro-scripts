asRunTool( {
   intro: "For colour cameras used with a dual-band filter. Separates the hydrogen (Ha) and oxygen (OIII) light into two black and white images, and shows you ready-made colour versions.",
   suffix: "dualband",
   showsStretched: true,
   inputs: [ { key: "image", label: "Dual-band image", kind: "color", tip: "The stacked colour image taken with a dual-band filter, before stretching." } ],
   check: v => asIsLinear( asFit( asRead( v.image ), 600 ) ) ? null : "This image looks stretched already. The split only works properly on the image straight after stacking.",
   variants: () => asPaletteVariants( false ).map( ( p, i ) => ( { label: p.label, set: { palette: i } } ) ),
   extras: [ { key: "Ha", label: "Ha only", save: true }, { key: "OIII", label: "OIII only", save: true } ],
   params: [
      { key: "palette", label: "Style", type: "choice", items: AS_PALETTES.filter( p => !p.needsS ).map( p => p.label ), def: 0, tip: "The colour style of the finished picture." },
      { key: "clean", label: "Separation", min: 0, max: 1.5, def: 1, tip: "How much of the light that leaked into the wrong colour is removed. 1 is the measured amount." },
      { key: "share", label: "Green share", min: 0, max: 1, def: 0.6, tip: "OIII lands on both green and blue pixels. Lower this if your OIII looks noisy or your filter favours blue." },
      { key: "bright", label: "Brightness", min: 0.06, max: 0.35, def: 0.16, tip: "Brightness of the colour picture. The separate Ha and OIII images stay unstretched." },
      { key: "balance", label: "Lift OIII", min: 0, max: 1, def: 0.5, tip: "OIII is usually fainter than Ha. This lifts it so its colour shows." }
   ],
   measured: [ "clean", "share", "bright" ],
   split: ( im, v, m ) => {
      let [ r, g, b ] = im.c, n = r.length, H = new Float32Array( n ), O = new Float32Array( n );
      let a = m.haLeak * v.clean, d = m.oLeak * v.clean, det = Math.max( 0.2, 1 - a * d );
      for ( let i = 0; i < n; ++i )
      {
         let x = r[i] - m.level[0], y = v.share * ( g[i] - m.level[1] ) + ( 1 - v.share ) * ( b[i] - m.level[2] );
         H[i] = asClamp( m.level[0] + ( x - d * y ) / det, 0, 1 );
         O[i] = asClamp( m.level[1] + ( y - a * x ) / det, 0, 1 );
      }
      return { h: asMono( im.w, im.h, H ), o: asMono( im.w, im.h, O ) };
   },
   prepare: function( q, v ) {
      let im = q.image, [ r, g, b ] = im.c, st = im.c.map( asStats ), m = { level: st.map( s => s.med ) };
      // Where one gas dominates, whatever still shows in the other colour is leakage.
      let A = [], B = [], step = Math.max( 1, Math.floor( r.length / 200000 ) ) | 1;
      for ( let i = 0; i < r.length; i += step )
      {
         let x = r[i] - st[0].med, y = v.share * ( g[i] - st[1].med ) + ( 1 - v.share ) * ( b[i] - st[2].med );
         if ( r[i] > 0.7 || g[i] > 0.7 || b[i] > 0.7 ) continue;
         if ( x > 5 * st[0].sig ) A.push( y / x );
         if ( y > 5 * st[1].sig ) B.push( x / y );
      }
      let low = a => a.length < 200 ? 0.05 : asClamp( asQuantile( Float64Array.from( a ).sort(), 0.05 ), 0, 0.4 );
      m.haLeak = low( A ); m.oLeak = low( B );
      m.pal = asPalettePrepare( this.split( im, v, m ), v.bright );
      return m;
   },
   apply: function( q, v, m ) {
      let s = this.split( q.image, v, m ), list = asPaletteVariants( false );
      // This menu leaves out the styles that need SII.
      let index = list[v.palette].set.palette;
      return { main: asPaletteApply( s, m.pal, index, v.balance ), Ha: s.h, OIII: s.o };
   },
   report: m => "Measured leakage: " + Math.round( m.haLeak * 100 ) + "% of Ha in green and blue, " + Math.round( m.oLeak * 100 ) + "% of OIII in red."
} );
