const { tool, med, scene, world, used, D, save } = require( "./tools" ), fs = require( "fs" ), want = process.argv[2];
let ok = ( c, t ) => console.log( c ? "   pass" : "   FAIL", t );
let mono = o => scene( Object.assign( { sky: [ 0.01 ] }, o ) );
const kw = o => Object.entries( o ).map( ( [ name, v ] ) => ( { name, value: String( v ), comment: "", get strippedValue() { return this.value.replace( /^'|'$/g, "" ).trim(); } } ) );
if ( want == "check" )
{
   for ( let [ n, ed, im, keys ] of [ [ "bad", "OSC", scene( { tint: [ 0.6, 1, 0.8 ], border: 12, ecc: 1.9, grad: 0.02 } ), kw( { FOCALLEN: 1000, XPIXSZ: 3.76 } ) ], [ "good", "Mono", mono( { grad: 0, noise: 0.0002 } ), [] ] ] )
   {
      let G = world(); G.add( im, "Test", keys ); G.run( D + ed + "/AstroSydney-ImageCheckup.js" ); let d = G.dialogs[0];
      G.savePath = "/r.txt"; d.run.onClick(); d.save.onClick(); console.log( "--- " + n + "\n" + G.saved["/r.txt"], G.boxes );
   }
}
if ( want == "sort" )
{
   let files = {}, base = { w: 700, h: 500, stars: 400, neb: 0, noise: 0.0008, seed: 4 }, f = ( n, o, k = {} ) => { files["/n/" + n + ".fits"] = Object.assign( mono( Object.assign( {}, base, { nseed: Object.keys( files ).length }, o ) ), { keys: kw( Object.assign( { FILTER: "'Ha'", EXPTIME: 300 }, k ) ) } ); };
   for ( let i = 0; i < 7; ++i ) f( "good" + i, {} );
   f( "cloud", { cover: 20 } ); f( "trail", { ecc: 2.2 } ); f( "soft", { fwhm: 6 } ); f( "bright", { sky: [ 0.03 ] } ); f( "closed", { stars: 0 } );
   for ( let k of Object.keys( files ) ) { let a = files[k], o = a.c[0]; if ( /good0/.test( k ) ) files["/c/raw.fits"] = { w: 1400, h: 1000, c: [ Float32Array.from( { length: 1400 * 1000 }, ( _, i ) => o[( ( i / 1400 | 0 ) >> 1 ) * 700 + ( i % 1400 >> 1 )] ) ], keys: kw( { BAYERPAT: "RGGB", EXPTIME: 60 } ) }; }
   { let G = world( { files: { "/c/raw.fits": files["/c/raw.fits"] } } ); G.chooseDir = "/c"; G.run( D + "OSC/AstroSydney-FrameSorter.js" ); let d = G.dialogs[0]; d.pickBtn.onClick(); console.log( "colour raw:", d.tree.nodes[0].t.slice( 1 ).join( " | " ) ); delete files["/c/raw.fits"]; }
   files["/n/broken.fits"] = 1;
   let G = world( { files } ); G.chooseDir = "/n"; G.run( D + "Mono/AstroSydney-FrameSorter.js" ); let d = G.dialogs[0]; d.pickBtn.onClick();
   for ( let n of d.tree.nodes ) console.log( n.checked, n.t.slice( 1 ).join( " | " ) );
   ok( d.frames.every( x => x.keep == /good/.test( x.name ) ), "verdicts match truth" ); ok( G.windows.length == 0, "no windows left open" );
   d.tree.nodes[0].checked = d.tree.nodes[0].checked; d.savePath; G.savePath = "/x.csv"; d.csvBtn.onClick(); console.log( G.saved["/x.csv"].split( "\n" ).slice( 0, 3 ) );
   d.moveBtn.onClick(); ok( Object.keys( G.files ).filter( x => /Rejected\//.test( x ) ).length == 6, "6 moved" ); console.log( d.status.text );
   d.undoBtn.onClick(); ok( Object.keys( G.files ).filter( x => /^\/n\/\w+\.fits$/.test( x ) ).length == 13, "all 13 back" ); console.log( G.boxes );
}
if ( want == "prep" )
{
   let G = world(), a = mono( {} ); G.add( a, "L" ); let shift = ( im, d, g ) => ( { w: im.w, h: im.h, c: im.c.map( a => a.map( ( v, i ) => i % im.w < d ? 0 : a[i - d] * g ) ) } );
   G.add( shift( mono( { nseed: 2, sky: [ 0.02 ], border: 6 } ), 9, 0.7 ), "R" ); G.add( shift( mono( { nseed: 3, sky: [ 0.005 ] } ), 9, 1.4 ), "G" );
   G.run( D + "Mono/AstroSydney-ChannelPrep.js" ); let d = G.dialogs[0]; d.gain.checked = true; d.run();
   let made = G.windows.slice( 3 ).map( w => w.mainView ); console.log( G.boxes, made.map( v => v.id + " " + v.image.width + "x" + v.image.height + " " + med( v.image.c[0] ).toFixed( 5 ) ), made.map( v => v.window.keywords.map( k => k.comment ).join( "" ) ) );
   ok( made.length == 3 && made.every( v => v.image.width == made[0].image.width ), "same size" ); ok( G.windows.length == 6, "temporary windows closed" );
}
if ( want == "publish" )
{
   let G = world(), im = scene( { w: 1500, h: 1000, sky: [ 0.1, 0.1, 0.1 ], neb: 0.4 } ); G.add( im, "Carina_final", kw( { OBJECT: "'Carina'" } ) ); G.run( D + "OSC/AstroSydney-PublishExport.js" ); let d = G.dialogs[0];
   d.credit.text = "Jo Smith"; d.ticks.forEach( t => { t.checked = true; } ); G.chooseDir = "/o"; for ( let i = 0; i < 7; ++i ) { d.which.currentItem = i; d.show1(); d.preview.onPaint(); console.log( d.status.text ); }
   d.saveAll(); d.ticks.forEach( ( t, i ) => { t.checked = i == 0; } ); d.saveAll(); console.log( Object.entries( G.saved ).map( ( [ k, v ] ) => k + " " + v.w + "x" + v.h + " q" + v.q ), [ ...new Set( G.drawn ) ] ); save( "pub", G.saved["/o/Carina_instagram-portrait.jpg"] );
}
if ( want == "diary" )
{
   let P = ( id, src ) => ( { processId: () => id, toSource: () => src } );
   let G = world( { history: { length: 2, 0: P( "HistogramTransformation", "var P = new HistogramTransformation;\nP.H = [ // c0, m, c1, r0, r1\n   [0.00000000, 0.50000000, 1.00000000],\n   [0.1, 0.5, 1]\n];\n" ), 1: P( "SCNR", "var P = new SCNR;\nP.amount = 0.80;\nP.protectionMethod = SCNR.AverageNeutral;" ) } } );
   let im = scene( { w: 600, h: 400 } ); G.add( im, "Carina_final", kw( { OBJECT: "'Eta <Carinae>'", EXPTIME: 300 } ).concat( [ { name: "HISTORY", comment: "AS> ImageIntegration", value: "" }, { name: "HISTORY", comment: "AS> Stretch helper: Sky brightness = 0.17, Make the sky a neut", value: "" }, { name: "HISTORY", comment: "AS+ ral grey = yes", value: "" } ] ) ); G.add( im, "before" );
   G.run( D + "Mono/AstroSydney-ProcessingDiary.js" ); let d = G.dialogs[0]; d.before.currentView = G.windows[1].mainView; d.notes.text = "Windy\nnight"; G.savePath = "/o/My diary.html"; d.write(); console.log( d.status.text, G.boxes, Object.keys( G.saved ) );
   for ( let k in G.saved ) if ( G.saved[k].px ) save( k.replace( /.*\//, "" ).replace( ".jpg", "" ), G.saved[k] ); fs.writeFileSync( __dirname + "/../out/diary.html", G.saved["/o/My diary.html"] );
}
if ( want == "night" )
{
   for ( let f of [ process.argv[3] + ".ppm" ] )
   {
      let b = fs.readFileSync( "out/real/" + f ), m = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec( b.subarray( 0, 40 ).toString( "latin1" ) ), w = +m[1], h = +m[2], c = [ 0, 1, 2 ].map( () => new Float32Array( w * h ) ), o = m[0].length;
      for ( let i = 0; i < w * h; ++i ) for ( let k = 0; k < 3; ++k ) c[k][i] = b[o + i * 3 + k] / 255;
      try { tool( "NightscapeFinisher", "OSC", [ [ { w, h, c }, "Photo" ] ] ); } catch ( e ) { console.log( f, e.message ); continue; }
      for ( let k of [ "before", "after", "xarea" ] ) fs.renameSync( `out/NightscapeFinisher${process.argv[3]}-${k}.ppm`, `out/real/${k}-${f}x` );
   }
}
fs.writeFileSync( __dirname + "/used-" + want + ".json", JSON.stringify( Object.fromEntries( Object.entries( used ).map( ( [ k, v ] ) => [ k, [ ...v ].sort() ] ) ) ) );
