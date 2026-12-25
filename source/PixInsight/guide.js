const fs = require( "fs" ), LIST = require( "./build.js" );
const more = {
   ImageCheckup: "Start here. Run it on any stacked image. It lists edges, sky glow, colour, noise, star shape and more as Good, Look or Fix, and puts the first thing to fix at the top.",
   FrameSorter: "Choose the folder that holds your raw light frames. Each frame is compared with others of the same filter and exposure. You can overrule any verdict. Rejects are moved into a Rejected subfolder only if you say yes, and you can put them back.",
   ChannelPrep: "Open your stacked filter images, tick the ones that belong together and press Prepare images. The new images end in _prep.",
   GuidedCleanUp: "Works through five steps: edges, sky glow, colour, green and noise. Accept or skip each one. Back undoes the last step.",
   ColourRescue: "The quick route to good colour for one image. It does the sky glow and colour steps of Guided clean-up on one screen, with more colour control.",
   DualBandSplit: "Only for pictures taken with a dual-band filter. Use it before stretching. You get a colour picture plus separate Ha and OIII images.",
   LRGBCombine: "Choose your R, G and B images, plus L if you have it. It balances and stretches the colour, then adds the detail from L.",
   PaletteContactSheet: "Choose Ha and OIII, plus SII if you have it. Click the style you like, then fine-tune it.",
   HaBlend: "Choose a colour image and an Ha image that line up. Raise Starlight removal if the sky or stars turn red.",
   StretchHelper: "Click gentle, medium or strong, then adjust. It warns you when shadows or highlights are being lost.",
   StarStudio: "Use it after stretching. If you own StarXTerminator or have StarNet2, press Make a starless copy for me for the cleanest result.",
   NebulaBoost: "Use it after stretching. Choose Area being boosted above the picture to see exactly what will change.",
   NightscapeFinisher: "For photos with land in them. It finds the skyline by itself. If trees or buildings confuse it, add a black and white sky mask.",
   PublishExport: "Tick the sizes you want, type the object name and your own name, and save. It never replaces a file that is already there.",
   ProcessingDiary: "Writes a web page with every step PixInsight remembers. Save your work as XISF, because JPEG and TIFF files forget their steps."
};
const order = { Mono: [ [ "Before stacking", "FrameSorter" ], [ "Straight after stacking", "ImageCheckup", "ChannelPrep", "GuidedCleanUp" ], [ "Make the colour picture", "LRGBCombine", "HaBlend", "PaletteContactSheet" ], [ "Finish", "StretchHelper", "StarStudio", "PublishExport", "ProcessingDiary" ] ],
   OSC: [ [ "Before stacking", "FrameSorter" ], [ "Straight after stacking", "ImageCheckup", "GuidedCleanUp", "ColourRescue", "DualBandSplit" ], [ "Finish", "StretchHelper", "NebulaBoost", "StarStudio", "NightscapeFinisher", "PublishExport", "ProcessingDiary" ] ] };
const route = { Mono: [ "<b>LRGB picture:</b> Channel prep, Guided clean-up on each image, LRGB combine, Star studio, Publish export.", "<b>Extra red glow:</b> make a plain colour image, then add Ha with Ha blend before stretching.", "<b>Narrowband picture:</b> Channel prep, Guided clean-up on each image, Palette contact sheet, Star studio, Publish export.", "LRGB combine and Palette contact sheet already stretch your picture, so skip Stretch helper after them." ],
   OSC: [ "<b>Galaxy or star cluster:</b> Guided clean-up, Stretch helper, Star studio, Publish export.", "<b>Nebula:</b> the same, with Nebula boost after Stretch helper.", "<b>Dual-band filter:</b> Guided clean-up (skip the colour and green steps), Dual-band split, Star studio, Publish export. Dual-band split already stretches the colour picture.", "<b>Milky Way with land:</b> Nightscape finisher, Publish export.", "Colour rescue and Guided clean-up do similar work. Use one or the other." ] };
const title = f => LIST.find( l => l[0] == f )[1], about = f => LIST.find( l => l[0] == f )[3];
for ( let ed of [ "Mono", "OSC" ] )
   fs.writeFileSync( __dirname + "/dist/" + ed + "/Read me first.html", `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AstroSydney scripts for PixInsight: ${ed}</title>
<style>body{font:17px/1.6 Georgia,serif;color:#1c1f26;background:#f6f4ef;margin:0}main{max-width:720px;margin:0 auto;padding:40px 20px 64px}h1{font-size:32px;line-height:1.2;margin:0 0 8px}h2{font-size:23px;margin:40px 0 8px}h3{font-size:18px;margin:22px 0 0}p{margin:4px 0 12px}li{margin:0 0 8px}.stage{color:#8a6414;margin-top:30px;font-size:16px}</style></head><body><main>
<h1>AstroSydney scripts for PixInsight</h1>
<p>${ed == "Mono" ? "Mono edition, for black and white cameras used with filters." : "OSC edition, for one-shot colour cameras, including ordinary DSLR and mirrorless cameras."} Eleven free scripts.</p>
<h2>What you need</h2>
<p>PixInsight 1.9.4 or later. Nothing else is required.</p>
<h2>Install</h2>
<ol><li>Put this whole folder somewhere it can stay, such as your Documents folder.</li>
<li>In PixInsight, open the <b>Script</b> menu and choose <b>Feature Scripts</b>.</li>
<li>Press <b>Add</b>, choose this folder, then press <b>Done</b>.</li>
<li>The scripts are now under <b>Script &gt; AstroSydney ${ed}</b>.</li></ol>
<p>PixInsight may say that a script is not signed. That is expected: signing is optional for scripts. If they will not run at all, look in PixInsight's security preferences for <b>Allow execution of unsigned scripts</b>.</p>
<h2>Good to know</h2>
<ul><li>Your original image is never changed. Every result opens as a new image, which you need to save.</li>
<li>Rest the mouse on any slider or button to see what it does.</li>
<li>Tick <b>Close-up (100%)</b> to see real pixels, and choose <b>Before</b> to compare.</li>
<li>Large images take a few seconds to load and to finish.</li></ul>
<h2>Suggested routes</h2>
<ul>${route[ed].map( r => "<li>" + r + "</li>" ).join( "\n" )}</ul>
<h2>The scripts</h2>
${order[ed].map( ( [ stage, ...fs_ ] ) => `<p class="stage">${stage}</p>\n` + fs_.map( f => `<h3>${title( f )}</h3>\n<p>${about( f )} ${more[f]}</p>` ).join( "\n" ) ).join( "\n" )}
<h2>Licence</h2>
<p>Free to use, share and change under the MIT License. Provided as is, without warranty. Made by AstroSydney, <a href="https://astrosydney.com.au">astrosydney.com.au</a>.</p>
</main></body></html>
` );
