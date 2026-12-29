#engine v8

// Processing diary 1.0.0 for PixInsight 1.9.4 or later (Mono edition)
// Copyright (c) 2026 AstroSydney, https://astrosydney.com.au
// Free to use, share and change under the MIT License. Provided as is,
// without warranty of any kind.

#feature-id    AstroSydneyMonoProcessingDiary : AstroSydney Mono > Processing diary
#feature-info  Writes down every step and setting, with before and after pictures.

CoreApplication.ensureMinimumVersion( 1, 9, 4 );

const AS_TITLE = "Processing diary";
const AS_VERSION = "1.0.0";
const AS_EDITION = "Mono";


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

// ---------------------------------------------------------------------------
// AstroSydney window and preview code: the bridge to PixInsight.
// ---------------------------------------------------------------------------

const AS_LINK = "https://astrosydney.com.au";

function asSay( text ) { console.writeln( "<end><cbr>" + text ); }

function asTell( text, icon = StdIcon.Information )
{
   ( new MessageBox( text, AS_TITLE, icon, StdButton.Ok ) ).execute();
}

function asAsk( text )
{
   return ( new MessageBox( text, AS_TITLE, StdIcon.Question, StdButton.Yes, StdButton.No ) ).execute() == StdButton.Yes;
}

function asErrorText( e )
{
   return e && e.message ? e.message : String( e );
}

function asBusy() { CoreApplication.processEvents(); }

function asNoView( v ) { return v == null || v.isNull; }

function asFreeId( base )
{
   let id = base.replace( /[^A-Za-z0-9_]/g, "_" ).replace( /^([0-9])/, "_$1" ), out = id;
   for ( let n = 2; View.viewById( out ) != null && !View.viewById( out ).isNull; ++n )
      out = id + n;
   return out;
}

// Read a PixInsight view into plain arrays.
function asRead( view )
{
   let I = view.image, R = new Rect( 0, 0, I.width, I.height ), c = [];
   for ( let k = 0; k < ( I.isColor ? 3 : 1 ); ++k )
   {
      let a = I.toFloat32Array( R, k );
      for ( let i = 0; i < a.length; ++i )
         if ( !( a[i] >= 0 ) ) a[i] = 0; else if ( a[i] > 1 ) a[i] = 1;
      c.push( a );
   }
   return { w: I.width, h: I.height, c: c };
}

// Notes about each step travel with the image, so that Processing diary can
// list them later. Long notes are split to fit the FITS standard.
function asNotes( from, text )
{
   let out = [], P = from.mainView.processing, add = t => {
      for ( let i = 0; i < t.length; i += 60 )
         out.push( new FITSKeyword( "HISTORY", "", ( i ? "AS+ " : "AS> " ) + t.substring( i, i + 60 ) ) );
   };
   for ( let i = 0; i < P.length; ++i ) add( P[i].processId() );
   add( AS_TITLE + ": " + text );
   return from.keywords.concat( out );
}

// Make a new 32-bit image window. The original is never changed.
function asShow( im, id, from = null, stretchScreen = false, note = null )
{
   let color = im.c.length == 3;
   let W = new ImageWindow( im.w, im.h, im.c.length, 32, true, color, asFreeId( id ) );
   let V = W.mainView, R = new Rect( 0, 0, im.w, im.h );
   V.beginProcess( UndoFlag.NoSwapFile );
   im.c.forEach( ( a, k ) => V.image.setSamples( a, R, k ) );
   V.endProcess();
   if ( from != null )
   {
      W.keywords = note ? asNotes( from, note ) : from.keywords;
      if ( from.mainView.image.width == im.w && from.mainView.image.height == im.h && from.hasAstrometricSolution )
         W.copyAstrometricSolution( from );
   }
   if ( stretchScreen )
   {
      let st = asStretchFor( im, 0.25, 2.8, true ), s = [];
      for ( let k = 0; k < 4; ++k )
      {
         let p = k < im.c.length ? st[k] : null;
         s.push( p ? [ p.m, p.bp, 1, 0, 1 ] : [ 0.5, 0, 1, 0, 1 ] );
      }
      V.stf = s;
   }
   W.show();
   W.zoomToFit();
   return W;
}

function asBitmap( im )
{
   let n = im.w * im.h, all = new Float32Array( n * im.c.length );
   im.c.forEach( ( a, k ) => all.set( a, k * n ) );
   let I = new Image( all, im.w, im.h, im.c.length, im.c.length == 3 ? ColorSpace.RGB : ColorSpace.Gray );
   let B = I.render();
   I.free();
   return B;
}

// Dark images straight from stacking are brightened for the screen only.
function asForScreen( im, st = null )
{
   if ( st == null )
   {
      if ( !asIsLinear( im ) ) return im;
      st = asStretchFor( im, 0.2 );
   }
   return asApplyStretch( im, st.length == im.c.length ? st : im.c.map( () => st[0] ), 0 );
}

// Make a starless copy with StarXTerminator or StarNet2, when installed.
function asStarlessCopy( view )
{
   let P = null;
   if ( typeof StarXTerminator != "undefined" )
   {
      P = new StarXTerminator;
      P.output_stars = false;
   }
   else if ( typeof StarNet2 != "undefined" )
   {
      P = new StarNet2;
      P.mask = false;
      P.linear = asIsLinear( asRead( view ) );
   }
   if ( P == null )
      throw new Error( "Neither StarXTerminator nor StarNet2 is installed. You can still use the built-in star method, or choose a starless image that you made another way." );
   let W = asShow( asRead( view ), view.id + "_starless", view.window );
   if ( !P.executeOn( W.mainView ) )
   {
      W.forceClose();
      throw new Error( "The star removal tool did not finish." );
   }
   return W.mainView;
}

// ---------------------------------------------------------------------------

class AsPreview extends Frame
{
   constructor( parent )
   {
      super( parent );
      this.bmp = null;
      this.tiles = null;
      this.message = "Choose an image to begin.";
      this.onPick = null;
      this.setScaledMinSize( 560, 420 );
      this.onPaint = () => this.draw();
      this.onMousePress = ( x, y ) => {
         let p = this.locate( x, y );
         if ( p && this.onPick ) this.onPick( p );
      };
   }

   setText( t ) { this.bmp = null; this.tiles = null; this.message = t; this.update(); }

   setImage( bmp ) { this.tiles = null; this.bmp = bmp; this.update(); }

   setTiles( tiles, chosen ) { this.bmp = null; this.tiles = tiles; this.chosen = chosen; this.update(); }

   grid()
   {
      // Use the number of columns that shows the pictures largest.
      let n = this.tiles.length, b = this.tiles[0].bmp, bar = this.logicalPixelsToPhysical( 22 ), best = null;
      for ( let cols = 1; cols <= n; ++cols )
      {
         let rows = Math.ceil( n / cols ), w = this.width / cols, h = this.height / rows;
         let s = Math.min( ( w - 8 ) / b.width, ( h - bar - 8 ) / b.height );
         if ( best == null || s > best.s * 1.001 ) best = { cols: cols, rows: rows, w: w, h: h, s: s };
      }
      return best;
   }

   place( bmp, x, y, w, h )
   {
      let s = Math.min( w / bmp.width, h / bmp.height ), W = bmp.width * s, H = bmp.height * s;
      return { x0: x + ( w - W ) / 2, y0: y + ( h - H ) / 2, x1: x + ( w + W ) / 2, y1: y + ( h + H ) / 2 };
   }

   locate( x, y )
   {
      if ( this.tiles )
      {
         let g = this.grid(), i = Math.floor( y / g.h ) * g.cols + Math.floor( x / g.w );
         return i >= 0 && i < this.tiles.length ? { tile: i } : null;
      }
      if ( !this.bmp ) return null;
      let r = this.place( this.bmp, 0, 0, this.width, this.height );
      if ( x < r.x0 || x >= r.x1 || y < r.y0 || y >= r.y1 ) return null;
      return { fx: ( x - r.x0 ) / ( r.x1 - r.x0 ), fy: ( y - r.y0 ) / ( r.y1 - r.y0 ) };
   }

   draw()
   {
      let G = new Graphics( this );
      try
      {
         G.fillRect( 0, 0, this.width, this.height, new Brush( 0xff101216 ) );
         G.smoothInterpolation = true;
         G.antialiasing = true;
         let center = TextAlignment.Center;
         if ( this.tiles )
         {
            let g = this.grid(), bar = this.logicalPixelsToPhysical( 22 );
            this.tiles.forEach( ( t, i ) => {
               let x = ( i % g.cols ) * g.w, y = Math.floor( i / g.cols ) * g.h;
               let r = this.place( t.bmp, x + 4, y + 4, g.w - 8, g.h - bar - 8 );
               G.drawScaledBitmap( new Rect( r.x0, r.y0, r.x1, r.y1 ), t.bmp );
               G.pen = new Pen( i == this.chosen ? 0xffe0b252 : 0xffdfe3ea );
               G.drawTextRect( new Rect( x, r.y1, x + g.w, r.y1 + bar ), t.label, center );
               if ( i == this.chosen )
                  G.strokeRect( new Rect( x + 2, y + 2, x + g.w - 2, y + g.h - 2 ), new Pen( 0xffe0b252, 3 ) );
            } );
         }
         else if ( this.bmp )
         {
            let r = this.place( this.bmp, 0, 0, this.width, this.height );
            G.drawScaledBitmap( new Rect( r.x0, r.y0, r.x1, r.y1 ), this.bmp );
         }
         else
         {
            G.pen = new Pen( 0xffdfe3ea );
            G.drawTextRect( new Rect( 20, 0, this.width - 20, this.height ), this.message, center );
         }
      }
      finally
      {
         G.end();
      }
      return true;
   }
}

// Shared look for every window: a heading, a short explanation, a body.
class AsDialog extends Dialog
{
   constructor( intro )
   {
      super();
      this.windowTitle = AS_TITLE + " " + AS_VERSION + "  |  AstroSydney";
      this.userResizable = true;
      this.head = new Label( this );
      this.head.useRichText = true;
      this.head.wordWrapping = true;
      this.head.margin = 8;
      this.head.text = "<b>" + AS_TITLE + "</b><br/>" + intro;
      // Pressing Return in a text box clicks a window's default button. This
      // tiny button catches it, so that Return never makes or opens anything.
      this.quiet = new PushButton( this );
      this.quiet.defaultButton = true;
      this.quiet.focusStyle = FocusStyle.NoFocus;
      this.quiet.setFixedSize( 1, 1 );
   }

   label( text, parent = this )
   {
      let l = new Label( parent );
      l.text = text;
      l.textAlignment = TextAlignment.Left | TextAlignment.VertCenter;
      return l;
   }

   note( text, parent = this )
   {
      let l = new Label( parent );
      l.useRichText = true;
      l.wordWrapping = true;
      l.text = text;
      return l;
   }

   button( text, tip, run, icon = null, parent = this )
   {
      let b = new PushButton( parent );
      b.text = text;
      b.toolTip = "<p>" + tip + "</p>";
      if ( icon ) b.icon = this.scaledResource( icon );
      b.onClick = () => {
         try { run(); }
         catch ( e )
         {
            console.criticalln( "<end><cbr>" + AS_TITLE + ": " + asErrorText( e ) );
            asTell( asErrorText( e ), StdIcon.Warning );
         }
      };
      return b;
   }

   row( ...items )
   {
      let s = new HorizontalSizer;
      s.spacing = 6;
      for ( let i of items )
         if ( i === null ) s.addStretch(); else if ( Array.isArray( i ) ) s.add( i[0], i[1] ); else s.add( i );
      return s;
   }

   closeButton()
   {
      return this.button( "Close", "Close this window. Images already made stay open.", () => this.ok(), ":/icons/close.png" );
   }

   siteButton()
   {
      return this.button( "AstroSydney guides", "Open astrosydney.com.au in your browser.", () => Dialog.openBrowser( AS_LINK ), ":/icons/internet.png" );
   }
}

// ---------------------------------------------------------------------------
// The standard tool window: inputs and sliders on the left, live preview on
// the right. Each script describes itself in a "def" object:
//   inputs   images to choose             params   sliders, ticks and lists
//   prepare  measures the full image      apply    does the work
//   variants ready-made looks to compare  steps    a guided sequence
// ---------------------------------------------------------------------------

class AsToolDialog extends AsDialog
{
   constructor( def )
   {
      super( def.intro );
      this.def = def;
      this.steps = def.steps || [ def ];
      this.at = 0;
      this.kept = [];
      this.views = {};
      this.full = {};
      this.small = {};
      this.values = this.steps.map( s => {
         let v = {};
         for ( let p of s.params || [] ) v[p.key] = p.def;
         return v;
      } );
      this.mode = def.variants ? "sheet" : "after";
      this.spot = null;
      this.prep = null;
      this.chosen = -1;

      this.preview = new AsPreview( this );
      this.preview.onPick = p => this.pick( p );

      let left = new VerticalSizer;
      left.spacing = 6;
      this.lists = {};
      for ( let inp of def.inputs )
      {
         let box = new ViewList( this );
         box.getMainViews();
         box.toolTip = "<p>" + inp.tip + "</p>";
         box.onViewSelected = v => {
            this.choose( inp.key, v );
            if ( inp.key == def.starless ) this.ownStarless = true;
            else if ( def.starless && !this.ownStarless ) this.matchStarless();
            this.later();
         };
         let l = this.label( inp.label + ( inp.optional ? " (optional):" : ":" ) );
         l.setScaledFixedWidth( 150 );
         this.lists[inp.key] = box;
         left.add( this.row( l, [ box, 100 ] ) );
      }
      if ( def.starless )
         left.add( this.button( "Make a starless copy for me", "Uses StarXTerminator or StarNet2 if you have one of them installed.", () => {
            if ( asNoView( this.views[def.inputs[0].key] ) ) throw new Error( "Choose your image first." );
            let v = asStarlessCopy( this.views[def.inputs[0].key] );
            this.lists[def.starless].reload();
            this.lists[def.starless].currentView = v;
            this.choose( def.starless, v );
            this.ownStarless = false;
            this.later();
         } ) );

      this.panels = this.steps.map( ( s, i ) => this.panel( s, i ) );
      for ( let p of this.panels ) left.add( p );

      this.status = this.note( " " );
      this.status.setScaledMinHeight( 64 );
      left.add( this.status );
      left.addStretch();

      this.modeBox = new ComboBox( this );
      this.modes = [];
      if ( def.variants ) this.modes.push( [ "sheet", "Compare side by side" ] );
      this.modes.push( [ "after", "Result" ], [ "before", "Before" ] );
      for ( let o of def.extras || [] ) this.modes.push( [ "x:" + o.key, o.label ] );
      for ( let m of this.modes ) this.modeBox.addItem( m[1] );
      this.modeBox.toolTip = "<p>Choose what the preview shows.</p>";
      this.modeBox.onItemSelected = i => { this.mode = this.modes[i][0]; this.later(); };

      this.zoom = new CheckBox( this );
      this.zoom.text = "Close-up (100%)";
      this.zoom.toolTip = "<p>See real pixels. Click a spot on the whole picture to look at that spot.</p>";
      this.zoom.onCheck = on => { this.spot = on ? ( this.spot || { fx: 0.5, fy: 0.5 } ) : null; this.later(); };

      let right = new VerticalSizer;
      right.spacing = 6;
      right.add( this.row( this.label( "Show:" ), this.modeBox, this.zoom, null ) );
      right.add( this.preview, 100 );

      this.make = this.button( def.steps ? "Finish and make image" : "Make image",
         "Create the result at full size in a new window. Your original image is not changed.", () => this.finish(), ":/icons/ok.png" );
      let buttons = [ this.siteButton(), null ];
      if ( def.steps )
      {
         this.backBtn = this.button( "Back", "Undo the last step.", () => this.goStep( -1 ) );
         this.skipBtn = this.button( "Skip this step", "Leave the image as it is and go on.", () => this.goStep( 1, false ) );
         this.nextBtn = this.button( "Accept and go on", "Keep this step and go to the next one.", () => this.goStep( 1, true ) );
         buttons.push( this.backBtn, this.skipBtn, this.nextBtn );
      }
      buttons.push( this.make, this.closeButton() );

      let leftBox = new Control( this );
      leftBox.sizer = left;
      leftBox.setScaledFixedWidth( 400 );
      let main = new HorizontalSizer;
      main.spacing = 10;
      main.add( leftBox );
      main.add( right, 100 );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 10;
      this.sizer.spacing = 8;
      this.sizer.add( this.head );
      this.sizer.add( main, 100 );
      this.sizer.add( this.row( ...buttons ) );

      this.timer = new Timer;
      this.timer.interval = 0.3;
      this.timer.periodic = false;
      this.timer.onTimeout = () => this.refresh();
      this.onExecute = () => { this.guess(); this.showStep(); this.later(); };
      this.onReturn = () => this.timer.stop();

      this.setScaledMinSize( 1080, 680 );
      this.adjustToContents();
   }

   panel( step, index )
   {
      let g = new GroupBox( this );
      g.title = step.title || "Settings";
      g.sizer = new VerticalSizer;
      g.sizer.margin = 8;
      g.sizer.spacing = 6;
      if ( step.why ) g.sizer.add( this.note( step.why, g ) );
      step.controls = {};
      for ( let p of step.params || [] )
      {
         let v = this.values[index], c;
         if ( p.type == "check" )
         {
            c = new CheckBox( g );
            c.text = p.label;
            c.checked = p.def;
            c.onCheck = on => { v[p.key] = on; this.changed( p.key ); };
            g.sizer.add( c );
         }
         else if ( p.type == "choice" )
         {
            c = new ComboBox( g );
            for ( let t of p.items ) c.addItem( t );
            c.currentItem = p.def;
            c.onItemSelected = i => { v[p.key] = i; this.changed( p.key ); };
            let l = this.label( p.label + ":", g );
            l.setScaledFixedWidth( 130 );
            g.sizer.add( this.row( l, [ c, 100 ] ) );
         }
         else
         {
            c = new NumericControl( g );
            c.label.text = p.label + ":";
            c.label.setScaledFixedWidth( 130 );
            c.setRange( p.min, p.max );
            c.slider.setRange( 0, 200 );
            c.setPrecision( p.digits === undefined ? 2 : p.digits );
            c.setValue( p.def );
            c.onValueUpdated = x => { v[p.key] = x; this.changed( p.key ); };
            g.sizer.add( c );
         }
         c.toolTip = "<p>" + p.tip + "</p>";
         step.controls[p.key] = c;
      }
      g.visible = index == 0;
      return g;
   }

   changed( key )
   {
      this.chosen = -1;
      // The side by side versions have their own value for this setting, so
      // show the result instead. Otherwise nothing would seem to happen.
      if ( this.mode == "sheet" && this.def.variants( this.views ).some( t => key in t.set ) ) this.showMode( "after" );
      this.later();
   }

   showMode( mode )
   {
      this.mode = mode;
      this.modeBox.currentItem = this.modes.findIndex( m => m[0] == mode );
   }

   setValue( key, x )
   {
      let s = this.steps[this.at], c = s.controls[key], p = s.params.find( q => q.key == key );
      this.values[this.at][key] = x;
      if ( p.type == "check" ) c.checked = x; else if ( p.type == "choice" ) c.currentItem = x; else c.setValue( x );
   }

   // Pre-select images whose names look right, such as "Ha" or "master_OIII".
   guess()
   {
      let all = ImageWindow.windows.filter( w => !w.isClosed ).map( w => w.mainView ), taken = new Set;
      let active = ImageWindow.activeWindow, stem = null;
      for ( let inp of this.def.inputs )
      {
         if ( inp.key == this.def.starless ) { this.matchStarless(); continue; }
         let ok = v => !taken.has( v.id ) && ( inp.kind != "mono" || !v.image.isColor ) && ( inp.kind != "color" || v.image.isColor );
         let hit = null;
         if ( inp.match )
         {
            // Prefer the same target, then images from Channel prep, then the
            // newest image. The first pick is the target with the most filters.
            let team = t => this.def.inputs.filter( i => i.match && all.some( v => i.match.test( v.id ) && asStem( v.id, i.match ) === t ) ).length;
            let fits = all.slice().reverse().filter( v => ok( v ) && inp.match.test( v.id ) ), score = v => ( /_prep\d*$/.test( v.id ) ? 2 : 0 ) + ( stem == null ? 8 * team( asStem( v.id, inp.match ) ) : asStem( v.id, inp.match ) === stem ? 4 : 0 );
            hit = fits.sort( ( p, q ) => score( q ) - score( p ) )[0];
            if ( hit && stem == null ) stem = asStem( hit.id, inp.match );
         }
         else if ( !active.isNull && ok( active.mainView ) )
            hit = active.mainView;
         if ( hit )
         {
            taken.add( hit.id );
            this.lists[inp.key].currentView = hit;
            this.choose( inp.key, hit );
         }
      }
   }

   // Use a starless copy only when it was made from the chosen image. A copy
   // that you picked yourself is never changed.
   matchStarless()
   {
      let v = this.views[this.def.inputs[0].key], box = this.lists[this.def.starless];
      let hit = asNoView( v ) ? null : ImageWindow.windows.filter( w => !w.isClosed ).map( w => w.mainView ).reverse().find( x => /^_starless\d*$/i.test( x.id.startsWith( v.id ) ? x.id.slice( v.id.length ) : "" ) && x.image.width == v.image.width && x.image.height == v.image.height && x.image.isColor == v.image.isColor );
      if ( hit ) box.currentView = hit;
      else { box.currentView = null; }
      this.choose( this.def.starless, hit || null );
   }

   choose( key, view )
   {
      this.views[key] = asNoView( view ) ? null : view;
      this.full = {}; this.small = {}; this.prep = null; this.chosen = -1; this.kept = [];
      if ( this.def.steps && this.at > 0 ) { this.at = 0; this.showStep(); }
   }

   // Returns a plain sentence when something is missing or does not fit.
   problem()
   {
      let size = null;
      for ( let inp of this.def.inputs )
      {
         let v = this.views[inp.key];
         if ( asNoView( v ) )
         {
            if ( inp.optional ) continue;
            return "Choose an image for \"" + inp.label + "\".";
         }
         if ( inp.kind == "mono" && v.image.isColor ) return "\"" + inp.label + "\" needs a black and white image, but " + v.id + " is a colour image.";
         if ( inp.kind == "color" && !v.image.isColor ) return "\"" + inp.label + "\" needs a colour image, but " + v.id + " is black and white.";
         if ( size && ( size[0] != v.image.width || size[1] != v.image.height ) )
            return inp.key == this.def.starless ? "The starless copy is a different size, so it was made from another image. Choose the right one, or leave it empty." : "The images are different sizes. Run Channel prep first, so that they line up.";
         size = [ v.image.width, v.image.height ];
      }
      return this.def.check ? this.def.check( this.views ) : null;
   }

   load()
   {
      let bad = this.problem();
      if ( bad ) throw new Error( bad );
      if ( Object.keys( this.full ).length ) return;
      let full = {}, small = {};
      for ( let inp of this.def.inputs )
         if ( !asNoView( this.views[inp.key] ) )
         {
            full[inp.key] = asRead( this.views[inp.key] );
            small[inp.key] = asFit( full[inp.key], 1000 );
            asBusy();
         }
      // Accepted steps are replayed, so "Back" always works.
      this.kept.forEach( ( v, i ) => {
         if ( v == null ) return;
         let s = this.steps[i], im = full[this.def.inputs[0].key];
         let q = s.prepare ? s.prepare( { image: im }, v ) : null;
         full.image = s.apply( { image: im }, v, q, this.geo( im ) ).main;
         small.image = asFit( full.image, 1000 );
      } );
      this.full = full;
      this.small = small;
   }

   geo( im ) { return { x0: 0, y0: 0, scale: 1, fw: im.w, fh: im.h }; }

   measure()
   {
      let s = this.steps[this.at], v = this.values[this.at];
      let key = this.at + JSON.stringify( ( s.measured || [] ).map( k => v[k] ) );
      if ( this.prep == null || this.prep.key != key )
         this.prep = { key: key, data: s.prepare ? s.prepare( this.full, v ) : null };
      return this.prep.data;
   }

   pieces( size )
   {
      let first = Object.values( this.full )[0], out = {};
      if ( this.spot && size == 0 )
      {
         let w = Math.min( first.w, Math.max( 200, Math.round( this.preview.width ) ) ), h = Math.min( first.h, Math.max( 200, Math.round( this.preview.height ) ) );
         let x0 = asClamp( Math.round( this.spot.fx * first.w - w / 2 ), 0, first.w - w ), y0 = asClamp( Math.round( this.spot.fy * first.h - h / 2 ), 0, first.h - h );
         for ( let k in this.full ) out[k] = asCrop( this.full[k], x0, y0, w, h );
         return { im: out, geo: { x0: x0, y0: y0, scale: 1, fw: first.w, fh: first.h } };
      }
      for ( let k in this.small ) out[k] = size ? asFit( this.small[k], size ) : this.small[k];
      return { im: out, geo: { x0: 0, y0: 0, scale: Object.values( out )[0].w / first.w, fw: first.w, fh: first.h } };
   }

   later() { this.timer.stop(); this.timer.start(); }

   refresh()
   {
      let bad = this.problem();
      this.make.enabled = !bad;
      if ( bad ) { this.preview.setText( bad ); this.status.text = " "; return; }
      try
      {
         this.load();
         let s = this.steps[this.at], v = this.values[this.at], m = this.measure();
         if ( this.mode == "sheet" )
         {
            let p = this.pieces( 420 );
            let list = this.def.variants( this.views ), tiles = [];
            for ( let t of list )
            {
               let r = s.apply( p.im, Object.assign( {}, v, t.set ), m, p.geo );
               tiles.push( { label: t.label, set: t.set, bmp: asBitmap( asForScreen( r.main ) ) } );
               asBusy();
            }
            this.preview.setTiles( tiles, this.chosen );
            this.status.text = "Click the version you like best. You can then fine-tune it with the sliders.";
            return;
         }
         let p = this.pieces( 0 ), first = p.im[this.def.inputs[0].key], view;
         if ( this.mode == "before" )
            view = this.def.before ? this.def.before( p.im, m ) : first;
         else
         {
            let r = s.apply( p.im, v, m, p.geo );
            view = this.mode == "after" ? r.main : r[this.mode.slice( 2 )];
            if ( !view ) view = r.main;
         }
         // Before and after share one screen brightness, so they compare fairly.
         let whole = this.full[this.def.inputs[0].key];
         let st = ( this.mode == "after" || this.mode == "before" ) && !this.def.showsStretched && whole.c.length == view.c.length && asIsLinear( whole ) ? asStretchFor( whole, 0.2 ) : null;
         // A stretched picture is shown as it is. Its stars alone are dark, and
         // brightening them would show noise that is not really there.
         this.preview.setImage( asBitmap( asIsLinear( whole ) ? asForScreen( view, st ) : view ) );
         this.status.text = ( s.report ? s.report( m, v, this.spot || this.mode != "after" ? null : view ) : "" ) || " ";
      }
      catch ( e )
      {
         console.criticalln( "<end><cbr>" + AS_TITLE + ": " + asErrorText( e ) );
         this.preview.setText( asErrorText( e ) );
      }
   }

   pick( p )
   {
      if ( p.tile !== undefined )
      {
         let t = this.preview.tiles[p.tile];
         for ( let k in t.set ) this.setValue( k, t.set[k] );
         this.chosen = p.tile;
         this.showMode( "after" );
      }
      else if ( this.spot )
      {
         this.spot = null;
         this.zoom.checked = false;
      }
      else
      {
         this.spot = p;
         this.zoom.checked = true;
      }
      this.later();
   }

   showStep()
   {
      this.panels.forEach( ( p, i ) => { p.visible = i == this.at; } );
      if ( !this.def.steps ) return;
      this.backBtn.enabled = this.at > 0;
      let last = this.at == this.steps.length - 1;
      this.nextBtn.enabled = !last;
      this.skipBtn.enabled = !last;
   }

   goStep( by, keep )
   {
      if ( by < 0 )
      {
         this.kept.pop();
         --this.at;
      }
      else
      {
         this.load();
         this.kept[this.at] = keep ? Object.assign( {}, this.values[this.at] ) : null;
         ++this.at;
      }
      // Skip over steps that do not suit this image.
      while ( this.steps[this.at].colorOnly && !this.views.image.image.isColor && this.at > 0 && this.at < this.steps.length - 1 )
         if ( by > 0 ) { this.kept[this.at] = null; ++this.at; }
         else { this.kept.pop(); --this.at; }
      this.full = {}; this.small = {}; this.prep = null;
      this.showStep();
      this.later();
   }

   finish()
   {
      this.load();
      let s = this.steps[this.at], v = this.values[this.at], first = this.views[this.def.inputs[0].key] || Object.values( this.views ).find( x => !asNoView( x ) );
      console.show();
      asSay( "<b>" + AS_TITLE + "</b>: working on " + first.id + " ..." );
      asBusy();
      let used = ( this.def.steps ? this.steps : [ s ] ).map( ( q, i ) => {
         let u = !this.def.steps || i == this.at ? this.values[i] : this.kept[i];
         return u ? ( q.title ? q.title + ": " : "" ) + ( q.params || [] ).map( p => p.label + " = " + asShowValue( p, u[p.key] ) ).join( ", " ) : null;
      } ).filter( t => t );
      let r = s.apply( this.full, v, this.measure(), this.geo( Object.values( this.full )[0] ) ), names = [];
      let put = ( im, name ) => {
         let W = asShow( im, name, first.window, asIsLinear( im ), used.join( "; " ) );
         names.push( W.mainView.id );
      };
      put( r.main, this.def.name ? this.def.name( v, first.id ) : first.id + "_" + this.def.suffix );
      for ( let o of this.def.extras || [] )
         if ( o.save && r[o.key] ) put( r[o.key], first.id + "_" + o.key );
      asSay( "Settings used:" );
      for ( let t of used ) asSay( "  " + t );
      console.noteln( "<end><cbr>Made: " + names.join( ", " ) );
      asTell( "Done. New image" + ( names.length > 1 ? "s" : "" ) + ": " + names.join( ", " ) + ".\n\nYour original image was not changed. Remember to save the new one." );
   }
}

// The part of an image name that is left without its filter name.
function asStem( id, match ) { return id.replace( match, "_" ).replace( /_+/g, "_" ).toLowerCase(); }

function asShowValue( p, x )
{
   return p.type == "choice" ? p.items[x] : ( p.type == "check" ? ( x ? "yes" : "no" ) : x.toFixed( p.digits === undefined ? 2 : p.digits ) );
}

function asRunTool( def )
{
   if ( ImageWindow.windows.length == 0 )
   {
      asTell( "Open an image in PixInsight first, then run " + AS_TITLE + " again." );
      return;
   }
   ( new AsToolDialog( def ) ).execute();
}

function asChooseFolder( caption )
{
   let d = new GetDirectoryDialog;
   d.caption = caption;
   return d.execute() ? d.directoryPath : null;
}

function asSaveText( name, text )
{
   let d = new SaveFileDialog;
   d.caption = "Save report";
   d.initialPath = File.homeDirectory + "/" + name;
   d.overwritePrompt = true;
   if ( !d.execute() ) return null;
   File.writeTextFile( d.filePath, text );
   return d.filePath;
}

// Find stars with PixInsight's own detector and measure their shape.
// a is one channel of brightness. Returns null when too few stars are found.
function asMeasureStars( a, w, h )
{
   let I = new Image( a, w, h, 1, ColorSpace.Gray );
   try
   {
      let D = new StarDetector;
      D.upperLimit = 0.9;
      let S = D.stars( I ), total = S.length;
      if ( total < 5 ) return { count: total, list: [], fwhm: 0, ecc: 0 };
      S = S.slice().sort( ( p, q ) => q.flux - p.flux ).slice( 0, 400 );
      let list = PSF.fitStars( I, S, PSFunction.Moffat4 ).filter( p => p.isValid && p.fwhmX > 0 && p.fwhmY > 0 ).map( p => {
         let hi = Math.max( p.fwhmX, p.fwhmY ), lo = Math.min( p.fwhmX, p.fwhmY );
         return { x: p.x, y: p.y, f: Math.sqrt( hi * lo ), e: Math.sqrt( 1 - lo * lo / ( hi * hi ) ) };
      } );
      return { count: total, list: list, fwhm: asMedianOf( list.map( s => s.f ) ), ecc: asMedianOf( list.map( s => s.e ) ) };
   }
   finally
   {
      I.free();
   }
}

function asKey( window, ...names )
{
   for ( let n of names )
      for ( let k of window.keywords )
         if ( k.name.toUpperCase() == n ) return k.strippedValue.trim();
   return "";
}

// What common PixInsight tools do, in one plain sentence.
const AS_TOOLS = {
   ImageCalibration: "Removed camera noise and dust shadows with calibration frames.",
   ImageIntegration: "Combined many exposures into one cleaner picture.",
   DrizzleIntegration: "Combined exposures at a finer pixel size for extra detail.",
   StarAlignment: "Lined the picture up with another one, using the stars.",
   CosmeticCorrection: "Removed hot and cold camera pixels.",
   Debayer: "Turned the raw colour camera data into a colour picture.",
   DynamicCrop: "Cropped the picture.",
   Crop: "Cropped the picture.",
   FastRotation: "Rotated or flipped the picture.",
   Rotation: "Rotated the picture.",
   Resample: "Changed the picture size.",
   IntegerResample: "Changed the picture size.",
   ScreenTransferFunction: "Changed how the picture looks on screen only.",
   AutomaticBackgroundExtractor: "Removed uneven sky glow.",
   DynamicBackgroundExtraction: "Removed uneven sky glow, using hand-placed sample points.",
   GradientCorrection: "Removed uneven sky glow.",
   MultiscaleGradientCorrection: "Removed uneven sky glow, compared with a reference survey.",
   GraXpert: "Removed uneven sky glow.",
   BackgroundNeutralization: "Made the sky background a neutral grey.",
   ColorCalibration: "Balanced the colours.",
   PhotometricColorCalibration: "Balanced the colours using known star colours.",
   SpectrophotometricColorCalibration: "Balanced the colours using measured star spectra.",
   SpectrophotometricFluxCalibration: "Matched brightness to a star catalogue.",
   LinearFit: "Matched the brightness of one image to another.",
   ChannelCombination: "Joined separate channels into a colour picture.",
   ChannelExtraction: "Split a colour picture into separate channels.",
   LRGBCombination: "Added luminance detail to a colour picture.",
   NarrowbandNormalization: "Balanced narrowband colours.",
   PixelMath: "Applied a custom formula.",
   HistogramTransformation: "Stretched the picture so that faint detail became visible.",
   GeneralizedHyperbolicStretch: "Stretched the picture with fine control over each brightness range.",
   ArcsinhStretch: "Stretched the picture while protecting colour.",
   MaskedStretch: "Stretched the picture while protecting bright stars.",
   CurvesTransformation: "Adjusted contrast or colour with curves.",
   ColorSaturation: "Changed how strong certain colours are.",
   SCNR: "Reduced a green colour cast.",
   HDRMultiscaleTransform: "Recovered detail in bright areas.",
   LocalHistogramEqualization: "Increased local contrast.",
   MultiscaleLinearTransform: "Sharpened or smoothed details of chosen sizes.",
   MultiscaleMedianTransform: "Sharpened or smoothed details of chosen sizes.",
   UnsharpMask: "Sharpened the picture.",
   Deconvolution: "Sharpened the picture by undoing blur.",
   TGVDenoise: "Reduced noise.",
   ACDNR: "Reduced noise.",
   NoiseXTerminator: "Reduced noise.",
   BlurXTerminator: "Sharpened stars and detail by undoing blur.",
   StarXTerminator: "Separated the stars from the background.",
   StarNet2: "Separated the stars from the background.",
   MorphologicalTransformation: "Changed star size.",
   Convolution: "Softened the picture.",
   RangeSelection: "Made a mask.",
   StarMask: "Made a star mask.",
   Invert: "Turned the picture into a negative.",
   ConvertToGrayscale: "Turned the picture black and white.",
   ConvertToRGBColor: "Changed the picture type to colour.",
   ICCProfileTransformation: "Changed the colour profile.",
   RGBWorkingSpace: "Changed how brightness is calculated from colour.",
   SampleFormatConversion: "Changed the number format of the pixels.",
   Script: "Ran a script."
};

// Pull "name = value" pairs from PixInsight's own description of a step.
function asSettings( source )
{
   let out = [], open = null;
   for ( let line of source.split( "\n" ) )
   {
      line = line.replace( /\s\/\/ .*$/, "" );
      if ( open )
      {
         open.value += " " + line.trim();
         if ( /;\s*$/.test( line ) ) { open.value = open.value.replace( /;\s*$/, "" ); open = null; }
         continue;
      }
      let m = /^\s*(?:var\s+|let\s+)?P\.(\w+)\s*=\s*(.*)$/.exec( line );
      if ( !m ) continue;
      let item = { name: m[1], value: m[2].trim() };
      out.push( item );
      if ( /;\s*$/.test( item.value ) ) item.value = item.value.replace( /;\s*$/, "" ); else open = item;
   }
   // Curves that were left straight did nothing, so they are not listed.
   let idle = new Set( out.filter( s => /^\[\s*\[0(\.0+)?, 0(\.0+)?\],\s*\[1(\.0+)?, 1(\.0+)?\]\s*\]$/.test( s.value ) ).map( s => s.name ) );
   return out.filter( s => !idle.has( s.name ) && !( s.name.length == 2 && s.name.endsWith( "t" ) && idle.has( s.name[0] ) ) );
}

// "shadowsClipping" becomes "Shadows clipping".
function asWords( name )
{
   if ( name.length == 1 || /^[A-Z0-9]{2,}$/.test( name ) || / \(AstroSydney\)$/.test( name ) ) return name;
   let t = name.replace( /_/g, " " ).replace( /([a-z])([A-Z])/g, "$1 $2" ).toLowerCase();
   return t.charAt( 0 ).toUpperCase() + t.substring( 1 );
}

// Notes left in the image by AstroSydney scripts.
function asReadNotes( keywords )
{
   let out = [];
   for ( let k of keywords )
   {
      if ( k.name.toUpperCase() != "HISTORY" ) continue;
      let t = k.comment || k.strippedValue || "";
      if ( t.startsWith( "AS> " ) ) out.push( t.substring( 4 ) );
      else if ( t.startsWith( "AS+ " ) && out.length ) out[out.length - 1] += t.substring( 4 );
   }
   return out.map( t => {
      let i = t.indexOf( ": " );
      return i < 0 ? { id: t, about: AS_TOOLS[t] || "", settings: [] } :
         { id: t.substring( 0, i ) + " (AstroSydney)", about: "", settings: t.substring( i + 2 ).split( /; |, (?=[A-Z])/ ).map( s => { let p = s.split( " = " ); return p.length > 1 ? { name: p[0], value: p.slice( 1 ).join( " = " ) } : { name: "Note", value: s }; } ) };
   } );
}

function asEsc( t ) { return String( t ).replace( /&/g, "&amp;" ).replace( /</g, "&lt;" ).replace( />/g, "&gt;" ).replace( /"/g, "&quot;" ); }

function asDiaryPage( d )
{
   let css = "body{font:16px/1.6 Georgia,serif;color:#1c1f26;background:#f6f4ef;margin:0}main{max-width:860px;margin:0 auto;padding:40px 24px}h1{font-size:34px;margin:0 0 4px}" +
      "h2{font-size:20px;margin:36px 0 8px}h3{font-size:17px;margin:0}img{width:100%;display:block}figure{margin:16px 0}figcaption{font-size:14px;color:#6a6f7a}" +
      ".pair{display:flex;gap:16px}.pair figure{flex:1}ol{padding-left:22px}li{margin:0 0 18px}table{border-collapse:collapse;font-size:14px;margin:6px 0;width:100%}" +
      "td{border-top:1px solid #dcd7cb;padding:4px 10px 4px 0;vertical-align:top;overflow-wrap:anywhere}td:first-child{width:34%;color:#6a6f7a}summary{cursor:pointer;color:#8a6414}@media(max-width:600px){.pair{display:block}}";
   let fig = ( src, cap ) => src ? "<figure><img src=\"" + asEsc( encodeURI( src ) ) + "\" alt=\"" + asEsc( cap ) + "\"><figcaption>" + asEsc( cap ) + "</figcaption></figure>" : "";
   let table = list => "<table>" + list.map( s => "<tr><td>" + asEsc( asWords( s.name ) ) + "</td><td>" + asEsc( s.value ) + "</td></tr>" ).join( "" ) + "</table>";
   let steps = d.steps.length ? "<ol>" + d.steps.map( s => "<li><h3>" + asEsc( asWords( s.id ) ) + "</h3>" + ( s.about ? "<div>" + asEsc( s.about ) + "</div>" : "" ) +
      ( s.settings.length ? "<details><summary>Settings</summary>" + table( s.settings ) + "</details>" : "" ) + "</li>" ).join( "\n" ) + "</ol>" : "<p>PixInsight has no recorded steps for this image. Steps are lost when an image is saved as JPEG or TIFF. Save as XISF or keep a project to keep them.</p>";
   return "<!DOCTYPE html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + asEsc( d.title ) + "</title><style>" + css + "</style></head><body><main>\n<h1>" +
      asEsc( d.title ) + "</h1>\n<p>Processing diary, " + asEsc( d.date ) + "</p>\n<div class=\"pair\">" + fig( d.before, "Before" ) + fig( d.after, d.before ? "After" : "The picture" ) + "</div>\n" +
      ( d.facts.length ? "<h2>About the data</h2>" + table( d.facts ) : "" ) + "\n<h2>Steps, in order</h2>\n" + steps + ( d.notes ? "\n<h2>My notes</h2><p>" + asEsc( d.notes ).replace( /\n/g, "<br>" ) + "</p>" : "" ) +
      "\n<p><small>Made with the free Processing diary script from AstroSydney, astrosydney.com.au</small></p>\n</main></body></html>\n";
}

function asSteps( view )
{
   let out = asReadNotes( view.window.keywords ), noted = out.length > 0;
   for ( let C of [ view.initialProcessing, view.processing ] )
      for ( let i = 0; i < C.length; ++i )
      {
         let id = C[i].processId(), again = noted && id == "Script";
         noted = false;
         // PixInsight also records an AstroSydney step as "Script".
         if ( again ) continue;
         out.push( { id: id, about: AS_TOOLS[id] || "", settings: asSettings( C[i].toSource( "JavaScript", "P", 0, SourceCodeFlag.Minimal ) ) } );
      }
   return out;
}

class DiaryDialog extends AsDialog
{
   constructor()
   {
      super( "Writes a page that lists every step you took on a picture, in plain words, with the settings and a before and after view. Handy for repeating a good result or getting help." );
      let list = ( label, tip ) => {
         let v = new ViewList( this ), l = this.label( label );
         v.getMainViews();
         v.toolTip = "<p>" + tip + "</p>";
         l.setScaledFixedWidth( 150 );
         this.lines.push( this.row( l, [ v, 100 ] ) );
         return v;
      };
      this.lines = [];
      this.after = list( "Finished image:", "The picture whose steps you want to record." );
      this.before = list( "Before image (optional):", "An earlier version, such as the image straight after stacking." );
      this.after.onViewSelected = () => this.count();
      this.name = new Edit( this );
      let l = this.label( "Title:" );
      l.setScaledFixedWidth( 150 );
      this.lines.push( this.row( l, [ this.name, 100 ] ) );
      this.notes = new TextBox( this );
      this.notes.setScaledMinSize( 560, 120 );
      this.notes.toolTip = "<p>Anything you want to remember, such as weather or ideas for next time.</p>";
      this.status = this.note( " " );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 10;
      this.sizer.spacing = 8;
      this.sizer.add( this.head );
      for ( let r of this.lines ) this.sizer.add( r );
      this.sizer.add( this.label( "Your notes (optional):" ) );
      this.sizer.add( this.notes, 100 );
      this.sizer.add( this.status );
      this.sizer.add( this.row( this.siteButton(), null, this.button( "Write diary", "Choose where to save the page.", () => this.write(), ":/icons/ok.png" ), this.closeButton() ) );
      this.adjustToContents();
      this.onExecute = () => {
         if ( ImageWindow.activeWindow.isNull ) return;
         this.after.currentView = ImageWindow.activeWindow.mainView;
         this.count();
      };
   }

   count()
   {
      let v = this.after.currentView;
      if ( asNoView( v ) ) return;
      let n = asSteps( v ).length;
      if ( this.name.text == "" ) this.name.text = asKey( v.window, "OBJECT" ) || v.id;
      this.status.text = n ? n + " step" + ( n > 1 ? "s" : "" ) + " found for this image." : "No steps are recorded for this image. The diary will hold only the pictures and your notes.";
   }

   write()
   {
      let v = this.after.currentView, b = this.before.currentView;
      if ( asNoView( v ) ) throw new Error( "Choose your finished image first." );
      let d = new SaveFileDialog;
      d.caption = "Save the diary";
      d.filters = [ [ "Web page", ".html" ] ];
      d.initialPath = File.homeDirectory + "/" + v.id + "-diary.html";
      d.overwritePrompt = true;
      if ( !d.execute() ) return;
      let path = /\.html?$/i.test( d.filePath ) ? d.filePath : d.filePath + ".html", dir = File.extractDirectory( path ), name = File.extractName( path );
      let picture = ( view, tag ) => {
         let file = name + "-" + tag + ".jpg";
         asBitmap( asForScreen( asFit( asRead( view ), 1600 ) ) ).save( dir + "/" + file, 90 );
         return file;
      };
      let W = v.window, facts = [];
      for ( let [ label, ...keys ] of [ [ "Object", "OBJECT" ], [ "Date", "DATE-OBS" ], [ "Telescope", "TELESCOP" ], [ "Focal length (mm)", "FOCALLEN" ], [ "Camera", "INSTRUME" ], [ "Filter", "FILTER" ], [ "Exposure (seconds)", "EXPTIME", "EXPOSURE" ], [ "Gain", "GAIN" ] ] )
      {
         let x = asKey( W, ...keys ).replace( /^(\d+)\.0*$/, "$1" );
         if ( x ) facts.push( { name: label, value: x } );
      }
      facts.push( { name: "Size (pixels)", value: v.image.width + " x " + v.image.height } );
      File.writeTextFile( path, asDiaryPage( { title: this.name.text.trim() || v.id, date: ( new Date ).toDateString(), after: picture( v, "after" ), before: asNoView( b ) ? "" : picture( b, "before" ),
         facts: facts, steps: asSteps( v ), notes: this.notes.text.trim() } ) );
      asSay( "Saved: " + path );
      asTell( "Diary saved:\n\n" + path + "\n\nKeep its pictures in the same folder. Open it in any web browser." );
   }
}

if ( ImageWindow.windows.length == 0 ) asTell( "Open an image in PixInsight first, then run " + AS_TITLE + " again." );
else ( new DiaryDialog ).execute();
