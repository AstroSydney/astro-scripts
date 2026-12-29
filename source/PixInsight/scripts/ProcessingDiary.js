// What common PixInsight tools do, in one plain sentence.
const AS_TOOLS = {
   ImageCalibration: "Removed camera noise and dust shadows with calibration frames.",
   ImageIntegration: "Combined many exposures into one cleaner picture.",
   DrizzleIntegration: "Combined exposures at a finer pixel size for extra detail.",
   StarAlignment: "Lined the picture up with another one, using the stars.",
   CosmeticCorrection: "Removed hot and cold camera pixels.",
   Debayer: "Turned the raw colour camera data into a colour picture.",
   DynamicCrop: "Cropped the picture.",
   Crop: "Cropped the picture.",
   FastRotation: "Rotated or flipped the picture.",
   Rotation: "Rotated the picture.",
   Resample: "Changed the picture size.",
   IntegerResample: "Changed the picture size.",
   ScreenTransferFunction: "Changed how the picture looks on screen only.",
   AutomaticBackgroundExtractor: "Removed uneven sky glow.",
   DynamicBackgroundExtraction: "Removed uneven sky glow, using hand-placed sample points.",
   GradientCorrection: "Removed uneven sky glow.",
   MultiscaleGradientCorrection: "Removed uneven sky glow, compared with a reference survey.",
   GraXpert: "Removed uneven sky glow.",
   BackgroundNeutralization: "Made the sky background a neutral grey.",
   ColorCalibration: "Balanced the colours.",
   PhotometricColorCalibration: "Balanced the colours using known star colours.",
   SpectrophotometricColorCalibration: "Balanced the colours using measured star spectra.",
   SpectrophotometricFluxCalibration: "Matched brightness to a star catalogue.",
   LinearFit: "Matched the brightness of one image to another.",
   ChannelCombination: "Joined separate channels into a colour picture.",
   ChannelExtraction: "Split a colour picture into separate channels.",
   LRGBCombination: "Added luminance detail to a colour picture.",
   NarrowbandNormalization: "Balanced narrowband colours.",
   PixelMath: "Applied a custom formula.",
   HistogramTransformation: "Stretched the picture so that faint detail became visible.",
   GeneralizedHyperbolicStretch: "Stretched the picture with fine control over each brightness range.",
   ArcsinhStretch: "Stretched the picture while protecting colour.",
   MaskedStretch: "Stretched the picture while protecting bright stars.",
   CurvesTransformation: "Adjusted contrast or colour with curves.",
   ColorSaturation: "Changed how strong certain colours are.",
   SCNR: "Reduced a green colour cast.",
   HDRMultiscaleTransform: "Recovered detail in bright areas.",
   LocalHistogramEqualization: "Increased local contrast.",
   MultiscaleLinearTransform: "Sharpened or smoothed details of chosen sizes.",
   MultiscaleMedianTransform: "Sharpened or smoothed details of chosen sizes.",
   UnsharpMask: "Sharpened the picture.",
   Deconvolution: "Sharpened the picture by undoing blur.",
   TGVDenoise: "Reduced noise.",
   ACDNR: "Reduced noise.",
   NoiseXTerminator: "Reduced noise.",
   BlurXTerminator: "Sharpened stars and detail by undoing blur.",
   StarXTerminator: "Separated the stars from the background.",
   StarNet2: "Separated the stars from the background.",
   MorphologicalTransformation: "Changed star size.",
   Convolution: "Softened the picture.",
   RangeSelection: "Made a mask.",
   StarMask: "Made a star mask.",
   Invert: "Turned the picture into a negative.",
   ConvertToGrayscale: "Turned the picture black and white.",
   ConvertToRGBColor: "Changed the picture type to colour.",
   ICCProfileTransformation: "Changed the colour profile.",
   RGBWorkingSpace: "Changed how brightness is calculated from colour.",
   SampleFormatConversion: "Changed the number format of the pixels.",
   Script: "Ran a script."
};

// Pull "name = value" pairs from PixInsight's own description of a step.
function asSettings( source )
{
   let out = [], open = null;
   for ( let line of source.split( "\n" ) )
   {
      line = line.replace( /\s\/\/ .*$/, "" );
      if ( open )
      {
         open.value += " " + line.trim();
         if ( /;\s*$/.test( line ) ) { open.value = open.value.replace( /;\s*$/, "" ); open = null; }
         continue;
      }
      let m = /^\s*(?:var\s+|let\s+)?P\.(\w+)\s*=\s*(.*)$/.exec( line );
      if ( !m ) continue;
      let item = { name: m[1], value: m[2].trim() };
      out.push( item );
      if ( /;\s*$/.test( item.value ) ) item.value = item.value.replace( /;\s*$/, "" ); else open = item;
   }
   // Curves that were left straight did nothing, so they are not listed.
   let idle = new Set( out.filter( s => /^\[\s*\[0(\.0+)?, 0(\.0+)?\],\s*\[1(\.0+)?, 1(\.0+)?\]\s*\]$/.test( s.value ) ).map( s => s.name ) );
   return out.filter( s => !idle.has( s.name ) && !( s.name.length == 2 && s.name.endsWith( "t" ) && idle.has( s.name[0] ) ) );
}

// "shadowsClipping" becomes "Shadows clipping".
function asWords( name )
{
   if ( name.length == 1 || /^[A-Z0-9]{2,}$/.test( name ) || / \(AstroSydney\)$/.test( name ) ) return name;
   let t = name.replace( /_/g, " " ).replace( /([a-z])([A-Z])/g, "$1 $2" ).toLowerCase();
   return t.charAt( 0 ).toUpperCase() + t.substring( 1 );
}

// Notes left in the image by AstroSydney scripts.
function asReadNotes( keywords )
{
   let out = [];
   for ( let k of keywords )
   {
      if ( k.name.toUpperCase() != "HISTORY" ) continue;
      let t = k.comment || k.strippedValue || "";
      if ( t.startsWith( "AS> " ) ) out.push( t.substring( 4 ) );
      else if ( t.startsWith( "AS+ " ) && out.length ) out[out.length - 1] += t.substring( 4 );
   }
   return out.map( t => {
      let i = t.indexOf( ": " );
      return i < 0 ? { id: t, about: AS_TOOLS[t] || "", settings: [] } :
         { id: t.substring( 0, i ) + " (AstroSydney)", about: "", settings: t.substring( i + 2 ).split( /; |, (?=[A-Z])/ ).map( s => { let p = s.split( " = " ); return p.length > 1 ? { name: p[0], value: p.slice( 1 ).join( " = " ) } : { name: "Note", value: s }; } ) };
   } );
}

function asEsc( t ) { return String( t ).replace( /&/g, "&amp;" ).replace( /</g, "&lt;" ).replace( />/g, "&gt;" ).replace( /"/g, "&quot;" ); }

function asDiaryPage( d )
{
   let css = "body{font:16px/1.6 Georgia,serif;color:#1c1f26;background:#f6f4ef;margin:0}main{max-width:860px;margin:0 auto;padding:40px 24px}h1{font-size:34px;margin:0 0 4px}" +
      "h2{font-size:20px;margin:36px 0 8px}h3{font-size:17px;margin:0}img{width:100%;display:block}figure{margin:16px 0}figcaption{font-size:14px;color:#6a6f7a}" +
      ".pair{display:flex;gap:16px}.pair figure{flex:1}ol{padding-left:22px}li{margin:0 0 18px}table{border-collapse:collapse;font-size:14px;margin:6px 0;width:100%}" +
      "td{border-top:1px solid #dcd7cb;padding:4px 10px 4px 0;vertical-align:top;overflow-wrap:anywhere}td:first-child{width:34%;color:#6a6f7a}summary{cursor:pointer;color:#8a6414}@media(max-width:600px){.pair{display:block}}";
   let fig = ( src, cap ) => src ? "<figure><img src=\"" + asEsc( encodeURI( src ) ) + "\" alt=\"" + asEsc( cap ) + "\"><figcaption>" + asEsc( cap ) + "</figcaption></figure>" : "";
   let table = list => "<table>" + list.map( s => "<tr><td>" + asEsc( asWords( s.name ) ) + "</td><td>" + asEsc( s.value ) + "</td></tr>" ).join( "" ) + "</table>";
   let steps = d.steps.length ? "<ol>" + d.steps.map( s => "<li><h3>" + asEsc( asWords( s.id ) ) + "</h3>" + ( s.about ? "<div>" + asEsc( s.about ) + "</div>" : "" ) +
      ( s.settings.length ? "<details><summary>Settings</summary>" + table( s.settings ) + "</details>" : "" ) + "</li>" ).join( "\n" ) + "</ol>" : "<p>PixInsight has no recorded steps for this image. Steps are lost when an image is saved as JPEG or TIFF. Save as XISF or keep a project to keep them.</p>";
   return "<!DOCTYPE html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + asEsc( d.title ) + "</title><style>" + css + "</style></head><body><main>\n<h1>" +
      asEsc( d.title ) + "</h1>\n<p>Processing diary, " + asEsc( d.date ) + "</p>\n<div class=\"pair\">" + fig( d.before, "Before" ) + fig( d.after, d.before ? "After" : "The picture" ) + "</div>\n" +
      ( d.facts.length ? "<h2>About the data</h2>" + table( d.facts ) : "" ) + "\n<h2>Steps, in order</h2>\n" + steps + ( d.notes ? "\n<h2>My notes</h2><p>" + asEsc( d.notes ).replace( /\n/g, "<br>" ) + "</p>" : "" ) +
      "\n<p><small>Made with the free Processing diary script from AstroSydney, astrosydney.com.au</small></p>\n</main></body></html>\n";
}

function asSteps( view )
{
   let out = asReadNotes( view.window.keywords ), noted = out.length > 0;
   for ( let C of [ view.initialProcessing, view.processing ] )
      for ( let i = 0; i < C.length; ++i )
      {
         let id = C[i].processId(), again = noted && id == "Script";
         noted = false;
         // PixInsight also records an AstroSydney step as "Script".
         if ( again ) continue;
         out.push( { id: id, about: AS_TOOLS[id] || "", settings: asSettings( C[i].toSource( "JavaScript", "P", 0, SourceCodeFlag.Minimal ) ) } );
      }
   return out;
}

class DiaryDialog extends AsDialog
{
   constructor()
   {
      super( "Writes a page that lists every step you took on a picture, in plain words, with the settings and a before and after view. Handy for repeating a good result or getting help." );
      let list = ( label, tip ) => {
         let v = new ViewList( this ), l = this.label( label );
         v.getMainViews();
         v.toolTip = "<p>" + tip + "</p>";
         l.setScaledFixedWidth( 150 );
         this.lines.push( this.row( l, [ v, 100 ] ) );
         return v;
      };
      this.lines = [];
      this.after = list( "Finished image:", "The picture whose steps you want to record." );
      this.before = list( "Before image (optional):", "An earlier version, such as the image straight after stacking." );
      this.after.onViewSelected = () => this.count();
      this.name = new Edit( this );
      let l = this.label( "Title:" );
      l.setScaledFixedWidth( 150 );
      this.lines.push( this.row( l, [ this.name, 100 ] ) );
      this.notes = new TextBox( this );
      this.notes.setScaledMinSize( 560, 120 );
      this.notes.toolTip = "<p>Anything you want to remember, such as weather or ideas for next time.</p>";
      this.status = this.note( " " );

      this.sizer = new VerticalSizer;
      this.sizer.margin = 10;
      this.sizer.spacing = 8;
      this.sizer.add( this.head );
      for ( let r of this.lines ) this.sizer.add( r );
      this.sizer.add( this.label( "Your notes (optional):" ) );
      this.sizer.add( this.notes, 100 );
      this.sizer.add( this.status );
      this.sizer.add( this.row( this.siteButton(), null, this.button( "Write diary", "Choose where to save the page.", () => this.write(), ":/icons/ok.png" ), this.closeButton() ) );
      this.adjustToContents();
      this.onExecute = () => {
         if ( ImageWindow.activeWindow.isNull ) return;
         this.after.currentView = ImageWindow.activeWindow.mainView;
         this.count();
      };
   }

   count()
   {
      let v = this.after.currentView;
      if ( asNoView( v ) ) return;
      let n = asSteps( v ).length;
      if ( this.name.text == "" ) this.name.text = asKey( v.window, "OBJECT" ) || v.id;
      this.status.text = n ? n + " step" + ( n > 1 ? "s" : "" ) + " found for this image." : "No steps are recorded for this image. The diary will hold only the pictures and your notes.";
   }

   write()
   {
      let v = this.after.currentView, b = this.before.currentView;
      if ( asNoView( v ) ) throw new Error( "Choose your finished image first." );
      let d = new SaveFileDialog;
      d.caption = "Save the diary";
      d.filters = [ [ "Web page", ".html" ] ];
      d.initialPath = File.homeDirectory + "/" + v.id + "-diary.html";
      d.overwritePrompt = true;
      if ( !d.execute() ) return;
      let path = /\.html?$/i.test( d.filePath ) ? d.filePath : d.filePath + ".html", dir = File.extractDirectory( path ), name = File.extractName( path );
      let picture = ( view, tag ) => {
         let file = name + "-" + tag + ".jpg";
         asBitmap( asForScreen( asFit( asRead( view ), 1600 ) ) ).save( dir + "/" + file, 90 );
         return file;
      };
      let W = v.window, facts = [];
      for ( let [ label, ...keys ] of [ [ "Object", "OBJECT" ], [ "Date", "DATE-OBS" ], [ "Telescope", "TELESCOP" ], [ "Focal length (mm)", "FOCALLEN" ], [ "Camera", "INSTRUME" ], [ "Filter", "FILTER" ], [ "Exposure (seconds)", "EXPTIME", "EXPOSURE" ], [ "Gain", "GAIN" ] ] )
      {
         let x = asKey( W, ...keys ).replace( /^(\d+)\.0*$/, "$1" );
         if ( x ) facts.push( { name: label, value: x } );
      }
      facts.push( { name: "Size (pixels)", value: v.image.width + " x " + v.image.height } );
      File.writeTextFile( path, asDiaryPage( { title: this.name.text.trim() || v.id, date: ( new Date ).toDateString(), after: picture( v, "after" ), before: asNoView( b ) ? "" : picture( b, "before" ),
         facts: facts, steps: asSteps( v ), notes: this.notes.text.trim() } ) );
      asSay( "Saved: " + path );
      asTell( "Diary saved:\n\n" + path + "\n\nKeep its pictures in the same folder. Open it in any web browser." );
   }
}

if ( ImageWindow.windows.length == 0 ) asTell( "Open an image in PixInsight first, then run " + AS_TITLE + " again." );
else ( new DiaryDialog ).execute();
