const { world, used } = require( "./mock" ), scene = require( "./scene" ), fs = require( "fs" ), D = __dirname + "/../dist/";
const TAG = process.argv[2] == "night" ? process.argv[3] : "";
const save = ( n, b ) => fs.writeFileSync( __dirname + "/../out/" + n.replace( "-", TAG + "-" ) + ".ppm", Buffer.concat( [ Buffer.from( `P6 ${b.width} ${b.height} 255\n` ), Buffer.from( b.px ) ] ) );
const med = a => Float32Array.from( a ).sort()[a.length >> 1];
function tool( name, ed, wins, opt = {} )
{
   let G = world(); wins.forEach( ( [ im, id, keys ] ) => G.add( im, id, keys ) );
   let t0 = Date.now(); G.run( D + ed + "/AstroSydney-" + name + ".js" );
   let d = G.dialogs[0]; if ( !d ) throw new Error( name + " no dialog: " + G.boxes );
   ( opt.setup || ( () => {} ) )( d, G );
   G.tick( d );
   if ( d.preview.message && !d.preview.bmp && !d.preview.tiles ) throw new Error( name + ": " + d.preview.message );
   if ( d.preview.tiles ) { d.preview.tiles.forEach( ( t, i ) => save( name + "-tile" + i, t.bmp ) ); d.preview.onMousePress( 5, 5 ); G.tick( d ); }
   if ( d.preview.bmp ) save( name + "-after", d.preview.bmp );
   let status = d.status.text;
   let stepNo = 0;
   while ( d.def.steps && d.nextBtn.enabled ) { d.nextBtn.onClick(); if ( G.boxes.length ) throw new Error( G.boxes ); G.tick( d ); save( name + "-step" + ++stepNo, d.preview.bmp ); status += " | " + d.status.text; }
   for ( let i = 0; i < d.modes.length; ++i ) { d.modeBox.onItemSelected( i ); G.tick( d ); if ( d.preview.bmp ) save( name + "-" + d.modes[i][0].replace( ":", "" ), d.preview.bmp ); d.preview.onPaint(); }
   d.modeBox.onItemSelected( d.modes.findIndex( m => m[0] == "after" ) ); d.zoom.onCheck( true ); G.tick( d ); save( name + "-zoom", d.preview.bmp ); d.preview.onPaint(); let zoom = d.preview.bmp;
   let n = G.windows.length; d.make.onClick();
   if ( !/^Done/.test( G.boxes[G.boxes.length - 1] || "" ) ) throw new Error( name + " finish: " + G.boxes );
   let made = G.windows.slice( n ).map( w => ( { id: w.mainView.id, w: w.mainView.image.width, h: w.mainView.image.height, c: w.mainView.image.c, keys: w.keywords } ) );
   console.log( name.padEnd( 20 ), made.map( m => m.id + " med " + m.c.map( a => med( a ).toFixed( 4 ) ) ).join( " ; " ), "|", status, "|", Date.now() - t0, "ms" );
   d.ok(); return { G, d, made, zoom };
}
module.exports = { tool, save, med, scene, world, used, D };
