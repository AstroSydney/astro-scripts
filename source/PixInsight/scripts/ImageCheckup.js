// Turn measurements into plain advice. light: 0 good, 1 worth a look, 2 fix.
function asCheckup( im, stars, info )
{
   let out = [], add = ( light, title, text, next = "" ) => out.push( { light: light, title: title, text: text, next: next } );
   let linear = asIsLinear( im ), color = im.c.length == 3, st = im.c.map( asStats ), n = im.w * im.h;
   let osc = AS_EDITION == "OSC", gradientTool = osc ? "Colour rescue or Guided clean-up" : "Guided clean-up";

   let f = asCleanFrame( [ im ] ), lost = 1 - f.w * f.h / n;
   if ( f.failed ) add( 2, "Edges", "Large empty areas were found around the picture.", "Crop the picture by hand (DynamicCrop) before anything else." );
   else if ( lost > 0.002 ) add( 2, "Edges", "Stacking left empty or ragged edges (" + ( lost * 100 ).toFixed( 1 ) + "% of the picture).", "Run Guided clean-up. Step 1 trims them." );
   else add( 0, "Edges", "Clean all the way to the border." );
   if ( !f.failed && lost > 0 ) im = asCrop( im, f.x0, f.y0, f.w, f.h );

   // A tilt from one side to the other. A nebula in the middle barely affects it.
   let slope = Math.max( ...im.c.map( a => { let b = asFitBackground( a, im.w, im.h, 1 ); return b.range / Math.max( 1e-6, b.level ); } ) );
   if ( slope > 0.3 ) add( 2, "Sky glow", "One part of the picture is clearly brighter than the rest. City light or the Moon usually causes this.", "Run " + gradientTool + ". If dust or nebula fills your picture, this may be real, so compare before and after." );
   else if ( slope > 0.1 ) add( 1, "Sky glow", "There is a mild brightness slope across the sky.", "Run " + gradientTool + " for an even background." );
   else add( 0, "Sky glow", "The background is even." );

   if ( color )
   {
      let m = st.map( s => s.med ), avg = ( m[0] + m[1] + m[2] ) / 3, cast = ( Math.max( ...m ) - Math.min( ...m ) ) / Math.max( 1e-9, avg );
      let name = [ "red", "green", "blue" ][m.indexOf( Math.max( ...m ) )];
      if ( cast > 0.12 ) add( linear ? 1 : 2, "Colour", "The sky has a " + name + " tint." + ( linear ? " That is normal straight after stacking." : "" ), "Run " + ( osc ? "Colour rescue" : "Guided clean-up" ) + ", before stretching if you can." );
      else add( 0, "Colour", "The sky is a neutral grey." );
   }

   let noise = asMedianOf( im.c.map( ( a, k ) => asNoise( im, k ) ) ), L = asLuma( im ), s = asSample( L );
   let signal = ( asQuantile( s, 0.98 ) - asQuantile( s, 0.5 ) ) / Math.max( 1e-9, noise );
   if ( signal < 5 ) add( 2, "Noise", "The picture is grainy and the target is barely above the noise.", "More hours of exposure will help most. Guided clean-up can soften the grain." );
   else if ( signal < 15 ) add( 1, "Noise", "There is visible grain in the faint areas.", "Use the noise step in Guided clean-up before stretching." );
   else add( 0, "Noise", "The target stands well clear of the noise." );

   let c = asClipped( im );
   if ( c.lo > 0.001 ) add( linear ? 1 : 2, "Shadows", ( c.lo * 100 ).toFixed( 1 ) + "% of the picture is pure black, so faint detail there is gone.", linear ? "Check your dark and bias frames. They may be removing too much." : "Stretch again from the earlier image, with more Shadow safety." );
   else add( 0, "Shadows", "No shadow detail is lost." );
   if ( c.hi > 0.005 ) add( linear ? 1 : 2, "Highlights", ( c.hi * 100 ).toFixed( 1 ) + "% of the picture is pure white.", linear ? "Some very short exposures would save the bright cores." : "Stretch again from the earlier image, more gently." );
   else add( 0, "Highlights", "Only the brightest star centres, if any, are pure white." );

   if ( !stars || stars.list.length < 15 )
      add( 1, "Stars", "Too few stars were found to judge focus and tracking.", "That is normal for a starless picture." );
   else
   {
      let size = stars.fwhm.toFixed( 1 ) + " pixels" + ( info.scale ? " (" + ( stars.fwhm * info.scale ).toFixed( 1 ) + " arcseconds)" : "" );
      let soft = info.scale ? stars.fwhm * info.scale > 5 && stars.fwhm > 2.5 : stars.fwhm > 6;
      if ( !linear ) add( 0, "Star size", "Average star width is " + size + ". Stretching makes stars look wider, so judge this on the unstretched image." );
      else if ( soft ) add( 1, "Star size", "Stars are wide: " + size + ". Focus or unsteady air may be the cause.", "Next time, refocus as the temperature drops. Frame sorter can remove the softest frames." );
      else add( 0, "Star size", "Average star width is " + size + "." );

      if ( stars.ecc > 0.65 ) add( 2, "Star shape", "Stars are clearly stretched into ovals.", "Check polar alignment and guiding. Use Frame sorter to remove trailed frames, then stack again." );
      else if ( stars.ecc > 0.52 ) add( 1, "Star shape", "Stars are slightly oval.", "Frame sorter can remove the worst frames before stacking." );
      else add( 0, "Star shape", "Stars are nicely round." );

      let far = [], mid = [];
      for ( let p of stars.list )
      {
         let r = Math.hypot( ( p.x / info.w - 0.5 ) * 2, ( p.y / info.h - 0.5 ) * 2 );
         if ( r > 0.95 ) far.push( p.f ); else if ( r < 0.5 ) mid.push( p.f );
      }
      if ( far.length >= 8 && mid.length >= 8 )
      {
         let q = asMedianOf( far ) / asMedianOf( mid );
         if ( q > 1.25 ) add( 1, "Corners", "Stars in the corners are " + Math.round( ( q - 1 ) * 100 ) + "% wider than in the centre.", "Check the spacing between flattener and camera, and look for camera tilt." );
         else add( 0, "Corners", "Stars stay sharp into the corners." );
      }
   }

   if ( info.solved ) add( 0, "Sky position", "The picture knows where it is in the sky, so labels and colour calibration will work." );
   else add( 1, "Sky position", "The picture is not plate solved yet.", "Optional: run Script > Astrometry > ImageSolver to allow labels and SPCC colour calibration." );
   return { linear: linear, list: out };
}

// The one thing to fix first: red items before yellow, in processing order.
function asFirstFix( list )
{
   return list.find( f => f.light == 2 ) || list.find( f => f.light == 1 && f.title != "Sky position" ) || null;
}

class CheckupDialog extends AsDialog
{
   constructor()
   {
      super( "Looks at your picture and tells you, in plain words, what is good, what is not, and what to fix first. Nothing in your picture is changed." );
      this.found = null;
      this.list = new ViewList( this );
      this.list.getMainViews();
      this.list.toolTip = "<p>The picture to check.</p>";
      if ( !ImageWindow.activeWindow.isNull ) this.list.currentView = ImageWindow.activeWindow.mainView;
      this.run = this.button( "Check this image", "Takes a few seconds.", () => this.check(), ":/icons/ok.png" );

      this.first = this.note( "Choose an image, then press <b>Check this image</b>." );
      this.first.setScaledMinHeight( 60 );
      this.tree = new TreeBox( this );
      this.tree.rootDecoration = false;
      this.tree.alternateRowColor = true;
      this.tree.numberOfColumns = 4;
      [ "", "Area", "What was found", "What to do" ].forEach( ( t, i ) => this.tree.setHeaderText( i, t ) );
      this.tree.setScaledMinSize( 980, 330 );

      this.save = this.button( "Save as text", "Save this report as a text file.", () => {
         let p = asSaveText( this.name + "_check-up.txt", this.text() );
         if ( p ) asTell( "Saved: " + p );
      } );
      this.save.enabled = false;

      this.sizer = new VerticalSizer;
      this.sizer.margin = 10;
      this.sizer.spacing = 8;
      this.sizer.add( this.head );
      this.sizer.add( this.row( this.label( "Image:" ), [ this.list, 100 ], this.run ) );
      this.sizer.add( this.first );
      this.sizer.add( this.tree, 100 );
      this.sizer.add( this.row( this.siteButton(), null, this.save, this.closeButton() ) );
      this.adjustToContents();
   }

   check()
   {
      let v = this.list.currentView;
      if ( asNoView( v ) ) throw new Error( "Choose an image first." );
      this.first.text = "Checking ...";
      this.tree.clear();
      asBusy();
      let im = asRead( v ), W = v.window, stars = asMeasureStars( asLuma( im ), im.w, im.h );
      let focal = parseFloat( asKey( W, "FOCALLEN" ) ), pixel = parseFloat( asKey( W, "XPIXSZ", "PIXSIZE1" ) );
      let scale = focal > 0 && pixel > 0 ? 206.265 * pixel / focal : 0;
      this.found = asCheckup( im, stars, { w: im.w, h: im.h, scale: scale, solved: W.hasAstrometricSolution } );
      this.name = v.id;
      for ( let f of this.found.list )
      {
         let n = new TreeBoxNode( this.tree );
         n.setText( 0, [ "Good", "Look", "Fix" ][f.light] );
         n.setTextColor( 0, [ 0xff2e9e5b, 0xffc98a00, 0xffd0392b ][f.light] );
         n.setText( 1, f.title );
         n.setText( 2, f.text );
         n.setText( 3, f.next );
         n.setToolTip( 2, "<p>" + f.text + "</p>" );
         n.setToolTip( 3, "<p>" + f.next + "</p>" );
      }
      for ( let i = 0; i < 4; ++i ) this.tree.adjustColumnWidthToContents( i );
      this.first.text = this.summary( true );
      this.save.enabled = true;
      asSay( this.text().replace( /\n/g, "<br>" ) );
   }

   summary( rich )
   {
      let f = asFirstFix( this.found.list ), b = t => rich ? "<b>" + t + "</b>" : t;
      let state = this.found.linear ? "This image has not been stretched yet. " : "This image is already stretched. ";
      return state + ( f ? b( "Fix first: " + f.title.toLowerCase() + ". " ) + f.text + " " + f.next : b( "Nothing needs fixing." ) + ( this.found.linear ? " Next step: Stretch helper." : " Next step: Publish export." ) );
   }

   text()
   {
      return "AstroSydney image check-up: " + this.name + "\n\n" + this.summary( false ) + "\n\n" +
         this.found.list.map( f => "[" + [ "Good", "Look", "Fix" ][f.light] + "] " + f.title + ": " + f.text + ( f.next ? " " + f.next : "" ) ).join( "\n" ) + "\n";
   }
}

if ( ImageWindow.windows.length == 0 ) asTell( "Open an image in PixInsight first, then run " + AS_TITLE + " again." );
else ( new CheckupDialog ).execute();
