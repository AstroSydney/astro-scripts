asRunTool( {
   intro: "See your narrowband image in different colour styles at once. Click the one you like, then adjust it. Works with two filters (Ha and OIII) or three.",
   suffix: "palette",
   showsStretched: true,
   name: ( v, id ) => id + "_" + AS_PALETTES[v.palette].label.replace( /\(.*\)/, "" ).trim().replace( / +/g, "_" ),
   inputs: [
      { key: "h", label: "Ha", kind: "mono", match: /(^|_)(ha|h|halpha|h_alpha)(_|\d|$)/i, tip: "The hydrogen-alpha image." },
      { key: "o", label: "OIII", kind: "mono", match: /(^|_)(oiii|o3|o)(_|\d|$)/i, tip: "The oxygen image." },
      { key: "s", label: "SII", kind: "mono", optional: true, match: /(^|_)(sii|s2|s)(_|\d|$)/i, tip: "The sulphur image, if you have one. More styles appear with it." }
   ],
   variants: v => asPaletteVariants( !asNoView( v.s ) ),
   params: [
      { key: "palette", label: "Style", type: "choice", items: AS_PALETTES.map( p => p.label ), def: 1, tip: "The colour style. Styles marked SHO, HSO and HOS need an SII image." },
      { key: "bright", label: "Brightness", min: 0.06, max: 0.35, def: 0.16, tip: "Used only when your images have not been stretched yet." },
      { key: "balance", label: "Lift weak gases", min: 0, max: 1, def: 0.8, tip: "OIII and SII are usually much fainter than Ha. This lifts them so their colours show." },
      { key: "green", label: "Reduce green", min: 0, max: 1, def: 0.4, tip: "Turns heavy green into gold and brown." },
      { key: "sat", label: "Colour strength", min: 0, max: 2, def: 1.15, tip: "1 leaves the colours as they are." }
   ],
   measured: [ "bright" ],
   prepare: ( q, v ) => asPalettePrepare( q, v.bright ),
   apply: ( q, v, m ) => {
      if ( AS_PALETTES[v.palette].needsS && !q.s ) throw new Error( "This style needs an SII image. Choose another style, or add SII." );
      return { main: asSaturate( asGreen( asPaletteApply( q, m, v.palette, v.balance ), v.green ), v.sat ) };
   },
   before: q => q.h
} );
