// Joins the shared code and each script into single files, one set per edition.
const fs = require( "fs" ), path = require( "path" ), R = __dirname, VERSION = "1.0.0";
const src = f => fs.readFileSync( path.join( R, "src", f + ".js" ), "utf8" ).trim();
const LIST = [
   [ "ImageCheckup", "Image check-up", "both", "Tells you in plain words what is wrong with your picture and what to fix first.", "stars" ],
   [ "GuidedCleanUp", "Guided clean-up", "both", "Trims edges, removes sky glow, balances colour and reduces noise, one step at a time." ],
   [ "StarStudio", "Star studio", "both", "Makes stars smaller, calmer and more colourful." ],
   [ "PublishExport", "Publish export", "both", "Saves web, Instagram and print sizes with your name on them.", "stars" ],
   [ "FrameSorter", "Frame sorter", "both", "Checks every raw frame and marks it keep or reject with a plain reason.", "stars" ],
   [ "StretchHelper", "Stretch helper", "both", "Compares gentle, medium and strong stretches side by side." ],
   [ "ProcessingDiary", "Processing diary", "both", "Writes down every step and setting, with before and after pictures.", "stars" ],
   [ "ChannelPrep", "Channel prep", "Mono", "Lines up, trims and matches your separate filter images." ],
   [ "LRGBCombine", "LRGB combine", "Mono", "Builds a colour picture from L, R, G and B." ],
   [ "PaletteContactSheet", "Palette contact sheet", "Mono", "Shows narrowband colour styles side by side.", "palettes" ],
   [ "HaBlend", "Ha blend", "Mono", "Adds hydrogen glow to a normal colour picture without turning it pink." ],
   [ "ColourRescue", "Colour rescue", "OSC", "Removes city glow and colour casts, and restores natural star colour." ],
   [ "DualBandSplit", "Dual-band split", "OSC", "Separates Ha and OIII from dual-band filter images.", "palettes" ],
   [ "NebulaBoost", "Nebula boost", "OSC", "Lifts faint nebula while protecting stars and sky." ],
   [ "NightscapeFinisher", "Nightscape finisher", "OSC", "Treats sky and land separately in Milky Way photos." ]
];
fs.rmSync( path.join( R, "dist" ), { recursive: true, force: true } );
for ( let ed of [ "Mono", "OSC" ] )
{
   fs.mkdirSync( path.join( R, "dist", ed ), { recursive: true } );
   for ( let [ file, title, where, about, ...extra ] of LIST )
   {
      if ( where != "both" && where != ed ) continue;
      let head = `#engine v8

// ${title} ${VERSION} for PixInsight 1.9.4 or later (${ed} edition)
// Copyright (c) 2026 AstroSydney, https://astrosydney.com.au
// Free to use, share and change under the MIT License. Provided as is,
// without warranty of any kind.

#feature-id    AstroSydney${ed}${file} : AstroSydney ${ed} > ${title}
#feature-info  ${about}

CoreApplication.ensureMinimumVersion( 1, 9, 4 );

const AS_TITLE = "${title}";
const AS_VERSION = "${VERSION}";
const AS_EDITION = "${ed}";
`;
      let body = [ head, src( "core" ), src( "ui" ), ...extra.map( src ), fs.readFileSync( path.join( R, "scripts", file + ".js" ), "utf8" ).trim() ].join( "\n\n" ) + "\n";
      let rogue = body.split( "\n" ).filter( l => /^\s*#/.test( l ) && !/^#(engine|feature-)/.test( l ) );
      if ( rogue.length ) throw new Error( file + " has lines the preprocessor would misread: " + rogue );
      // PixInsight's preprocessor takes // and /* as a comment even inside a
      // regular expression, which cuts the line and stops the script opening.
      let cut = body.split( "\n" ).filter( l => !/^\s*(\/\/|#)/.test( l ) && /\/\/|\/\*/.test( l.replace( /"(\\.|[^"\\])*"|'(\\.|[^'\\])*'|`[^`]*`/g, "S" ) ) );
      if ( cut.length ) throw new Error( file + " has // or /* inside code: " + cut );
      fs.writeFileSync( path.join( R, "dist", ed, "AstroSydney-" + file + ".js" ), body );
   }
}
module.exports = LIST;
