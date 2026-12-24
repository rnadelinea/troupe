// The picture chat apps show under a Troupe link: public/share.png, 1200 by 630.
// The text uses this computer's Helvetica Neue, so look at the result after running it.
import { readFileSync } from "node:fs";
import sharp from "sharp";

const logo = readFileSync("public/troupe.svg", "utf8").replace("<svg ", '<svg x="872" y="205" ').replace('width="512" height="512"', 'width="220" height="220"');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="Helvetica Neue, Helvetica, Arial, sans-serif">
<defs><clipPath id="card"><rect x="60" y="60" width="1080" height="510" rx="28"/></clipPath><clipPath id="logo"><rect x="872" y="205" width="220" height="220" rx="48"/></clipPath></defs>
<path fill="#e4e5df" d="M0 0h1200v630H0z"/>
<g clip-path="url(#card)">
<path fill="#fff" d="M60 60h1080v510H60z"/>
<path fill="#243a5e" d="M60 60h1080v110H60z"/>
</g>
<text x="108" y="131" font-size="46" font-weight="700" fill="#fff">Troupe</text>
<text x="1092" y="129" font-size="34" fill="#fff" text-anchor="end">Trip invite</text>
<text x="108" y="300" font-size="86" font-weight="700" fill="#1b2230">Let’s plan</text>
<text x="108" y="396" font-size="86" font-weight="700" fill="#1b2230">a trip together</text>
<text x="108" y="490" font-size="36" fill="#5d6470">Days, places and budget in one plan</text>
<path d="M824 200v344" stroke="#c0c2ba" stroke-width="5" stroke-dasharray="14 12"/>
<circle cx="824" cy="570" r="24" fill="#e4e5df"/><circle cx="824" cy="170" r="24" fill="#e4e5df"/>
<g clip-path="url(#logo)">${logo}</g>
</svg>`;
await sharp(Buffer.from(svg)).png({ palette: true }).toFile("public/share.png");
