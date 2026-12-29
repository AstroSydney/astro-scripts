// A stand-in for PixInsight. Records every member used, and is strict on types.
const fs = require( "fs" ), vm = require( "vm" ), path = require( "path" );
const used = {}; const rec = ( c, k ) => { ( used[c] = used[c] || new Set ).add( String( k ) ); };
const T = { text: "string", toolTip: "string", title: "string", windowTitle: "string", caption: "string", checked: "boolean", enabled: "boolean", visible: "boolean", currentItem: "int", margin: "int", spacing: "int", textAlignment: "int", interval: "number", wordWrapping: "boolean", useRichText: "boolean", numberOfColumns: "int", rootDecoration: "boolean", alternateRowColor: "boolean", checkable: "boolean", userResizable: "boolean", periodic: "boolean", filePath: "string", initialPath: "string" };
function wrap( o, cls )
{
   return new Proxy( o, {
      get( t, k ) { if ( typeof k == "string" ) rec( cls, k ); let v = Reflect.get( t, k ); if ( v === undefined && typeof k == "string" && !( k in t ) && t.__strict ) throw new Error( `mock: ${cls}.${k} read but missing` ); return v; },
      set( t, k, v ) { rec( cls, k ); let w = T[k]; if ( w && !( w == "int" ? Number.isInteger( v ) : typeof v == w ) && !( cls.endsWith( ":Dialog" ) ) ) throw new Error( `mock: ${cls}.${String( k )} = ${typeof v} ${v}, want ${w}` ); t[k] = v; return true; }
   } );
}
function world( opt = {} )
{
   const G = { log: [], boxes: [], saved: {}, dialogs: [], windows: [], active: null, chooseDir: null, savePath: null, files: opt.files || {}, moves: [] };
   const cls = ( name, init, methods = {}, statics = {} ) => {
      let C = { [name]: class { constructor( ...a ) { this.__strict = false; init.apply( this, a ); let real = new.target.name; return wrap( this, real == name ? name : real + ":" + name ); } } }[name];
      Object.assign( C.prototype, methods );
      for ( let k in statics ) Object.defineProperty( C, k, { get: () => { rec( name + "!", k ); return typeof statics[k] == "function" && statics[k].isGet ? statics[k]() : statics[k]; }, enumerable: true } );
      return C;
   };
   const getter = f => { f.isGet = true; return f; };
   const M = names => Object.fromEntries( names.split( " " ).map( n => [ n, function() { return this; } ] ) );
   const ctl = Object.assign( M( "setFixedSize setScaledMinSize setScaledFixedWidth setScaledMinHeight adjustToContents update show" ), { logicalPixelsToPhysical: x => x, scaledResource: r => { if ( typeof r != "string" ) throw new Error( "icon" ); return r; } } );
   const Control = cls( "Control", function( p ) { this.width = 700; this.height = 520; this.visible = true; this.enabled = true; }, ctl );
   const sub = ( name, extra = () => {}, m = {}, s = {} ) => cls( name, function( ...a ) { this.width = 700; this.height = 520; this.enabled = true; this.visible = true; extra.apply( this, a ); }, Object.assign( {}, ctl, m ), s );
   const Rect = cls( "Rect", function( a, b, c, d ) { if ( ![ a, b, c, d ].every( Number.isFinite ) ) throw new Error( "Rect NaN" ); Object.assign( this, { x0: a, y0: b, x1: c, y1: d } ); } );
   const Bitmap = cls( "Bitmap", function( w, h, px ) { this.width = w; this.height = h; this.px = px; }, { save( f, q ) { if ( !Number.isInteger( q ) ) throw new Error( "quality" ); G.saved[f] = { w: this.width, h: this.height, px: this.px, q }; G.files[f] = 1; return this; } } );
   class RawImage {
      constructor( w, h, c ) { this.width = w; this.height = h; this.c = c; }
      get isColor() { rec( "Image", "isColor" ); return this.c.length == 3; }
      toFloat32Array( r, k ) { rec( "Image", "toFloat32Array" ); return this.c[k].slice(); }
      setSamples( a, r, k ) { rec( "Image", "setSamples" ); for ( let v of a ) if ( !( v >= 0 && v <= 1 ) ) throw new Error( "sample out of range " + v ); this.c[k] = a.slice(); }
   }
   const Image = cls( "Image", function( a, w, h, n, cs ) { if ( a.length != w * h * n ) throw new Error( "Image size" ); this.width = w; this.height = h; this.c = []; for ( let k = 0; k < n; ++k ) this.c.push( a.slice( k * w * h, ( k + 1 ) * w * h ) ); },
      { render() { let n = this.width * this.height, px = new Uint8Array( n * 3 ); for ( let i = 0; i < n; ++i ) for ( let k = 0; k < 3; ++k ) px[i * 3 + k] = Math.round( 255 * this.c[this.c.length == 3 ? k : 0][i] ); return new Bitmap( this.width, this.height, px ); }, free() { this.c = null; } } );
   const window_ = ( w, h, c, id, keys = [] ) => {
      let W = { isNull: false, isClosed: false, keywords: keys, hasAstrometricSolution: false, copyAstrometricSolution() {}, zoomToFit() {}, show() { this.shown = true; }, forceClose() { this.isClosed = true; G.windows = G.windows.filter( x => x !== P ); } };
      let V = { id, isNull: false, image: new RawImage( w, h, c ), initialProcessing: opt.history || { length: 0 }, processing: { length: 0 }, stf: null, beginProcess( f ) { if ( f === undefined ) throw new Error( "flag" ); }, endProcess() {} };
      let P = wrap( W, "ImageWindow" ); V.window = P; W.mainView = wrap( V, "View" ); G.windows.push( P ); return P;
   };
   const ImageWindow = class { constructor( w, h, n, b, f, color, id ) { if ( G.windows.some( x => x.mainView.id == id ) ) throw new Error( "dup id" ); if ( !/^[A-Za-z_]\w*$/.test( id ) ) throw new Error( "bad id " + id ); let c = []; for ( let i = 0; i < n; ++i ) c.push( new Float32Array( w * h ) ); return window_( w, h, c, id ); }
      static get windows() { rec( "ImageWindow!", "windows" ); return G.windows.slice(); }
      static get activeWindow() { rec( "ImageWindow!", "activeWindow" ); return G.active || G.windows[0] || { isNull: true }; }
      static open( p ) { rec( "ImageWindow!", "open" ); let f = G.files[p]; if ( !f || f === 1 ) throw new Error( "cannot open" ); return [ window_( f.w, f.h, f.c, "frame" + G.windows.length, f.keys ) ]; } };
   const Dialog = sub( "Dialog", function() { }, { ok() { this.onReturn && this.onReturn( 1 ); }, execute() { G.dialogs.push( this ); this.onExecute && this.onExecute(); return 1; } }, { openBrowser: () => {} } );
   const Timer = cls( "Timer", function() { this.on = false; }, { start() { this.on = true; }, stop() { this.on = false; } } );
   const enumOf = ( n, names ) => { let o = {}; names.split( " " ).forEach( ( k, i ) => { o[k] = 1 << i; } ); return new Proxy( o, { get( t, k ) { rec( n + "!", k ); if ( !( k in t ) ) throw new Error( `mock: ${n}.${String( k )}` ); return t[k]; } } ); };
   const sizer = n => cls( n, function() { this.items = []; }, { add( c, s ) { if ( !c || typeof c != "object" ) throw new Error( "sizer.add " + c ); this.items.push( c ); return this; }, addStretch() { return this; } } );
   const str = x => { if ( typeof x != "string" ) throw new Error( "string wanted, got " + x ); return x; };
   const ctx = {
      Control, Rect, Bitmap, Image, ImageWindow, Dialog, Timer,
      Frame: sub( "Frame" ), Label: sub( "Label" ), PushButton: sub( "PushButton" ), CheckBox: sub( "CheckBox", function() { this.checked = false; } ), GroupBox: sub( "GroupBox" ), Edit: sub( "Edit", function() { this.text = ""; } ), TextBox: sub( "TextBox", function() { this.text = ""; } ),
      ComboBox: sub( "ComboBox", function() { this.items = []; this.currentItem = 0; }, { addItem( t ) { this.items.push( str( t ) ); return this; } } ),
      ViewList: sub( "ViewList", function() { this.currentView = { isNull: true }; }, { getMainViews() { return this; }, reload() { return this; } } ),
      NumericControl: sub( "NumericControl", function() { this.label = new ctx.Label; this.slider = new ctx.HorizontalSlider; this.value = 0; }, { setRange( a, b ) { this.lo = a; this.hi = b; }, setPrecision( p ) { if ( !Number.isInteger( p ) ) throw new Error( "precision" ); }, setValue( x ) { if ( !( x >= this.lo && x <= this.hi ) ) throw new Error( "value range " + x ); this.value = x; } } ),
      HorizontalSlider: sub( "HorizontalSlider", undefined, { setRange() {} } ),
      TreeBox: sub( "TreeBox", function() { this.nodes = []; }, { child( i ) { return this.nodes[i] || null; }, clear() { this.nodes = []; }, setHeaderText( i, t ) { str( t ); }, adjustColumnWidthToContents() {} } ),
      TreeBoxNode: cls( "TreeBoxNode", function( p ) { p.nodes.push( this ); this.t = []; }, { setText( i, t ) { this.t[i] = str( t ); }, setTextColor() {}, setToolTip( i, t ) { str( t ); } } ),
      HorizontalSizer: sizer( "HorizontalSizer" ), VerticalSizer: sizer( "VerticalSizer" ),
      Pen: cls( "Pen", function() {} ), Brush: cls( "Brush", function() {} ), Font: cls( "Font", function( f, s, u ) { if ( !( s > 0 ) ) throw new Error( "font" ); } ),
      Graphics: cls( "Graphics", function( o ) { if ( !o ) throw new Error( "Graphics" ); }, { fillRect() {}, strokeRect() {}, drawScaledBitmap( r, b ) { if ( !b.px ) throw new Error( "bmp" ); }, drawTextRect( r, t, a ) { str( t ); G.drawn = ( G.drawn || [] ).concat( t ); }, end() { this.ended = true; } } ),
      MessageBox: cls( "MessageBox", function( t, ti, ic, ...b ) { str( t ); if ( ic === undefined ) throw new Error( "icon" ); this.t = t; this.b = b; }, { execute() { G.boxes.push( this.t ); return this.b[0]; } } ),
      GetDirectoryDialog: cls( "GetDirectoryDialog", function() {}, { execute() { this.directoryPath = G.chooseDir; return !!G.chooseDir; } } ),
      SaveFileDialog: cls( "SaveFileDialog", function() {}, { execute() { this.filePath = G.savePath; return !!G.savePath; } } ),
      FITSKeyword: class { constructor( n, v, c ) { this.name = n; this.value = v; this.comment = c; } get strippedValue() { rec( "FITSKeyword", "strippedValue" ); return this.value.replace( /^'|'$/g, "" ); } },
      StarDetector: cls( "StarDetector", function() {}, { stars( I ) { let { width: w, height: h } = I, a = I.c[0], s = a.slice().sort(), med = s[s.length >> 1], q = s[Math.floor( s.length * 0.16 )], cut = med + 9 * ( med - q ) + 1e-6, out = [];
         for ( let y = 8; y < h - 8; ++y ) for ( let x = 8; x < w - 8; ++x ) { let i = y * w + x, v = a[i]; if ( v < cut || v > 0.9 ) continue; let top = true; for ( let dy = -3; dy <= 3 && top; ++dy ) for ( let dx = -3; dx <= 3; ++dx ) if ( ( dx || dy ) && a[i + dy * w + dx] >= v ) { top = false; break; } if ( top ) out.push( { x, y, flux: v - med } ); } return out; } } ),
      PSF: { fitStars( I, S, f ) { rec( "PSF!", "fitStars" ); let w = I.width, a = I.c[0]; return S.map( s => { let bg = 1, sm = 0, xx = 0, yy = 0; for ( let d = -7; d <= 7; ++d ) bg = Math.min( bg, a[( s.y - 7 ) * w + s.x + d] );
         let half = bg + ( a[s.y * w + s.x] - bg ) / 2, run = ( dx, dy ) => { let n = 0; for ( ; n < 7 && a[( s.y + dy * n ) * w + s.x + dx * n] > half; ++n ); return n; };
         let fx = run( 1, 0 ) + run( -1, 0 ) - 1, fy = run( 0, 1 ) + run( 0, -1 ) - 1; return { isValid: fx > 0 && fy > 0, fwhmX: fx, fwhmY: fy, x: s.x, y: s.y }; } ); } },
      FocusStyle: enumOf( "FocusStyle", "NoFocus Tab Click" ), PSFunction: enumOf( "PSFunction", "Moffat4" ), ColorSpace: enumOf( "ColorSpace", "Gray RGB" ), UndoFlag: enumOf( "UndoFlag", "NoSwapFile" ), StdIcon: enumOf( "StdIcon", "Information Question Warning" ), StdButton: enumOf( "StdButton", "Ok Yes No" ), TextAlignment: enumOf( "TextAlignment", "Left Right Bottom VertCenter Center" ), SourceCodeFlag: enumOf( "SourceCodeFlag", "Minimal" ),
      View: { viewById( id ) { rec( "View!", "viewById" ); if ( !/^[A-Za-z_]\w*$/.test( id ) ) throw new Error( "bad id " + id ); let W = G.windows.find( w => w.mainView.id == id ); return W ? W.mainView : null; } },
      CoreApplication: { ensureMinimumVersion() { rec( "CoreApplication!", "ensureMinimumVersion" ); }, processEvents() { rec( "CoreApplication!", "processEvents" ); } },
      console: Object.fromEntries( [ "writeln", "criticalln", "warningln", "noteln", "show" ].map( k => [ k, t => { rec( "Console", k ); G.log.push( k + ": " + t ); } ] ) ),
      File: { homeDirectory: "/home", searchDirectory( p, r ) { let e = p.split( "*" )[1]; return Object.keys( G.files ).filter( f => f.endsWith( e ) ); }, extractNameAndExtension: p => path.basename( p ), extractName: p => path.parse( p ).name, extractDirectory: p => path.dirname( p ), exists: p => p in G.files, directoryExists: p => p in G.files, createDirectory( p ) { G.files[p] = 1; }, move( a, b ) { if ( b in G.files || !( a in G.files ) ) throw new Error( "move" ); G.files[b] = G.files[a]; delete G.files[a]; }, writeTextFile( p, t ) { str( t ); G.files[p] = 1; G.saved[p] = t; } },
      StarAlignment: cls( "StarAlignment", function() {}, { executeOn( v ) { let I = v.image, dx = 9, out = I.c.map( a => { let o = new Float32Array( a.length ); for ( let y = 0; y < I.height; ++y ) for ( let x = 0; x < I.width - dx; ++x ) o[y * I.width + x] = a[y * I.width + x + dx]; return o; } ); window_( I.width, I.height, out, v.id + "_registered" ); return true; } }, { RegisterMatch: 0 } )
   };
   ctx.File = new Proxy( ctx.File, { get( t, k ) { rec( "File!", k ); if ( !( k in t ) ) throw new Error( "File." + String( k ) ); return t[k]; } } );
   G.add = ( im, id, keys ) => window_( im.w, im.h, im.c, id, keys );
   G.ctx = vm.createContext( ctx );
   G.run = f => vm.runInContext( "globalThis.__e=(function(){" + fs.readFileSync( f, "utf8" ).replace( /^#.*$/mg, "" ) + "\nreturn n=>eval(n);})()", G.ctx, { filename: f } );
   G.eval = c => G.ctx.__e( c );
   G.tick = d => { if ( d.timer && d.timer.on ) { d.timer.on = false; d.timer.onTimeout(); } let c = G.log.filter( l => l.startsWith( "critical" ) ); if ( c.length ) throw new Error( c.join( "; " ) ); };
   return G;
}
module.exports = { world, used };
