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
