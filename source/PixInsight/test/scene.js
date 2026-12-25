// A made-up sky with known truth: gradient, nebula, white-on-average stars, noise.
function rng( s ) { return () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul( s ^ s >>> 15, 1 | s ); t = t + Math.imul( t ^ t >>> 7, 61 | t ) ^ t; return ( ( t ^ t >>> 14 ) >>> 0 ) / 4294967296; }; }
module.exports = function( o = {} )
{
   o = Object.assign( { w: 1200, h: 800, seed: 1, stars: 900, fwhm: 3, ecc: 1, grad: 0.004, noise: 0.0004, neb: 0.012, sky: [ 0.01, 0.014, 0.008 ], tint: [ 1, 1, 1 ], nebc: [ 1, 0.15, 0.3 ], border: 0, starScale: 1 }, o );
   let { w, h } = o, n = w * h, R = rng( o.seed ), N = rng( o.seed * 77 + 5 + ( o.nseed || 0 ) ), c = o.sky.map( () => new Float32Array( n ) );
   let g = () => Math.sqrt( -2 * Math.log( N() + 1e-12 ) ) * Math.cos( 6.2831853 * N() );
   let star = new Float32Array( n ), cols = o.sky.map( () => new Float32Array( n ) );
   for ( let s = 0; s < o.stars; ++s )
   {
      let x = R() * w, y = R() * h, f = 0.003 * Math.pow( R() + 1e-3, -1.1 ) * o.starScale, t = R() - 0.5, sig = o.fwhm / 2.355, q = Math.ceil( sig * 5 );
      let col = o.sky.length == 3 ? [ 1 + 0.5 * t, 1, 1 - 0.5 * t ] : [ 1 ];
      if ( s % 100 >= ( o.cover === undefined ? 100 : o.cover ) ) continue;
      for ( let j = Math.max( 0, ( y | 0 ) - q ); j < Math.min( h, y + q ); ++j ) for ( let i = Math.max( 0, ( x | 0 ) - q ); i < Math.min( w, x + q ); ++i )
      { let e = f * Math.exp( -( ( i - x ) ** 2 / o.ecc ** 2 + ( j - y ) ** 2 ) / ( 2 * sig * sig ) ); for ( let k = 0; k < c.length; ++k ) cols[k][j * w + i] += e * col[k]; }
   }
   for ( let y = 0; y < h; ++y ) for ( let x = 0; x < w; ++x )
   {
      let i = y * w + x, u = ( x / w - 0.45 ) * 2.6 * w / h, v = ( y / h - 0.5 ) * 2.6, r = Math.hypot( u, v ), a = Math.atan2( v, u );
      let neb = o.neb * Math.exp( -r * r * 1.4 ) * ( 0.65 + 0.35 * Math.sin( 5 * r + 3 * a ) * Math.cos( 4 * u - 2 * v ) ), grad = o.grad * ( x / w + 0.6 * y / h * y / h );
      for ( let k = 0; k < c.length; ++k )
      {
         let z = o.sky[k] + ( neb * o.nebc[k % o.nebc.length] + cols[k][i] ) * o.tint[k % o.tint.length] + grad * [ 1.3, 1, 0.7 ][k] + o.noise * g();
         c[k][i] = x < o.border || y < o.border ? 0 : Math.min( 1, Math.max( 1e-6, z ) );
      }
   }
   return { w, h, c };
};
