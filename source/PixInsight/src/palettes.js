// Narrowband colour recipes. h, o and s are the brightness of each gas above
// the sky background. Each recipe returns red, green and blue.
const AS_PALETTES = [
   { label: "Hubble (SHO)", needsS: true, mix: ( h, o, s ) => [ s, h, o ] },
   { label: "Natural red and teal (HOO)", mix: ( h, o ) => [ h, 0.12 * h + 0.88 * o, o ] },
   { label: "Gold and blue", mix: ( h, o, s ) => [ 0.55 * s + 0.6 * h, 0.2 * s + 0.5 * h + 0.3 * o, o ] },
   { label: "Copper and sea green", mix: ( h, o, s ) => [ 0.9 * h + 0.1 * s, 0.38 * h + 0.62 * o, 0.12 * h + 0.68 * o ] },
   { label: "Rose and violet", mix: ( h, o ) => [ h, 0.18 * h + 0.6 * o, 0.42 * h + 0.75 * o ] },
   { label: "Ice blue", mix: ( h, o ) => [ 0.15 * h + 0.75 * o, 0.45 * h + 0.6 * o, h ] },
   { label: "Crimson and cyan (HSO)", needsS: true, mix: ( h, o, s ) => [ h, s, o ] },
   { label: "Autumn (HOS)", needsS: true, mix: ( h, o, s ) => [ h, o, s ] },
   { label: "Emerald and amber", mix: ( h, o, s ) => [ 0.5 * h + 0.5 * s, 0.75 * h, 0.25 * h + 0.55 * o ] }
];

// Measure how each filter should be stretched and matched to H-alpha.
function asPalettePrepare( ims, brightness )
{
   let out = {}, linear = asIsLinear( ims.h );
   for ( let k in ims )
   {
      let a = ims[k].c[0], st = linear ? asStretchFor( ims[k], brightness )[0] : null;
      // The strength of each gas is measured without stars, which would
      // otherwise hide how faint a gas is in a crowded field.
      let t = asFit( ims[k], 500 ), q = asSample( a ), g = asSample( asWithoutStars( t.c[0], t.w, t.h, 3 ) ), f = x => st ? asCurve( st, x ) : x;
      out[k] = { st: st, sky: f( asQuantile( q, 0.5 ) ), top: f( asQuantile( g, 0.985 ) ) };
   }
   return out;
}

function asPaletteApply( ims, m, index, balance )
{
   let { w, h } = ims.h, out = asNew( w, h, 3 ), mix = AS_PALETTES[index].mix;
   let span = m.h.top - m.h.sky, sky = Math.min( m.h.sky, 0.25 );
   let get = k => {
      let a = ims[k].c[0], p = m[k], g = k == "h" ? 1 : asLerp( 1, asClamp( span / Math.max( 0.004, p.top - p.sky ), 0.3, 8 ), balance );
      return i => ( ( p.st ? asCurve( p.st, a[i] ) : a[i] ) - p.sky ) * g;
   };
   let H = get( "h" ), O = get( "o" ), S = ims.s && m.s ? get( "s" ) : null;
   for ( let i = 0; i < w * h; ++i )
   {
      let x = H( i ), y = O( i ), z = S ? S( i ) : x, c = mix( x, y, z );
      for ( let k = 0; k < 3; ++k ) out.c[k][i] = asClamp( sky + c[k], 0, 1 );
   }
   return out;
}

function asPaletteVariants( hasS )
{
   return AS_PALETTES.map( ( p, i ) => ( { label: p.label, set: { palette: i }, needsS: p.needsS } ) ).filter( p => hasS || !p.needsS );
}
