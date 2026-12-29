// w and h are for a wide picture. Tall pictures swap them.
const AS_SIZES = [
   { key: "web", label: "Website (2000 pixels wide, not cropped)", fit: 2000, on: true },
   { key: "instagram-portrait", label: "Instagram portrait (1080 x 1350)", w: 1080, h: 1350, fixed: true, on: true },
   { key: "instagram-square", label: "Instagram square (1080 x 1080)", w: 1080, h: 1080, fixed: true },
   { key: "wallpaper-4k", label: "Desktop wallpaper (3840 x 2160)", w: 3840, h: 2160, fixed: true },
   { key: "print-6x4", label: "Print 6 x 4 inch", w: 1800, h: 1200 },
   { key: "print-A4", label: "Print A4", w: 3508, h: 2480 },
   { key: "print-A3", label: "Print A3", w: 4961, h: 3508 }
];

// Work out the crop and the final size. px and py (0 to 1) place the crop.
function asFrameFor( w, h, size, px, py )
{
   if ( size.fit )
   {
      let s = Math.min( 1, size.fit / Math.max( w, h ) );
      return { x: 0, y: 0, w: w, h: h, W: Math.round( w * s ), H: Math.round( h * s ), enlarge: 1 };
   }
   let W = size.w, H = size.h;
   if ( !size.fixed && h > w ) [ W, H ] = [ H, W ];
   let s = Math.min( w / W, h / H ), cw = Math.min( w, Math.round( W * s ) ), ch = Math.min( h, Math.round( H * s ) );
   return { x: Math.round( ( w - cw ) * px ), y: Math.round( ( h - ch ) * py ), w: cw, h: ch, W: W, H: H, enlarge: 1 / s };
}

function asLabelled( im, title, credit )
{
   let B = asBitmap( im );
   if ( !title && !credit ) return B;
   let size = Math.max( 12, Math.round( Math.min( im.w, im.h ) * 0.026 ) ), pad = Math.round( size * 1.1 ), G = new Graphics( B );
   try
   {
      G.textAntialiasing = true;
      G.font = new Font( "Helvetica", size, "px" );
      let put = ( text, align ) => {
         if ( !text ) return;
         let d = Math.max( 1, Math.round( size / 14 ) );
         G.pen = new Pen( 0xb0000000 );
         G.drawTextRect( new Rect( pad + d, im.h - pad - size * 2 + d, im.w - pad + d, im.h - pad + d ), text, align );
         G.pen = new Pen( 0xffffffff );
         G.drawTextRect( new Rect( pad, im.h - pad - size * 2, im.w - pad, im.h - pad ), text, align );
      };
      put( title, TextAlignment.Left | TextAlignment.Bottom );
      put( credit, TextAlignment.Right | TextAlignment.Bottom );
   }
   finally
   {
      G.end();
   }
   return B;
}

class PublishDialog extends AsDialog
{
   constructor()
   {
      super( "Saves your finished picture in the right sizes for your website, Instagram and prints, with the object name and your own copyright line on it." );
      this.im = null;
      this.preview = new AsPreview( this );

      this.list = new ViewList( this );
      this.list.getMainViews();
      this.list.toolTip = "<p>Your finished, stretched picture.</p>";
      this.list.onViewSelected = v => this.choose( v );

      let left = new VerticalSizer;
      left.spacing = 6;
      left.add( this.row( this.label( "Image:" ), [ this.list, 100 ] ) );
      let edit = ( label, tip ) => {
         let e = new Edit( this ), l = this.label( label );
         l.setScaledFixedWidth( 100 );
         e.toolTip = "<p>" + tip + "</p>";
         e.onTextUpdated = () => this.show1();
         left.add( this.row( l, [ e, 100 ] ) );
         return e;
      };
      this.title = edit( "Object name:", "For example: Carina Nebula. Leave it empty for no label." );
      this.credit = edit( "Your name:", "Shown as a copyright line, bottom right. Leave it empty for none." );

      let box = new GroupBox( this );
      box.title = "Sizes to save";
      box.sizer = new VerticalSizer;
      box.sizer.margin = 8;
      box.sizer.spacing = 4;
      this.ticks = AS_SIZES.map( s => {
         let c = new CheckBox( box );
         c.text = s.label;
         c.checked = !!s.on;
         c.onCheck = () => this.show1();
         box.sizer.add( c );
         return c;
      } );
      left.add( box );

      let slide = ( label, tip, lo, hi, x, digits ) => {
         let c = new NumericControl( this );
         c.label.text = label;
         c.label.setScaledFixedWidth( 120 );
         c.setRange( lo, hi );
         c.slider.setRange( 0, 100 );
         c.setPrecision( digits );
         c.setValue( x );
         c.toolTip = "<p>" + tip + "</p>";
         c.onValueUpdated = () => this.show1();
         left.add( c );
         return c;
      };
      this.px = slide( "Crop left/right:", "Moves the crop sideways for sizes with a different shape.", 0, 100, 50, 0 );
      this.py = slide( "Crop up/down:", "Moves the crop up or down.", 0, 100, 50, 0 );
      this.quality = slide( "JPEG quality:", "95 is excellent. Lower numbers make smaller files.", 60, 100, 95, 0 );
      this.status = this.note( " " );
      this.status.setScaledMinHeight( 90 );
      left.add( this.status );
      left.addStretch();

      this.which = new ComboBox( this );
      for ( let s of AS_SIZES ) this.which.addItem( s.label );
      this.which.onItemSelected = () => this.show1();
      let right = new VerticalSizer;
      right.spacing = 6;
      right.add( this.row( this.label( "Preview:" ), this.which, null ) );
      right.add( this.preview, 100 );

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
      this.sizer.add( this.row( this.siteButton(), null, this.button( "Save files", "Choose a folder and save every ticked size.", () => this.saveAll(), ":/icons/ok.png" ), this.closeButton() ) );
      this.setScaledMinSize( 1060, 680 );
      this.adjustToContents();
      this.onExecute = () => {
         let W = ImageWindow.activeWindow;
         if ( W.isNull ) return;
         this.list.currentView = W.mainView;
         this.choose( W.mainView );
      };
   }

   choose( v )
   {
      this.im = asNoView( v ) ? null : asRead( v );
      if ( this.im )
      {
         this.name = v.id;
         this.small = asFit( this.im, 1000 );
         this.dark = asIsLinear( this.im );
         let f = asCleanFrame( [ this.im ] );
         this.edges = !f.failed && f.w * f.h < 0.995 * this.im.w * this.im.h;
         if ( this.title.text == "" ) this.title.text = asKey( v.window, "OBJECT" );
      }
      this.show1();
   }

   creditText()
   {
      let t = this.credit.text.trim();
      return t ? "\u00a9 " + ( /\b(19|20)\d\d\b/.test( t ) ? "" : ( new Date ).getFullYear() + " " ) + t.replace( /^(\u00a9|\(c\))\s*/i, "" ) : "";
   }

   frame( im, s ) { return asFrameFor( im.w, im.h, s, this.px.value / 100, this.py.value / 100 ); }

   show1()
   {
      if ( !this.im ) { this.preview.setText( "Choose an image to begin." ); return; }
      let s = AS_SIZES[this.which.currentItem], f = this.frame( this.small, s ), cut = asCrop( this.small, f.x, f.y, f.w, f.h );
      this.preview.setImage( asLabelled( cut, this.title.text.trim(), this.creditText() ) );
      let big = this.frame( this.im, s ), t = [];
      if ( this.dark ) t.push( "<b>This image has not been stretched yet</b>, so it will be saved nearly black. Run Stretch helper first." );
      if ( this.edges ) t.push( "<b>Your picture has black edges from stacking.</b> Trim them with Guided clean-up first, or they will show." );
      t.push( "Saved size: " + big.W + " x " + big.H + " pixels." );
      if ( big.enlarge > 1.05 ) t.push( "<b>Your picture is too small for this size</b> and would be enlarged " + big.enlarge.toFixed( 1 ) + " times. " + ( big.enlarge > 1.6 ? "It will look soft." : "It should still look fine at arm's length." ) );
      this.status.text = t.join( "<br/>" );
   }

   saveAll()
   {
      if ( !this.im ) throw new Error( "Choose an image first." );
      let list = AS_SIZES.filter( ( s, i ) => this.ticks[i].checked );
      if ( list.length == 0 ) throw new Error( "Tick at least one size." );
      if ( this.dark && !asAsk( "This image has not been stretched yet, so the files will be nearly black. Save anyway?" ) ) return;
      let dir = asChooseFolder( "Choose where to save the files" );
      if ( !dir ) return;
      let base = ( this.title.text.trim() || this.name ).replace( /[^A-Za-z0-9 _-]/g, "" ).trim().replace( / +/g, "-" ) || this.name, done = [];
      for ( let s of list )
      {
         this.status.text = "Saving " + s.label + " ...";
         asBusy();
         let f = this.frame( this.im, s ), out = asCrop( this.im, f.x, f.y, f.w, f.h ), path = dir + "/" + base + "_" + s.key;
         if ( f.W != out.w || f.H != out.h ) out = asResize( out, f.W, f.H );
         // Never replace a file that is already there.
         let file = path + ".jpg";
         for ( let n = 2; File.exists( file ); ++n ) file = path + "-" + n + ".jpg";
         asLabelled( out, this.title.text.trim(), this.creditText() ).save( file, Math.round( this.quality.value ) );
         if ( !File.exists( file ) ) throw new Error( "The file could not be saved: " + file );
         done.push( File.extractNameAndExtension( file ) );
         asSay( "Saved: " + file );
      }
      this.show1();
      asTell( done.length + " file" + ( done.length > 1 ? "s" : "" ) + " saved:\n\n" + done.join( "\n" ) );
   }
}

if ( ImageWindow.windows.length == 0 ) asTell( "Open your finished image first, then run " + AS_TITLE + " again." );
else ( new PublishDialog ).execute();
