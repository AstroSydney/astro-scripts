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
