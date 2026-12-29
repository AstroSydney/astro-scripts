class ChannelPrepDialog extends AsDialog
{
   constructor()
   {
      super( "Gets your separate filter images ready to combine: lines them up on the stars, trims them to the area they all share, and matches their sky level. Use it straight after stacking." );
      this.views = ImageWindow.windows.map( w => w.mainView ).filter( v => !v.image.isColor );

      this.tree = new TreeBox( this );
      this.tree.rootDecoration = false;
      this.tree.numberOfColumns = 3;
      [ "Use", "Image", "Size" ].forEach( ( t, i ) => this.tree.setHeaderText( i, t ) );
      this.tree.toolTip = "<p>Tick the images that belong together.</p>";
      this.tree.setScaledMinSize( 620, 220 );
      this.ref = new ComboBox( this );
      this.ref.toolTip = "<p>All other images are lined up to this one. Pick your sharpest, usually L or Ha.</p>";
      for ( let v of this.views )
      {
         let n = new TreeBoxNode( this.tree );
         n.checkable = true;
         n.checked = !/_prep\d*$|starless/i.test( v.id );
         n.setText( 1, v.id );
         n.setText( 2, v.image.width + " x " + v.image.height );
         this.ref.addItem( v.id );
      }
      for ( let i = 0; i < 3; ++i ) this.tree.adjustColumnWidthToContents( i );
      let best = this.views.findIndex( v => /(^|_)(l|lum|luminance)(_|\d|$)/i.test( v.id ) );
      if ( best < 0 ) best = this.views.findIndex( v => /(^|_)(ha|h)(_|\d|$)/i.test( v.id ) );
      this.ref.currentItem = Math.max( 0, best );

      // With several targets open, tick only the one being lined up. Its name
      // is what is left after the filter name is taken out.
      let filter = /(^|_)(l|lum|luminance|r|red|g|green|b|blue|h|ha|h_?alpha|hydrogen_alpha|o|o3|oiii|oxygen_iii|s|s2|sii|sulphur_ii|sulfur_ii)(_|\d|$)/i;
      let main = this.views[this.ref.currentItem], same = this.views.map( v => filter.test( v.id ) && asStem( v.id, filter ) == asStem( main.id, filter ) );
      if ( filter.test( main.id ) && this.views.filter( ( v, i ) => same[i] && this.tree.child( i ).checked ).length > 1 )
         this.views.forEach( ( v, i ) => { if ( !same[i] ) this.tree.child( i ).checked = false; } );

      let tick = ( text, tip, on ) => {
         let c = new CheckBox( this );
         c.text = text;
         c.toolTip = "<p>" + tip + "</p>";
         c.checked = on;
         return c;
      };
      this.align = tick( "Line up on the stars", "Uses PixInsight's StarAlignment. Turn it off if your images already line up.", true );
      this.crop = tick( "Trim to the shared area", "Cuts away edges that are empty in any of the images.", true );
      this.sky = tick( "Match sky level", "Gives every image the same background brightness.", true );
      this.gain = tick( "Match star brightness (R, G and B only)", "Scales each image so that stars are equally bright. Do not use it for Ha, OIII or SII, because it would change how strong each gas looks.", false );
      this.status = this.note( " " );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 10;
      this.sizer.spacing = 8;
      this.sizer.add( this.head );
      this.sizer.add( this.tree, 100 );
      this.sizer.add( this.row( this.label( "Line up to:" ), [ this.ref, 100 ] ) );
      for ( let c of [ this.align, this.crop, this.sky, this.gain ] ) this.sizer.add( c );
      this.sizer.add( this.status );
      this.sizer.add( this.row( this.siteButton(), null, this.button( "Prepare images", "Makes new images ending in _prep. Your originals are not changed.", () => {
         this.status.text = " ";
         try { this.run(); }
         catch ( e ) { this.status.text = "Nothing was made."; throw e; }
      }, ":/icons/ok.png" ), this.closeButton() ) );
      this.adjustToContents();
   }

   aligned( view, ref )
   {
      let P = new StarAlignment;
      P.referenceImage = ref.id;
      P.referenceIsFile = false;
      P.mode = StarAlignment.RegisterMatch;
      let before = new Set( ImageWindow.windows.map( w => w.mainView.id ) );
      let ok = P.executeOn( view ), made = ImageWindow.windows.filter( w => !before.has( w.mainView.id ) );
      try
      {
         if ( !ok || made.length == 0 ) throw new Error( view.id + " could not be lined up with " + ref.id + ". Check that both show the same part of the sky." );
         return asRead( made[0].mainView );
      }
      finally
      {
         for ( let w of made ) w.forceClose();
      }
   }

   run()
   {
      let use = this.views.filter( ( v, i ) => this.tree.child( i ).checked ), ref = this.views[this.ref.currentItem];
      if ( use.length < 2 ) throw new Error( "Tick at least two images." );
      if ( !use.includes( ref ) ) throw new Error( "Tick the image chosen under \"Line up to\" as well." );
      let say = t => { this.status.text = t; asSay( t ); asBusy(); };
      console.show();
      let base = asRead( ref ), ims = use.map( v => {
         say( "Reading " + v.id + " ..." );
         if ( v == ref ) return base;
         let im = this.align.checked ? this.aligned( v, ref ) : asRead( v );
         if ( im.w != base.w || im.h != base.h ) throw new Error( v.id + " is a different size from " + ref.id + ". Turn on \"Line up on the stars\"." );
         return im;
      } );
      let small = "";
      if ( this.crop.checked )
      {
         say( "Trimming ..." );
         let f = asCleanFrame( ims );
         if ( f.failed ) throw new Error( "The images share too little sky to trim. Check that they all show the same target." );
         let part = f.w * f.h / ( base.w * base.h );
         if ( part < 0.7 )
         {
            // Name the image that shares the least, so it can be left out.
            let size = ims.map( im => { let a = asCleanFrame( [ im ] ); return a.failed ? 0 : a.w * a.h; } );
            small = "\n\nOnly " + Math.round( 100 * part ) + "% of the picture is covered by every image. " + use[size.indexOf( Math.min( ...size ) )].id + " covers the least. For a larger picture, leave it out and run this again.";
         }
         ims = ims.map( im => asCrop( im, f.x0, f.y0, f.w, f.h ) );
      }
      base = ims[use.indexOf( ref )];
      let level = ims.map( im => asSky( im.c[0], im.w, im.h ) ), to = level[use.indexOf( ref )], names = [], few = [];
      ims.forEach( ( im, i ) => {
         let gain = 1;
         if ( this.gain.checked && im != base )
         {
            let s = asStarColour( { w: im.w, h: im.h, c: [ im.c[0], base.c[0], im.c[0] ] } );
            // A huge difference means the stars do not line up.
            if ( s && s.gain[0] > 0.05 && s.gain[0] < 20 ) gain = s.gain[0]; else few.push( use[i].id );
         }
         if ( this.sky.checked || gain != 1 ) im = asBalance( im, [ level[i] ], [ gain ], this.sky.checked ? to : level[i] );
         let note = ( use[i] == ref ? "reference image" : ( this.align.checked ? "lined up to " + ref.id : "not lined up" ) ) + ( this.crop.checked ? ", trimmed" : "" ) + ( this.sky.checked ? ", sky matched" : "" ) + ( gain != 1 ? ", star brightness x " + gain.toFixed( 3 ) : "" );
         names.push( asShow( im, use[i].id + "_prep", use[i].window, asIsLinear( im ), note ).mainView.id );
      } );
      this.status.text = "Made: " + names.join( ", " );
      asTell( "Done. New images: " + names.join( ", " ) + "." + ( few.length ? "\n\nStar brightness could not be matched in: " + few.join( ", " ) + "." : "" ) + small + "\n\nNext: LRGB combine for L, R, G and B, or Palette contact sheet for Ha, OIII and SII." );
   }
}

if ( ImageWindow.windows.filter( w => !w.mainView.image.isColor ).length < 2 ) asTell( "Open at least two black and white filter images first, then run " + AS_TITLE + " again." );
else ( new ChannelPrepDialog ).execute();
