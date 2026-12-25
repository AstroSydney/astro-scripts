// Find the skyline: the line across the picture where bright sky changes to
// darker land. Works on a small copy and returns one height per column.
function asSkyline( im )
{
   let s = asFit( im, 500 ), { w, h } = s, L = asBlur( asLuma( s ), w, h, 1.2 ), cost = new Float32Array( w * h ), R = Math.max( 4, Math.round( h * 0.03 ) );
   let far = new Float32Array( w * h );
   for ( let x = 0; x < w; ++x )
   {
      let sum = new Float64Array( h + 1 );
      for ( let y = 0; y < h; ++y ) sum[y + 1] = sum[y] + L[y * w + x];
      for ( let y = 0; y < h; ++y )
      {
         let up = Math.max( 0, y - R ), dn = Math.min( h, y + R );
         let a = y > up ? ( sum[y] - sum[up] ) / ( y - up ) : 0, b = dn > y ? ( sum[dn] - sum[y] ) / ( dn - y ) : a;
         let edge = ( a - b ) / ( a + b + 0.02 );
         // Everything below the skyline should also be darker than the sky above.
         let above = y > 0 ? sum[y] / y : 0, below = y < h ? ( sum[h] - sum[y] ) / ( h - y ) : 0;
         far[y * w + x] = ( above - below ) / ( above + below + 0.02 );
         cost[y * w + x] = y < h * 0.05 || y > h * 0.98 ? 1 : -edge - 0.7 * far[y * w + x];
      }
   }
   let best = cost.slice(), from = new Int16Array( w * h ), J = 6;
   for ( let x = 1; x < w; ++x )
      for ( let y = 0; y < h; ++y )
      {
         let m = Infinity, k = y;
         for ( let j = Math.max( 0, y - J ); j <= Math.min( h - 1, y + J ); ++j )
         {
            let c = best[j * w + x - 1] + 0.05 * Math.abs( j - y );
            if ( c < m ) { m = c; k = j; }
         }
         best[y * w + x] = cost[y * w + x] + m;
         from[y * w + x] = k;
      }
   let y = 0;
   for ( let j = 1; j < h; ++j ) if ( best[j * w + w - 1] < best[y * w + w - 1] ) y = j;
   let line = new Float32Array( w ), score = 0;
   for ( let x = w - 1; x >= 0; --x ) { line[x] = y / h; score -= cost[y * w + x] / w; if ( x > 0 ) y = from[y * w + x]; }
   // Without a clear skyline, the whole picture is treated as sky.
   let sure = score > 0.45;
   return { line: sure ? line : line.fill( 1.5 ), sure: sure };
}

asRunTool( {
   intro: "For Milky Way photos with land in them. Finds the skyline, then improves sky and land separately, so you can bring out the Milky Way without ruining the foreground.",
   suffix: "nightscape",
   inputs: [
      { key: "image", label: "Night photo", kind: "color", tip: "A normal-looking colour photo, already stretched or developed." },
      { key: "mask", label: "Sky mask", kind: "mono", optional: true, match: /mask/i, tip: "Optional. A black and white image, white for sky and black for land. Use one if trees or buildings confuse the skyline." }
   ],
   check: v => asIsLinear( asFit( asRead( v.image ), 600 ) ) ? "This image is very dark. If it came straight from stacking, run Stretch helper first." : null,
   extras: [ { key: "area", label: "Sky and land split" } ],
   params: [
      { key: "shift", label: "Move skyline", min: -20, max: 20, digits: 1, def: 0, tip: "Moves the skyline up (minus) or down (plus), as a percentage of the picture height." },
      { key: "soft", label: "Soft edge", min: 0.1, max: 5, def: 0.6, tip: "How gently sky blends into land." },
      { key: "glow", label: "Milky Way contrast", min: 0, max: 1.5, def: 0.5, tip: "Brings out the Milky Way against the sky." },
      { key: "warm", label: "Sky colour", min: -1, max: 1, def: 0, tip: "Left is cooler and bluer, right is warmer." },
      { key: "sat", label: "Sky colour strength", min: 0.5, max: 2, def: 1.15, tip: "1 leaves the colours as they are." },
      { key: "skynoise", label: "Smooth sky noise", min: 0, max: 1, def: 0.4, tip: "Reduces grain in the sky." },
      { key: "land", label: "Brighten land", min: 0, max: 1, def: 0.3, tip: "Lifts the shadows in the foreground." },
      { key: "landnoise", label: "Smooth land noise", min: 0, max: 1, def: 0.6, tip: "Shadows are noisy, so land often needs more smoothing than sky." }
   ],
   prepare: q => {
      let L = asLuma( q.image );
      return { sky: q.mask ? null : asSkyline( q.image ), noise: q.image.c.map( a => asNoiseLayers( a, q.image.w, q.image.h ) ), med: asStats( L ).med };
   },
   apply: ( q, v, m, geo ) => {
      let im = q.image, { w, h } = im, n = w * h, A = new Float32Array( n );
      if ( q.mask ) A.set( q.mask.c[0] );
      else
         for ( let x = 0; x < w; ++x )
         {
            let u = asClamp( ( geo.x0 + x / geo.scale ) / geo.fw * m.sky.line.length - 0.5, 0, m.sky.line.length - 1 ), i = Math.floor( u );
            let y0 = ( asLerp( m.sky.line[i], m.sky.line[Math.min( i + 1, m.sky.line.length - 1 )], u - i ) + v.shift / 100 ) * geo.fh, e = Math.max( 1, v.soft / 100 * geo.fh );
            for ( let y = 0; y < h; ++y ) A[y * w + x] = 1 - asSmooth( geo.y0 + y / geo.scale, y0 - e / 2, y0 + e / 2 );
         }
      let sig = k => geo.scale > 0.99 ? m.noise[k] : null;
      let sky = { w: w, h: h, c: im.c.map( ( a, k ) => asDenoise( a, w, h, v.skynoise, 4, 1, sig( k ) ) ) };
      let land = { w: w, h: h, c: im.c.map( ( a, k ) => asDenoise( a, w, h, v.landnoise, 4, 1, sig( k ) ) ) };
      // Sky: contrast at the scale of the Milky Way, then colour.
      let L = asLuma( sky ), wide = asBlur( L, w, h, geo.fw * geo.scale * 0.06 ), mid = asBlur( L, w, h, geo.fw * geo.scale * 0.006 ), N = new Float32Array( n );
      for ( let i = 0; i < n; ++i ) N[i] = asClamp( L[i] + v.glow * asClamp( mid[i] - wide[i], -0.25, 0.25 ) * ( 1 - L[i] ) * A[i], 0, 1 );
      sky = asSaturate( asRelight( sky, L, N ), v.sat );
      let t = [ 1 + 0.12 * v.warm, 1, 1 - 0.12 * v.warm ];
      let F = asLuma( land ), P = new Float32Array( n );
      for ( let i = 0; i < n; ++i ) P[i] = asLerp( F[i], asMtf( 0.25, F[i] ), v.land );
      land = asRelight( land, F, P );
      let out = asNew( w, h, 3 );
      for ( let k = 0; k < 3; ++k )
         for ( let i = 0; i < n; ++i ) out.c[k][i] = asClamp( asLerp( land.c[k][i], sky.c[k][i] * t[k], A[i] ), 0, 1 );
      return { main: out, area: asMono( w, h, A ) };
   },
   report: m => m.sky == null ? "Using your sky mask." : ( m.sky.sure ? "Skyline found. Choose \"Sky and land split\" to check it." : "<b>No clear skyline was found</b>, so the whole picture is treated as sky. If there is land in it, add a sky mask." )
} );
