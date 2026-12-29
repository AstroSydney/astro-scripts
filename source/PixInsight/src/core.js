// ---------------------------------------------------------------------------
// AstroSydney core maths. Plain JavaScript, no PixInsight calls.
// An image is an object { w, h, c } where c is an array of Float32Array
// channels (one for mono, three for colour) with values from 0 to 1.
// ---------------------------------------------------------------------------

function asClamp( x, lo, hi ) { return x < lo ? lo : ( x > hi ? hi : x ); }

function asLerp( a, b, t ) { return a + ( b - a ) * t; }

function asSmooth( x, lo, hi )
{
   let t = asClamp( ( x - lo ) / ( hi - lo ), 0, 1 );
   return t * t * ( 3 - 2 * t );
}

function asNew( w, h, n )
{
   let c = [];
   for ( let i = 0; i < n; ++i )
      c.push( new Float32Array( w * h ) );
   return { w: w, h: h, c: c };
}

function asCopy( im ) { return { w: im.w, h: im.h, c: im.c.map( a => a.slice() ) }; }

function asMono( w, h, a ) { return { w: w, h: h, c: [ a ] }; }

function asMedianOf( values )
{
   let a = Float64Array.from( values ).sort();
   let n = a.length;
   return n == 0 ? 0 : ( n % 2 ? a[( n - 1 ) / 2] : ( a[n / 2 - 1] + a[n / 2] ) / 2 );
}

// An evenly spread sample of the pixels, sorted. Empty (zero) border pixels
// left by stacking are ignored, unless the whole image is empty.
function asSample( a, count = 120000 )
{
   let step = Math.max( 1, Math.floor( a.length / count ) ) | 1;
   let out = [];
   for ( let i = 0; i < a.length; i += step )
      if ( a[i] > 0 )
         out.push( a[i] );
   return out.length ? Float64Array.from( out ).sort() : new Float64Array( [ 0 ] );
}

function asQuantile( sorted, q )
{
   return sorted[Math.min( sorted.length - 1, Math.floor( q * sorted.length ) )];
}

// Median and robust spread (1.4826 * MAD) of a channel.
function asStats( a )
{
   let s = asSample( a );
   let med = asQuantile( s, 0.5 );
   let d = new Float64Array( s.length );
   for ( let i = 0; i < s.length; ++i )
      d[i] = Math.abs( s[i] - med );
   d.sort();
   return { med: med, sig: Math.max( 1e-9, 1.4826 * asQuantile( d, 0.5 ) ),
            lo: asQuantile( s, 0.001 ), hi: asQuantile( s, 0.999 ) };
}

// Pixel-to-pixel noise, measured from horizontal second differences.
function asNoise( im, ch = 0 )
{
   let a = im.c[ch], w = im.w, step = Math.max( 1, Math.floor( a.length / 200000 ) ) | 1, d = [];
   for ( let i = 1; i < a.length - 1; i += step )
   {
      let x = i % w;
      if ( x == 0 || x == w - 1 || a[i] <= 0 )
         continue;
      d.push( Math.abs( a[i - 1] - 2 * a[i] + a[i + 1] ) );
   }
   return d.length ? asMedianOf( d ) / 0.6745 / Math.sqrt( 6 ) : 0;
}

// Brightness of an image: the average of its channels.
function asLuma( im )
{
   if ( im.c.length == 1 )
      return im.c[0].slice();
   let [ r, g, b ] = im.c, L = new Float32Array( r.length );
   for ( let i = 0; i < L.length; ++i )
      L[i] = ( r[i] + g[i] + b[i] ) / 3;
   return L;
}

// --- Curves ----------------------------------------------------------------

// The standard midtones transfer function.
function asMtf( m, x )
{
   if ( x <= 0 ) return 0;
   if ( x >= 1 ) return 1;
   return ( ( m - 1 ) * x ) / ( ( 2 * m - 1 ) * x - m );
}

// The midtones value that moves brightness x to brightness y.
function asMtfFor( x, y )
{
   x = asClamp( x, 1e-9, 1 - 1e-9 );
   return asClamp( asMtf( y, x ), 1e-7, 1 - 1e-7 );
}

function asIsLinear( im )
{
   let s = im.c.map( asStats );
   return s.reduce( ( t, k ) => t + k.med, 0 ) / s.length < 0.06;
}

// Black point and midtones for a stretch. One curve for all channels keeps
// the colours; "unlinked" gives each channel its own curve.
function asStretchFor( im, target = 0.2, clip = 2.8, linked = true )
{
   let s = im.c.map( asStats );
   if ( linked )
   {
      let med = 0, sig = 0;
      for ( let k of s ) { med += k.med / s.length; sig += k.sig / s.length; }
      s = s.map( () => ( { med: med, sig: sig } ) );
   }
   return s.map( k => {
      let bp = asClamp( k.med - clip * k.sig, 0, 0.99 );
      return { bp: bp, m: asMtfFor( ( k.med - bp ) / ( 1 - bp ), target ) };
   } );
}

function asCurve( p, x ) { return asMtf( p.m, ( x - p.bp ) / ( 1 - p.bp ) ); }

// Apply a stretch. keep (0..1) is how strongly star and nebula colour is
// protected from washing out to white.
function asApplyStretch( im, st, keep = 0 )
{
   let out = asNew( im.w, im.h, im.c.length ), n = im.w * im.h;
   if ( im.c.length == 1 || keep <= 0 )
   {
      im.c.forEach( ( a, k ) => { let o = out.c[k], p = st[k]; for ( let i = 0; i < n; ++i ) o[i] = asCurve( p, a[i] ); } );
      return out;
   }
   let [ r, g, b ] = im.c, [ R, G, B ] = out.c;
   for ( let i = 0; i < n; ++i )
   {
      let x = Math.max( 0, ( r[i] - st[0].bp ) / ( 1 - st[0].bp ) ),
          y = Math.max( 0, ( g[i] - st[1].bp ) / ( 1 - st[1].bp ) ),
          z = Math.max( 0, ( b[i] - st[2].bp ) / ( 1 - st[2].bp ) );
      let L = ( x + y + z ) / 3;
      let k = L > 0 ? asMtf( ( st[0].m + st[1].m + st[2].m ) / 3, L ) / L : 0;
      let u = x * k, v = y * k, q = z * k, top = Math.max( u, v, q );
      if ( top > 1 ) { u /= top; v /= top; q /= top; }
      R[i] = asLerp( asMtf( st[0].m, x ), u, keep );
      G[i] = asLerp( asMtf( st[1].m, y ), v, keep );
      B[i] = asLerp( asMtf( st[2].m, z ), q, keep );
   }
   return out;
}

// --- Filters ---------------------------------------------------------------

function asBoxH( a, b, w, h, r )
{
   let k = 1 / ( 2 * r + 1 ), line = new Float64Array( w + 2 * r + 1 );
   for ( let y = 0, o = 0; y < h; ++y, o += w )
   {
      // A padded copy of the line keeps the main loop free of edge checks.
      let first = a[o], last = a[o + w - 1], sum = 0;
      for ( let x = 0; x < r; ++x ) { line[x] = first; line[r + w + x] = last; }
      for ( let x = 0; x < w; ++x ) line[r + x] = a[o + x];
      for ( let x = 0; x < 2 * r; ++x ) sum += line[x];
      for ( let x = 0; x < w; ++x )
      {
         sum += line[x + 2 * r];
         b[o + x] = sum * k;
         sum -= line[x];
      }
   }
}

function asBoxV( a, b, w, h, r )
{
   let k = 1 / ( 2 * r + 1 ), sum = new Float64Array( w );
   for ( let x = 0; x < w; ++x ) sum[x] = a[x] * r;
   for ( let y = 0; y < r; ++y )
   {
      let o = Math.min( y, h - 1 ) * w;
      for ( let x = 0; x < w; ++x ) sum[x] += a[o + x];
   }
   for ( let y = 0; y < h; ++y )
   {
      let p = Math.min( y + r, h - 1 ) * w, q = Math.max( y - r, 0 ) * w, o = y * w;
      for ( let x = 0; x < w; ++x )
      {
         sum[x] += a[p + x];
         b[o + x] = sum[x] * k;
         sum[x] -= a[q + x];
      }
   }
}

// Smooth blur (three box passes, very close to a Gaussian).
function asBlur( a, w, h, sigma )
{
   let src = a.slice();
   if ( sigma < 0.3 )
      return src;
   let tmp = new Float32Array( a.length );
   if ( sigma < 1 )
   {
      // Small blurs use a direct three-pixel kernel.
      let e = Math.exp( -0.5 / ( sigma * sigma ) ), s = 1 / ( 1 + 2 * e );
      for ( let y = 0; y < h; ++y )
         for ( let x = 0, o = y * w; x < w; ++x )
            tmp[o + x] = s * ( src[o + x] + e * ( src[o + Math.max( x - 1, 0 )] + src[o + Math.min( x + 1, w - 1 )] ) );
      for ( let y = 0; y < h; ++y )
         for ( let x = 0, o = y * w, u = Math.max( y - 1, 0 ) * w, d = Math.min( y + 1, h - 1 ) * w; x < w; ++x )
            src[o + x] = s * ( tmp[o + x] + e * ( tmp[u + x] + tmp[d + x] ) );
      return src;
   }
   let ideal = Math.sqrt( 4 * sigma * sigma + 1 ), lo = Math.floor( ideal );
   if ( lo % 2 == 0 ) --lo;
   let m = Math.round( ( 12 * sigma * sigma - 3 * lo * lo - 12 * lo - 9 ) / ( -4 * lo - 4 ) );
   for ( let i = 0; i < 3; ++i )
   {
      let r = ( ( i < m ? lo : lo + 2 ) - 1 ) / 2;
      if ( r < 1 ) continue;
      asBoxH( src, tmp, w, h, r );
      asBoxV( tmp, src, w, h, r );
   }
   return src;
}

// Sliding minimum (sign = 1) or maximum (sign = -1) along one line.
function asSlide( src, dst, off, stride, n, r, sign, q )
{
   let head = 0, tail = 0;
   for ( let i = 0; i < n + r; ++i )
   {
      if ( i < n )
      {
         let v = sign * src[off + i * stride];
         while ( tail > head && sign * src[off + q[tail - 1] * stride] >= v ) --tail;
         q[tail++] = i;
      }
      let j = i - r;
      if ( j >= 0 )
      {
         while ( q[head] < j - r ) ++head;
         dst[off + j * stride] = src[off + q[head] * stride];
      }
   }
}

function asMinMax( a, w, h, r, sign )
{
   let t = new Float32Array( a.length ), o = new Float32Array( a.length ), q = new Int32Array( Math.max( w, h ) + r + 1 );
   for ( let y = 0; y < h; ++y ) asSlide( a, t, y * w, 1, w, r, sign, q );
   for ( let x = 0; x < w; ++x ) asSlide( t, o, x, w, h, r, sign, q );
   return o;
}

// The image with small bright things (stars) flattened away.
function asWithoutStars( a, w, h, r )
{
   r = Math.max( 1, Math.round( r ) );
   let o = asBlur( asMinMax( asMinMax( a, w, h, r, 1 ), w, h, r, -1 ), w, h, Math.max( 0.8, r / 2 ) );
   for ( let i = 0; i < o.length; ++i )
      if ( o[i] > a[i] ) o[i] = a[i];
   return o;
}

// Noise reduction: the image is split into fine-to-coarse layers and small
// ripples below the noise level of each layer are reduced.
function asDenoise( a, w, h, amount, layers = 4, scale = 1, sigmas = null, collect = null )
{
   if ( amount <= 0 )
      return a.slice();
   let out = new Float32Array( a.length ), cur = a.slice();
   for ( let j = 0; j < layers; ++j )
   {
      let next = asBlur( cur, w, h, 0.85 * Math.pow( 2, j ) * scale );
      let d = cur;
      for ( let i = 0; i < d.length; ++i ) d[i] -= next[i];
      let s;
      if ( sigmas )
         s = sigmas[j];
      else
      {
         let step = Math.max( 1, Math.floor( d.length / 100000 ) ) | 1, v = [];
         for ( let i = 0; i < d.length; i += step ) if ( a[i] > 0 ) v.push( Math.abs( d[i] ) );
         s = v.length ? 1.4826 * asMedianOf( v ) : 0;
      }
      if ( collect ) collect.push( s );
      let t = Math.max( 1e-12, 3 * s );
      for ( let i = 0; i < d.length; ++i )
      {
         let v = d[i], x = ( v < 0 ? -v : v ) / t;
         // Keep full detail well above the noise, reduce it below.
         out[i] += x >= 1.3 ? v : v * ( 1 - amount * ( x <= 0.4 ? 1 : 1 - asSmooth( x, 0.4, 1.3 ) ) );
      }
      cur = next;
   }
   for ( let i = 0; i < out.length; ++i ) out[i] = asClamp( out[i] + cur[i], 0, 1 );
   return out;
}

// Noise levels of each layer, measured once on a centre piece of the image.
function asNoiseLayers( a, w, h, layers = 4 )
{
   let cw = Math.min( w, 1200 ), ch = Math.min( h, 1200 );
   let x0 = ( w - cw ) >> 1, y0 = ( h - ch ) >> 1, t = new Float32Array( cw * ch );
   for ( let y = 0; y < ch; ++y )
      t.set( a.subarray( ( y0 + y ) * w + x0, ( y0 + y ) * w + x0 + cw ), y * cw );
   let s = [];
   asDenoise( t, cw, ch, 0.5, layers, 1, null, s );
   return s;
}

// --- Size ------------------------------------------------------------------

function asCrop( im, x0, y0, w, h )
{
   let out = asNew( w, h, im.c.length );
   im.c.forEach( ( a, k ) => {
      for ( let y = 0; y < h; ++y )
         out.c[k].set( a.subarray( ( y0 + y ) * im.w + x0, ( y0 + y ) * im.w + x0 + w ), y * w );
   } );
   return out;
}

// Resize. Shrinking averages every source pixel, so nothing sparkles.
function asResize( im, W, H )
{
   let out = asNew( W, H, im.c.length ), sx = im.w / W, sy = im.h / H;
   if ( sx <= 1 && sy <= 1 )
   {
      im.c.forEach( ( a, k ) => {
         for ( let y = 0; y < H; ++y )
         {
            let v = asClamp( ( y + 0.5 ) * sy - 0.5, 0, im.h - 1 ), y0 = Math.floor( v ), y1 = Math.min( y0 + 1, im.h - 1 ), fy = v - y0;
            for ( let x = 0; x < W; ++x )
            {
               let u = asClamp( ( x + 0.5 ) * sx - 0.5, 0, im.w - 1 ), x0 = Math.floor( u ), x1 = Math.min( x0 + 1, im.w - 1 ), fx = u - x0;
               out.c[k][y * W + x] = asLerp( asLerp( a[y0 * im.w + x0], a[y0 * im.w + x1], fx ),
                                             asLerp( a[y1 * im.w + x0], a[y1 * im.w + x1], fx ), fy );
            }
         }
      } );
      return out;
   }
   let spans = ( n, N, s ) => {
      let r = [];
      for ( let i = 0; i < N; ++i )
      {
         let a = i * s, b = Math.min( n, ( i + 1 ) * s ), list = [];
         for ( let j = Math.floor( a ); j < Math.ceil( b - 1e-9 ); ++j )
            list.push( [ j, ( Math.min( b, j + 1 ) - Math.max( a, j ) ) / ( b - a ) ] );
         r.push( list );
      }
      return r;
   };
   let X = spans( im.w, W, sx ), Y = spans( im.h, H, sy );
   im.c.forEach( ( a, k ) => {
      let row = new Float32Array( W );
      for ( let y = 0; y < H; ++y )
      {
         let o = y * W;
         for ( let [ j, wy ] of Y[y] )
         {
            for ( let x = 0; x < W; ++x )
            {
               let s = 0;
               for ( let q of X[x] ) s += a[j * im.w + q[0]] * q[1];
               row[x] = s;
            }
            for ( let x = 0; x < W; ++x ) out.c[k][o + x] += row[x] * wy;
         }
      }
   } );
   return out;
}

function asFit( im, size )
{
   let s = Math.min( 1, size / Math.max( im.w, im.h ) );
   return s == 1 ? im : asResize( im, Math.max( 1, Math.round( im.w * s ) ), Math.max( 1, Math.round( im.h * s ) ) );
}

// --- Background gradients --------------------------------------------------

function asSolve( A, b )
{
   let n = b.length;
   A = A.map( r => Array.from( r ) ); b = Array.from( b );
   for ( let i = 0; i < n; ++i )
   {
      let p = i;
      for ( let j = i + 1; j < n; ++j ) if ( Math.abs( A[j][i] ) > Math.abs( A[p][i] ) ) p = j;
      [ A[i], A[p] ] = [ A[p], A[i] ]; [ b[i], b[p] ] = [ b[p], b[i] ];
      if ( Math.abs( A[i][i] ) < 1e-14 ) continue;
      for ( let j = i + 1; j < n; ++j )
      {
         let f = A[j][i] / A[i][i];
         for ( let k = i; k < n; ++k ) A[j][k] -= f * A[i][k];
         b[j] -= f * b[i];
      }
   }
   let x = new Array( n ).fill( 0 );
   for ( let i = n - 1; i >= 0; --i )
   {
      let s = b[i];
      for ( let k = i + 1; k < n; ++k ) s -= A[i][k] * x[k];
      x[i] = Math.abs( A[i][i] ) < 1e-14 ? 0 : s / A[i][i];
   }
   return x;
}

function asTerms( x, y, order )
{
   let t = [ 1 ];
   for ( let d = 1; d <= order; ++d )
      for ( let j = 0; j <= d; ++j )
         t.push( Math.pow( x, d - j ) * Math.pow( y, j ) );
   return t;
}

// Background brightness in a grid of tiles.
function asTiles( a, w, h, nx = 24 )
{
   let ny = Math.max( 4, Math.round( nx * h / w ) ), tiles = [];
   for ( let j = 0; j < ny; ++j )
      for ( let i = 0; i < nx; ++i )
      {
         let x0 = Math.floor( i * w / nx ), x1 = Math.floor( ( i + 1 ) * w / nx ),
             y0 = Math.floor( j * h / ny ), y1 = Math.floor( ( j + 1 ) * h / ny ), v = [], seen = 0;
         let s = Math.max( 1, Math.floor( Math.sqrt( ( x1 - x0 ) * ( y1 - y0 ) / 500 ) ) );
         for ( let y = y0; y < y1; y += s )
            for ( let x = x0; x < x1; x += s )
            {
               ++seen;
               if ( a[y * w + x] > 0 ) v.push( a[y * w + x] );
            }
         if ( v.length > 0.8 * seen && v.length )
            tiles.push( { x: ( x0 + x1 ) / w - 1, y: ( y0 + y1 ) / h - 1, v: asQuantile( Float64Array.from( v ).sort(), 0.4 ) } );
      }
   return tiles;
}

// Least squares fit of a smooth surface to the tiles.
function asSurface( tiles, order )
{
   let nt = asTerms( 0, 0, order ).length, A = [], b = new Array( nt ).fill( 0 );
   for ( let i = 0; i < nt; ++i ) A.push( new Array( nt ).fill( 0 ) );
   tiles.forEach( t => {
      let q = asTerms( t.x, t.y, order );
      for ( let i = 0; i < nt; ++i )
      {
         b[i] += q[i] * t.v;
         for ( let j = 0; j < nt; ++j ) A[i][j] += q[i] * q[j];
      }
   } );
   return asSolve( A, b );
}

// Fit a smooth surface to the sky background. Nebulae, galaxies and stars
// only ever add light, so tiles that stand above the surface are left out.
// A plain slope is fitted first, because a large nebula in the middle of the
// picture looks much like a curved glow. That finds the nebula tiles, and the
// curves are then fitted without them.
function asFitBackground( a, w, h, order = 2 )
{
   let tiles = asTiles( a, w, h ), least = asTerms( 0, 0, order ).length * 2;
   if ( tiles.length < least )
      return { k: [ asStats( a ).med ], order: 0, level: asStats( a ).med, range: 0 };
   let used = tiles, k = null;
   for ( let o = 1; o <= order; ++o )
      for ( let pass = 0; pass < 12; ++pass )
      {
         k = asSurface( used, o );
         let off = t => t.v - asEval( k, t.x, t.y, o ), fit = used.map( off );
         let mid = asMedianOf( fit ), sig = Math.max( 1e-9, 1.4826 * asMedianOf( fit.map( v => Math.abs( v - mid ) ) ) );
         let next = tiles.filter( t => { let v = off( t ) - mid; return v < 1.6 * sig && v > -4 * sig; } );
         if ( next.length < Math.max( least, tiles.length * 0.15 ) || next.length == used.length ) break;
         used = next;
      }
   let vals = tiles.map( t => asEval( k, t.x, t.y, order ) ).sort( ( p, q ) => p - q );
   return { k: k, order: order, level: vals[vals.length >> 1], range: vals[vals.length - 1] - vals[0] };
}

// Brightness of the empty sky, even when a nebula fills most of the picture.
function asSky( a, w, h ) { return asFitBackground( a, w, h, 1 ).level; }

function asEval( k, x, y, order )
{
   let t = asTerms( x, y, order ), s = 0;
   for ( let i = 0; i < k.length; ++i ) s += k[i] * t[i];
   return s;
}

// Subtract a fitted background. geo says where these pixels sit in the
// full-size picture, so close-up previews match the final result.
function asSubtractBackground( a, w, h, bg, geo, amount = 1 )
{
   let out = new Float32Array( a.length ), g = geo || { x0: 0, y0: 0, scale: 1, fw: w, fh: h };
   let S = 16, gw = Math.ceil( w / S ) + 2, gh = Math.ceil( h / S ) + 2, m = new Float64Array( gw * gh );
   for ( let j = 0; j < gh; ++j )
      for ( let i = 0; i < gw; ++i )
         m[j * gw + i] = asEval( bg.k, 2 * ( g.x0 + i * S / g.scale ) / g.fw - 1, 2 * ( g.y0 + j * S / g.scale ) / g.fh - 1, bg.order );
   for ( let y = 0; y < h; ++y )
   {
      let j = ( y / S ) | 0, fy = y / S - j;
      for ( let x = 0; x < w; ++x )
      {
         let i = ( x / S ) | 0, fx = x / S - i, q = j * gw + i, v = a[y * w + x];
         let s = asLerp( asLerp( m[q], m[q + 1], fx ), asLerp( m[q + gw], m[q + gw + 1], fx ), fy );
         out[y * w + x] = v <= 0 ? 0 : asClamp( v - amount * ( s - bg.level ), 0, 1 );
      }
   }
   return out;
}

// --- Colour ----------------------------------------------------------------

// Average star colour, from clean unsaturated stars. Returns the gains that
// make the average star white, or null when there are too few stars.
function asStarColour( im )
{
   if ( im.c.length < 3 ) return null;
   let { w, h } = im, st = im.c.map( asStats ), ns = im.c.map( ( a, k ) => asNoise( im, k ) );
   let G = im.c[1], cut = st[1].med + Math.max( 12 * ns[1], 4 * st[1].sig ), rg = [], bg = [];
   let margin = Math.max( 4, Math.round( Math.min( w, h ) * 0.02 ) );
   for ( let y = margin; y < h - margin; ++y )
      for ( let x = margin, o = y * w; x < w - margin; ++x )
      {
         let i = o + x, v = G[i];
         if ( v < cut || v < G[i - 1] || v <= G[i + 1] || v < G[i - w] || v <= G[i + w] || v < G[i - w - 1] || v < G[i + w + 1] || v < G[i - w + 1] || v < G[i + w - 1] )
            continue;
         if ( Math.max( im.c[0][i], v, im.c[2][i] ) > 0.8 ) continue;
         // Must fall off quickly, like a star and unlike a nebula.
         let far = ( G[i - 4] + G[i + 4] + G[i - 4 * w] + G[i + 4 * w] ) / 4;
         if ( v - st[1].med < 3 * ( far - st[1].med ) ) continue;
         let f = [ 0, 0, 0 ];
         for ( let k = 0; k < 3; ++k )
         {
            let a = im.c[k], loc = ( a[i - 4] + a[i + 4] + a[i - 4 * w] + a[i + 4 * w] ) / 4;
            for ( let dy = -1; dy <= 1; ++dy ) for ( let dx = -1; dx <= 1; ++dx ) f[k] += a[i + dy * w + dx] - loc;
         }
         if ( f[0] > 0 && f[1] > 0 && f[2] > 0 ) { rg.push( f[0] / f[1] ); bg.push( f[2] / f[1] ); }
      }
   if ( rg.length < 25 )
      return null;
   return { count: rg.length, gain: [ 1 / asMedianOf( rg ), 1, 1 / asMedianOf( bg ) ] };
}

// Make the sky background the same in every channel, then apply gains.
function asBalance( im, level, gain, to )
{
   return { w: im.w, h: im.h, c: im.c.map( ( a, k ) => {
      let o = new Float32Array( a.length ), g = gain ? gain[k] : 1;
      for ( let i = 0; i < a.length; ++i ) o[i] = a[i] <= 0 ? 0 : asClamp( ( a[i] - level[k] ) * g + to, 0, 1 );
      return o;
   } ) };
}

function asGreen( im, amount )
{
   if ( im.c.length < 3 || amount <= 0 ) return im;
   let [ r, g, b ] = im.c, G = new Float32Array( g.length );
   for ( let i = 0; i < G.length; ++i )
      G[i] = asLerp( g[i], Math.min( g[i], ( r[i] + b[i] ) / 2 ), amount );
   return { w: im.w, h: im.h, c: [ r, G, b ] };
}

// Colour strength. mask (optional) limits it to part of the picture.
function asSaturate( im, amount, mask = null )
{
   if ( im.c.length < 3 || amount == 1 ) return im;
   let [ r, g, b ] = im.c, out = asNew( im.w, im.h, 3 ), [ R, G, B ] = out.c;
   for ( let i = 0; i < r.length; ++i )
   {
      let k = mask ? 1 + ( amount - 1 ) * mask[i] : amount, L = ( r[i] + g[i] + b[i] ) / 3;
      let x = r[i] - L, y = g[i] - L, z = b[i] - L, hi = Math.max( x, y, z ), lo = Math.min( x, y, z );
      // Never push a channel past black or white: that would shift the hue.
      if ( k > 1 )
      {
         if ( hi > 1e-6 ) k = Math.min( k, Math.max( 1, ( 1 - L ) / hi ) );
         if ( lo < -1e-6 ) k = Math.min( k, Math.max( 1, -L / lo ) );
      }
      R[i] = asClamp( L + x * k, 0, 1 ); G[i] = asClamp( L + y * k, 0, 1 ); B[i] = asClamp( L + z * k, 0, 1 );
   }
   return out;
}

// Give an image a new brightness while keeping its colours.
function asRelight( im, oldL, newL )
{
   let out = asNew( im.w, im.h, im.c.length ), n = oldL.length;
   if ( im.c.length == 1 ) { out.c[0].set( newL ); return out; }
   let [ r, g, b ] = im.c, [ R, G, B ] = out.c;
   for ( let i = 0; i < n; ++i )
   {
      let L = asClamp( newL[i], 0, 1 ), k = L / Math.max( 1e-5, oldL[i] );
      let x = r[i] * k, y = g[i] * k, z = b[i] * k, top = Math.max( x, y, z );
      if ( top > 1 )
      {
         // Blend towards white just enough to keep the requested brightness.
         let t = ( top - 1 ) / Math.max( 1e-6, top - L );
         x = asLerp( x, L, t ); y = asLerp( y, L, t ); z = asLerp( z, L, t );
      }
      R[i] = asClamp( x, 0, 1 ); G[i] = asClamp( y, 0, 1 ); B[i] = asClamp( z, 0, 1 );
   }
   return out;
}

function asScreen( a, b )
{
   let o = new Float32Array( a.length );
   for ( let i = 0; i < o.length; ++i ) o[i] = 1 - ( 1 - a[i] ) * ( 1 - b[i] );
   return o;
}

function asClipped( im )
{
   let n = im.w * im.h, lo = 0, hi = 0;
   for ( let i = 0; i < n; ++i )
   {
      let a = 1, b = 0;
      for ( let c of im.c ) { a = Math.min( a, c[i] ); b = Math.max( b, c[i] ); }
      if ( b <= 0.0001 ) ++lo;
      if ( a >= 0.998 ) ++hi;
   }
   return { lo: lo / n, hi: hi / n };
}

// The largest clean frame after trimming empty stacking edges.
function asCleanFrame( ims )
{
   let { w, h } = ims[0], x0 = 0, y0 = 0, x1 = w, y1 = h;
   // Before stretching, one empty channel is enough. After stretching, a dark
   // sky can reach zero in one colour, so every channel has to be empty.
   let whole = ims.map( im => !asIsLinear( im ) );
   let bad = ( x, y ) => { let i = y * w + x; return ims.some( ( im, k ) => whole[k] ? im.c.every( c => !( c[i] > 0 ) ) : im.c.some( c => !( c[i] > 0 ) ) ); };
   // Only unbroken black stretches count as empty. Scattered black pixels are
   // just dark sky in a stretched picture.
   let line = ( from, to, at ) => {
      let n = 0, t = 0, run = 0;
      for ( let i = from; i < to; i += 2 )
      {
         ++t;
         if ( at( i ) ) ++run;
         else { if ( run >= 6 ) n += run; run = 0; }
      }
      return ( run >= 6 ? n + run : n ) / t;
   };
   let row = y => line( x0, x1, x => bad( x, y ) ), col = x => line( y0, y1, y => bad( x, y ) );
   for ( ;; )
   {
      if ( x1 - x0 < w * 0.3 || y1 - y0 < h * 0.3 ) return { x0: 0, y0: 0, w: w, h: h, failed: true };
      let e = [ row( y0 ), row( y1 - 1 ), col( x0 ), col( x1 - 1 ) ], worst = Math.max( ...e );
      if ( worst <= 0.005 ) break;
      let k = e.indexOf( worst );
      if ( k == 0 ) ++y0; else if ( k == 1 ) --y1; else if ( k == 2 ) ++x0; else --x1;
   }
   return { x0: x0, y0: y0, w: x1 - x0, h: y1 - y0 };
}
