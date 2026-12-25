const { tool, med, scene, used } = require( "./tools" ), fs = require( "fs" );
let ok = ( c, t ) => console.log( c ? "   pass" : "   FAIL", t );
let osc = scene( { tint: [ 0.6, 1, 0.8 ], border: 12 } );
const want = process.argv[2];
let r;
if ( want == "stretch" ) r = tool( "StretchHelper", "Mono", [ [ scene( {} ), "Carina" ] ] ); 
if ( want == "colour" ) {
r = tool( "ColourRescue", "OSC", [ [ osc, "Carina" ] ] );
{ let m = r.made[0], a = m.c.map( c => { let s = []; for ( let [ x, y ] of [ [ 30, 30 ], [ 1130, 30 ], [ 30, 730 ], [ 1130, 730 ] ] ) for ( let j = 0; j < 40; ++j ) for ( let i = 0; i < 40; ++i ) s.push( c[( y + j ) * m.w + x + i] ); return med( s ); } ); ok( Math.max( ...a ) / Math.min( ...a ) < 1.02, "sky neutral " + a ); 
  let pr = r.G.eval( "asStarColour" )( { w: m.w, h: m.h, c: m.c } ); ok( Math.abs( pr.gain[0] - 1 ) < 0.05 && Math.abs( pr.gain[2] - 1 ) < 0.05, "stars white " + pr.gain );
  let q = ( x, y ) => { let s = []; for ( let j = 0; j < 30; ++j ) for ( let i = 0; i < 30; ++i ) s.push( m.c[1][( y + j ) * m.w + x + i] ); return med( s ); }; let cs = [ q( 30, 30 ), q( 1150, 30 ), q( 30, 750 ), q( 1150, 750 ) ]; ok( Math.max( ...cs ) - Math.min( ...cs ) < 0.0006, "corners even (was 0.0064) " + cs.map( x => x.toFixed( 5 ) ) ); }
}
if ( want == "clean" ) {
r = tool( "GuidedCleanUp", "OSC", [ [ osc, "Carina" ] ] ); ok( r.made[0].w < 1190, "trimmed to " + r.made[0].w );
r = tool( "GuidedCleanUp", "Mono", [ [ { w: osc.w, h: osc.h, c: [ osc.c[0] ] }, "Ha" ] ] );
}
let mono = o => scene( Object.assign( { sky: [ 0.01 ] }, o ) );
let ha = mono( { neb: 0.02, starScale: 0.3 } ), o3 = mono( { neb: 0.006, seed: 1, nseed: 3, starScale: 0.3, nebc: [ 0.8 ] } ), s2 = mono( { neb: 0.004, nseed: 5, starScale: 0.3 } );
if ( want == "palette" ) {
tool( "PaletteContactSheet", "Mono", [ [ ha, "Ha" ], [ o3, "OIII" ], [ s2, "SII" ] ] );
tool( "PaletteContactSheet", "Mono", [ [ ha, "Ha" ], [ o3, "OIII" ] ] );
}
let rgb = scene( { nebc: [ 0.5, 0.2, 0.3 ] } ), ch = k => ( { w: rgb.w, h: rgb.h, c: [ rgb.c[k] ] } );
if ( want == "lrgb" ) {
r = tool( "LRGBCombine", "Mono", [ [ ch( 0 ), "R" ], [ ch( 1 ), "G" ], [ ch( 2 ), "B" ], [ mono( { neb: 0.02, nseed: 9 } ), "L" ] ] );
tool( "LRGBCombine", "Mono", [ [ ch( 0 ), "master_Red_prep" ], [ ch( 1 ), "master_Green_prep" ], [ ch( 2 ), "master_Blue_prep" ] ] );
}
if ( want == "ha" ) {
r = tool( "HaBlend", "Mono", [ [ rgb, "RGB" ], [ ha, "Ha" ] ] );
{ let a = r.made[0].c.map( med ), b = rgb.c.map( med ); console.log( "   sky before/after", b.map( x => x.toFixed( 4 ) ), a.map( x => x.toFixed( 4 ) ) ); }
}
if ( want == "dual" )
// Dual band with known mixing: R = Ha + 0.05 OIII, G = OIII + .1 Ha, B = OIII + .05 Ha
{ let n = ha.w * ha.h, mix = ( a, b ) => { let o = new Float32Array( n ); for ( let i = 0; i < n; ++i ) o[i] = a * ha.c[0][i] + b * o3b.c[0][i]; return o; }; var o3b = ( () => { let z = mono( { neb: 0.012, nseed: 11, starScale: 0.3 } ), t = { w: z.w, h: z.h, c: [ new Float32Array( n ) ] }; for ( let y = 0; y < z.h; ++y ) for ( let x = 0; x < z.w; ++x ) t.c[0][y * z.w + x] = z.c[0][( z.h - 1 - y ) * z.w + z.w - 1 - x]; return t; } )();
  let db = { w: ha.w, h: ha.h, c: [ mix( 1, 0.05 ), mix( 0.1, 0.9 ), mix( 0.06, 0.8 ) ] };
  r = tool( "DualBandSplit", "OSC", [ [ db, "Veil" ] ] );
  let cor = ( a, b ) => { let ma = med( a ), mb = med( b ), s = 0, x = 0, y = 0; for ( let i = 0; i < n; ++i ) { let p = a[i] - ma, q = b[i] - mb; s += p * q; x += p * p; y += q * q; } return s / Math.sqrt( x * y ); };
  let O = r.made.find( m => /OIII/.test( m.id ) ).c[0]; console.log( "   OIII vs true OIII", cor( O, o3b.c[0] ).toFixed( 3 ), "vs Ha", cor( O, ha.c[0] ).toFixed( 3 ), "(true OIII vs Ha", cor( o3b.c[0], ha.c[0] ).toFixed( 3 ) + ")" ); }
if ( want == "star" || want == "boost" ) {
let st = tool( "StretchHelper", "OSC", [ [ osc, "Carina" ] ] ).made[0];
if ( want == "star" ) r = tool( "StarStudio", "OSC", [ [ st, "Carina_stretched" ] ] );
else { r = tool( "NebulaBoost", "OSC", [ [ st, "Carina_stretched" ] ] );
{ let q = ( im, x, y ) => { let s = []; for ( let j = 0; j < 40; ++j ) for ( let i = 0; i < 40; ++i ) s.push( im.c[0][( y + j ) * im.w + x + i] ); return med( s ).toFixed( 3 ); }; console.log( "   sky", q( st, 60, 60 ), q( r.made[0], 60, 60 ), "nebula edge", q( st, 330, 380 ), q( r.made[0], 330, 380 ), "core", q( st, 540, 400 ), q( r.made[0], 540, 400 ) ); console.log( r.made[0].keys.map( k => k.comment ) ); } } }
fs.writeFileSync( __dirname + "/used-" + want + ".json", JSON.stringify( Object.fromEntries( Object.entries( used ).map( ( [ k, v ] ) => [ k, [ ...v ].sort() ] ) ) ) );
