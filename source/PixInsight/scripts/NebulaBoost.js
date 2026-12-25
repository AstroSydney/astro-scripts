asRunTool( {
   intro: "Lifts faint nebula, dust and galaxy arms. Stars, bright cores and the plain sky are left alone, so noise is not lifted with them. Use it on a stretched image.",
   suffix: "boost",
   starless: "starless",
   inputs: [
      { key: "image", label: "Stretched image", tip: "Your stretched picture." },
      { key: "starless", label: "Starless copy", optional: true, match: /starless/i, tip: "Optional. Gives a cleaner result around bright stars." }
   ],
   check: v => asIsLinear( asFit( asRead( v.image ), 600 ) ) ? "This image has not been stretched yet. Run Stretch helper first." : null,
   extras: [ { key: "area", label: "Area being boosted" } ],
   params: [
      { key: "lift", label: "Lift faint areas", min: 0, max: 1, def: 0.35, tip: "Brightens nebula that is only just visible." },
      { key: "depth", label: "Depth", min: 0, max: 1.5, def: 0.5, tip: "Adds contrast inside the nebula, so clouds and dust look three-dimensional." },
      { key: "size", label: "Cloud size", min: 0.3, max: 6, def: 2, tip: "Size of the clouds that gain depth, as a percentage of the picture width." },
      { key: "sat", label: "Colour strength", min: 1, max: 2.5, def: 1.25, tip: "Strengthens colour in the boosted areas only." },
      { key: "start", label: "Protect sky", min: 0.5, max: 6, def: 1.5, tip: "Raise it if the plain sky gets brighter or noisier." }
   ],
   prepare: q => {
      // The darkest tenth of the picture is taken as plain sky.
      let im = q.starless || q.image, s = asSample( asLuma( asFit( im, 300 ) ) ), sky = asQuantile( s, 0.1 );
      return { sky: sky, unit: Math.max( 0.005, 0.08 * ( asQuantile( s, 0.9 ) - sky ) ) };
   },
   apply: ( q, v, m, geo ) => {
      let im = q.image, { w, h } = im, L = asLuma( im ), n = L.length;
      let base = q.starless ? asLuma( q.starless ) : asWithoutStars( L, w, h, 8 * geo.scale );
      let soft = asBlur( base, w, h, Math.max( 0.8, geo.fw * geo.scale * 0.0015 ) );
      let wide = asBlur( base, w, h, geo.fw * geo.scale * v.size / 100 );
      let area = new Float32Array( n ), N = new Float32Array( n );
      for ( let i = 0; i < n; ++i )
      {
         let k = asSmooth( soft[i], m.sky + v.start * m.unit, m.sky + ( v.start + 4 ) * m.unit ) * ( 1 - asSmooth( soft[i], 0.6, 0.92 ) );
         area[i] = k;
         let up = v.lift * ( asMtf( 0.32, soft[i] ) - soft[i] ), local = v.depth * asClamp( soft[i] - wide[i], -0.2, 0.2 );
         N[i] = asClamp( L[i] + k * ( up + local ) * ( 1 - L[i] ), 0, 1 );
      }
      return { main: asSaturate( asRelight( im, L, N ), v.sat, area ), area: asMono( w, h, area ) };
   }
} );
