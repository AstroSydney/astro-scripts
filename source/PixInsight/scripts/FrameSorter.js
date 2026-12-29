const AS_STRICT = [
   { label: "Gentle: keep most frames", stars: 0.45, size: 1.5, shape: 0.72, sky: 2.5 },
   { label: "Normal", stars: 0.6, size: 1.3, shape: 0.62, sky: 1.8 },
   { label: "Strict: keep only the best", stars: 0.78, size: 1.15, shape: 0.52, sky: 1.4 }
];

// Join each 2x2 block of a colour camera's raw frame into one pixel.
function asBin2( a, w, h )
{
   let W = w >> 1, H = h >> 1, o = new Float32Array( W * H );
   for ( let y = 0; y < H; ++y )
      for ( let x = 0; x < W; ++x )
      {
         let i = 2 * y * w + 2 * x;
         o[y * W + x] = ( a[i] + a[i + 1] + a[i + w] + a[i + w + 1] ) / 4;
      }
   return { a: o, w: W, h: H };
}

// Compare every frame with the good frames of the same filter and exposure.
function asJudge( frames, rule )
{
   let groups = {};
   for ( let f of frames ) ( groups[f.group] = groups[f.group] || [] ).push( f );
   for ( let g of Object.values( groups ) )
   {
      let ok = g.filter( f => !f.error && f.stars >= 5 ), of = ( k, q ) => asQuantile( Float64Array.from( ok.map( f => f[k] ) ).sort(), q );
      let best = ok.length ? { stars: of( "stars", 0.75 ), size: of( "size", 0.25 ), shape: of( "shape", 0.25 ), sky: of( "sky", 0.25 ) } : null;
      for ( let f of g )
      {
         let why = [];
         if ( f.error ) why.push( "Could not be read" );
         else if ( f.stars < 5 ) why.push( "Almost no stars: cloud, dew or a closed cover" );
         else if ( g.length >= 4 )
         {
            if ( f.stars < rule.stars * best.stars ) why.push( "Fewer stars than the others: thin cloud or haze" );
            if ( f.size > rule.size * best.size ) why.push( "Soft stars: focus or unsteady air" );
            if ( f.shape > rule.shape && f.shape > best.shape + 0.08 ) why.push( "Trailed stars: guiding, wind or a bump" );
            if ( f.sky > rule.sky * best.sky ) why.push( "Bright sky: twilight, Moon or cloud" );
         }
         else if ( f.shape > rule.shape ) why.push( "Trailed stars: guiding, wind or a bump" );
         f.keep = why.length == 0;
         f.why = why.length ? why.join( ". " ) : ( g.length < 4 ? "Too few frames to compare" : "Good" );
      }
   }
   return frames;
}

class FrameSorterDialog extends AsDialog
{
   constructor()
   {
      super( "Checks every raw frame before you stack, and marks each one keep or reject with a plain reason. Only stack the good ones. Nothing is moved until you say so, and nothing is ever deleted." );
      this.frames = [];
      this.moved = [];
      this.busy = false;
      this.halt = false;

      this.folder = this.note( "No folder chosen yet." );
      this.pickBtn = this.button( "Choose folder", "The folder that holds your light frames. Subfolders are included.", () => this.scan() );
      this.stopBtn = this.button( "Stop", "Stop after the current frame.", () => { this.halt = true; } );
      this.stopBtn.enabled = false;

      this.rule = new ComboBox( this );
      for ( let r of AS_STRICT ) this.rule.addItem( r.label );
      this.rule.currentItem = 1;
      this.rule.toolTip = "<p>How fussy to be. Changing this does not measure the frames again.</p>";
      this.rule.onItemSelected = () => this.judge();

      this.tree = new TreeBox( this );
      this.tree.rootDecoration = false;
      this.tree.alternateRowColor = true;
      this.tree.numberOfColumns = 8;
      [ "Keep", "File", "Filter and exposure", "Stars", "Star size", "Star shape", "Sky", "Reason" ].forEach( ( t, i ) => this.tree.setHeaderText( i, t ) );
      this.tree.toolTip = "<p>Untick a frame to reject it, or tick it to keep it. Star shape: 0 is round, above 0.6 is clearly oval.</p>";
      this.tree.setScaledMinSize( 1000, 420 );
      this.tree.onNodeUpdated = ( node, col ) => {
         if ( col == 0 && node.frame && !this.busy ) { node.frame.keep = node.checked; this.total(); }
      };

      this.status = this.note( " " );
      this.csvBtn = this.button( "Save list", "Save the results as a spreadsheet file (CSV).", () => this.saveList() );
      this.moveBtn = this.button( "Move rejects aside", "Moves rejected frames into a subfolder called Rejected, next to the good ones.", () => this.moveRejects() );
      this.undoBtn = this.button( "Put them back", "Undo the last move.", () => this.putBack() );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 10;
      this.sizer.spacing = 8;
      this.sizer.add( this.head );
      this.sizer.add( this.row( this.pickBtn, this.stopBtn, [ this.folder, 100 ], this.label( "How strict:" ), this.rule ) );
      this.sizer.add( this.tree, 100 );
      this.sizer.add( this.status );
      this.sizer.add( this.row( this.siteButton(), null, this.csvBtn, this.undoBtn, this.moveBtn, this.closeButton() ) );
      this.onReturn = () => { this.halt = true; };
      this.lock( false );
      this.adjustToContents();
   }

   lock( on )
   {
      this.busy = on;
      this.pickBtn.enabled = !on;
      this.stopBtn.enabled = on;
      this.rule.enabled = !on;
      this.csvBtn.enabled = this.moveBtn.enabled = !on && this.frames.length > 0;
      this.undoBtn.enabled = !on && this.moved.length > 0;
   }

   scan()
   {
      let dir = asChooseFolder( "Choose the folder with your light frames" );
      if ( !dir ) return;
      let files = [];
      for ( let e of [ "fit", "fits", "fts", "xisf", "cr2", "cr3", "nef", "arw", "raf", "dng", "FIT", "FITS", "CR2", "CR3", "NEF", "ARW", "RAF", "DNG", "XISF" ] )
         files = files.concat( File.searchDirectory( dir + "/*." + e, true ) );
      files = Array.from( new Set( files ) ).filter( f => !f.includes( "/Rejected/" ) ).sort();
      if ( files.length == 0 ) throw new Error( "No FITS, XISF or camera raw files were found in that folder." );
      this.folder.text = dir;
      this.dir = dir;
      this.frames = [];
      this.moved = [];
      this.halt = false;
      this.tree.clear();
      this.lock( true );
      let t0 = Date.now();
      try
      {
         for ( let i = 0; i < files.length && !this.halt; ++i )
         {
            let left = i ? Math.ceil( ( Date.now() - t0 ) / i * ( files.length - i ) / 60000 ) : 0;
            this.status.text = "Measuring frame " + ( i + 1 ) + " of " + files.length + ( left ? ", about " + left + " min left" : "" ) + ": " + File.extractNameAndExtension( files[i] );
            asBusy();
            this.frames.push( this.measure( files[i] ) );
         }
      }
      finally
      {
         this.lock( false );
      }
      this.judge();
   }

   measure( path )
   {
      let f = { path: path, name: File.extractNameAndExtension( path ), group: "Unknown", stars: 0, size: 0, shape: 0, sky: 0 }, open = [];
      try
      {
         open = ImageWindow.open( path );
         if ( open.length == 0 ) throw new Error( "The file could not be opened." );
         let W = open[0], im = asRead( W.mainView ), a, w = im.w, h = im.h, k = 1;
         let raw = im.c.length == 1 && ( asKey( W, "BAYERPAT", "COLORTYP" ) != "" || /\.(cr2|cr3|nef|arw|raf|dng)$/i.test( path ) );
         if ( raw ) { let b = asBin2( im.c[0], w, h ); a = b.a; w = b.w; h = b.h; k = 2; }
         else a = asLuma( im );
         // The middle of the frame is enough, and much faster.
         let cw = Math.min( w, 3000 ), ch = Math.min( h, 3000 );
         a = asCrop( asMono( w, h, a ), ( w - cw ) >> 1, ( h - ch ) >> 1, cw, ch ).c[0];
         let s = asMeasureStars( a, cw, ch ), secs = parseFloat( asKey( W, "EXPTIME", "EXPOSURE" ) );
         f.group = ( asKey( W, "FILTER" ) || "No filter name" ) + ", " + ( secs > 0 ? +secs.toFixed( 2 ) + " s" : "unknown time" ) + ( im.w ? ", " + im.w + "x" + im.h : "" );
         f.stars = s.count;
         f.size = s.fwhm * k;
         f.shape = s.ecc;
         f.sky = asStats( a ).med;
      }
      catch ( e )
      {
         f.error = asErrorText( e );
         console.warningln( "<end><cbr>" + f.name + ": " + f.error );
      }
      finally
      {
         for ( let W of open ) W.forceClose();
      }
      return f;
   }

   judge()
   {
      if ( this.frames.length == 0 ) return;
      asJudge( this.frames, AS_STRICT[this.rule.currentItem] );
      this.fill();
   }

   fill()
   {
      this.busy = true;
      this.tree.clear();
      for ( let f of this.frames )
      {
         let n = new TreeBoxNode( this.tree );
         n.checkable = true;
         n.checked = f.keep;
         n.frame = f;
         [ "", f.name, f.group, String( f.stars ), f.size.toFixed( 2 ), f.shape.toFixed( 2 ), f.sky.toFixed( 4 ), f.why ].forEach( ( t, i ) => { if ( i ) n.setText( i, t ); } );
         n.setToolTip( 7, f.why );
         if ( !f.keep ) n.setTextColor( 7, 0xffd0392b );
      }
      for ( let i = 0; i < 8; ++i ) this.tree.adjustColumnWidthToContents( i );
      this.busy = false;
      this.total();
   }

   total()
   {
      let k = this.frames.filter( f => f.keep ).length, n = this.frames.length;
      this.status.text = "<b>Keep " + k + ", reject " + ( n - k ) + "</b> of " + n + " frames.";
      this.lock( false );
   }

   saveList()
   {
      let q = t => "\"" + String( t ).replace( /"/g, "\"\"" ) + "\"";
      let rows = [ "Keep,File,Group,Stars,Star size (pixels),Star shape (0 is round),Sky level,Reason" ];
      for ( let f of this.frames ) rows.push( [ f.keep ? "yes" : "no", q( f.path ), q( f.group ), f.stars, f.size.toFixed( 3 ), f.shape.toFixed( 3 ), f.sky.toFixed( 6 ), q( f.why ) ].join( "," ) );
      let p = asSaveText( "frame-sorter.csv", rows.join( "\n" ) + "\n" );
      if ( p ) asTell( "Saved: " + p );
   }

   moveRejects()
   {
      let bad = this.frames.filter( f => !f.keep );
      if ( bad.length == 0 ) throw new Error( "There are no rejected frames to move." );
      if ( !asAsk( "Move " + bad.length + " rejected frame" + ( bad.length > 1 ? "s" : "" ) + " into a subfolder called Rejected?\n\nNothing is deleted, and you can put them back." ) ) return;
      let skipped = 0, moved = [];
      try
      {
         for ( let f of bad )
         {
            let dir = File.extractDirectory( f.path ), folder = dir + "/Rejected", to = folder + "/" + f.name;
            if ( !File.directoryExists( folder ) ) File.createDirectory( folder, true );
            if ( File.exists( to ) ) { ++skipped; continue; }
            File.move( f.path, to );
            moved.push( { from: f.path, to: to } );
         }
      }
      finally
      {
         // Keep a record even if something stops the move part way.
         let gone = new Set( moved.map( m => m.from ) );
         this.frames = this.frames.filter( f => !gone.has( f.path ) );
         this.moved = moved;
         if ( moved.length )
            File.writeTextFile( this.dir + "/frame-sorter-moves-" + ( new Date ).toISOString().replace( /[:.]/g, "-" ) + ".csv", "From,To\n" + moved.map( m => "\"" + m.from + "\",\"" + m.to + "\"" ).join( "\n" ) + "\n" );
         this.fill();
      }
      asTell( moved.length + " frames moved." + ( skipped ? " " + skipped + " were left where they are, because a file with the same name is already in Rejected." : "" ) + "\n\nA list of the moves is saved in your folder." );
   }

   putBack()
   {
      let n = 0;
      while ( this.moved.length )
      {
         let m = this.moved[this.moved.length - 1];
         if ( File.exists( m.from ) ) throw new Error( "A file called " + m.from + " already exists, so its copy was left in Rejected." );
         File.move( m.to, m.from );
         this.moved.pop();
         ++n;
      }
      this.lock( false );
      asTell( n + " frames were put back. Choose the folder again to see them in the list." );
   }
}

( new FrameSorterDialog ).execute();
