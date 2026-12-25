asRunTool( {
   intro: "Cleans up a stacked image one step at a time, in the right order. Look at each step, then accept it, change it or skip it. Use it before stretching.",
   suffix: "clean",
   inputs: [ { key: "image", label: "Stacked image", tip: "The stacked image, before stretching." } ],
   steps: [
      { title: "Step 1: Trim the edges", why: "Stacking leaves ragged or empty edges, which confuse every later step.",
        params: [ { key: "extra", label: "Extra trim", min: 0, max: 5, def: 0.3, tip: "Extra edge to cut off, as a percentage of the picture." } ],
        prepare: q => asCleanFrame( [ q.image ] ),
        apply: ( q, v, f, geo ) => {
           let im = q.image;
           if ( im.w != Math.round( geo.fw * geo.scale ) || im.h != Math.round( geo.fh * geo.scale ) ) return { main: im };
           let e = Math.round( v.extra / 100 * Math.min( geo.fw, geo.fh ) ), s = geo.scale;
           let x0 = Math.ceil( ( f.x0 + e ) * s ), y0 = Math.ceil( ( f.y0 + e ) * s ), x1 = Math.floor( ( f.x0 + f.w - e ) * s ), y1 = Math.floor( ( f.y0 + f.h - e ) * s );
           return { main: asCrop( im, x0, y0, x1 - x0, y1 - y0 ) };
        },
        report: f => f.failed ? "The empty edges are too large to trim safely. Crop the image yourself first." : "Clean area: " + f.w + " x " + f.h + " pixels." },
      { title: "Step 2: Remove sky glow", why: "City light and moonlight make one side brighter. This evens out the sky.", measured: [ "order" ],
        params: [
           { key: "amount", label: "Strength", min: 0, max: 1, def: 1, tip: "Lower it if a large nebula starts to fade." },
           { key: "order", label: "Glow shape", type: "choice", items: [ "Simple slope", "Curved (usual)", "Complex" ], def: 1, tip: "Use Complex only when the glow has several bright corners." } ],
        prepare: ( q, v ) => q.image.c.map( a => asFitBackground( a, q.image.w, q.image.h, v.order + 1 ) ),
        apply: ( q, v, m, geo ) => ( { main: { w: q.image.w, h: q.image.h, c: q.image.c.map( ( a, k ) => asSubtractBackground( a, q.image.w, q.image.h, m[k], geo, v.amount ) ) } } ),
        report: m => "The glow varied by " + Math.round( 100 * Math.max( ...m.map( b => b.range / Math.max( 1e-6, b.level ) ) ) ) + "% across the sky." },
      { title: "Step 3: Balance the colour", why: "Makes the sky neutral and the average star white.", colorOnly: true,
        params: [ { key: "stars", label: "Strength", min: 0, max: 1, def: 1, tip: "How far the colours move towards natural star colour." } ],
        prepare: q => ( { level: q.image.c.map( a => asSky( a, q.image.w, q.image.h ) ), stars: asStarColour( q.image ) } ),
        apply: ( q, v, m ) => ( { main: q.image.c.length < 3 ? q.image : asBalance( q.image, m.level, m.stars ? m.stars.gain.map( g => asLerp( 1, g, v.stars ) ) : null, ( m.level[0] + m.level[1] + m.level[2] ) / 3 ) } ),
        report: m => m.stars ? "Measured from " + m.stars.count + " clean stars." : "Too few clean stars, so only the sky was balanced." },
      { title: "Step 4: Remove green", why: "Very little in deep space is truly green, so extra green is usually unwanted.", colorOnly: true,
        params: [ { key: "amount", label: "Strength", min: 0, max: 1, def: 0.7, tip: "Lower it for comets, which can really be green." } ],
        apply: ( q, v ) => ( { main: asGreen( q.image, v.amount ) } ) },
      { title: "Step 5: Reduce noise", why: "Smooths grain while keeping stars and detail. Tick Close-up above the picture to judge it.",
        params: [ { key: "amount", label: "Strength", min: 0, max: 1, def: 0.5, tip: "Too much makes the sky look like plastic. About half is usually enough." } ],
        prepare: q => q.image.c.map( a => asNoiseLayers( a, q.image.w, q.image.h ) ),
        apply: ( q, v, m, geo ) => ( { main: { w: q.image.w, h: q.image.h, c: q.image.c.map( ( a, k ) => asDenoise( a, q.image.w, q.image.h, v.amount, 4, 1, geo.scale > 0.99 ? m[k] : null ) ) } } ) }
   ]
} );
